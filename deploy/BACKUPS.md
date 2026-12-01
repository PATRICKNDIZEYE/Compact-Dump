# Backups and restore

Backups: `scripts/backup.sh` writes one archive. `scripts/restore.sh` reads it. `scripts/test_restore.sh` proves the round trip on the dev stack.

## What is in an archive
`fllare-backup-YYYYmmddTHHMMSSZ.tar.gz` (plus `.age` or `.enc` when encrypted):

| Member | What | How it is taken |
|---|---|---|
| `stalwart/data.tar` | Stalwart's RocksDB: mail, calendars, contacts, files, accounts, DKIM keys, password hashes | Stalwart is frozen, the directory is copied, Stalwart resumes (see below) |
| `stalwart/etc/` | Stalwart `config.json` (only the store location) | copied; values of keys named secret/password/token are replaced by `<redacted>` unless `--include-secrets` |
| `gateway/fllare.db` | the gateway SQLite: preferences, snoozes, shared-inbox notes, audit events, sign-in history, 2FA secrets (sealed), recovery-code hashes, org settings | SQLite online backup (`.backup`, WAL-safe), then `PRAGMA integrity_check`, then written as one plain file. No freeze. |
| `gateway/audit.log` | the JSON-lines audit file | copied |
| `gateway/gateway.env` | the gateway's env file with the keys but every value `<redacted>` | `--include-secrets` keeps the real values |
| `manifest.json` | versions, mode, freeze time, whether the export check passed, sha256 and size of every member | |

Not in an archive: the contents of `stalwart-log`, and the secrets (by default).

## The consistency method, and its limits
Stalwart 1.2.1 stores everything in RocksDB. It has `stalwart --export/--import` (a logical export), but that needs exclusive access to the store, and there is no online checkpoint. Copying a live RocksDB directory file by file is unsafe. So:

1. `docker pause` the Stalwart container. This freezes all its processes (cgroup freezer). Connections stay open; clients just see a pause. Nothing is written while paused.
2. Copy the data directory (tar).
3. `docker unpause`, in a shell `trap`, so Stalwart resumes even if the script fails or is interrupted. `--mode stop` uses `docker stop`/`docker start` instead (a longer outage, a clean shutdown).
4. Open the copy in a throwaway Stalwart container with `stalwart --export` to prove it is a usable store (on by default, `--no-verify` skips it). The archive keeps the physical copy; the export is thrown away and its result goes in `manifest.json` and the marker file.

Honest limits:
- **Crash-consistent, not application-consistent.** The copy is what RocksDB would find after a power cut. RocksDB is built to recover from that, and the export check shows it does. A message being delivered at the exact moment of the freeze is either in the copy or not.
- **Freeze length** grows with the data size. Measured on the dev stack (81 MB data directory, 26 MB write-ahead log): 135 to 185 ms with Docker Desktop on macOS, and 550 ms when the data was read from a named volume through a helper container. Expect seconds for tens of GB.
- Docker may show `unhealthy` for one health-check interval (30 s) after a pause, then reports `healthy` again. It was seen once and recovered on its own. Do not wire an auto-restart on that status without a grace period.
- The gateway database is copied without a freeze. It is consistent as of the moment of the copy, and not related to the Stalwart snapshot by more than a second or two. Preferences written in that gap can differ by that much.
- Verified here: dir and named-volume Stalwart data and etc, with a bind-mounted SQLite file. Not verified: a SQLite file inside a named volume (`--gateway-db volume:NAME/fllare.db`), which uses the `keinos/sqlite3` image because the gateway image has no `sqlite3` binary.

## Run it
From the repo root (defaults point at the dev stack):

```
scripts/backup.sh                                  # ./backups/fllare-backup-<UTC>.tar.gz, keep 14
scripts/backup.sh --keep 30 --out /srv/fllare-backups
scripts/backup.sh --mode stop                      # stop/start instead of pause
```

Production with the compose volumes (project `fllare`; names as in `deploy/docker-compose.yml`):

```
scripts/backup.sh --out /srv/fllare-backups \
  --container fllare-stalwart-1 \
  --stalwart-data volume:fllare_stalwart-data --stalwart-etc volume:fllare_stalwart-etc \
  --gateway-db volume:fllare_gateway-data/fllare.db --audit-log volume:fllare_gateway-data/audit.log \
  --env-file deploy/.env --passphrase-file /root/.fllare-backup-pass
```
Set `FLLARE_DB=/app/data/fllare.db` for the gateway so that its database lives in the `gateway-data` volume and is covered.

Retention: after a successful run only files named `fllare-backup-<timestamp>.tar.gz[.age|.enc]` are considered, and everything past the newest `--keep` is deleted. Other files in the directory are never touched.

