//! The relay (Software Design §4.8): browser stdio ⇄ app IPC.
//!
//! 1. The caller's origin (the browser's first argument) must be an allowed extension.
//! 2. The first message must be `hello`; it says which browser and profile this is.
//! 3. Connect to the app. Only when `hello.launch` is set (browser start-up, or the user
//!    asked) is the app started and waited for (up to 3 s): a reconnect must not reopen
//!    an app the user quit. If the app can't be reached the extension gets
//!    `error APP_UNAVAILABLE` and stays in standalone mode.
//! 4. Then every extension message goes to the app as a [`HostFrame`] (forwarded as
//!    received, not rebuilt), and every app message comes back, split into chunks when
//!    over the browser's 1 MB limit.
//!
//! 5. An extension that sent the `hostWait` capability is never told "unavailable" and
//!    dropped: the host answers `host.waiting`, keeps the port open, and connects as soon
//!    as the app starts (it looks every [`Relay::poll_every`]), forwarding the same `hello`.
//!    When the app quits or restarts (an update) the host waits again. So the app and the
//!    browser find each other within a second, whichever starts first, without the
//!    extension's once-a-minute watchdog or a browser restart.
//!
//! The host never interprets messages beyond that: the app owns the protocol. When the
//! app goes away, everything it already sent is delivered before the extension is told.

use std::io::{self, Read, Write};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use decay_bridge::chunk::split;
use decay_bridge::frame::{
    MAX_FROM_BROWSER, MAX_IPC_FRAME, MAX_TO_BROWSER, read_frame, write_envelope,
};
use decay_bridge::ipc::{ConnInfo, Endpoint, IpcReader, IpcWriter, connect, host_frame_json};
use decay_bridge::protocol::{
    CAP_HOST_WAIT, Envelope, ErrorCode, ErrorPayload, Hello, MAX_PROFILE_ID_LEN, kinds,
};
use decay_bridge::text::{decode_envelope, sanitize_surrogates};
use serde_json::value::RawValue;

use crate::config::origin_allowed;

/// How long to wait, after a write to the app failed, for its last messages to arrive.
const DRAIN_TIMEOUT: Duration = Duration::from_secs(3);

/// How the relay ended.
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// The caller isn't an allowed extension: nothing was read or written.
    RejectedOrigin,
    /// The first message wasn't a valid `hello`.
    BadHello,
    /// The app couldn't be reached; the extension was told.
    AppUnavailable,
    /// The browser closed the connection.
    BrowserClosed,
    /// The app closed the connection; the extension was told.
    AppClosed,
}

/// The end of a run. Hold [`Finished::output`]'s lock while exiting the process, so no
/// relay thread is cut off in the middle of a frame.
#[derive(Debug)]
pub struct Finished<W> {
    pub outcome: Outcome,
    pub output: Arc<Mutex<W>>,
}

/// What the relay needs.
pub struct Relay {
    /// The caller, from the browser's first argument.
    pub origin: String,
    pub allowed: Vec<String>,
    pub endpoint: io::Result<Endpoint>,
    /// Starts the app; called at most once, and only when `hello.launch` is set.
    pub launch_app: Box<dyn FnOnce() + Send>,
    /// How long to keep trying after starting the app.
    pub connect_timeout: Duration,
    /// Reported to the app as `conn.pid`.
    pub pid: u32,
    /// While waiting for the app (`hostWait`), how often to look for it.
    pub poll_every: Duration,
}

/// How often a waiting host looks for the app: quick enough that the app and the browser
/// meet "at once", cheap enough to run all day (one failed `connect` a second).
pub const POLL_EVERY: Duration = Duration::from_secs(1);

impl std::fmt::Debug for Relay {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Relay")
            .field("origin", &self.origin)
            .field("endpoint", &self.endpoint)
            .finish_non_exhaustive()
    }
}

type SharedOut<W> = Arc<Mutex<W>>;

