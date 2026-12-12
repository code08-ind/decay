---
layout: ../../layouts/Doc.astro
title: Privacy and your data
description: What Decay saves, where it keeps it, what it sends, and how to delete it.
---

# Privacy and your data

Short version: **everything stays on your computer.** There's no account, no tracking and no ads.

## What Decay saves

- The **address, title and website** of your tabs.
- The **titles** of app windows (and, for folder windows, which folder they show).
- **When** you last used each one.
- Your **rules and settings**.

Decay **never** saves what's written on a page or inside a document. Private / incognito windows are never recorded.

## Where it's kept

In one **locked (encrypted) file on your computer**. The key to unlock it is kept safely by your system (<span class="os-mac">the macOS Keychain</span><span class="os-win">Windows Credential Manager</span>). Decay also keeps a daily backup of the last 7 days.

## What Decay sends over the internet

Only these, and nothing else:

1. **Update checks:** every few hours, Decay asks GitHub if there's a new version.
2. **Crash reports:** only if you turn them on (**Settings → Privacy & data**). Your computer's name, file paths and web addresses are removed first.
3. **Feedback:** only when you send some. That's your message, your email if you add it, and (only if you allow it) basic details like the Decay version and how many tabs are open. Never your tabs, websites or archive.

## What Decay checks but never saves

- Whether your **microphone or camera** is in use, so it can wait during calls.
- Whether a page has **unsaved typing**, if you've allowed it to check pages.

## Keeping, exporting and deleting

In **Settings → Privacy & data** you can:
- choose **how long** to keep your archive (30 days to 10 years; more than 90 days needs [Decay Pro](/docs/pro)),
- **export** it (as a file, bookmarks or a spreadsheet) and **import** it,
- list the websites Decay should **never record**.

**To delete everything:** uninstall Decay and delete its data.
- <span class="os-mac">Mac: delete the folder `~/Library/Application Support/Decay`.</span><span class="os-win">Windows: when uninstalling, tick **Delete the application data**.</span>

Read the full [privacy policy](https://www.aryangarg.com/decay/privacy-policy).
