---
layout: ../../layouts/Doc.astro
title: App windows
description: How Decay hides idle app windows, and which windows Decay Pro closes.
---

# App windows

Besides browser tabs, Decay watches your apps' windows (turn it on or off in Settings → General → Window access).

- A window you haven't used in a while is **hidden**: minimised to <span class="os-mac">the Dock</span><span class="os-win">the taskbar</span>, at a quiet moment, a few at a time. Click it to bring it back: it's fresh again. Undo brings back a whole hide sweep.
- Windows are never closed, with one exception in [Decay Pro](/docs/pro): **<span class="os-mac">Finder</span><span class="os-win">File Explorer</span> folder windows** that have stayed hidden past the archive threshold are closed and kept in the archive. Restoring one reopens the folder.<span class="os-win"> File Explorer windows with several tabs are never closed.</span>
- Full-screen windows, windows that can't be minimised, and the window you're using are left alone.

<span class="os-mac">Window access needs Accessibility permission (System Settings → Privacy & Security → Accessibility).</span><span class="os-win">No permission is needed on Windows.</span>
