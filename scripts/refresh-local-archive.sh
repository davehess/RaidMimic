#!/bin/bash
# Merge the newest production dump into the LOCAL ARCHIVE — never losing history.
#
# Replaces refresh-local-sandbox.sh (the guild lead, 2026-08-12: "local should not lose
# any history"). That script restored with --clean, which dropped and reloaded
# `public` — so the local copy faithfully mirrored production INCLUDING its
# retention deletes, and was therefore no more of an archive than production is.
#
# Production prunes on timers, and correctly: raid_roster at 1 hour, buff_casts
# at 7 days, encounter_threat_snapshots at 30, who_observations at 60,
# target_observations at 1 day. Those sweeps exist because every live consumer reads
# ≤3 hours back and the tables were 118 MB before the first purge. This box has
# no such pressure, so it keeps everything and becomes the long-horizon record:
# slow uptime across an expansion, threat patterns over months — questions the
# 3-hour production window can never answer.
#
# HOW: restore the dump into a scratch database, expose it through postgres_fdw
# as schema `snap`, then merge (scripts/lib/archive-merge.sql). Two behaviours,
# per an explicit allowlist in that file: ARCHIVE tables insert + update and
# NEVER delete; everything else mirrors production exactly, deletes included,
# because for those a delete is a correction (character_inventory and friends
# are deleted and re-inserted on every upload — archiving them would show a
# character carrying items they no longer own).
#
# INSTALL: Unraid User Scripts, Custom `30 5 * * *` — half an hour after the
# backup. Swap it in for the old refresh script; do not run both.
#
# ⚠ FIRST RUN grows the database rather than replacing it, and it keeps growing.
# buff_casts alone lands ~9,500 rows/day (~46 MB per 7 days), so budget roughly
# 2.5 GB/year for it and expect the total to climb steadily. That is the point,
# but it is not free — watch the pool.

set -uo pipefail

DUMP="${DUMP:-/mnt/user/backups/wolfpack/latest.dump}"
CONTAINER="${CONTAINER:-supabase-db}"
DB="${DB:-postgres}"
SNAPDB="${SNAPDB:-wolfpack_snap}"
MERGE_SQL="$(dirname "$0")/lib/archive-merge.sql"

psql_c() { docker exec -i "$CONTAINER" psql -U postgres -d "$1" "${@:2}"; }

# --- preflight -------------------------------------------------------------
[ -r "$MERGE_SQL" ] || { echo "missing $MERGE_SQL"; exit 1; }
[ -r "$DUMP" ]      || { echo "no dump at $DUMP — has the backup run?"; exit 1; }
REAL="$(readlink -f "$DUMP")"; SIZE="$(stat -c%s "$REAL")"
if [ "$SIZE" -lt 50000000 ]; then
  echo "dump is only $SIZE bytes ($REAL) — refusing to merge from it"; exit 1
fi
docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null | grep -q true || {
  echo "$CONTAINER is not running"; exit 1; }

BEFORE_TOTAL="$(psql_c "$DB" -tAc "select coalesce(sum(n_live_tup),0) from pg_stat_user_tables where schemaname='public'" | tr -d '[:space:]')"
echo "local archive holds ~${BEFORE_TOTAL} rows; merging $(basename "$REAL") ($SIZE bytes)"

# --- 1. restore the snapshot into a scratch database ------------------------
# Torn down and rebuilt each run: it is a staging area, never the archive.
psql_c postgres -q -c "drop database if exists $SNAPDB with (force)" >/dev/null 2>&1
psql_c postgres -q -c "create database $SNAPDB" >/dev/null 2>&1 || {
  echo "could not create $SNAPDB"; exit 1; }
# Production keeps uuid-ossp, pgcrypto and pg_trgm in schema `extensions`, and the
# dump writes defaults schema-qualified: `DEFAULT extensions.uuid_generate_v4()`.
# --schema=public never creates that schema, so without this, nine tables fail
# CREATE TABLE and are simply absent from the snapshot — encounters, contributions,
# raid_nights and audit_log among them. With encounters never restored, every child
# row pointing at a newer encounter failed its FK: that, as much as the merge order,
# is what froze the archive from 2026-09-06.
psql_c "$SNAPDB" -q -v ON_ERROR_STOP=1 -c 'create schema if not exists extensions;
  create extension if not exists "uuid-ossp" with schema extensions;
  create extension if not exists pgcrypto with schema extensions;
  create extension if not exists pg_trgm with schema extensions;' >/dev/null \
  || { echo "could not prepare the extensions schema in $SNAPDB"; exit 1; }
