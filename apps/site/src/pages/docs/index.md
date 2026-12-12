---
layout: ../../layouts/Doc.astro
title: Getting started
description: Install Decay, add the extension, and spend a week in shadow mode.
---

# Getting started

Decay archives the browser tabs and hides the app windows you've stopped using, and brings any of them back with one shortcut. Setting it up takes about five minutes.

**Words you'll see**
- **Archive**: the searchable list of every tab Decay put away. Anything in it can be opened again.
- **Stale**: a tab or window you haven't used for a while (only time at your computer counts).
- **Sweep**: one small tidy-up, when Decay puts a few stale tabs in the archive. Every sweep can be undone.
- **Shadow mode**: your first week, when Decay closes nothing and only shows what it *would* have done.

## 1. Install the app

<div class="os-mac">

[Download Decay](/download?os=mac) for macOS (14 or later, Apple silicon or Intel) and open it. A short guide walks you through the rest.

**Two one-time prompts** (Decay isn't signed by Apple yet):
- The first time you open it, macOS says it can't verify Decay: click **Done**, then **System Settings → Privacy & Security → Open Anyway**.
- After each update, macOS asks for your login password so Decay can open its encrypted data: enter it and click **Always Allow**. [Why?](/docs/troubleshooting)

</div>
<div class="os-win">

[Download Decay](/download?os=windows) for Windows (10 or 11, 64-bit) and run the installer. No administrator password is needed. A short guide walks you through the rest.

**One one-time prompt** (Decay isn't signed by Microsoft yet): if a blue **"Windows protected your PC"** box appears, click **More info → Run anyway**.

</div>

## 2. Choose a pace

How long a tab may go unused before Decay acts, in **active hours** (time only counts while you're using your computer):

| Pace | Stale after | Window hidden after | Archived after |
| --- | --- | --- | --- |
| Gentle | 24 h | 60 h | 96 h |
| Balanced (default) | 12 h | 36 h | 60 h |
| Aggressive | 8 h | 24 h | 40 h |

You can change it any time in Settings → Aging, or set your own hours.

## 3. Add the browser extension

The guide lists the browsers it found and opens the extension's page in each. When the extension is installed, click **Connect to the Decay app** in its popup. See [Browsers and the extension](/docs/browsers).

## 4. Allow window access (optional)

<span class="os-mac">To hide app windows you've stopped using, Decay needs **Accessibility** access (System Settings → Privacy & Security → Accessibility). Without it, Decay works with tabs only.</span><span class="os-win">Nothing to do on Windows: Decay can hide idle app windows without any permission. You can turn it off in Settings → General → Window access.</span>

## 5. A week of shadow mode

For the first seven days Decay closes nothing: it shows you, in the Library's **Shadow review**, what it *would* have archived. When you're happy with its judgement, switch to **Automatic** in <span class="os-mac">Decay's menu in the menu bar</span><span class="os-win">Decay's tray icon menu (bottom right of the taskbar; it may be under the **^** arrow)</span> or in Settings → General.

## The shortcut to remember

<span class="os-mac">**⌥⌘D**</span><span class="os-win">**Ctrl+Alt+D**</span> opens the search panel from anywhere. Type a few letters, press <span class="os-mac">**Return**</span><span class="os-win">**Enter**</span>, and the tab is back. More in [Search and restore](/docs/search-and-restore).
