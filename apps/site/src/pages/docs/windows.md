---
layout: ../../layouts/Doc.astro
title: App windows
description: How Decay tidies app windows you've left alone, and which ones Decay Pro closes.
---

# App windows

Decay can tidy your app windows too, not just browser tabs. Turn this on or off in **Settings → General → Tidy app windows**.

## What Decay does with windows

- A window you haven't used for a while is **minimised** to <span class="os-mac">the Dock</span><span class="os-win">the taskbar</span>. Decay does this at a quiet moment, a few windows at a time.
- **Click it to bring it back.** It counts as fresh again.
- **Undo** brings back every window from that tidy-up at once.

## Windows are never closed, with one exception

Decay only minimises windows. It never closes them, because they might hold unsaved work.

The one exception is in [Decay Pro](/docs/pro): **<span class="os-mac">Finder</span><span class="os-win">File Explorer</span> folder windows** that have stayed minimised for a long time are closed and saved in your archive. Opening one from the archive opens that folder again.<span class="os-win"> File Explorer windows with several tabs are never closed.</span>

## Windows Decay leaves alone

- Full-screen windows.
- Windows that can't be minimised.
- The window you're using.

## Permission

<span class="os-mac">Your Mac asks you to allow this once: **System Settings → Privacy & Security → Accessibility**, then turn on **Decay**. Without it, Decay only tidies browser tabs.</span><span class="os-win">Nothing to allow on Windows. It works straight away.</span>
