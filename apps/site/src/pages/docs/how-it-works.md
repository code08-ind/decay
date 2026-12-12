---
layout: ../../layouts/Doc.astro
title: How Decay decides
description: How Decay knows a tab is old, what happens to it, and what Decay never touches.
---

# How Decay decides

## It only counts time you're at your computer

Decay doesn't use the clock. A tab only gets "older" while you're actually using your computer.

- If you step away (no typing or mouse for 5 minutes), lock the screen, or the computer sleeps, the time stops.
- So a weekend away doesn't make Monday's tabs old.
- The tab you're looking at, and the window in front, always count as "in use".

## What happens to a tab or window over time

1. **In use:** you're using it. Nothing happens.
2. **Stale:** you haven't used it for a while. Decay marks it, but doesn't touch it yet.
3. **Hidden** (app windows only): the window is minimised, out of your way. Click it and it's back to normal.
4. **Archived:** the tab is closed and saved in your archive, ready to open again. Tabs go straight from stale to archived.

How long each step takes depends on your pace (**Settings → Aging**). See [Getting started](/docs).

## It tidies a little at a time

Decay puts things away in small **sweeps**:

- At most once every 15 minutes.
- Only at a quiet moment: when you haven't switched tabs or typed for a little while.
- At most 50 tabs at once.
- Every sweep can be undone. The last 20 are listed in the Library, under **Sweeps**.

Decay **waits while you're on a call or in a meeting** (when your microphone or camera is in use), and for two minutes after. It also waits while you've paused it from its menu.

## What Decay never touches

- **Pinned tabs**, and tabs **playing sound**.
- Pages where you're **typing**, **uploading** a file, or that ask **"Leave site?"**. Decay checks right before closing a tab, if you've allowed it to. A page it can't check gets twice as long.
- Sites and apps you've marked **Always keep** (see [Rules](/docs/rules)).
- **Private / incognito windows:** never recorded at all.
- App windows with **unsaved work**: they're only ever minimised, never closed.