enum SendError {
    /// The browser side is gone.
    Io,
    /// This message can't be delivered (too big even in chunks); others still can.
    Undeliverable,
}

/// Writes a message (chunked if needed) while holding the output lock, so frames from the
/// two relay threads never interleave and a chunk group is written as a whole.
fn send<W: Write>(out: &SharedOut<W>, env: &Envelope) -> Result<(), SendError> {
    let frames = split(env, MAX_TO_BROWSER).map_err(|_| SendError::Undeliverable)?;
    let mut w = out.lock().map_err(|_| SendError::Io)?;
    for frame in &frames {
        write_envelope(&mut *w, frame).map_err(|_| SendError::Io)?;
    }
    Ok(())
}

fn connect_retrying(
    endpoint: &io::Result<Endpoint>,
    timeout: Duration,
) -> Option<(IpcReader, IpcWriter)> {
    let deadline = Instant::now() + timeout;
    loop {
        // On Windows the endpoint is read again: the app publishes its pipe once started.
        let ep = match endpoint {
            Ok(ep) => Some(ep.clone()),
            Err(_) => Endpoint::default_for_user().ok(),
        };
        if let Some(conn) = ep.and_then(|ep| connect(&ep).ok()) {
            return Some(conn);
        }
        if Instant::now() >= deadline {
            return None;
        }
        thread::sleep(Duration::from_millis(100));
    }
}

/// A valid `hello`, or `None`.
fn parse_hello(first: Option<&[u8]>) -> Option<(Envelope, Hello)> {
    let env = decode_envelope(first?).ok()?;
    if env.kind != kinds::HELLO || env.chunk.is_some() {
        return None;
    }
    let hello: Hello = env.payload_as().ok()?;
    let id_ok = !hello.profile_id.is_empty() && hello.profile_id.len() <= MAX_PROFILE_ID_LEN;
    id_ok.then_some((env, hello))
}

/// An extension message as JSON text to forward: valid UTF-8 (invalid bytes and lone
/// surrogates become U+FFFD) and a JSON object. Not parsed into a tree.
fn checked_message(bytes: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(bytes);
    let text = sanitize_surrogates(&text).into_owned();
    let raw: &RawValue = serde_json::from_str(&text).ok()?;
    raw.get().starts_with('{').then_some(text)
}

enum Ended {
    Browser,
    /// The app closed session `gen`; `refused`: it said `APP_UNAVAILABLE` first (it
    /// replaced this connection with a newer one), so the host must not reconnect.
    App {
        generation: u64,
        refused: bool,
    },
    /// Writing to the app (session `gen`) failed: wait briefly for the reader to deliver
    /// what's left.
    AppWriteFailed(u64),
}

/// The open app session the browser's messages go to (`None` while waiting).
type AppSlot = Arc<Mutex<Option<(u64, IpcWriter)>>>;

fn is_refusal(env: &Envelope) -> bool {
    env.kind == kinds::ERROR
        && env.payload_as::<ErrorPayload>().is_ok_and(|e| e.code == ErrorCode::AppUnavailable)
}

/// App → browser for one session. A frame that isn't a valid message is dropped; a broken
/// stream or the app closing ends the session. `tell_on_close`: the extension doesn't wait
/// for the app, so it hears "Decay closed" from here (after everything the app sent).
fn spawn_app_reader<W: Write + Send + 'static>(
    mut app_rx: IpcReader,
    generation: u64,
    out: SharedOut<W>,
    done: mpsc::Sender<Ended>,
    tell_on_close: bool,
) {
    thread::spawn(move || {
        let mut refused = false;
        while let Ok(Some(bytes)) = app_rx.read_raw() {
            let Ok(env) = decode_envelope(&bytes) else { continue };
            refused |= is_refusal(&env);
            match send(&out, &env) {
                Ok(()) | Err(SendError::Undeliverable) => {}
                Err(SendError::Io) => {
                    let _ = done.send(Ended::Browser);
                    return;
                }
            }
        }
        if tell_on_close && !refused {
            let _ = send(&out, &Envelope::error(None, ErrorCode::AppUnavailable, "Decay closed"));
        }
        let _ = done.send(Ended::App { generation, refused });
    });
}

