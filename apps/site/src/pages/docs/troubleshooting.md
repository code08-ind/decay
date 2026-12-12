---
layout: ../../layouts/Doc.astro
title: Troubleshooting
description: Help when something doesn't work as expected.
---

# Troubleshooting

<div class="os-mac">

## "Apple could not verify Decay…"

Decay isn't signed by Apple yet, so your Mac is being careful the first time you open it.

1. Click **Done** (not *Move to Bin*).
2. Open **System Settings → Privacy & Security**.
3. Scroll down to the message about **Decay** and click **Open Anyway**, then confirm.

You only do this once. Updates open normally.

## "Decay wants to use your confidential information…"

Decay keeps your data locked, and its key is stored in your Mac's Keychain. Until Decay is signed by Apple, your Mac asks for permission again **after each update**.

Type your **Mac login password** and click **Always Allow**. It won't ask again until the next update.

</div>
<div class="os-win">

## "Windows protected your PC"

Decay isn't signed by Microsoft yet, so Windows shows a blue warning the first time you run the installer.

1. Click **More info**.
2. Click **Run anyway**.

You only do this once. Updates install normally.

## Antivirus blocks Decay

Decay is new, so some antivirus programs don't know it yet. To be careful, they may stop the download or the installer, or move the file into "quarantine".

**Decay is safe.** Its main parts are open source, so anyone can check exactly what it does.

If your antivirus blocks it:
1. Open your antivirus program and look for its list of **blocked**, **quarantined** or **threat history** items.
2. Find **Decay** and choose **Allow**, **Restore** or **Allow on device**.
3. Download or run the installer again.

**Please don't turn off your antivirus** to install Decay. Allowing just Decay is enough.

This will become smoother soon: we plan to have Decay signed by Microsoft, so antivirus programs and Windows recognise it straight away.

## Decay doesn't start with Windows

Open **Settings → General** in Decay and turn on **Launch Decay at login**.

If it's on but Decay still doesn't start: open **Windows Settings → Apps → Startup** and make sure **Decay** is switched on.

</div>

## The extension says it can't reach the app

1. Make sure the Decay app is open. It lives <span class="os-mac">in the menu bar at the top of your screen (the leaf icon)</span><span class="os-win">in the tray at the bottom right of the taskbar (the leaf icon; it may be hidden under the **^** arrow)</span>.
2. Wait a second or two: the app and the extension find each other by themselves.
3. Still not connected? Click the Decay icon in your browser to open it. That makes it look for the app straight away.

If you quit Decay from its menu, the extension won't start it again. Open Decay yourself.

Using an old version? Decay 0.1.7 and extension 0.1.3 (or newer) connect much faster. The app updates itself, and browsers update the extension within a day.

## "Open Chrome · Work to restore this"

The tab came from a browser profile that isn't open right now (here, the "Work" profile in Chrome).

Open that profile and make sure its Decay extension is connected. Or choose **Open in … instead** to use another profile.

## Nothing is being put away

Check these:
- **Practice week:** for the first 7 days Decay only shows what it *would* do (Library → **Shadow review**). Switch to **Automatic** when you're ready.
- **Paused:** check Decay's menu. It may be paused or on hold.
- **On a call:** Decay waits while your microphone or camera is in use. Some apps (dictation, noise filters) keep the microphone on, which also makes Decay wait.
- **Not enough time yet:** tabs only get older while you're using your computer.

## App windows aren't minimised

<span class="os-mac">Decay needs permission: **System Settings → Privacy & Security → Accessibility**, then turn on **Decay**. After an update, your Mac may need this again: select Decay, click **−** to remove it, then **+** to add it back.</span><span class="os-win">Check that **Settings → General → Tidy app windows** is turned on. Full-screen windows, windows that can't be minimised, and the window you're using are always left alone.</span>

## Still stuck?

Tell us from inside Decay, no account needed:
- In the app: **Settings → Feedback** (or **Help → Send Feedback…**).
- In the browser: the speech-bubble button in the Decay extension.

Add your email if you'd like a reply. You can also [write to support](/contact).

If we ask for more details: **Settings → Privacy & data → Export diagnostics** saves a file you can send us. It contains no web addresses, titles or sites.
