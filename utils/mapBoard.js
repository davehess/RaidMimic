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
  constructor({ now = Date.now, windowMs = WINDOW_MS, maxPerZone = MAX_PER_ZONE } = {}) {
    this.now = now; this.windowMs = windowMs; this.maxPerZone = maxPerZone;
    this.zones = new Map();   // zone -> { events: oldest-first by id, loading: Promise|null, loaded: bool }
    this.stats = { pushes: 0, rows_added: 0, reads: 0, db_loads: 0, events_served: 0, bytes_served: 0, unchanged: 0, refused_open_world: 0,
      legacy_gets: 0, legacy_bytes: 0, since: this.now() };   // legacy_*: the old 10 s GET, counted beside it
  }

  _zone(zone) {
    let z = this.zones.get(zone);
    if (!z) { z = { events: [], loading: null, loaded: false }; this.zones.set(zone, z); }
    return z;
  }

  // Fill a zone from the database once. `loader(zone, floorIso)` returns rows (any guild) or null on failure; a failure
  // leaves the zone unloaded so the next reader tries again.
  async load(zone, loader) {
    const z = this._zone(zone);
    if (z.loaded) return true;
    if (!z.loading) {
      z.loading = (async () => {
        const rows = await loader(zone, new Date(this.now() - this.windowMs).toISOString()).catch(() => null);
        if (!Array.isArray(rows)) return false;
        this.stats.db_loads++;
        this._merge(z, rows.map(rowToEvent));
        z.loaded = true;
        return true;
      })().finally(() => { z.loading = null; });
    }
    return z.loading;
  }

  // Rows just stored by a push (the insert's representation). Rows a zone already holds are skipped by id.
  add(zone, rows) {
    if (!Array.isArray(rows) || !rows.length) return;
    this.stats.pushes++;
    this._merge(this._zone(zone), rows.map(rowToEvent));
  }

  _merge(z, events) {
    const have = new Set(z.events.map((e) => e.id));
    let added = 0;
    for (const e of events) {
      if (!Number.isFinite(e.id) || have.has(e.id) || !Number.isFinite(e.at)) continue;
      have.add(e.id); z.events.push(e); added++;
    }
    if (!added) return;
    this.stats.rows_added += added;
    z.events.sort((a, b) => a.id - b.id);
    this._trim(z);
  }

  _trim(z) {
    const floor = this.now() - this.windowMs;
    if (z.events.length && z.events[0].at <= floor) z.events = z.events.filter((e) => e.at > floor);
    if (z.events.length > this.maxPerZone) z.events.splice(0, z.events.length - this.maxPerZone);
  }

  // A reader's view: events with id > sinceId that the reader may see, oldest first, plus the cursor to send next time.
  // The cursor is the newest id the zone holds (seen or not), so a reader never re-scans rows it may not see.
  read(zone, { sinceId = 0, member = false, inst = null } = {}, homeGuildId = '') {
    this.stats.reads++;
    const z = this._zone(zone);
    this._trim(z);
    const top = z.events.length ? z.events[z.events.length - 1].id : 0;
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
