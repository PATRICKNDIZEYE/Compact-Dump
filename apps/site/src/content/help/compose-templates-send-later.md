---
id: compose-templates-send-later
title: Templates, send later and undo send
summary: Insert saved replies with variables, schedule a message, send and archive in one step, and take back a message you just sent.
keywords: templates, canned responses, saved replies, variables, send later, schedule, scheduled, undo send, send and archive, signature
category: Mail and calendar
order: 6
updated: 2026-12-03
---
## Templates

Templates are saved texts you insert while writing.

- **Insert**: type `;` at the start of a line, or choose **Templates** in the editor toolbar, then search and pick one.
- **Create and edit**: choose **Manage templates…** in the template picker, or in the composer's **⋯** menu.

Templates can contain variables that are filled in when you insert them:

| Variable | Becomes |
|---|---|
| `{first_name}` | the first recipient's first name (from your contacts or their address) |
| `{last_name}` | the first recipient's last name |
| `{company}` | the first recipient's company, taken from their email domain (left empty for personal providers such as Gmail) |
| `{my_name}` | your name |

If a value is not known, the variable stays visible so you notice and fill it in.

## Send later

Open the menu next to **Send** (the arrow) and choose **Send later…**. Pick **Tomorrow morning** (08:00), **Tomorrow afternoon** (13:00), **Monday morning** (08:00), or enter a date and time and choose **Schedule**. You can also start a new message with **Schedule message** from the Compose menu.

Scheduled messages are held by the server and listed under **Scheduled** in the mail sidebar, where you can cancel them. Send later only appears when your server supports it.

## Send + archive

When replying, choose **Send + archive** in the same menu to send and file the conversation away in one step.

## Undo send

After you press **Send** (`⌘↵` or `Ctrl ↵`), {{brand}} waits **10 seconds** before sending. Choose **Undo** in the message at the bottom of the screen, or press `Z`, and the message reopens as a draft.

## Signatures

Set one signature per sending address in **Settings › Signatures**. It is added to new messages, replies and forwards. Formatting and links work; images do not.