docker exec -i "$CONTAINER" pg_restore -U postgres -d "$SNAPDB" \
  --no-owner --no-acl --schema=public < "$REAL" 2>/tmp/arch-restore.err
SNAP_TABLES="$(psql_c "$SNAPDB" -tAc "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'" | tr -d '[:space:]')"
if [ "${SNAP_TABLES:-0}" -lt 50 ]; then
  echo "snapshot restored only ${SNAP_TABLES:-0} tables — aborting before it can touch the archive"
  sed -n '1,5p' /tmp/arch-restore.err; exit 1
fi
echo "snapshot staged: $SNAP_TABLES tables"

# --- 2. expose it as schema `snap` -----------------------------------------
psql_c "$DB" -q -v ON_ERROR_STOP=1 <<SQL || { echo "postgres_fdw setup failed"; exit 1; }
create extension if not exists postgres_fdw;
drop schema if exists snap cascade;
drop server if exists snapsrv cascade;
create server snapsrv foreign data wrapper postgres_fdw
  options (host '127.0.0.1', port '5432', dbname '$SNAPDB',
           fetch_size '50000', use_remote_estimate 'true');
create user mapping for current_user server snapsrv options (user 'postgres');
create schema snap;
import foreign schema public from server snapsrv into snap;
SQL

# --- 3. merge ---------------------------------------------------------------
# Mark the run BEFORE merging. merge_log.ran_at is now() inside the merge's one
# transaction — the moment it STARTED — so the old "last 10 minutes" window
# found nothing after any merge longer than that: the first successful
# catch-up (2026-09-23, +716k rows) reported "(0 rows)" and "0 rows exist ONLY
# here", and the freshness guard below would have called it a failure.
RUN_START="$(psql_c "$DB" -tAc "select extract(epoch from now())" | tr -d '[:space:]')"
psql_c "$DB" -q -v ON_ERROR_STOP=1 < "$MERGE_SQL" || { echo "MERGE FAILED — archive untouched by the failing table"; exit 1; }

# --- 4. tear down the staging area -----------------------------------------
psql_c "$DB" -q -c "drop schema if exists snap cascade; drop server if exists snapsrv cascade;" >/dev/null 2>&1
psql_c postgres -q -c "drop database if exists $SNAPDB with (force)" >/dev/null 2>&1

# --- 5. report --------------------------------------------------------------
echo
psql_c "$DB" -c "select table_name, mode, rows_before, rows_after, rows_kept as only_in_archive
                 from archive_meta.merge_log
                 where ran_at >= to_timestamp($RUN_START) and (rows_kept > 0 or rows_after <> rows_before)
                 order by rows_kept desc, table_name limit 20"
AFTER_TOTAL="$(psql_c "$DB" -tAc "select coalesce(sum(n_live_tup),0) from pg_stat_user_tables where schemaname='public'" | tr -d '[:space:]')"
KEPT="$(psql_c "$DB" -tAc "select coalesce(sum(rows_kept),0) from archive_meta.merge_log where ran_at >= to_timestamp($RUN_START)" | tr -d '[:space:]')"
echo
echo "archive: ~${BEFORE_TOTAL} -> ~${AFTER_TOTAL} rows; ${KEPT} rows exist ONLY here (production has pruned them)"

# Success means the core tables are queryable, not that a count went up.
CORE="$(psql_c "$DB" -tAc "select count(*) from encounters" | tr -d '[:space:]')"
[ "${CORE:-0}" -ge 1 ] || { echo "FAILED: encounters is empty after merge"; exit 1; }

# ⚠ "OK" must mean THIS run merged — not that the archive still holds old rows.
# The 2026-09-06..22 outage was silent precisely because every check downstream
# of the merge kept passing against a frozen archive.
FRESH="$(psql_c "$DB" -tAc "select count(*) from archive_meta.merge_log where ran_at >= to_timestamp($RUN_START)" | tr -d '[:space:]')"
[ "${FRESH:-0}" -ge 1 ] || { echo "FAILED: no merge_log rows from this run — the archive is unchanged"; exit 1; }
echo "OK: archive merged ($FRESH tables this run, encounters=$CORE)"

