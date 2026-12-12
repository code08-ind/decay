// Calls a Decay command from inside a page, as a button on it would (for
// tools/windows-ui-check.ps1): the app runs with WebView2's DevTools port open
// (WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222, set by the workflow).
//
//   node tools/windows-ui-invoke.mjs <command> '<json args>' [page title]
//
// Prints the command's result, or "no answer" when it didn't return within 10 s (a frozen
// app). Always exits 0: the PowerShell script checks the windows themselves.
const [command, args = '{}', title = ''] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let target;
for (let i = 0; i < 30 && !target; i++) {
  try {
    const pages = await (await fetch('http://127.0.0.1:9222/json/list')).json();
    target = pages.find((p) => p.type === 'page' && (!title || p.title.includes(title)));
  } catch {}
  if (!target) await sleep(500);
}
if (!target) {
  console.log('no page on the DevTools port');
  process.exit(0);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, fail) => {
  ws.onopen = ok;
  ws.onerror = fail;
});
const answer = new Promise((ok) => {
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id === 1) ok(JSON.stringify(msg.result?.result?.value ?? msg.result ?? msg.error));
  };
});
ws.send(
  JSON.stringify({
    id: 1,
    method: 'Runtime.evaluate',
    params: {
      expression: `window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${args}).then((r) => 'ok ' + JSON.stringify(r), (e) => 'error ' + JSON.stringify(e))`,
      awaitPromise: true,
    },
  }),
);
console.log(await Promise.race([answer, sleep(10_000).then(() => 'no answer')]));
process.exit(0);
