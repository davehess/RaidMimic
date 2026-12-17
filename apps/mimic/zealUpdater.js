// zealUpdater.js — keep CoastalRedwood/Zeal current without hand file-ops.
//
// Why this exists: on the Steam Deck (and honestly on Windows too) the manual
// Zeal update dance — download zeal_v[#].zip, unzip, drag Zeal.asi into the
// client folder, drag uifiles/ over the top — is exactly the kind of file
// shuffling that's miserable in Desktop Mode on a handheld. Mimic already owns
// the EQ client folder for UI Studio, so it can do this for the user: fetch the
// latest release, back up what's there, and drop the new files in place.
//
// Scope, deliberately narrow (mirrors the official Quarm.Guide steps):
//   • install the top-level  Zeal.asi
//   • merge everything under  uifiles/**
//   • touch nothing else in the zip (readme/license/etc.) and nothing else in
//     the EQ folder — every replaced file gets a timestamped .bak first.
//
// The download/unzip/backup machinery is shared with uiPacks.js via ghDownload.

const fs   = require('fs');
const path = require('path');
const { httpsGet, unzip, backupAndWriteBinary } = require('./ghDownload');

// Where Zeal comes from (cfg.zealSource). 'official' is CoastalRedwood's latest
// release, everyone's default. Guild builds ('g:<id>') come from the guild's own configuration, never from this
// file (the guild lead: "don't hardcode the ... zeal into this" — Mimic is shared and the repo is public). The bot holds the list, the local agent serves it
// as guildZealBuilds on /api/state, Mimic keeps the last list it saw in cfg.zealGuildBuilds, and every call here takes it as `guild`. Each entry is a rolling
// GitHub release (repo + tag) the guild rebuilds on every push, e.g. a test build with every tag branch merged
// onto the current Zeal (the guild lead, 2026-10-01: "build the option into mimic to pull my zeal repo's build as
// an option"; DECISIONS §117) and a tested build of the latest release plus the few fixes the guild has run.
// The old fixed names 'test' and 'wolfpack' still read as 'g:test' and 'g:wolfpack'. Anything else reads as 'official'.
// 'zeal15' (the guild lead, 2026-11-08: "should be stable, then 1.5.0, then ours that are updated off of 1.5"):
// CoastalRedwood's newest 1.5.x release, alpha included. /releases/latest skips prereleases, so this reads the list
// (newest first) and takes the first v1.5 tag. Once 1.5.0 is final, Stable and this one land on the same build.
// The guild's test build is rebased on 1.5 (2026-11-06); a guild build can be marked hidden in the list, so Settings
// stops offering it, but a Mimic already set to it keeps getting it.
// 'pre' (the guild lead, 2026-12-01: "include the latest release, if there's a later beta or alpha tagged release, then the
// latest Test Zeal we're doing"): CoastalRedwood's newest beta / alpha, offered only while it is NEWER than the latest
// final release (pickPre). With none newer it installs the latest final, so a Mimic left on it never strands. It replaces
// the fixed "Zeal 1.5.0" choice; a saved 'zeal15' reads as 'pre' (_zealSource).
const UPSTREAM_LIST = 'https://api.github.com/repos/CoastalRedwood/Zeal/releases?per_page=30';
const ZEAL_SOURCES = {
  official: { api: 'https://api.github.com/repos/CoastalRedwood/Zeal/releases/latest' },
  pre:      { list: UPSTREAM_LIST, pre: true },
};
const _isPre = (r) => !!(r && (r.prerelease || /(?:alpha|beta|rc)/i.test(String(r.tag_name || ''))));
// From a GitHub releases list: { stable, pre } — the newest final release, and the newest beta / alpha published after it
// (null when there is none newer). Drafts never count. Pure.
function pickPre(releases) {
  const t = r => Date.parse(r.published_at || r.created_at || '') || 0;
  const live = (Array.isArray(releases) ? releases : []).filter(r => r && !r.draft).sort((a, b) => t(b) - t(a));
  const stable = live.find(r => !_isPre(r)) || null;
  const pre = live.find(r => _isPre(r) && (!stable || t(r) > t(stable))) || null;
  return { stable, pre };
}
// One line about a release for Settings, from its notes: the first paragraph, markdown and commit hashes dropped, and
// when it opens "<what it is>: <what is in it>", only what is in it. '' when there are no notes. Pure.
function releaseSummary(body) {
  const para = String(body || '').replace(/\r/g, '').trim().split(/\n\s*\n/)[0] || '';
  let s = para.replace(/[#*_`>]/g, '').replace(/\s*\((?:commit\s+)?[0-9a-f]{7,40}\)/gi, '').replace(/\s+/g, ' ').trim();
  const colon = s.indexOf(': ');
  if (colon > 0 && colon < 80) s = s.slice(colon + 2);
  if (!s) return '';
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return s.length > 220 ? s.slice(0, 217).replace(/\s+\S*$/, '') + '…' : s;
}
// The watch list (the guild lead, 2026-11-15, "Watch list" pick): saved sources beyond the built-in ones. Each is
// { id, label, repo: 'owner/name', mode: 'newest' | 'pinned' | 'pre', pin }. A source named 'w:<id>' picks from
// the saved list; an unknown id (a removed entry) reads as 'official', same as any unknown name.
const WATCH_MODES = ['newest', 'pinned', 'pre'];
// A segment of only dots ("..") is not a GitHub name and would walk the API path (Tribunal, Lashing, 2026-12-10).
const _REPO_RE = /^(?!\.+\/)[A-Za-z0-9_.-]{1,64}\/(?!\.+$)[A-Za-z0-9_.-]{1,100}$/;
function cleanWatch(list) {
  const seen = new Set(), out = [];
  for (const w of Array.isArray(list) ? list : []) {
    if (!w || typeof w !== 'object') continue;
    const id = String(w.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
    const repo = String(w.repo || '').trim();
    if (!id || seen.has(id) || !_REPO_RE.test(repo)) continue;
    const mode = WATCH_MODES.includes(w.mode) ? w.mode : 'newest';
    const pin = String(w.pin || '').trim().slice(0, 80);
    if (mode === 'pinned' && !pin) continue;               // a pin with no tag names nothing
    seen.add(id);
    out.push({ id, label: String(w.label || repo).trim().slice(0, 60) || repo, repo, mode, pin });
  }
  return out.slice(0, 12);
}
// Guild builds (see the header): { id, label, repo, tag, prefix, note, hidden } from the guild's configuration. `hidden`
// = not offered in Settings, still resolved for a Mimic already set to it. Pure.
function cleanGuildBuilds(list) {
  const seen = new Set(), out = [];
  for (const g of Array.isArray(list) ? list : []) {
    if (!g || typeof g !== 'object') continue;
    const id = String(g.id || '');
    const repo = String(g.repo || '').trim();
    const tag = String(g.tag || '').trim();
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(id) || seen.has(id) || !_REPO_RE.test(repo) || !/^[A-Za-z0-9._-]{1,80}$/.test(tag)) continue;
    seen.add(id);
    const prefix = String(g.prefix || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16)
                || id.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'build';
    out.push({
      id, repo, tag, prefix,
      label: String(g.label || '').trim().slice(0, 120) || repo,
      note: String(g.note || '').trim().slice(0, 220),
      hidden: g.hidden === true,
    });
    if (out.length >= 8) break;
  }
  return out;
}
// A guild source is always kept by name, even when `guild` is empty or lacks it: the list may simply not have loaded yet
// (a cold start before the agent has spoken), and dropping the choice would silently move a member to official.
function _zealSource(name, watch, guild) {
  if (name === 'zeal15') return 'pre';   // the old fixed "Zeal 1.5.0" choice (2026-11-08) is now the beta / alpha choice
  if (Object.prototype.hasOwnProperty.call(ZEAL_SOURCES, name)) return name;
  const n = String(name || '');
  if (n === 'test' || n === 'wolfpack') return 'g:' + n;   // the old fixed names
  if (/^g:[A-Za-z0-9_-]{1,24}$/.test(n)) return n;
  const m = /^w:(.+)$/.exec(n);
  if (m && cleanWatch(watch).some(w => w.id === m[1])) return n;
  return 'official';
}

// Which release a watch-list entry takes, from a GitHub releases list. Pure (no network):
//   newest — the newest FINAL release (what /releases/latest returns)
//   pre    — the newest release of any kind, pre-releases included
//   pinned — exactly this tag ("v1.5.0" and "1.5.0" are the same pin); null when it is not there
// Drafts never count. "Newest" is by publish time, so a list that arrives in any order picks the same release.
function pickRelease(releases, { mode, pin } = {}) {
  const live = (Array.isArray(releases) ? releases : []).filter(r => r && !r.draft);
  const t = r => Date.parse(r.published_at || r.created_at || '') || 0;
  const byNew = live.map((r, i) => ({ r, i })).sort((a, b) => (t(b.r) - t(a.r)) || (a.i - b.i)).map(x => x.r);
  if (mode === 'pre') return byNew[0] || null;
  if (mode === 'pinned') {
    const want = String(pin || '').trim().replace(/^v/i, '').toLowerCase();
    return want ? (live.find(r => String(r.tag_name || '').replace(/^v/i, '').toLowerCase() === want) || null) : null;
  }
  return byNew.find(r => !r.prerelease) || null;
}

// A guild build's release keeps one tag, so the build is named from the release itself, the label Zeal's own options
// window shows. The text in the LAST parentheses of the release name: a bare commit hash becomes "<prefix>-<7 hex>"
// ("test-all (0a2e25d)" → testall-0a2e25d); a dashed label is taken as it stands ("... (wolfpack-12-0a2e25d)", what
// `/zeal version` prints in game). Then target_commitish, then the asset's upload time, so a new build always reads as new.
function _buildTag(rel, zip, prefix) {
  const parens = [...String((rel && rel.name) || '').matchAll(/\(([^()]*)\)/g)];
  const inner = parens.length ? parens[parens.length - 1][1].trim() : '';
  if (/^[0-9a-f]{7,40}$/i.test(inner)) return prefix + '-' + inner.slice(0, 7).toLowerCase();
  if (/^[a-z0-9]+(-[a-z0-9]+)+$/i.test(inner)) return inner.toLowerCase();
  const commitish = String((rel && rel.target_commitish) || '');
  if (/^[0-9a-f]{7,40}$/i.test(commitish)) return prefix + '-' + commitish.slice(0, 7).toLowerCase();
  return prefix + '-' + String((zip && (zip.updated_at || zip.id)) || (rel && rel.published_at) || 'unknown');
}
// A watch entry pinned to one tag (the guild lead, 2026-12-08: "one unlisted so mimic can still update it for me"): a
// rolling release keeps its tag while its build changes, so the tag alone never reads as new. When the release name ends
// in a dashed build label ("... (wolfpack-alpha-3-0a2e25d)"), that label is the version. A bare commit hash in the last
// parentheses ("test-wolfpack-next (7e2a8b2)", the fork's test builds; the guild lead, 2026-12-10: "the zeal version
// doesn't show a new one updated") becomes "<tag>-<hash>", so a rebuild under the same tag reads as new. Otherwise the tag.
function _pinnedTag(rel) {
  const tag = (rel && rel.tag_name) || null;
  const parens = [...String((rel && rel.name) || '').matchAll(/\(([^()]*)\)/g)];
  const inner = parens.length ? parens[parens.length - 1][1].trim() : '';
  if (/^[a-z0-9]+(-[a-z0-9]+)+$/i.test(inner)) return inner.toLowerCase();
  if (tag && /^[0-9a-f]{7,40}$/i.test(inner)) return tag + '-' + inner.slice(0, 7).toLowerCase();
  return tag;
}
const _testBuildTag = (rel, zip) => _buildTag(rel, zip, 'testall');
const _wolfpackBuildTag = (rel, zip) => _buildTag(rel, zip, 'wolfpack');

// Map a zip entry to its destination under the EQ client folder, or null to
// skip it. Handles both flat zips and zips nested under a top-level folder:
//   <anything>/Zeal.asi            → <eqDir>/Zeal.asi
//   <anything>/uifiles/<rest...>   → <eqDir>/uifiles/<rest...>
// Everything else (readme, license, loose extras) is intentionally ignored.
function _destFor(eqDir, entryName) {
  const parts = entryName.split(/[\\/]/).filter(Boolean);
  if (parts.some(p => p === '..')) return null;             // path-traversal guard
  const base = parts[parts.length - 1];
  const uiIdx = parts.findIndex(p => p.toLowerCase() === 'uifiles');
  if (uiIdx >= 0 && uiIdx < parts.length - 1) {
    // uifiles/default is the stock UI EverQuest itself ships. A Zeal zip must never overwrite it (the guild
    // lead, 2026-11-15, "defaultfix: Yes"): a changed stock skin is what a member's game falls back to.
    if (parts[uiIdx + 1].toLowerCase() === 'default' && uiIdx + 1 < parts.length - 1) return null;
    return path.join(eqDir, 'uifiles', ...parts.slice(uiIdx + 1));
  }
  if (base.toLowerCase() === 'zeal.asi' && uiIdx < 0) {
    return path.join(eqDir, 'Zeal.asi');
  }
  return null;
}

// ── Public API ──────────────────────────────────────────────────────────────

// The releases of one owner/repo, newest first, for Settings to offer as pins (the guild lead, 2026-12-10: "pull the
// releases in by author/zeal"). Only releases with a .zip asset, since nothing else can be installed. Drafts never count.
async function listReleases(repo) {
  const r = String(repo || '').trim();
  if (!_REPO_RE.test(r)) throw new Error('type the repository as owner/repo');
  const list = await httpsGet('https://api.github.com/repos/' + r + '/releases?per_page=30', { json: true });
  const t = x => Date.parse(x.published_at || x.created_at || '') || 0;
  return (Array.isArray(list) ? list : [])
    .filter(x => x && !x.draft && x.tag_name && Array.isArray(x.assets) && x.assets.some(a => /\.zip$/i.test(a.name)))
    .sort((a, b) => t(b) - t(a))
    .map(x => ({ tag: x.tag_name, name: x.name || x.tag_name, prerelease: !!x.prerelease, publishedAt: x.published_at || null }));
}

// Fetch the latest release metadata from `source` ('official' | 'pre' | 'w:<id>' | 'g:<id>'). Picks the
// zeal_v*.zip asset (falls back to any .zip). Network-only, no disk writes. A 'g:<id>' the guild list does not
// hold is an error, never official: a member on a guild build must not be moved to another Zeal by a missing list.
async function checkLatest(source, watch, guild) {
  const src = _zealSource(source, watch, guild);
  const w = src.startsWith('w:') ? cleanWatch(watch).find(x => 'w:' + x.id === src) : null;
  const g = src.startsWith('g:') ? cleanGuildBuilds(guild).find(x => 'g:' + x.id === src) : null;
  if (src.startsWith('g:') && !g) {
    throw new Error('your guild does not offer that Zeal build (or Mimic has not heard from the bot yet) — pick another in Settings');
  }
  const def = w || g ? null : ZEAL_SOURCES[src];
  let rel;
  if (g) {
    rel = await httpsGet('https://api.github.com/repos/' + g.repo + '/releases/tags/' + encodeURIComponent(g.tag), { json: true });
  } else if (w) {
    const list = await httpsGet('https://api.github.com/repos/' + w.repo + '/releases?per_page=30', { json: true });
    rel = pickRelease(list, w);
    if (!rel) throw new Error(w.mode === 'pinned' ? 'no release tagged ' + w.pin + ' in ' + w.repo : 'no matching release in ' + w.repo);
  } else if (def.pre) {
    const p = pickPre(await httpsGet(def.list, { json: true }));
    rel = p.pre || p.stable;
    if (!rel) throw new Error('no Zeal release found');
  } else {
    rel = await httpsGet(def.api, { json: true });
  }
  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const zip = assets.find(a => /^zeal_v.*\.zip$/i.test(a.name))
           || assets.find(a => /\.zip$/i.test(a.name));
  if (!zip || !zip.browser_download_url) {
    throw new Error(w ? w.repo + ' has no .zip on that release' : g ? g.label + ' has no .zip yet'
      : src === 'pre' ? 'the newest Zeal beta has no .zip yet'
      : 'latest Zeal release has no .zip asset');
  }
  return {
    source:      src,
    tag:         g ? _buildTag(rel, zip, g.prefix) : w && w.mode === 'pinned' ? _pinnedTag(rel) : (rel.tag_name || null),
    name:        rel.name || rel.tag_name || null,
    htmlUrl:     rel.html_url || null,
    publishedAt: rel.published_at || null,
    assetName:   zip.name,
    assetUrl:    zip.browser_download_url,
    assetSize:   zip.size || 0,
  };
}

// What Settings shows beside the three fixed choices, fetched together and failing apart (a part that cannot be read is
// null and the row still works):
//   stable — { tag } of the newest final release
//   pre    — { tag } of a newer beta / alpha, or null when there is none (Settings then hides that row)
//   guild  — [{ id, tag, summary }] one per build the guild OFFERS (not hidden) that could be read; tag is the build
//            label, summary '' when its notes say nothing usable. One that cannot be read is left out.
// Network only, nothing written.
async function sourcesInfo(guild) {
  const offered = cleanGuildBuilds(guild).filter(g => !g.hidden);
  const [up, rels] = await Promise.all([
    httpsGet(UPSTREAM_LIST, { json: true }).catch(() => null),
    Promise.all(offered.map(g =>
      httpsGet('https://api.github.com/repos/' + g.repo + '/releases/tags/' + encodeURIComponent(g.tag), { json: true }).catch(() => null))),
  ]);
  const p = Array.isArray(up) ? pickPre(up) : null;
  const out = [];
  offered.forEach((g, i) => {
    const rel = rels[i];
    if (!rel || !rel.tag_name) return;
    const zip = Array.isArray(rel.assets) ? rel.assets.find(a => /\.zip$/i.test(a.name)) : null;
    out.push({ id: g.id, tag: _buildTag(rel, zip, g.prefix), summary: releaseSummary(rel.body) });
  });
  return {
    stable: p && p.stable ? { tag: p.stable.tag_name || null } : null,
    pre: p && p.pre ? { tag: p.pre.tag_name || null } : null,
    upstreamRead: !!p,
    guild: out,
  };
}

// Report what's installed locally, without touching the network.
//   installedTag — the tag we last installed (null if we never have / unknown)
//   hasZealAsi   — a Zeal.asi already sits in the folder (manual install, tag unknown)
function localStatus(eqDir, installedTag) {
  const dir = String(eqDir || '').trim();
  const hasZealAsi = !!dir && fs.existsSync(path.join(dir, 'Zeal.asi'));
  return { eqDir: dir || null, hasZealAsi, installedTag: installedTag || null };
}

// Download the release zip and install Zeal.asi + uifiles/ into eqDir, backing
// up every replaced file. Returns { ok, tag, written:[], backedUp:[] }.
// `release` may be passed in (from a prior checkLatest) to avoid a second fetch;
// otherwise `source` picks where to fetch from.
async function install(eqDir, { release, source, watch, guild } = {}) {
  const dir = String(eqDir || '').trim();
  if (!dir) throw new Error('no EverQuest folder set');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error('EverQuest folder not found: ' + dir);
  }
  const rel = release || await checkLatest(source, watch, guild);
  const buf = await httpsGet(rel.assetUrl, { json: false });
  const entries = unzip(buf);
  const written = [], backedUp = [];
  let installedAsi = false;
  for (const e of entries) {
    const dest = _destFor(dir, e.name);
    if (!dest) continue;
    const bak = backupAndWriteBinary(dest, e.data, 'zeal');
    written.push(path.relative(dir, dest));
    if (bak) backedUp.push(path.relative(dir, bak));
    if (path.basename(dest).toLowerCase() === 'zeal.asi') installedAsi = true;
  }
  if (!installedAsi) {
    throw new Error('release zip contained no Zeal.asi — nothing installed');
  }
  return { ok: true, tag: rel.tag, name: rel.name, written, backedUp };
}

// ── Account sync of the watch list + chosen source (kind 'zeal' on the agent's /api/settings) ──────────────────────────
// Pure: decides what Mimic does with the server's copy. local = { watch, source, syncAt }, server = { watch, source,
// updated_at } or null (nothing stored). Returns { action: 'adopt' | 'push' | 'none', next } where next = { watch, source,
// syncAt } is what the local config becomes (adopt) or what to send with its stamp (push). Newer stamp wins; an unstamped
// PC with nothing saved takes the server's copy. Bad server data changes nothing. Never installs anything.
const _ts = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? t : null; };
function mergeZealSync(local, server, guild) {
  const watch = cleanWatch(local && local.watch);
  const source = _zealSource(local && local.source, watch, guild);
  const lAt = local && local.syncAt ? _ts(local.syncAt) : null;
  const lHasData = watch.length > 0 || source !== 'official';
  const keep = { action: 'none', next: { watch, source, syncAt: lAt != null ? local.syncAt : null } };
  const push = () => ({ action: 'push', next: { watch, source, syncAt: lAt != null ? local.syncAt : new Date().toISOString() } });
  if (server == null) return lHasData ? push() : keep;
  if (typeof server !== 'object' || !Array.isArray(server.watch) || typeof server.source !== 'string' || _ts(server.updated_at) == null) return keep;
  const sAt = _ts(server.updated_at);
  const sWatch = cleanWatch(server.watch);
  const sSource = _zealSource(server.source, sWatch, guild);
  const adopt = () => ({ action: 'adopt', next: { watch: sWatch, source: sSource, syncAt: server.updated_at } });
  if (lAt == null) return lHasData ? push() : adopt();
  if (sAt > lAt) return adopt();
  if (sAt < lAt) return push();
  return keep;
}

module.exports = { mergeZealSync, pickPre, releaseSummary, sourcesInfo, pickRelease, listReleases, cleanWatch, cleanGuildBuilds, _buildTag, _pinnedTag, WATCH_MODES, checkLatest, localStatus, install, _destFor, ZEAL_SOURCES, _zealSource, _testBuildTag, _wolfpackBuildTag };