# --- 6. tell production how far Tower holds the threat snapshots --------------
# The bot's nightly sweep deletes encounter_threat_snapshots only up to bot_kv
# `archive_watermark_threat_snapshots` ("every row at or before this is on
# Tower"). It was set by hand on 2026-09-23 and 2026-10-31 and went stale both
# times, so production kept 48 days under a 30-day rule (DECISIONS §494, §695).
# This step moves it after every good merge:
#   new = start of the day of Tower's newest snapshot, minus a margin (7 days);
#   it only moves FORWARD, and only when production and Tower hold the same
#   number of rows between the old and new dates. Nothing in production deletes
#   inside that window (the sweep and the downsample both stop at the old
#   date), and Tower only ever receives rows from production, so equal counts
#   mean the same rows. Any doubt leaves the date where it is.
# A failure here never fails the archive job: it prints WATERMARK NOT MOVED and
# the bot keeps sweeping up to the old date, which only costs disk.
THREAT_MARGIN_DAYS="${THREAT_MARGIN_DAYS:-7}"
GUILD_ID="${SUPABASE_GUILD_ID:-wolfpack}"   # same name and default as the bot
DB_URL_FILE="${DB_URL_FILE:-/boot/config/wolfpack-db-url}"
wm_skip() { echo "WATERMARK NOT MOVED: $1"; exit 0; }
case "$THREAT_MARGIN_DAYS" in ''|*[!0-9]*) wm_skip "THREAT_MARGIN_DAYS must be a whole number" ;; esac
[ "$THREAT_MARGIN_DAYS" -ge 1 ] || wm_skip "THREAT_MARGIN_DAYS must be at least 1"
[ -r "$DB_URL_FILE" ] || wm_skip "no production URL at $DB_URL_FILE"
PROD_URL="$(tr -d '[:space:]' < "$DB_URL_FILE")"
# The URL reaches psql through the container's environment, never its arguments (no host-side
# expansion, nothing in the process list).
prod_q() { docker run --rm --network host -e DB_URL="$PROD_URL" postgres:17 \
  sh -c 'exec psql "$DB_URL" -qtA -v ON_ERROR_STOP=1 -c "$1"' sh "$1"; }
NEW_WM="$(psql_c "$DB" -tAc "select to_char(date_trunc('day', max(snapshot_at) at time zone 'UTC') - interval '$THREAT_MARGIN_DAYS days', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') from encounter_threat_snapshots" | tr -d '[:space:]')"
[ -n "$NEW_WM" ] || wm_skip "Tower holds no threat snapshots"
OLD_WM="$(prod_q "select coalesce(to_char((value->>'through')::timestamptz at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), '') from bot_kv where guild_id = '$GUILD_ID' and key = 'archive_watermark_threat_snapshots'" | tr -d '[:space:]')" \
  || wm_skip "could not read the current date from production"
[ -n "$OLD_WM" ] || wm_skip "production has no watermark row; set the first one by hand after checking counts"
[[ "$NEW_WM" > "$OLD_WM" ]] || { echo "watermark: already at $OLD_WM (Tower's newest less ${THREAT_MARGIN_DAYS}d is $NEW_WM)"; exit 0; }
RANGE="snapshot_at > '$OLD_WM'::timestamptz and snapshot_at <= '$NEW_WM'::timestamptz"
TOWER_N="$(psql_c "$DB" -tAc "select count(*) from encounter_threat_snapshots where $RANGE" | tr -d '[:space:]')"
PROD_N="$(prod_q "select count(*) from encounter_threat_snapshots where $RANGE" | tr -d '[:space:]')" \
  || wm_skip "could not count production's rows"
case "$TOWER_N$PROD_N" in ''|*[!0-9]*) wm_skip "counts unreadable (tower='$TOWER_N' production='$PROD_N')" ;; esac
[ "$TOWER_N" = "$PROD_N" ] || wm_skip "counts differ between $OLD_WM and $NEW_WM (tower=$TOWER_N production=$PROD_N)"
MOVED="$(prod_q "update bot_kv set value = jsonb_build_object('through', '$NEW_WM', 'verified_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD'), 'source', 'refresh-local-archive.sh: $TOWER_N rows after $OLD_WM equal on Tower and production; margin ${THREAT_MARGIN_DAYS}d'), updated_at = now() where guild_id = '$GUILD_ID' and key = 'archive_watermark_threat_snapshots' and (value->>'through')::timestamptz < '$NEW_WM'::timestamptz returning 1" | tr -d '[:space:]')" \
  || wm_skip "the update failed"
[ "$MOVED" = "1" ] || wm_skip "the update changed nothing (moved by someone else?)"
echo "watermark: $OLD_WM -> $NEW_WM ($TOWER_N rows checked on both sides)"
