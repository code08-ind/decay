---
layout: ../../layouts/Doc.astro
title: Getting started
description: Install Decay, add it to your browser, and let it watch for a week before it tidies anything.
---

# Getting started

Decay tidies up the browser tabs and app windows you've stopped using, and brings any of them back when you need them. Setting it up takes about five minutes.

**A few words you'll see**
- **Archive:** a list of every tab Decay has put away. You can search it and open anything again.
- **Stale:** a tab or window you haven't used for a while. Only time at your computer counts.
- **Sweep:** one small tidy-up, when Decay puts away a few stale tabs. You can always undo it.
- **Shadow mode:** your first week. Decay closes nothing and only shows you what it *would* have done.

## Step 1: Install the app

<div class="os-mac">

1. [Download Decay for Mac](/download?os=mac). You need macOS 14 or newer.
2. Open the downloaded file and drag **Decay** into **Applications**.
3. Open Decay. A short guide walks you through the rest.

**The first time, your Mac shows two messages.** This is normal, because Decay isn't signed by Apple yet:
- **"Apple could not verify Decay…"**: click **Done**. Then open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to Decay. You only do this once.
- **"Decay wants to use your confidential information…"**: type your Mac password and click **Always Allow**. This comes back after each update. [Why?](/docs/troubleshooting)

</div>
<div class="os-win">

1. [Download Decay for Windows](/download?os=windows). You need Windows 10 or 11.
2. Open the downloaded file to install it. You don't need an administrator password.
3. Decay opens by itself. A short guide walks you through the rest.

**The first time, Windows may warn you.** This is normal, because Decay isn't signed by Microsoft yet:
- A blue box says **"Windows protected your PC"**: click **More info**, then **Run anyway**. You only do this once.
- If your antivirus stops the download or the installer, see [Antivirus blocks Decay](/docs/troubleshooting).

</div>

## Step 2: Choose a pace

The guide asks how quickly Decay should tidy: how long a tab can sit unused before Decay acts. Time only counts while you're using your computer.

| Pace | Marked stale after | Window hidden (minimised) after | Tab archived (put away) after |
| --- | --- | --- | --- |
| Gentle | 24 hours | 60 hours | 96 hours |
| Balanced (recommended) | 12 hours | 36 hours | 60 hours |
| Aggressive (fastest) | 8 hours | 24 hours | 40 hours |

You can change this any time in **Settings → Aging**, or type your own hours.

## Step 3: Add Decay to your browser

Decay needs a small add-on (an "extension") in each browser you use.

1. The guide shows the browsers it found and opens the right add-on page for each.
2. Click **Add** (or **Add to Chrome**, **Get**, **Add to Firefox**).
3. Click the Decay icon in your browser's toolbar, then **Connect to the Decay app**.

More help: [Browsers and the extension](/docs/browsers).

## Step 4: Let Decay tidy app windows too (optional)

<span class="os-mac">To minimise app windows you've left alone, Decay needs your permission. The guide opens **System Settings → Privacy & Security → Accessibility**: turn on **Decay** there. If you skip this, Decay only tidies browser tabs.</span><span class="os-win">There's nothing to do on Windows. Decay can minimise app windows you've left alone without any extra permission. You can turn this off in **Settings → General → Tidy app windows**.</span>

## Step 5: A practice week

For the first seven days, Decay closes nothing. It only shows you what it *would* have put away, in the Library under **Shadow review**.

When you're happy with its choices, switch to **Automatic**: in <span class="os-mac">Decay's menu (the leaf icon in the menu bar at the top of your screen)</span><span class="os-win">Decay's menu (the leaf icon at the bottom right of the taskbar; it may be hidden under the **^** arrow)</span>, or in **Settings → General**.

## The one shortcut to remember

Press <span class="os-mac">**⌥⌘D** (Option + Command + D)</span><span class="os-win">**Ctrl+Alt+D**</span> from anywhere to search everything Decay has put away. Type a few letters, press <span class="os-mac">**Return**</span><span class="os-win">**Enter**</span>, and the tab opens again. More in [Search and restore](/docs/search-and-restore).
