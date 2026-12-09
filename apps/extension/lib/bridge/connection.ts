// The native connection to the Decay app (Software Design §4.7 `background/bridge.ts`):
// `connectNative('com.decay.host')`, the hello → welcome handshake, a heartbeat while
// connected, chunking both ways, and request / reply matching.
//
// Reconnecting is the caller's job (a `chrome.alarms` watchdog): the bridge only reports
// its state. With `hostWait` in `hello.capabilities`, a host (app 0.1.7+) whose app isn't
// running answers `host.waiting` and keeps the port open instead of ending it: the bridge
// reports `unavailable` (the extension works on its own) but keeps listening, and the
// app's `welcome` arrives the moment the app starts (or restarts after an update). An
// older host just ends the port, as before. `launch: true` in `hello` lets the host start the app; the caller sets it only
// at browser start-up or on a user action, so a reconnect never reopens an app the user
// quit.

import { Reassembler, SplitError, splitEnvelope } from './chunk';
import {
  type Envelope,
  type ErrorPayload,
  envelope,
  type Hello,
  HOST_NAME,
  isEnvelope,
  kinds,
  type Welcome,
} from './protocol';

/** What the app link is doing. */
export type BridgeState =
  /** Not connected (never tried, or no permission). */
  | 'off'
  | 'connecting'
  | 'connected'
  /** The app isn't running or the host isn't installed. */
  | 'unavailable'
  /** The app needs a newer extension (VERSION_MISMATCH). */
  | 'outdated';

/** The part of `chrome.runtime.Port` the bridge uses. */
export interface PortLike {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(fn: (message: unknown) => void): void };
  onDisconnect: { addListener(fn: () => void): void };
}

export interface BridgeDeps {
  connectNative(name: string): PortLike;
  /** The `hello` payload (minus `launch`). */
  hello(): Promise<Omit<Hello, 'launch'>>;
  /** Messages from the app that aren't replies to a pending request. */
  onMessage(env: Envelope): void;
  onState(state: BridgeState, detail?: string): void;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  setRepeating(fn: () => void, ms: number): unknown;
  clearRepeating(handle: unknown): void;
}

/** No `welcome` within this long: the app isn't answering. */
export const HANDSHAKE_TIMEOUT_MS = 10_000;
/** An attempt still "connecting" after this never armed its handshake timer: it's stuck. */
export const STUCK_ATTEMPT_MS = 2 * HANDSHAKE_TIMEOUT_MS;

interface Pending {
  resolve(env: Envelope): void;
  reject(error: Error): void;
  timer: unknown;
}

export class Bridge {
  state: BridgeState = 'off';
  welcome: Welcome | null = null;
  private port: PortLike | null = null;
  private reassembler = new Reassembler();
  private helloId: string | null = null;
  private heartbeat: unknown = null;
  private handshakeTimer: unknown = null;
  private pending = new Map<string, Pending>();
  /** The current attempt may start the app. */
  private launching = false;
  /** A launching attempt was asked for while a quiet one was running. */
  private launchAfter = false;
  /** When the current attempt started, and which attempt it is (a stale one is ignored). */
  private connectingSince = 0;
  private attempt = 0;
  /** The port is open and the host is waiting for the app (`host.waiting`). */
  private waiting = false;

  constructor(private readonly deps: BridgeDeps) {}

  private setState(state: BridgeState, detail?: string) {
    this.state = state;
    this.deps.onState(state, detail);
  }

  /** Connects unless already connecting or connected. */
  async connect(opts: { launch: boolean }): Promise<void> {
    if (this.state === 'connected') return;
    if (this.waiting && this.port) {
      // The host connects by itself once the app runs. Only a request to start the app
      // needs a fresh attempt (the waiting host doesn't start it).
      if (!opts.launch) return;
      this.end('unavailable', undefined);
    }
    if (this.state === 'connecting' && this.deps.now() - this.connectingSince > STUCK_ATTEMPT_MS) {
      // An attempt that never reached the handshake timer (its `hello()` never settled,
      // e.g. the worker was swapped mid-update) would otherwise block every reconnect
      // until the browser restarts: drop it and start over.
      this.end('unavailable', 'a stuck connection attempt was dropped');
    }
    if (this.state === 'connecting') {
      // A user action (or browser start-up) during a quiet reconnect: if that attempt
      // finds no app, try once more and let the host start it.
      if (opts.launch && !this.launching) this.launchAfter = true;
      return;
    }
    // Claimed before any await, so two calls can't both open a port.
    this.setState('connecting');
    this.connectingSince = this.deps.now();
    const attempt = ++this.attempt;
    this.launching = opts.launch;
    this.launchAfter = false;
    let hello: Omit<Hello, 'launch'>;
    let port: PortLike;
    try {
      hello = await this.deps.hello();
      // Dropped as stuck (or replaced) while waiting: the newer attempt owns the link.
      if (attempt !== this.attempt || (this.state as BridgeState) !== 'connecting') return;
      port = this.deps.connectNative(HOST_NAME);
    } catch (e) {
      if (attempt !== this.attempt) return;
      // No `nativeMessaging` permission, or the API is missing.
      this.setState('off', e instanceof Error ? e.message : String(e));
      return;
    }
    this.port = port;
    this.reassembler = new Reassembler();
    port.onMessage.addListener((m) => this.received(port, m));
    port.onDisconnect.addListener(() => this.closed(port));
    const env = envelope(kinds.hello, { ...hello, launch: opts.launch });
    this.helloId = env.id;
    // The host may need ~3 s to start the app; then the app answers.
    this.handshakeTimer = this.deps.setTimer(() => {
      if (this.port === port && this.state === 'connecting')
        this.end('unavailable', 'no answer from Decay');
    }, HANDSHAKE_TIMEOUT_MS);
    if (!this.post(port, env)) this.end('unavailable', 'the connection closed');
  }

