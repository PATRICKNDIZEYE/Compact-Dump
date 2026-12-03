# Signup without a business email: personal contact address, domain proof by DNS, no-domain guidance

- Repo: DEVSPARK-GLOBAL/flarre
- PR: #6 (https://github.com/DEVSPARK-GLOBAL/flarre/pull/6)
- State: OPEN
- Base ← Head: `chore/engine-pin-contract` ← `feat/signup-no-business-email`
- Created: 2026-12-01T01:52:45Z
- Merged: not merged

---

## Summary
People can sign up **without a business email yet**. This covers companies that have a domain but no mail on it, and people who don't have a domain at all.

> Stacked on #5.

## What changed
- **Any email for the account owner:** Gmail and Outlook are allowed for signing up. The code goes there, and it is kept as the owner's recovery and contact address. Personal domains can still never be a **workspace** domain.
- **New question, "Your company domain":**
  - **I have a domain with email:** ownership is proven by the code to `you@domain`, or by DNS.
  - **I have a domain but no email yet:** ownership is proven by the DNS TXT record in the domain step (Cloudflare is still one click). The workspace and the owner's chosen mailbox are created immediately in a **pending** state. External sending and inviting are locked server-side until the proof passes. The owner can sign in with either the mailbox or the contact address.
  - **No domain yet:** honest guidance (what a domain is, a neutral list of registrars) and a secure **resume link** emailed to the contact address. There is no fake purchase button; domain purchase and a temporary Fllare address are pending founder decisions, with extension points left in place.
- **Contested domains:** the first signup to prove the domain wins. Unproven claims expire after 14 days.
- Second test gateways now use :4190, leaving :4100 for the Operator API.

## How it was tested
- Gateway tests: personal contact address, pending workspaces and their locks, codes to work addresses, first-to-prove wins, claim expiry, resume links.
- e2e covers a domain without email (pending → locks → contact sign-in → DNS proof) and no domain (guidance, resume link), with cleanup. Full suite green.

