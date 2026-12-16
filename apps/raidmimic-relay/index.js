'use strict';
// apps/raidmimic-relay/index.js — the Raid Mimic party relay: the socket glue. The rules (validation, tiers, the
// merge, parties, the session cache) are in lib.js and are what the tests cover.
//
// What it is: members of a group or raid connect from Mimic, publish their local overlay numbers about every 2 s,
// and get back one merged view. Everything lives in memory and nothing is written anywhere: a restart drops the
// parties and the clients reconnect. It never holds the Supabase service-role key; it asks two SECURITY DEFINER RPCs
// with the anon key who a Mimic session token belongs to (supabase/migrations/20261115150000_raidmimic_relay.sql).
//
// Protocol (WebSocket, /v1/party, JSON text frames):
//   client → hello {token, party? | create:true | auto:true, character, agent_version}   first message, within 10 s
//   server → welcome {party, tier, member}   or   error {code}  then close   (auto: party null, auto true)
//   client → pub {perPlayer?, target?, casting?, roster?, members?, fires?, timers?}   latest wins, about every 2 s
//   server → view {...}                                                        every 2 s; a code party's members share one view,
//                                                                              an auto member's view is its own (mutual set)
// Every hello is checked: the token's account must own `character` (rpc.owns), else error not_your_character.
//   client → hello {viewer:true, party}   (1.3.0) no token, no account: watch a code party read-only;
//   server → welcome {viewer:true, party}, then the same views; every client message after the hello is ignored.
//   client → history {}      server → history {frames}                         paid parties only
//   client → bye {}                                                            leave now
//
// Env: PORT, SUPABASE_URL, SUPABASE_ANON_KEY, RELAY_ALLOWED_ORIGINS (optional, comma separated).

const http = require('node:http');
const { WebSocketServer } = require('ws');
const lib = require('./lib.js');

const VERSION = require('./package.json').version;
const VIEW_EVERY_MS = 2000;
const PING_EVERY_MS = 30000;
const HELLO_WITHIN_MS = 10000;
const SWEEP_EVERY_MS = 60000;
const VIEWER_BACKLOG_MAX = 256 * 1024;       // bytes queued to one viewer before its views are skipped

// One-line structured logs. Never a token, never a frame, never a character: counts, codes and party codes only.
function log(ev, fields = {}) { process.stdout.write(JSON.stringify({ t: new Date().toISOString(), ev, ...fields }) + '\n'); }

