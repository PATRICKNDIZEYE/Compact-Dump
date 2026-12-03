# Catch misspelt domains early with a suggestion; never show mail-engine errors to customers

- Repo: DEVSPARK-GLOBAL/flarre
- PR: #9 (https://github.com/DEVSPARK-GLOBAL/flarre/pull/9)
- State: OPEN
- Base ← Head: `feat/operator-api` ← `fix/domain-typos`
- Created: 2026-12-01T08:35:25Z
- Merged: not merged

---

## Summary
A real signup failed at the last step with **"Could not create domain in Stalwart."** The domain had been typed as `kyndro.appp` (an ending that doesn't exist). Three problems are fixed:
1. The typo was accepted at step 2 and only failed at the final step.
2. The error showed the mail engine's name to a customer.
3. The gateway logged no reason.

> Stacked on #8.

## What changed
- **Real domain endings only:** `valid_domain` now checks the Public Suffix List (`psl` crate). The reserved `.test`, `.example`, `.localhost` and `.invalid` endings still pass in development; production refuses them elsewhere.
- **"Did you mean…?":** `kyndro.appp` → `kyndro.app`, `acme.comm` / `acme.cmo` → `acme.com`. The suggestion appears in the signup domain step's error.
- **Engine refusals:** if the engine still refuses to create a domain, the person sees "isn't a valid domain name. Check the spelling" (422 `invalid_domain`) and the engine's reason is logged.
- **All other mail-engine errors (`upstream_error`)** are logged in full and shown as a neutral message ("The mail server could not complete that…"). Engine wording is no longer part of what users see. This is consistent with the engine-independence work in #5.

## How it was tested
- New unit tests: real vs. test vs. misspelt endings, and suggestions, including swapped letters.
- `cargo test -p fllare-gateway` all green, and `clippy -D warnings` clean.
- Reproduced the original refusal directly against the engine (`invalidPatch: Invalid domain name`), then verified the new flow on the running dev stack.