### Encryption
- `--age-recipient age1...` (or `FLLARE_BACKUP_AGE_RECIPIENT`), needs the `age` binary. Restore with `--age-identity key.txt`.
- `--passphrase-file FILE` (or `FLLARE_BACKUP_PASSPHRASE_FILE`): `openssl enc -aes-256-cbc -pbkdf2 -salt`. Restore with the same file. Make one with `openssl rand -hex 32 > pass && chmod 600 pass`.
- No key given: the archive is not encrypted and the script says so. It contains every mailbox, so encrypt anything that leaves the machine.

### Secrets
By default no secret value is stored. Keep these in your own secret store, apart from the backups:
- **`FLLARE_SECRET_KEY`.** The gateway seals each person's two-step sign-in secret with it. The SQLite file in the archive holds the sealed secrets, and without the same key they cannot be opened. Everyone with two-step sign-in would have to be reset by an admin. Back this key up on its own, and never only next to the archive.
- `STALWART_ADMIN_PASSWORD`, `FLLARE_ADMIN_TOKEN`, `FLLARE_ORG_ADMINS`, `FLLARE_GATEWAY_EGRESS` (the redacted `gateway.env` lists the names).
- `--include-secrets` stores the real env file. It prints a warning, and a second one if you did not also encrypt. Use it only with encryption.

### Marker file for System health
After each run `last_backup.json` is written in the backup directory (temp file, then rename):

```
{"at":"2026-11-30T18:17:22Z","file":"fllare-backup-20261130T181720Z.tar.gz","bytes":14942686,"encrypted":false,"verified":true,"ok":true}
```
A failed run keeps the last good fields and adds `"lastError":{"at":...,"error":"..."}` (no secrets). Every run, good or failed, is also appended as one line to `backup_history.jsonl` next to the marker; the Operator API's Backups page (`GET /op/v1/backups`) shows that history and the archives in the directory. Point the gateway at it with `FLLARE_BACKUP_MARKER=/path/to/last_backup.json` (in Docker, mount the directory read-only into the gateway).

## Schedule it
The script talks to Docker, so run it on the host, not inside a container (a container that mounts the Docker socket would be root on the host, and its temp paths would not match the host's). Cron example, nightly at 02:30:

```
30 2 * * * cd /opt/fllare && FLLARE_BACKUP_PASSPHRASE_FILE=/root/.fllare-backup-pass scripts/backup.sh --out /srv/fllare-backups --container fllare-stalwart-1 --stalwart-data volume:fllare_stalwart-data --stalwart-etc volume:fllare_stalwart-etc --gateway-db volume:fllare_gateway-data/fllare.db --audit-log volume:fllare_gateway-data/audit.log >> /var/log/fllare-backup.log 2>&1
```

Then copy off the box, because a backup on the same disk is not a backup. For example, after the run: `rclone copy /srv/fllare-backups remote:fllare --include 'fllare-backup-*'` or `rsync -a --include 'fllare-backup-*' --exclude '*' /srv/fllare-backups/ backup-host:fllare/`. Only upload encrypted archives.

I did not ship a compose "backup" sidecar on purpose; see above.

## Restore
Always dry-run first. It decrypts to a temp directory, checks every sha256 against the manifest, runs `integrity_check` on the SQLite copy, prints what it would write, and writes nothing:

```
scripts/restore.sh backups/fllare-backup-<UTC>.tar.gz.enc --passphrase-file pass --dry-run \
  --stalwart-data volume:fllare_stalwart-data --stalwart-etc volume:fllare_stalwart-etc --gateway-db /path/fllare.db
```
Then for real, with Stalwart and the gateway stopped (`docker compose -f deploy/docker-compose.yml stop`). Targets must be empty or absent; `--force` replaces them. Start Stalwart, then the gateway, with `FLLARE_SECRET_KEY` and the other secrets from your store. Sign in and look at a known message.

## The restore test, and what it showed
`bash scripts/test_restore.sh` (the dev stack must be running):
1. As `kwame@fllare.test`, creates a draft, a calendar event, a file with known bytes and a preference on the live stack.
2. Runs `backup.sh` on the live stack.
3. Dry-runs, then restores the archive into a temp directory; starts a throwaway Stalwart (`fllare-restore-test`, port 18081) on the restored data, and a second gateway on :4100 (a copy of the binary) on the restored SQLite file.
4. Reads all four back through the restored stack, and compares the file's bytes.
5. Always removes the container, the gateway, the temp directory and the four items from the live stack.

Result on 30 Nov 2026: **PASS**. Message, event, file (name and bytes) and preference all came back; the restored SQLite had the same number of audit events as the live one (314), 26 preferences and 805 sign-ins. The archive was 14.9 MB (81 MB of data), the freeze was 158 ms, the backup took 2.5 s end to end, and the whole test took 8 s. Also tested: an openssl-encrypted archive passes `restore.sh --dry-run` (wrong or missing passphrase is refused), dry-run leaves the target untouched, a non-empty target is refused without `--force`, `--keep 2` pruned the oldest of three archives, and a failed run (unknown container) kept the last good marker fields and added `lastError`. Not tested: `age` (not installed here), and a real restore into compose volumes on a server.
