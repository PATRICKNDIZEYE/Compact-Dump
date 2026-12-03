---
id: mail-rules
title: Rules, forwarding, mute and block
summary: Sort incoming mail automatically, forward a copy elsewhere, mute a noisy conversation or block a sender.
keywords: rules, filters, filter, forwarding, forward, redirect, mute, block sender, spam, auto archive, label automatically
category: Mail and calendar
order: 4
updated: 2026-12-03
---
Rules run on the server as mail arrives, so they work even when the app is closed and in every mail app.

## Create a rule

Open **Rules** at the bottom of the mail sidebar (or **Settings › Forwarding and rules**). You can also start one from a conversation: open the details panel (`I`), then the **Thread** tab, then **Create filter…**.

A rule has conditions and actions. Choose whether **all** or **any** of the conditions must match.

**Conditions**: From, To or Cc, Subject, Mailing list (List-Id), Has attachment, In conversation. Each can be *contains*, *is exactly* or *does not contain*.

**Actions**:
- Mark read
- Star
- Forward (a copy is kept)
- Label (the message also stays where it was going)
- Then at most one of: Move to a folder, Archive, Delete (to Trash), or Spam

Archive is how you "skip the inbox" in {{brand}}.

## Forward all your mail

In **Settings › Forwarding and rules**, enter a full address under **Forwarding** to send a copy of every message there. You keep your copy. You can pause and resume forwarding, or turn it off.

The server forwards each message at most once, so don't rely on several forwarding rules matching the same message.

## Mute a conversation

From the details panel's **Thread** tab choose **Mute conversation**. Future replies in that conversation are marked read and archived, so they stop interrupting you but are still there if you search.

## Block a sender

From the same tab choose **Block sender**. Mail from that address goes straight to **Spam**.

## Rules and auto-reply

Your rules keep working while auto-reply (Settings › Auto-reply) is on.