/// Browser → app, for the whole run: each message goes to the open session; while there is
/// none (waiting) it's dropped (the extension sends nothing but heartbeats then). Ends at
/// end of input, or on a stream that can't be trusted.
fn spawn_browser_reader<R: Read + Send + 'static, W: Write + Send + 'static>(
    mut stdin: R,
    conn: ConnInfo,
    slot: AppSlot,
    out: SharedOut<W>,
    done: mpsc::Sender<Ended>,
) {
    thread::spawn(move || {
        while let Ok(Some(bytes)) = read_frame(&mut stdin, MAX_FROM_BROWSER) {
            let frame = checked_message(&bytes)
                .and_then(|msg| host_frame_json(&conn, &msg).ok())
                .filter(|f| f.len() <= MAX_IPC_FRAME);
            let Some(frame) = frame else {
                let err =
                    Envelope::error(None, ErrorCode::BadMessage, "invalid or oversized message");
                if send(&out, &err).is_err() {
                    break;
                }
                continue;
            };
            let Ok(mut current) = slot.lock() else { break };
            if let Some((generation, tx)) = current.as_mut()
                && tx.write_raw(&frame).is_err()
            {
                let _ = done.send(Ended::AppWriteFailed(*generation));
                *current = None;
            }
        }
        let _ = done.send(Ended::Browser);
    });
}

/// Waits until app session `generation` ends: `Ok(refused)`, or `Err` when the browser
/// left (the run is over).
fn session_end<W: Write>(
    done_rx: &mpsc::Receiver<Ended>,
    generation: u64,
    waits: bool,
    out: &SharedOut<W>,
) -> Result<bool, Outcome> {
    loop {
        match done_rx.recv() {
            Ok(Ended::App { generation: g, refused }) if g == generation => return Ok(refused),
            Ok(Ended::AppWriteFailed(g)) if g == generation => {
                // The app went away while the browser was talking: let the reader deliver
                // what the app sent before it closed.
                return match done_rx.recv_timeout(DRAIN_TIMEOUT) {
                    Ok(Ended::Browser) => Err(Outcome::BrowserClosed),
                    Ok(Ended::App { refused, .. }) => Ok(refused),
                    _ => {
                        if !waits {
                            let bye =
                                Envelope::error(None, ErrorCode::AppUnavailable, "Decay closed");
                            let _ = send(out, &bye);
                        }
                        Ok(false)
                    }
                };
            }
            Ok(Ended::Browser) | Err(_) => return Err(Outcome::BrowserClosed),
            Ok(_) => {} // about an earlier session
        }
    }
}

