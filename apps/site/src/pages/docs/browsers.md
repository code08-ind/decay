---
layout: ../../layouts/Doc.astro
title: Browsers and the extension
description: Which browsers Decay works with, and how the extension connects to the app.
---

# Browsers and the extension

Decay works with **Google Chrome, Microsoft Edge, Brave, Chromium** and **Firefox** (128 or later) through a small extension. Chrome, Brave and Chromium install it from the [Chrome Web Store](https://chromewebstore.google.com/detail/jidljehgkacgjoefbancbihmdkkpcaaa); Edge installs it from [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/eeaegefjfdjnianmndialmkjdeffgoac) (the Chrome Web Store version works in Edge too). Firefox installs it from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/decay-tabs/). Safari isn't supported.

## Connecting

Click **Connect to the Decay app** in the extension's popup, once per browser profile. The extension then hands its tabs to the app, which does the archiving for every browser at once. If the app isn't running, the extension keeps working on its own, and the two connect by themselves within a second or two once Decay opens (also right after an update). Tab counts in the app and the popup follow your tabs live.

## Updates

The app checks for a new version every few hours. When there is one, a notice appears and the main window shows **Update now**: one click downloads it, restarts Decay and keeps your tabs, archive and settings. Browsers update the extension by themselves; Decay applies the new version at once instead of waiting for a browser restart, and the popup says "Updated to …" once. Downloading Decay again from this site always gets the latest version, and installing it over the old one keeps everything.

Each profile is tracked separately, so tabs come back in the profile they came from. Name your profiles in Settings → Browsers to tell them apart.

## Permissions the extension asks for

- **Tabs, windows, storage, alarms, idle, notifications:** to see and age your tabs, keep its data, and show the Undo notification.
- **Access to websites (optional):** to check a page for unsaved typing before archiving it. Without it, pages simply get twice as long.
- **Connect to the Decay app (optional, "communicate with cooperating native applications"):** only asked for when you click Connect.