  /** Posts to a port that may have just closed (that throws). */
  private post(port: PortLike, message: unknown): boolean {
    try {
      port.postMessage(message);
      return true;
    } catch {
      return false;
    }
  }

  /** The host is holding the port open until the app starts. */
  get waitingForApp(): boolean {
    return this.waiting;
  }

  /** Disconnects on purpose (the user turned the link off). */
  disconnect(): void {
    this.launchAfter = false;
    this.end('off');
  }

  /** Sends a message (chunked if needed). False when not connected or too big. */
  send(env: Envelope): boolean {
    const port = this.port;
    if (!port || this.state !== 'connected') return false;
    let frames: Envelope[];
    try {
      frames = splitEnvelope(env);
    } catch (e) {
      if (e instanceof SplitError) return false;
      throw e;
    }
    for (const frame of frames) {
      if (!this.post(port, frame)) return false;
    }
    return true;
  }

  /** Sends a message and waits for the reply (`replyTo` = its id). */
  request(env: Envelope, timeoutMs: number): Promise<Envelope> {
    return new Promise((resolve, reject) => {
      const timer = this.deps.setTimer(() => {
        this.pending.delete(env.id);
        reject(new Error('timed out'));
      }, timeoutMs);
      this.pending.set(env.id, { resolve, reject, timer });
      if (!this.send(env)) {
        this.deps.clearTimer(timer);
        this.pending.delete(env.id);
        reject(new Error('not connected'));
      }
    });
  }

  private received(port: PortLike, message: unknown) {
    if (port !== this.port || !isEnvelope(message)) return;
    let env: Envelope | null;
    try {
      env = this.reassembler.push(message, this.deps.now());
    } catch {
      return; // a broken chunk group is dropped
    }
    if (!env) return;
    if (env.type === kinds.hostWaiting) {
      this.hostWaiting();
      return;
    }
    if (this.state === 'connecting' || this.waiting) {
      this.handshake(env);
      return;
    }
    const waiting = env.replyTo ? this.pending.get(env.replyTo) : undefined;
    if (waiting && env.replyTo) {
      this.deps.clearTimer(waiting.timer);
      this.pending.delete(env.replyTo);
      waiting.resolve(env);
      return;
    }
    if (env.type === kinds.error) {
      const code = (env.payload as ErrorPayload | null)?.code;
      if (code === 'APP_UNAVAILABLE') {
        this.end('unavailable', 'Decay closed');
        return;
      }
    }
    this.deps.onMessage(env);
  }

  /**
   * The app isn't reachable but the host waits for it: work on our own (`unavailable`)
   * while keeping the port. A session that was connected ends here (the app quit).
   */
  private hostWaiting() {
    this.deps.clearTimer(this.handshakeTimer);
    if (this.launchAfter) {
      // A user action asked to start the app during a quiet attempt: try again with launch.
      this.launchAfter = false;
      this.end('unavailable', "Decay isn't running");
      void this.connect({ launch: true });
      return;
    }
    if (this.waiting) return;
    this.endSession();
    this.waiting = true;
    this.setState('unavailable', "Decay isn't running");
  }

  private handshake(env: Envelope) {
    if (env.type === kinds.welcome && env.replyTo === this.helloId) {
      this.deps.clearTimer(this.handshakeTimer);
      this.waiting = false;
      this.welcome = env.payload as Welcome;
      this.setState('connected');
      const sec = Math.max(5, Number(this.welcome?.config?.heartbeatSec) || 20);
      this.heartbeat = this.deps.setRepeating(() => {
        this.send(envelope(kinds.heartbeat, { at: this.deps.now() }));
      }, sec * 1000);
      return;
    }
    if (env.type === kinds.error) {
      const error = env.payload as ErrorPayload | null;
      const outdated = error?.code === 'VERSION_MISMATCH';
      this.end(outdated ? 'outdated' : 'unavailable', error?.message);
    }
  }

  private closed(port: PortLike) {
    if (port !== this.port) return;
    // `chrome.runtime.lastError` explains why (host not installed, app gone…).
    const lastError = (
      globalThis as { chrome?: { runtime?: { lastError?: { message?: string } } } }
    ).chrome?.runtime?.lastError?.message;
    this.end(this.state === 'outdated' ? 'outdated' : 'unavailable', lastError, false);
  }

  /** Ends a connected session with the app (heartbeat, pending requests), keeping the port. */
  private endSession() {
    this.welcome = null;
    this.reassembler = new Reassembler();
    if (this.heartbeat !== null) this.deps.clearRepeating(this.heartbeat);
    this.heartbeat = null;
    for (const [id, p] of this.pending) {
      this.deps.clearTimer(p.timer);
      p.reject(new Error('disconnected'));
      this.pending.delete(id);
    }
  }

  private end(state: BridgeState, detail?: string, disconnect = true) {
    const port = this.port;
    this.port = null;
    this.helloId = null;
    this.waiting = false;
    this.deps.clearTimer(this.handshakeTimer);
    this.endSession();
    if (disconnect && port) {
      try {
        port.disconnect();
      } catch {
        // already closed
      }
    }
    this.setState(state, detail);
    if (state === 'unavailable' && this.launchAfter) {
      this.launchAfter = false;
      void this.connect({ launch: true });
    }
  }
}