impl Relay {
    /// Runs until the browser closes the connection, or (for an extension that doesn't
    /// wait) until the app does. Relay threads may still be blocked on the other side when
    /// this returns: the caller exits the process (as `decay-host` does), holding
    /// [`Finished::output`]'s lock.
    pub fn run<R, W>(self, mut stdin: R, stdout: W) -> Finished<W>
    where
        R: Read + Send + 'static,
        W: Write + Send + 'static,
    {
        let out = Arc::new(Mutex::new(stdout));
        let finish = |outcome| Finished { outcome, output: Arc::clone(&out) };
        if !origin_allowed(&self.origin, &self.allowed) {
            return finish(Outcome::RejectedOrigin);
        }

        let first = read_frame(&mut stdin, MAX_FROM_BROWSER).ok().flatten();
        let Some((hello_env, hello)) = parse_hello(first.as_deref()) else {
            let _ = send(&out, &Envelope::error(None, ErrorCode::BadMessage, "expected hello"));
            return finish(Outcome::BadHello);
        };
        let waits = hello.capabilities.iter().any(|c| c == CAP_HOST_WAIT);

        let conn = ConnInfo {
            browser: hello.browser,
            profile_id: hello.profile_id,
            pid: self.pid,
            origin: self.origin.clone(),
        };
        let unavailable =
            |why: &str| Envelope::error(Some(&hello_env), ErrorCode::AppUnavailable, why);
        // The same `hello` opens every session with the app (a restarted app gets it too).
        let Some(hello_frame) = first
            .as_deref()
            .and_then(checked_message)
            .and_then(|msg| host_frame_json(&conn, &msg).ok())
        else {
            let _ = send(&out, &unavailable("Decay closed"));
            return finish(Outcome::AppUnavailable);
        };

        let mut app = connect_retrying(&self.endpoint, Duration::ZERO);
        if app.is_none() && hello.launch {
            (self.launch_app)();
            app = connect_retrying(&self.endpoint, self.connect_timeout);
        }
        if app.is_none() && !waits {
            let _ = send(&out, &unavailable("Decay isn't running"));
            return finish(Outcome::AppUnavailable);
        }

        let slot: AppSlot = Arc::new(Mutex::new(None));
        let (done_tx, done_rx) = mpsc::channel();
        spawn_browser_reader(stdin, conn, Arc::clone(&slot), Arc::clone(&out), done_tx.clone());

        let mut generation = 0u64;
        let mut told_waiting = false;
        loop {
            let Some((app_rx, mut app_tx)) = app.take() else {
                // Waiting (only with `hostWait`): say so once, then look again shortly.
                if !told_waiting {
                    told_waiting = true;
                    let why = serde_json::json!({ "reason": "Decay isn't running" });
                    if let Ok(env) = hello_env.reply(kinds::HOST_WAITING, &why)
                        && send(&out, &env).is_err()
                    {
                        return finish(Outcome::BrowserClosed);
                    }
                }
                match done_rx.recv_timeout(self.poll_every) {
                    Ok(Ended::Browser) | Err(mpsc::RecvTimeoutError::Disconnected) => {
                        return finish(Outcome::BrowserClosed);
                    }
                    _ => {}
                }
                app = connect_retrying(&self.endpoint, Duration::ZERO);
                continue;
            };
            if app_tx.write_raw(&hello_frame).is_err() {
                if !waits {
                    let _ = send(&out, &unavailable("Decay closed"));
                    return finish(Outcome::AppUnavailable);
                }
                continue; // Gone again: keep waiting.
            }
            generation += 1;
            told_waiting = false;
            if let Ok(mut current) = slot.lock() {
                *current = Some((generation, app_tx));
            }
            spawn_app_reader(app_rx, generation, Arc::clone(&out), done_tx.clone(), !waits);

            let refused = match session_end(&done_rx, generation, waits, &out) {
                Ok(refused) => refused,
                Err(outcome) => return finish(outcome),
            };
            if let Ok(mut current) = slot.lock() {
                *current = None;
            }
            // Replaced by a newer connection, or an extension that doesn't wait: done.
            if refused || !waits {
                return finish(Outcome::AppClosed);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::origin_of;
    use decay_bridge::frame::{read_envelope, write_frame};
    use decay_bridge::ipc::IpcServer;
    use decay_bridge::protocol::{BrowserKind, ErrorPayload};
    use serde_json::json;
    use std::io::Cursor;
    use std::sync::atomic::{AtomicBool, Ordering};

    const ID: &str = "abcdefghijklmnopabcdefghijklmnop";

    /// A `Write` the test can read afterwards.
    #[derive(Clone, Default)]
    struct Sink(Arc<Mutex<Vec<u8>>>);
    impl Write for Sink {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(buf);
            Ok(buf.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    impl Sink {
        fn envelopes(&self) -> Vec<Envelope> {
            let bytes = self.0.lock().unwrap().clone();
            let mut r = Cursor::new(bytes);
            std::iter::from_fn(|| read_envelope(&mut r, usize::MAX).unwrap()).collect()
        }
    }

    fn endpoint(dir: &std::path::Path) -> Endpoint {
        if cfg!(windows) {
            Endpoint::Pipe(format!("decay-test-{}", uuid_like()))
        } else {
            Endpoint::Socket(dir.join("run").join("decay.sock"))
        }
    }

    fn uuid_like() -> String {
        format!(
            "{:x}",
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
        )
    }

    fn relay(endpoint: Endpoint, launch: Box<dyn FnOnce() + Send>) -> Relay {
        Relay {
            origin: origin_of(ID),
            allowed: vec![origin_of(ID)],
            endpoint: Ok(endpoint),
            launch_app: launch,
            connect_timeout: Duration::from_millis(500),
            pid: 7,
            poll_every: Duration::from_millis(20),
        }
    }

    fn hello_with(launch: bool, profile_id: &str) -> Envelope {
        Envelope::new(
            kinds::HELLO,
            &json!({"extVersion": "1.0.0", "browser": "edge", "profileId": profile_id,
                    "capabilities": [], "launch": launch}),
        )
        .unwrap()
    }

    fn hello() -> Envelope {
        hello_with(false, "prof")
    }

    fn stdin(messages: &[Vec<u8>]) -> Cursor<Vec<u8>> {
        let mut buf = Vec::new();
        for m in messages {
            write_frame(&mut buf, m).unwrap();
        }
        Cursor::new(buf)
    }

    fn json_bytes(env: &Envelope) -> Vec<u8> {
        serde_json::to_vec(env).unwrap()
    }

    #[test]
    fn rejects_unknown_callers_without_a_word() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = relay(endpoint(dir.path()), Box::new(|| {}));
        r.origin = origin_of(&ID.replace('a', "c"));
        let out = Sink::default();
        assert_eq!(
            r.run(stdin(&[json_bytes(&hello())]), out.clone()).outcome,
            Outcome::RejectedOrigin
        );
        assert_eq!(out.envelopes().len(), 0);
    }

    #[test]
    fn needs_a_hello_first() {
        let dir = tempfile::tempdir().unwrap();
        let out = Sink::default();
        let first = Envelope::new(kinds::HEARTBEAT, &json!({"at": 1})).unwrap();
        let outcome = relay(endpoint(dir.path()), Box::new(|| {}))
            .run(stdin(&[json_bytes(&first)]), out.clone())
            .outcome;
        assert_eq!(outcome, Outcome::BadHello);
        let reply = out.envelopes().pop().unwrap();
        assert_eq!(reply.payload_as::<ErrorPayload>().unwrap().code, ErrorCode::BadMessage);
    }

    #[test]
    fn tells_the_extension_when_the_app_is_unavailable() {
        let dir = tempfile::tempdir().unwrap();
        let launched = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&launched);
        let out = Sink::default();
        let h = hello_with(true, "prof");
        let outcome =
            relay(endpoint(dir.path()), Box::new(move || flag.store(true, Ordering::SeqCst)))
                .run(stdin(&[json_bytes(&h)]), out.clone())
                .outcome;
        assert_eq!(outcome, Outcome::AppUnavailable);
        assert!(launched.load(Ordering::SeqCst), "tried to start the app");
        let reply = out.envelopes().pop().unwrap();
        assert_eq!(reply.reply_to.as_deref(), Some(h.id.as_str()));
        assert_eq!(reply.payload_as::<ErrorPayload>().unwrap().code, ErrorCode::AppUnavailable);
    }

    #[test]
    fn a_reconnect_never_starts_the_app() {
        let dir = tempfile::tempdir().unwrap();
        let out = Sink::default();
        let start = Instant::now();
        let outcome = relay(endpoint(dir.path()), Box::new(|| panic!("started the app")))
            .run(stdin(&[json_bytes(&hello())]), out.clone())
            .outcome;
        assert_eq!(outcome, Outcome::AppUnavailable);
        assert!(start.elapsed() < Duration::from_millis(400), "no waiting either");
    }

    #[test]
    fn refuses_an_oversized_profile_id() {
        let dir = tempfile::tempdir().unwrap();
        let out = Sink::default();
        let h = hello_with(false, &"p".repeat(decay_bridge::protocol::MAX_PROFILE_ID_LEN + 1));
        let outcome = relay(endpoint(dir.path()), Box::new(|| {}))
            .run(stdin(&[json_bytes(&h)]), out.clone())
            .outcome;
        assert_eq!(outcome, Outcome::BadHello);
    }

    #[test]
    fn skips_bad_app_frames_and_delivers_everything_before_the_app_quits() {
        let dir = tempfile::tempdir().unwrap();
        let ep = endpoint(dir.path());
        let server = IpcServer::bind(ep.clone()).unwrap();
        let app = thread::spawn(move || {
            let (mut rx, mut tx) = server.accept().unwrap();
            let first = rx.read_host_frame().unwrap().unwrap();
            tx.write_raw(b"[1]").unwrap(); // not a message: skipped
            tx.write_raw(b"").unwrap();
            let big =
                first.msg.reply(kinds::WELCOME, &json!({"big": "w".repeat(3_000_000)})).unwrap();
            tx.write_json(&big).unwrap();
            big
            // The app quits here.
        });
        // The browser keeps talking while the app goes away.
        let (feed, pipe_in) = blocking_stdin(&json_bytes(&hello()));
        let beat = Envelope::new(kinds::HEARTBEAT, &json!({"at": 1})).unwrap();
        let mut framed = Vec::new();
        write_frame(&mut framed, &json_bytes(&beat)).unwrap();
        feed.send(framed).unwrap();
        let out = Sink::default();
        let finished = relay(ep, Box::new(|| {})).run(pipe_in, out.clone());
        let welcome = app.join().unwrap();
        assert_eq!(finished.outcome, Outcome::AppClosed);
        let _held = finished.output.lock().unwrap();
        let got = out.envelopes();
        let mut reassembler = decay_bridge::chunk::Reassembler::new();
        let joined: Vec<Envelope> =
            got.iter().filter_map(|e| reassembler.push(e.clone(), 0).unwrap()).collect();
        assert_eq!(joined.first(), Some(&welcome), "the whole reply arrived");
        let last = got.last().unwrap();
        assert_eq!(last.payload_as::<ErrorPayload>().unwrap().code, ErrorCode::AppUnavailable);
    }

    #[test]
    fn relays_both_ways_and_chunks_big_replies() {
        let dir = tempfile::tempdir().unwrap();
        let ep = endpoint(dir.path());
        let server = IpcServer::bind(ep.clone()).unwrap();
        let app = thread::spawn(move || {
            let (mut rx, mut tx) = server.accept().unwrap();
            let first = rx.read_host_frame().unwrap().unwrap();
            assert_eq!(first.conn.browser, BrowserKind::Edge);
            assert_eq!((first.conn.profile_id.as_str(), first.conn.pid), ("prof", 7));
            assert_eq!(first.conn.origin, origin_of(ID));
            let welcome =
                first.msg.reply(kinds::WELCOME, &json!({"big": "w".repeat(2_500_000)})).unwrap();
            tx.write_json(&welcome).unwrap();
            // The heartbeat follows (the invalid message in between is never forwarded).
            let next = rx.read_host_frame().unwrap().unwrap();
            (vec![first.msg.kind, next.msg.kind], welcome)
        });
        let out = Sink::default();
        let beat = Envelope::new(kinds::HEARTBEAT, &json!({"at": 1})).unwrap();
        let input = stdin(&[json_bytes(&hello()), b"not json".to_vec(), json_bytes(&beat)]);
        let outcome =
            relay(ep, Box::new(|| panic!("the app was running"))).run(input, out.clone()).outcome;
        assert_eq!(outcome, Outcome::BrowserClosed);
        let (got, welcome) = app.join().unwrap();
        assert_eq!(got, ["hello", "heartbeat"], "the invalid message wasn't forwarded");

        // Everything the extension received fits the browser's limit, and the chunks join
        // back into the welcome. (The relay thread may still be writing when `run`
        // returns: wait for the reply.)
        let deadline = Instant::now() + Duration::from_secs(10);
        while out.envelopes().iter().filter(|e| e.chunk.is_some()).count() < 3
            && Instant::now() < deadline
        {
            thread::sleep(Duration::from_millis(20));
        }
        let mut reassembler = decay_bridge::chunk::Reassembler::new();
        let mut joined = None;
        let mut bad_message = false;
        for env in out.envelopes() {
            assert!(serde_json::to_vec(&env).unwrap().len() <= MAX_TO_BROWSER);
            if env.kind == kinds::ERROR {
                bad_message = true;
            } else if let Some(full) = reassembler.push(env, 0).unwrap() {
                joined = Some(full);
            }
        }
        assert!(bad_message, "the extension heard about its invalid message");
        assert!(joined == Some(welcome), "the welcome arrived whole");
    }

    #[test]
    fn tells_the_extension_when_the_app_quits() {
        let dir = tempfile::tempdir().unwrap();
        let ep = endpoint(dir.path());
        let server = IpcServer::bind(ep.clone()).unwrap();
        let app = thread::spawn(move || {
            let (mut rx, _tx) = server.accept().unwrap();
            rx.read_host_frame().unwrap().unwrap();
            // The app quits: both halves dropped.
        });
        // stdin that never ends (the browser keeps the port open).
        let (_keep, pipe_in) = blocking_stdin(&json_bytes(&hello()));
        let out = Sink::default();
        let outcome = relay(ep, Box::new(|| {})).run(pipe_in, out.clone()).outcome;
        app.join().unwrap();
        assert_eq!(outcome, Outcome::AppClosed);
        let last = out.envelopes().pop().unwrap();
        assert_eq!(last.payload_as::<ErrorPayload>().unwrap().code, ErrorCode::AppUnavailable);
    }

    fn waiting_hello(launch: bool) -> Envelope {
        Envelope::new(
            kinds::HELLO,
            &json!({"extVersion": "0.1.3", "browser": "chrome", "profileId": "prof",
                    "capabilities": [CAP_HOST_WAIT], "launch": launch}),
        )
        .unwrap()
    }

    /// Waits until `out` holds an envelope `pred` accepts.
    fn wait_for(out: &Sink, pred: impl Fn(&Envelope) -> bool) -> Envelope {
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if let Some(env) = out.envelopes().into_iter().find(|e| pred(e)) {
                return env;
            }
            assert!(Instant::now() < deadline, "timed out; got {:?}", out.envelopes());
            thread::sleep(Duration::from_millis(10));
        }
    }

    #[test]
    fn a_waiting_extension_meets_an_app_that_starts_later() {
        let dir = tempfile::tempdir().unwrap();
        let ep = endpoint(dir.path());
        let h = waiting_hello(false);
        let (feed, pipe_in) = blocking_stdin(&json_bytes(&h));
        let out = Sink::default();
        let r = relay(ep.clone(), Box::new(|| panic!("a reconnect never starts the app")));
        let host = thread::spawn({
            let out = out.clone();
            move || r.run(pipe_in, out).outcome
        });
        // No app yet: told to wait, not "unavailable", and the host keeps running.
        let waiting = wait_for(&out, |e| e.kind == kinds::HOST_WAITING);
        assert_eq!(waiting.reply_to.as_deref(), Some(h.id.as_str()));
        assert!(!out.envelopes().iter().any(|e| e.kind == kinds::ERROR));

        // The app starts: it gets the hello, and its welcome reaches the extension.
        let server = IpcServer::bind(ep.clone()).unwrap();
        let (mut rx, mut tx) = server.accept().unwrap();
        let first = rx.read_host_frame().unwrap().unwrap();
        assert_eq!(first.msg.id, h.id, "the same hello");
        tx.write_json(&first.msg.reply(kinds::WELCOME, &json!({})).unwrap()).unwrap();
        wait_for(&out, |e| e.kind == kinds::WELCOME);

        // The app quits (an update): the host waits again instead of ending…
        drop((rx, tx));
        drop(server);
        let deadline = Instant::now() + Duration::from_secs(10);
        while out.envelopes().iter().filter(|e| e.kind == kinds::HOST_WAITING).count() < 2 {
            assert!(Instant::now() < deadline, "waited again");
            thread::sleep(Duration::from_millis(10));
        }
        // …and the new app gets the same hello.
        let server = IpcServer::bind(ep).unwrap();
        let (mut rx, _tx) = server.accept().unwrap();
        assert_eq!(rx.read_host_frame().unwrap().unwrap().msg.id, h.id);

        drop(feed); // the browser closes the port
        assert_eq!(host.join().unwrap(), Outcome::BrowserClosed);
    }

    #[test]
    fn a_waiting_host_ends_when_the_browser_leaves() {
        let dir = tempfile::tempdir().unwrap();
        let (feed, pipe_in) = blocking_stdin(&json_bytes(&waiting_hello(false)));
        let out = Sink::default();
        let r = relay(endpoint(dir.path()), Box::new(|| {}));
        let host = thread::spawn({
            let out = out.clone();
            move || r.run(pipe_in, out).outcome
        });
        wait_for(&out, |e| e.kind == kinds::HOST_WAITING);
        drop(feed);
        assert_eq!(host.join().unwrap(), Outcome::BrowserClosed);
    }

    #[test]
    fn a_replaced_connection_is_not_reopened() {
        let dir = tempfile::tempdir().unwrap();
        let ep = endpoint(dir.path());
        let server = IpcServer::bind(ep.clone()).unwrap();
        let app = thread::spawn(move || {
            let (mut rx, mut tx) = server.accept().unwrap();
            rx.read_host_frame().unwrap().unwrap();
            let bye =
                Envelope::error(None, ErrorCode::AppUnavailable, "replaced by a newer connection");
            tx.write_json(&bye).unwrap();
            // The app drops this connection but keeps running (and listening).
            server
        });
        let (_feed, pipe_in) = blocking_stdin(&json_bytes(&waiting_hello(false)));
        let out = Sink::default();
        let outcome = relay(ep, Box::new(|| {})).run(pipe_in, out.clone()).outcome;
        let _server = app.join().unwrap();
        assert_eq!(outcome, Outcome::AppClosed);
        assert!(!out.envelopes().iter().any(|e| e.kind == kinds::HOST_WAITING));
    }

    /// A reader that yields `first` as a frame and then blocks until the sender is dropped.
    fn blocking_stdin(first: &[u8]) -> (mpsc::Sender<Vec<u8>>, impl Read + Send + 'static) {
        struct ChanReader {
            rx: mpsc::Receiver<Vec<u8>>,
            buf: Cursor<Vec<u8>>,
        }
        impl Read for ChanReader {
            fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
                loop {
                    let n = self.buf.read(out)?;
                    if n > 0 {
                        return Ok(n);
                    }
                    match self.rx.recv() {
                        Ok(bytes) => self.buf = Cursor::new(bytes),
                        Err(_) => return Ok(0),
                    }
                }
            }
        }
        let (tx, rx) = mpsc::channel();
        let mut framed = Vec::new();
        write_frame(&mut framed, first).unwrap();
        tx.send(framed).unwrap();
        (tx, ChanReader { rx, buf: Cursor::new(Vec::new()) })
    }
}
