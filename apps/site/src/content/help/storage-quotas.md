---
id: storage-quotas
title: Storage limits
summary: The default storage per person, how to change it for everyone or for one person, and what happens when a mailbox is full.
keywords: storage, quota, limit, mailbox full, 15 gb, space, default storage, disk
category: Admin
order: 4
updated: 2026-12-03
---
Each person has a storage limit. Mail, contacts, calendars and files all count toward it.

## The default

New people get the workspace default: **15 GB** unless you change it. To change it:

1. Open **Admin › Billing**, then the **Storage** panel.
2. Pick a new **Default per person**: 1, 5, 15, 30, 50 or 100 GB.

The new default applies to people you add from then on. The panel also shows storage **in use** and **allocated** across the workspace.

**People without a limit** (for example accounts created before a default existed) are listed there. Choose **Apply default** to give them the default limit.

## Change one person's limit

1. Open **Admin › People** and choose the person.
2. Open **Storage**, pick a limit (or **No limit**) and save.

You can also pick a limit when you add someone.

## When a mailbox is full

When someone reaches their limit, **new mail is refused** until they free up space or you raise the limit. Senders get a bounce saying the mailbox is full (see [Bounce messages explained](/help/delivery-bounces)).

**Admin › Overview** warns you when someone is close to their limit, with a shortcut to adjust it. The People list shows a storage meter for everyone with a limit.

## Freeing space

Deleting old mail from Trash and removing large attachments helps most. Search with `has:attachment` to find them (see [Labels, views and search](/help/labels-views-search)).