// `rpc` is { resolve(token), startTrial(token) } (lib.cachedResolver in production, a stub in the tests).
function createRelay({ rpc, allowedOrigins = [], now = Date.now, randomInt, maxClients = lib.MAX_CLIENTS, viewEveryMs = VIEW_EVERY_MS, quiet = false,
  maxViewersPerParty = lib.MAX_VIEWERS_PER_PARTY, maxViewers = lib.MAX_VIEWERS, maxAutos = lib.MAX_AUTOS,
  claimEnabled = process.env.RELAY_CLAIM === 'on' } = {}) {
  let bytesSent = 0;                         // bytes of views sent since start (health)
  const parties = new Map();                 // code → Party
  let viewerTotal = 0;                       // viewers across every party (the global cap)
  const autos = new lib.AutoIndex();         // auto mode: every auto member, by character (no party)
  const clients = new Set();
  const limiter = new lib.FailLimiter();
  const say = quiet ? () => {} : log;

  const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const fail = (ws, code, closeCode = 4400) => { send(ws, { type: 'error', code }); ws.close(closeCode, code); };

  function newParty() {
    for (let i = 0; i < 20; i++) {
      const code = lib.makeCode(randomInt);
      if (!parties.has(code)) { const p = new lib.Party(code, now()); parties.set(code, p); return p; }
    }
    return null;
  }

  function leave(ws) {
    clients.delete(ws);
    if (ws.viewerOf) {
      const vp = ws.viewerOf;
      ws.viewerOf = null;
      if (vp.viewers.delete(ws)) viewerTotal--;
      say('leave', { viewer: true, party: vp.code, viewers: vp.viewers.size });
      return;
    }
    if (ws.auto) { autos.remove(ws.auto); ws.auto = null; say('leave', { auto: true, members: autos.size }); return; }
    const p = ws.party;
    if (!p) return;
    ws.party = null;
    if (p.members.get(ws.memberKey)?.ws === ws) p.remove(ws.memberKey, now());
    say('leave', { party: p.code, members: p.members.size });
  }

  // A new auto character over the cap is refused; a reconnect of one already connected replaces its entry and is always allowed.
  const autoFull = (character) => autos.size >= maxAutos && !autos.get(character);

  async function onHello(ws, msg, ip) {
    const h = lib.validateHello(msg);
    if (!h.ok) { limiter.fail(ip, now()); return fail(ws, h.code); }
    const { hello } = h;

    // Viewer mode: no account, no RPC. The code is the only key, so an unknown code counts against the IP like a member's.
    if (hello.viewer) {
      const vp = parties.get(hello.party);
      if (!vp) { limiter.fail(ip, now()); return fail(ws, 'no_party', 4404); }
      if (vp.viewers.size >= maxViewersPerParty || viewerTotal >= maxViewers) return fail(ws, 'busy', 1013);
      vp.viewers.add(ws); viewerTotal++;
      ws.viewerOf = vp; ws.isViewer = true; ws.helloed = true;
      clearTimeout(ws.helloTimer);
      send(ws, { type: 'welcome', viewer: true, party: vp.code });
      say('join', { viewer: true, party: vp.code, viewers: vp.viewers.size });
      return;
    }

    // Cap (1.4.0): checked before any RPC so a full relay spends nothing on a hello it will refuse.
    if (hello.auto && autoFull(hello.character)) return fail(ws, 'relay_full', 4503);

    let identity;
    try { identity = await rpc.resolve(hello.token); } catch { return fail(ws, 'unavailable', 1013); }
    if (!identity) { limiter.fail(ip, now()); say('hello_rejected', { why: 'unknown_session' }); return fail(ws, 'unknown_session', 4401); }
    if (ws.readyState !== 1) return;

    // Ownership: the session's account must hold this character, or anyone could claim a group member's name (auto mode
    // trusts the names the game reports; this is the other half). FAIL CLOSED for auto mode: when the lookup itself
    // errors (network, Supabase down) an auto hello is refused ('unavailable', the client retries), because letting it
    // through would let a spoofed name in exactly when we cannot check. FAIL OPEN for a code party: the code is the
    // opt-in and the party worked before this check existed, so an outage must not take parties down; logged.
    // A guest link has no account to own anything, so a guest in a code party is not checked (auto mode asks the RPC,
    // which answers for the session's own discord id and refuses a guest without one).
    // A raidmimic.com player (no guild) in a code party is not checked either (the guild lead, 2026-12-15: other guilds
    // joining a party for one raid night should not have to register each character first). The code is the opt-in, as
    // for a guest; auto mode still checks every player, because there the game's raid list decides who sees whom.
    let viaClaim = false;
    if (hello.auto || (identity.scope !== 'guest' && identity.scope !== 'player')) {
      let owned;
      try { owned = await rpc.owns(hello.token, hello.character); }
      catch {
        if (hello.auto) return fail(ws, 'unavailable', 1013);
        say('owns_unavailable', { mode: 'code', open: true });
        owned = true;
      }
      // Auto-claim (1.4.0): a raidmimic.com player whose character the database does not hold yet claims it by playing it.
      // Not exclusive (two players may hold one name) and capped per player inside the RPC. Fail closed on an error.
      // OFF unless RELAY_CLAIM=on (Lashing, 2026-12-16): nothing proves a claimed name is really yours, so a claimant could
      // list a raid's members and be matched with them. It stays off until a proof of ownership is chosen (Decision Desk).
      if (!owned && claimEnabled && hello.auto && identity.scope === 'player' && typeof rpc.claim === 'function') {
        try { owned = await rpc.claim(hello.token, hello.character); }
        catch { return fail(ws, 'unavailable', 1013); }
        if (owned) { viaClaim = true; say('claim', { auto: true }); }
      }
      if (!owned) { limiter.fail(ip, now()); say('hello_rejected', { why: 'not_your_character', auto: hello.auto }); return fail(ws, 'not_your_character', 4403); }
      if (ws.readyState !== 1) return;
    }

    // Auto mode: no party. One entry per character; a second connection of the same character replaces the first.
    if (hello.auto) {
      if (autoFull(hello.character)) return fail(ws, 'relay_full', 4503);
      const t = now();
      const member = lib.memberFrom(identity, hello.token, hello.character, t);
      const existing = autos.get(member.character);
      // A raidmimic.com player's hold on a name is WEAK: their characters come from uploaded files (hub_characters 'claimed')
      // or a claim, and neither proves the name is theirs (Lashing re-trial, 2026-12-16). A guild member's is strong.
      const weak = viaClaim || identity.scope === 'player';
      // Another ACCOUNT never takes a live connection over (Lashing, 2026-12-16): only the same account (a reconnect), a dead
      // socket, or a strong holder replacing a weak one. So a squatter can never lock a guild member out of their own name.
      // Otherwise the newcomer is refused and its client retries; the live holder keeps the name.
      if (existing && existing.key !== member.key && existing.ws.readyState === 1 && !(existing.weak && !weak)) {
        say('hello_rejected', { why: 'character_in_use', auto: true });
        return fail(ws, 'character_in_use', 4409);
      }
      const acct = member.key.slice(0, member.key.lastIndexOf(':') + 1);
      let held = 0;
      for (const e of autos.byName.values()) if (e !== existing && e.key.startsWith(acct)) held++;
      if (held >= lib.MAX_AUTOS_PER_ACCOUNT) {
        say('hello_rejected', { why: 'too_many_characters', auto: true });
        return fail(ws, 'too_many_characters', 4429);
      }
      if (existing) { send(existing.ws, { type: 'error', code: 'replaced' }); existing.ws.close(4000, 'replaced'); leave(existing.ws); }
      ws.auto = autos.add({ ...member, ws, viaClaim, weak, joinedAt: t });
      ws.helloed = true;
      clearTimeout(ws.helloTimer);
      send(ws, { type: 'welcome', auto: true, party: null, tier: lib.memberTier(member, t), member: member.character });
      say('join', { auto: true, members: autos.size, agent: hello.agentVersion });
      return;
    }

    // Creating a party starts the creator's one 14-day trial when they have never had one (idempotent in the RPC).
    if (hello.create && identity.tier === 'free' && !identity.trial_ends_at && identity.player_id) {
      try {
        await rpc.startTrial(hello.token);
        identity = (await rpc.resolve(hello.token)) || identity;
      } catch { /* a trial that could not start leaves the creator on free; the party still works */ }
    }

    const t = now();
    const member = lib.memberFrom(identity, hello.token, hello.character, t);
    let party;
    if (hello.create) {
      party = newParty();
      if (!party) return fail(ws, 'busy', 1013);
    } else {
      party = parties.get(hello.party);
      if (!party) { limiter.fail(ip, t); return fail(ws, 'no_party', 4404); }
    }
    const existing = party.members.get(member.key);
    if (existing) { send(existing.ws, { type: 'error', code: 'replaced' }); existing.ws.close(4000, 'replaced'); leave(existing.ws); }
    else if (!party.canJoin(member, t)) return fail(ws, 'party_full', 4409);

    party.add({ ...member, ws });
    ws.party = party; ws.memberKey = member.key; ws.helloed = true;
    clearTimeout(ws.helloTimer);
    send(ws, { type: 'welcome', party: party.code, tier: party.tier(t), member: member.character });
    say('join', { party: party.code, members: party.members.size, tier: party.tier(t), created: hello.create, agent: hello.agentVersion });
  }

  function onMessage(ws, data, ip) {
    if (ws.isViewer) return;                      // a viewer only watches: every message is ignored (not even parsed), none is a failure
    const msg = lib.parseFrame(data);
    if (!ws.helloed) {
      if (ws.helloing) return;                                  // a second message while the first resolves is ignored
      if (!msg) { limiter.fail(ip, now()); return fail(ws, 'bad_hello'); }
      ws.helloing = true;
      onHello(ws, msg, ip).catch(() => { try { ws.close(1011); } catch { /* gone */ } });
      return;
    }
    if (!msg) return;                                          // a bad frame is dropped, not echoed, not fatal
    const t = now();
    if (msg.type === 'pub') {
      const v = lib.validatePub(msg, t, ws.auto ? ws.auto.character : ws.party.members.get(ws.memberKey)?.character);
      if (v.ok) { if (ws.auto) autos.ingest(ws.auto, v.pub, t); else ws.party.ingest(ws.memberKey, v.pub, t); }
    } else if (msg.type === 'history') {
      if (ws.auto) return send(ws, { type: 'error', code: 'no_history' });   // history belongs to code parties
      if (ws.party.tier(t) === 'free') return send(ws, { type: 'error', code: 'tier' });
      send(ws, { type: 'history', party: ws.party.code, frames: ws.party.history });
    } else if (msg.type === 'bye') {
      ws.close(1000, 'bye');
    }
  }

  function onConnection(ws, req) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    const ip = xff.length ? xff[xff.length - 1] : (req.socket.remoteAddress || 'unknown');   // the nearest proxy's entry
    if (clients.size >= maxClients) { send(ws, { type: 'error', code: 'busy' }); return ws.close(1013, 'busy'); }
    if (limiter.blocked(ip, now())) { send(ws, { type: 'error', code: 'slow_down' }); return ws.close(4429, 'slow_down'); }
    clients.add(ws);
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (data) => onMessage(ws, data, ip));
    ws.on('close', () => { clearTimeout(ws.helloTimer); leave(ws); });
    ws.on('error', () => {});
    ws.helloTimer = setTimeout(() => { if (!ws.helloed) fail(ws, 'hello_timeout', 4408); }, HELLO_WITHIN_MS);
  }

  // Every tick: one view per party (stringified once), history, then expiry.
  // A party that ends (empty past its grace) takes its viewers with it: they never kept it alive.
  function endParty(code, p) {
    parties.delete(code);
    for (const v of [...p.viewers]) { send(v, { type: 'error', code: 'party_ended' }); v.close(4410, 'party_ended'); leave(v); }
    say('party_end', { party: code });
  }

  function tick() {
    const t = now();
    for (const [code, p] of parties) {
      if (p.expired(t)) { endParty(code, p); continue; }
      if (!p.members.size && !p.viewers.size) continue;
      if (p.members.size) p.sampleHistory(t);
      const view = p.view(t);                                   // built once; a viewer's copy only drops the trial date
      if (p.members.size) {
        const body = JSON.stringify(view);
        const len = Buffer.byteLength(body);
        for (const m of p.members.values()) if (m.ws.readyState === 1) { m.ws.send(body); bytesSent += len; }
      }
      if (p.viewers.size) {
        const body = JSON.stringify({ ...view, trial_ends_at: null });
        const len = Buffer.byteLength(body);
        // A browser that stops reading is skipped, not queued for: views are replaced every tick anyway.
        for (const v of p.viewers) if (v.readyState === 1 && v.bufferedAmount < VIEWER_BACKLOG_MAX) { v.send(body); bytesSent += len; }
      }
    }
    // An auto entry silent for AUTO_IDLE_MS gives its slot back (a dead client or a squatter; a live Mimic sends every 2 s).
    for (const e of autos.byName.values()) {
      if (t - (e.lastPubAt || e.joinedAt || t) <= lib.AUTO_IDLE_MS) continue;
      send(e.ws, { type: 'error', code: 'idle' });
      try { e.ws.close(4408, 'idle'); } catch { /* gone */ }
      leave(e.ws);
    }
    // Auto members: a view per member (each one's mutual set differs), computed from the one index.
    for (const e of autos.byName.values()) {
      if (e.ws.readyState !== 1) continue;
      const body = JSON.stringify(autos.view(e, t));
      e.ws.send(body);
      bytesSent += Buffer.byteLength(body);
    }
  }

  function heartbeat(clientSet = clients) {
    for (const ws of clientSet) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* closing */ }
    }
  }

  const originOk = (req) => {
    if (!allowedOrigins.length) return true;
    const o = req.headers.origin;
    return !o || allowedOrigins.includes(o);                    // Mimic is not a browser and sends no Origin
  };

  function health() {
    return { ok: true, version: VERSION, parties: parties.size, clients: clients.size, auto: autos.size,
      autos: autos.size, auto_cap: maxAutos, near_cap: autos.size >= maxAutos * 0.8, bytes_sent: bytesSent };
  }

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return res.end(JSON.stringify(health()));
    }
    res.writeHead(404); res.end();
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: { threshold: 512 } });
  server.on('upgrade', (req, socket, head) => {
    const path = String(req.url || '').split('?')[0];
    if (path !== '/v1/party') { socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); return socket.destroy(); }
    if (!originOk(req)) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return socket.destroy(); }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, req));
  });

  const timers = [];
  function start(port, host) {
    timers.push(setInterval(tick, viewEveryMs), setInterval(() => heartbeat(), PING_EVERY_MS), setInterval(() => {
      for (const [code, p] of parties) if (p.expired(now())) endParty(code, p);
    }, SWEEP_EVERY_MS));
    timers.forEach((x) => x.unref && x.unref());
    return new Promise((resolve) => server.listen(port, host, () => resolve(server.address().port)));
  }

  async function stop(reason = 'restart') {
    timers.forEach(clearInterval);
    for (const ws of clients) { try { send(ws, { type: 'bye', reason }); ws.close(1001, reason); } catch { /* gone */ } }
    await new Promise((r) => setTimeout(r, 200));
    for (const ws of clients) { try { ws.terminate(); } catch { /* gone */ } }
    wss.close();
    await new Promise((r) => server.close(() => r()));
  }

  return { server, start, stop, tick, heartbeat, health, parties, autos, clients };
}

async function main() {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) { log('boot_failed', { why: 'SUPABASE_URL and SUPABASE_ANON_KEY are required' }); process.exit(1); }
  const rpc = lib.cachedResolver(lib.supabaseRpc({ url, anonKey }));
  const allowedOrigins = String(process.env.RELAY_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const relay = createRelay({ rpc, allowedOrigins });
  const port = await relay.start(Number(process.env.PORT) || 8080, '0.0.0.0');
  log('listening', { port, version: VERSION });
  let stopping = false;
  const shutdown = (sig) => {
    if (stopping) return;
    stopping = true;
    log('shutdown', { sig });
    relay.stop('restart').then(() => process.exit(0), () => process.exit(1));
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (require.main === module) main();
module.exports = { createRelay };
