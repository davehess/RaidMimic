// The spawn board: the Mimic Map's synced spawn-point events held in bot memory per zone (DECISIONS §718, the guild lead,
// 2026-12-15: "when someone makes a change or a verified kill with spawn id linked to a spawn location dies, we can set
// that respawn and hold it for that guild or those players if they're in an instance").
//
// A push (POST /api/agent/map-sync) writes the rows to map_spawn_events AND appends them here; a reader gets only the
// rows newer than its id cursor on the poll it already makes (the `map` stream), so nothing re-reads the database per
// pull. The database is read once per zone after a restart (`load`), then the board is kept current by the pushes.
//
// WHO SEES WHAT (`visible`):
//   - a home-guild member sees the guild's rows, plus any row from the same instance copy it is in;
//   - anyone else (a raidmimic.com player, another guild's session) sees ONLY rows from the instance copy it is in.
// An instance copy is the zone server's host:port from EverQuest's dbg.txt with a port of 10000 or more (the open world
// runs on 7000-7999). Everyone in one raid instance is in that raid, so sharing by copy is sharing with "those players".
// Open-world rows from a non-member are not kept at all (`acceptsPost`).

const INST_PORT_MIN = 10000;
const WINDOW_MS = 8 * 60 * 60 * 1000;   // a board holds the last 8 h, the same look-back as the GET
const MAX_PER_ZONE = 2000;              // the newest win past this; a busy zone holds ~500 a night
const SNAPSHOT_MAX = 500;               // a first look gets at most this many, like the GET
const MAX_ZONES = 200;                  // zones held at once (Quarm's real raid zones are well under this)
const COLD_PER_MIN = 20;                // database reads started per minute, across everyone, after a restart
const SETTLE_MS = 2000;                 // a cursor only passes rows held this long (out-of-order pushes)
const MAX_OTHER_ZONES = 40;             // entries that strangers' pushes may make (they go first when room is needed)
const IDLE_EVICT_MS = 10 * 60 * 1000;   // a zone a member used in the last 10 min is never evicted

function instPort(inst) {
  const m = /:(\d{1,5})$/.exec(String(inst || ''));
  return m ? Number(m[1]) : 0;
}
const isInstanceCopy = (inst) => instPort(inst) >= INST_PORT_MIN;

// Members post as the home guild (as before); anyone else posts under their own key, instance rows only.
function isMember(identity) {
  return !!identity && identity.scope !== 'player' && identity.scope !== 'guest' && !identity.hub_guild;
}
function postGuildId(identity, homeGuildId) {
  if (isMember(identity)) return homeGuildId;
  return String((identity && identity.guild_id) || '~player');
}
function acceptsPost(identity, inst) { return isMember(identity) || isInstanceCopy(inst); }

function visible(ev, reader, homeGuildId) {
  const sameCopy = isInstanceCopy(reader.inst) && ev.inst === reader.inst;
  if (reader.member) return ev.guild === homeGuildId || sameCopy;
  return sameCopy;
}

function rowToEvent(r) {
  return {
    id: Number(r.id), guild: r.guild_id, point_id: r.point_id, kind: r.kind, spawn_id: r.spawn_id, name: r.npc_name,
    at: typeof r.at === 'number' ? r.at : Date.parse(r.at), by: r.by_character, inst: r.inst || null,
  };
}
// What a reader receives: the GET's event shape (no guild key).
const publicEvent = (e) => ({ id: e.id, point_id: e.point_id, kind: e.kind, spawn_id: e.spawn_id, name: e.name, at: e.at, by: e.by, inst: e.inst });

class MapBoard {
  constructor({ now = Date.now, windowMs = WINDOW_MS, maxPerZone = MAX_PER_ZONE, maxZones = MAX_ZONES, coldPerMin = COLD_PER_MIN,
    maxOtherZones = MAX_OTHER_ZONES } = {}) {
    this.now = now; this.windowMs = windowMs; this.maxPerZone = maxPerZone; this.maxZones = maxZones; this.coldPerMin = coldPerMin;
    this.maxOtherZones = maxOtherZones;
    this.zones = new Map();   // zone -> { events: oldest-first by id, loading, loaded, usedAt, trimAt }
    this.coldStarts = [];     // when each recent database read began (the per-minute cap)
    this.stats = { pushes: 0, rows_added: 0, reads: 0, db_loads: 0, cold_deferred: 0, evicted: 0, no_room: 0,
      events_served: 0, bytes_served: 0, unchanged: 0, refused_open_world: 0,
      legacy_gets: 0, legacy_bytes: 0, since: this.now() };   // legacy_*: the old 10 s GET, counted beside it
  }

  // A zone's entry, made if missing. Made-up zone names cannot grow the board or push real zones out (Flame, 2026-12-15):
  //   - only a home-guild member's read or push (`member`) or a stranger's PUSH makes an entry; a stranger's read never does;
  //   - entries strangers made are capped at maxOtherZones and are the first to go;
  //   - past maxZones, the entry used longest ago goes, but never one in use in the last IDLE_EVICT_MS or still loading;
  //     with no such entry there is no room, and null is returned (the rows are in the table all the same).
  _zone(zone, member = true) {
    let z = this.zones.get(zone);
    if (!z) {
      const other = [...this.zones.values()].filter((v) => !v.member).length;
      if (!member && other >= this.maxOtherZones && !this._evict(false)) { this.stats.no_room++; return null; }
      if (this.zones.size >= this.maxZones && !this._evict(false) && !this._evict(true)) { this.stats.no_room++; return null; }
      z = { events: [], loading: null, loaded: false, usedAt: 0, trimAt: 0, member: !!member };
      this.zones.set(zone, z);
    }
    if (member) z.member = true;
    z.usedAt = this.now();
    return z;
  }
  // Drop the least-recently-used evictable entry, of strangers' zones (members = false) or of any (true).
  _evict(any) {
    const idle = this.now() - IDLE_EVICT_MS;
    let oldest = null;
    for (const [k, v] of this.zones) {
      if (v.loading || (!any && v.member) || (v.member && v.usedAt > idle)) continue;
      if (!oldest || v.usedAt < oldest[1].usedAt) oldest = [k, v];
    }
    if (!oldest) return false;
    this.zones.delete(oldest[0]); this.stats.evicted++;
    return true;
  }
  has(zone) { return this.zones.has(zone); }

