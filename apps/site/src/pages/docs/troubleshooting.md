---
layout: ../../layouts/Doc.astro
title: Troubleshooting
description: The extension won't connect, a restore is refused, sweeps don't happen.
---

# Troubleshooting

<div class="os-mac">

## macOS says it can't check Decay for malicious software

Decay isn't notarized by Apple yet, so macOS says it "could not verify" the app the first time. Click **Done** (not *Move to Bin*), open **System Settings → Privacy & Security**, scroll down to *"Decay.app" was blocked*, click **Open Anyway** and confirm. You only do this once; updates open normally. (On macOS 14 you can also right-click Decay → **Open** → **Open**.)

## macOS asks for your password ("Decay wants to use your confidential information…")

Decay keeps its database key in your macOS Keychain. Until Decay is signed by Apple, macOS asks again after **each update** whether Decay may use it: enter your Mac login password and click **Always Allow**. It doesn't ask again until the next update.

</div>
<div class="os-win">

## Windows says "Windows protected your PC"

Decay isn't signed by Microsoft yet, so SmartScreen shows a blue box the first time you run the installer. Click **More info**, then **Run anyway**. You only do this once; updates install normally.

## Decay doesn't start with Windows

Open **Settings → General** in Decay and turn on **Launch Decay at login**. If it's on but Decay still doesn't start, check **Windows Settings → Apps → Startup** and make sure Decay is switched on there.

</div>

## The extension says it can't reach the app

Open Decay (it lives <span class="os-mac">in the menu bar</span><span class="os-win">in the tray at the bottom right of the taskbar, maybe under the **^** arrow</span>). From Decay 0.1.7 and extension 0.1.3 on, the extension and the app find each other **within a second or two**, whichever starts first, and again right after an update: there's nothing to click and no need to restart the browser. If you quit Decay from its menu, the extension won't start it again until you open it yourself.

With older versions the extension only looked for the app about once a minute, and after an update it could stay disconnected until the browser was restarted. Update both (the app updates itself; browsers update the extension within a day) and this goes away. Opening the extension's popup also makes it look for the app straight away.

## "Open Chrome · Work to restore this"

The tab came from a browser profile that isn't open or isn't connected. Open that profile (and connect its extension), or pick "Open in … instead".

## Nothing is being archived

- Shadow mode: the first week only shows what Decay would do (Library → Shadow review). Switch to Automatic when you're ready.
- Paused or on hold: check the menu.
- In a call: sweeps wait while a microphone or camera is in use. An app that keeps the microphone open (dictation, noise filters) holds them too.
- Not enough active time yet: tabs age only while you're using your computer.

## App windows aren't hidden

<span class="os-mac">Decay needs Accessibility access (System Settings → Privacy & Security → Accessibility). After an update, macOS may ask again: remove the old Decay entry and add it back.</span><span class="os-win">Check that **Settings → General → Window access** is on. Full-screen windows, windows that can't be minimised, and the window you're using are left alone.</span>

## Still stuck?

Tell us from inside Decay: **Settings → Feedback** in the app (or Help → Send Feedback…), or the speech-bubble button in the extension's popup. No account needed; add your email if you'd like an answer. You can also [write to support](/contact).

Settings → Privacy & data → **Export diagnostics** saves a file without addresses, titles or sites, if you're asked for more detail.
