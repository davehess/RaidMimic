# PATCH — Tower `refresh-local-archive.sh`: move the threat-snapshot watermark every night (2026-12-11)

**For whoever has a terminal on Tower** (the guild lead, a local session, or a Claude in Chrome session driving
the Unraid web terminal). Self-contained. About five minutes. Why: DECISIONS §695. Production deletes threat
snapshots only up to `bot_kv archive_watermark_threat_snapshots`, and that date was set by hand twice and went
stale twice. Until 2026-12-11, production held 48 days under a 30-day rule. The new step 6 moves the date after
every good merge, so nobody has to set it again.

What changes: ONE file on Tower, `scripts/refresh-local-archive.sh` (step 6 added at the end; steps 1 to 5 are
byte-identical). `archive-merge.sql` and the schedule are not touched. The step reads
`/boot/config/wolfpack-db-url`, the production URL the backup already uses, and runs `psql` in the same
`postgres:17` image the backup already pulls.

All commands run on the Unraid host, in the repo copy:

```bash
cd /mnt/user/backups/wolfpack/repo
```

**1 — Confirm Tower is running a version the repo gave it.**

```bash
md5sum scripts/refresh-local-archive.sh
# expect 52dbeea2f76af05201105720913b2beb   (the version on main from 2026-11-14 to 2026-12-11)
```

If it prints anything else, **stop and send the line back.** Tower is running something the repo does not have
(an older install, or a hand edit), and overwriting it would lose that.

**2 — Keep a copy, then fetch the new file** (pinned to the commit, so the bytes are exactly the ones tested):

```bash
cp scripts/refresh-local-archive.sh scripts/refresh-local-archive.sh.bak-20261211
curl -fsSL -o scripts/refresh-local-archive.sh \
  https://raw.githubusercontent.com/davehess/raidmimic/c0e37c4f/scripts/refresh-local-archive.sh
md5sum scripts/refresh-local-archive.sh
# expect 9e904805aa3968703f68ebbf74fdf0ca
chmod +x scripts/refresh-local-archive.sh
```

**3 — Nothing else to run.** Tomorrow's 5:30 run ends with one of these lines (User Scripts → the job's log):

- `watermark: <old> -> <new> (N rows checked on both sides)`: it worked.
- `watermark: already at …`: nothing new to move (normal on a quiet night).
- `WATERMARK NOT MOVED: <reason>`: the archive job still succeeded, and the date stays where it was. Send the line
  back. `counts differ` means production has rows Tower lacks in that window (a late upload); it usually clears
  the next night.

To undo: `cp scripts/refresh-local-archive.sh.bak-20261211 scripts/refresh-local-archive.sh`. The bot then
sweeps up to whatever date was last written, and from 3 days of lag it warns once a night.

**Afterwards (a cloud session can do this):** in production,
`select value from bot_kv where key = 'archive_watermark_threat_snapshots'` should show
`"source": "refresh-local-archive.sh: …"` and a `through` about 7 days behind today.