  // Is the zone ready to read? NEVER waits: a zone not yet read from the database since a restart starts its one read
  // here and answers false, so a poll never stalls on Supabase (Flame, 2026-12-15); the agent asks again in 3 s.
  // At most coldPerMin reads start a minute. Only a home-guild member's poll calls this (a stranger's poll reads only a
  // zone the board already holds), so strangers cannot spend the budget. `loader(zone, floorIso)` returns rows or null.
  ensure(zone, loader) {
    const z = this._zone(zone, true);
    if (!z) return false;
    if (z.loaded) return true;
    if (z.loading) return false;
    const now = this.now();
    this.coldStarts = this.coldStarts.filter((t) => now - t < 60_000);
    if (this.coldStarts.length >= this.coldPerMin) { this.stats.cold_deferred++; return false; }
    this.coldStarts.push(now);
    z.loading = (async () => {
      const rows = await Promise.resolve().then(() => loader(zone, new Date(this.now() - this.windowMs).toISOString())).catch(() => null);
      if (!Array.isArray(rows)) return false;
      this.stats.db_loads++;
      this._merge(z, rows.map(rowToEvent));
      z.loaded = true;
      return true;
    })().finally(() => { z.loading = null; });
    return false;
  }

  // Rows just stored by a push (the insert's representation). Rows a zone already holds are skipped by id.
  add(zone, rows, member = true) {
    if (!Array.isArray(rows) || !rows.length) return;
    this.stats.pushes++;
    const z = this._zone(zone, member);
    if (z) this._merge(z, rows.map(rowToEvent));
  }

  _merge(z, events) {
    const have = new Set(z.events.map((e) => e.id));
    const addedAt = this.now();
    let added = 0;
    for (const e of events) {
      if (!Number.isFinite(e.id) || have.has(e.id) || !Number.isFinite(e.at)) continue;
      e.addedAt = addedAt;
      have.add(e.id); z.events.push(e); added++;
    }
    if (!added) return;
    this.stats.rows_added += added;
    z.events.sort((a, b) => a.id - b.id);
    this._trim(z, true);
  }

  // Rows are in id order, not `at` order (a held event can be re-sent late with an old `at`), so the full sweep runs
  // after every merge and at most once a minute otherwise; the cheap check covers the common case between.
  _trim(z, full = false) {
    const now = this.now(), floor = now - this.windowMs;
    if (full || now - z.trimAt > 60_000 || (z.events.length && z.events[0].at <= floor)) {
      z.trimAt = now;
      if (z.events.some((e) => e.at <= floor)) z.events = z.events.filter((e) => e.at > floor);
    }
    if (z.events.length > this.maxPerZone) z.events.splice(0, z.events.length - this.maxPerZone);
  }

  // A reader's view: events with id > sinceId that the reader may see, oldest first, plus the cursor to send next time.
  // The cursor is the newest id that has SETTLED (held for SETTLE_MS): two pushes can finish out of id order, so a row
  // that lands just after a higher one is still above every reader's cursor (Flame, 2026-12-15). A row inside the settle
  // window may be sent twice; the agent skips a repeat by its key. Rows a reader may not see still move the cursor.
  read(zone, { sinceId = 0, member = false, inst = null } = {}, homeGuildId = '') {
    this.stats.reads++;
    // A stranger's read never makes an entry: a zone the board does not hold is simply nothing new.
    const z = member ? this._zone(zone, true) : this.zones.get(zone);
    if (!z) { this.stats.unchanged++; return { zone, since_id: Number(sinceId) || 0, unchanged: true }; }
    this._trim(z);
    const settled = this.now() - SETTLE_MS;
    let top = 0;
    for (let i = z.events.length - 1; i >= 0; i--) if (z.events[i].addedAt <= settled) { top = z.events[i].id; break; }
    const reader = { member, inst: inst || null };
    const events = [];
    for (let i = z.events.length - 1; i >= 0 && z.events[i].id > sinceId; i--) {
      if (visible(z.events[i], reader, homeGuildId)) events.push(publicEvent(z.events[i]));
    }
    events.reverse();
    // A first look (no cursor) gets the newest SNAPSHOT_MAX, as the GET always has; later reads are deltas.
    if (!(sinceId > 0) && events.length > SNAPSHOT_MAX) events.splice(0, events.length - SNAPSHOT_MAX);
    const cursor = Math.max(top, Number(sinceId) || 0);
    if (!events.length) { this.stats.unchanged++; return { zone, since_id: cursor, unchanged: true }; }
    this.stats.events_served += events.length;
    return { zone, inst: reader.inst, since_id: cursor, events };
  }

  noteBytes(n) { this.stats.bytes_served += n; }

  // For /health and the hourly log line: what the board costs.
  snapshot() {
    let held = 0;
    for (const z of this.zones.values()) held += z.events.length;
    return { zones: this.zones.size, held, ...this.stats };
  }
}

module.exports = { MapBoard, isInstanceCopy, instPort, isMember, postGuildId, acceptsPost, visible, rowToEvent, INST_PORT_MIN };
