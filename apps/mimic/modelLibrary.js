'use strict';
// Character models for the Models window: the 14 playable races x 2 genders, in the game's "old" (classic) and
// "new" (Luclin) looks, built on THIS PC from the player's own EverQuest folder.
//
// Nothing here ships game art. The project keeps client art out of the repo and the website (DECISIONS §220);
// the models are converted from the .s3d archives already in the player's EQ folder, by LanternExtractor (MIT,
// github.com/LanternEQ/LanternExtractor), into glTF files cached under Mimic's own data folder. Nothing is uploaded.
//
// LanternExtractor is not bundled (35 MB). It is downloaded the first time someone opens a model, from its GitHub
// release, and refused unless the zip matches the pinned SHA-256 below. Windows only for now: the release has a
// Linux build too, but the Deck channel has not been tried.
//
// Known gaps (first version):
//   - the new models come out of the archives with no animations (their idle/walk data is not in the per-race
//     archives), so the window poses their arms instead; the old models carry their own animations;
//   - Vah Shir did not exist before Luclin, so their "old" model is the first Vah Shir model (global7_chr).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { execFile } = require('child_process');

const LANTERN = {
  version: '0.1.7',
  url: 'https://github.com/LanternEQ/LanternExtractor/releases/download/0.1.7/LanternExtractor-0.1.7.win-x64.zip',
  sha256: '9d9d558a9bb7f58b2ad7ddee6c27ff01ccd80bcf73687c30a5f1b8149a508f0c',
};

// Race ids are the game's own (the Quarmy export's Race column uses them too).
const RACES = [
  { id: 1, name: 'Human', code: 'hu' },
  { id: 2, name: 'Barbarian', code: 'ba' },
  { id: 3, name: 'Erudite', code: 'er' },
  { id: 4, name: 'Wood Elf', code: 'el' },
  { id: 5, name: 'High Elf', code: 'hi' },
  { id: 6, name: 'Dark Elf', code: 'da' },
  { id: 7, name: 'Half Elf', code: 'ha' },
  { id: 8, name: 'Dwarf', code: 'dw' },
  { id: 9, name: 'Troll', code: 'tr' },
  { id: 10, name: 'Ogre', code: 'og' },
  { id: 11, name: 'Halfling', code: 'ho' },
  { id: 12, name: 'Gnome', code: 'gn' },
  { id: 128, name: 'Iksar', code: 'ik' },
  { id: 130, name: 'Vah Shir', code: 'ke' },
];

// Which archive holds a model, and where LanternExtractor writes it (Exports/<archive minus _chr>/Characters/<model>.glb).
function source(code, gender, set) {
  const model = code + (gender === 'female' ? 'f' : 'm');
  let archive;
  if (set === 'new') archive = 'global' + model + '_chr';
  else archive = code === 'ik' ? 'global4_chr' : code === 'ke' ? 'global7_chr' : 'global_chr';
  return { model, archive, folder: archive.replace(/_chr$/, '') };
}

// A zone's short name as the EverQuest folder spells it: letters and digits only. No underscore on purpose: the converter
// takes the part of an archive name before its first "_" as the zone, so "qeynos_obj" or "global_chr" must never get through.
const ZONE_RE = /^[a-z0-9]{2,24}$/;

// The textured zone (DECISIONS §693): the same converter, run once on a zone archive, the result kept under <data>/zones/<zone>/.
// Local only, like the models: it is read from the player's own EverQuest folder, served by the player's own agent to the
// player's own window, and never uploaded. Source of the command: LanternExtractor wiki "Home" (run with one argument, an
// archive such as gfaydark.s3d, or a zone shortname); the zone's glTF is Exports/<zone>/Zone/<zone>.glb with the textures
// packed inside (GltfWriter, ExportGltfInGlbFormat), and ExportZoneWithObjects pulls <zone>_obj.s3d's objects into it
// (ArchiveExtractor.ExtractArchiveZone / ActorGltfExporter.ExportZone, tag 0.1.7).
//
// The gate: a conversion is minutes of one CPU core and a disk write, so it never runs while a fight is live or the bot
// says a raid is on. `state` is the agent's /api/state; no answer means we cannot tell, and then it waits too.
function zoneExportBlocked(state) {
  if (!state || typeof state !== 'object') return 'Mimic cannot tell whether a fight is on, so the zone was not converted. Try again in a moment.';
  if (state.fightLive) return 'A fight is on. Textures are built between fights.';
  if (state.raidHold) return 'A raid is on. Textures are built after the raid.';
  return null;
}

function createModelLibrary({ dataDir, eqDirCandidates, log, zoneGate }) {
  const say = typeof log === 'function' ? log : () => {};
  const root = path.join(dataDir, 'models');
  const zonesRoot = path.join(dataDir, 'zones');
  const lanternDir = path.join(root, 'lantern-' + LANTERN.version);
  const lanternExe = path.join(lanternDir, 'LanternExtractor.exe');
  const exportsDir = path.join(lanternDir, 'Exports');
  let lanternReady = null;      // one download at a time
  const running = new Map();    // archive -> Promise, so a second ask for the same archive waits on the first
  let queue = Promise.resolve(); // LanternExtractor runs one at a time: every run writes log.txt in its folder

  function eqDir() {
    const list = (typeof eqDirCandidates === 'function' ? eqDirCandidates() : []) || [];
    for (const d of list) {
      try { if (d && fs.existsSync(path.join(d, 'global_chr.s3d'))) return d; } catch { /* next */ }
    }
    return null;
  }

  function status() {
    const dir = eqDir();
    return {
      supported: process.platform === 'win32',
      eqDir: dir,
      lanternInstalled: fs.existsSync(lanternExe),
      races: RACES.map((r) => ({
        id: r.id, name: r.name,
        old: ['male', 'female'].map((g) => available(dir, r.code, g, 'old')),
        new: ['male', 'female'].map((g) => available(dir, r.code, g, 'new')),
      })),
    };
  }

  function available(dir, code, gender, set) {
    if (!dir) return false;
    try { return fs.existsSync(path.join(dir, source(code, gender, set).archive + '.s3d')); } catch { return false; }
  }

  function download(url, dest, redirects = 0) {
    return new Promise((resolve, reject) => {
      if (redirects > 5) return reject(new Error('too many redirects'));
      https.get(url, { headers: { 'User-Agent': 'RaidMimic' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return resolve(download(res.headers.location, dest, redirects + 1));
        }
        if (res.statusCode !== 200) { res.resume(); return reject(new Error('download failed: HTTP ' + res.statusCode)); }
        const out = fs.createWriteStream(dest);
        res.pipe(out);
        out.on('finish', () => out.close(resolve));
        out.on('error', reject);
      }).on('error', reject);
    });
  }

  function run(file, args, opts) {
    return new Promise((resolve, reject) => {
      execFile(file, args, Object.assign({ windowsHide: true, timeout: 180000 }, opts), (err, stdout, stderr) => {
        if (err) { err.output = String(stdout || '') + String(stderr || ''); return reject(err); }
        resolve(String(stdout || ''));
      });
    });
  }

  function writeSettings(dir, withObjects) {
    // Only the lines that differ from LanternExtractor's defaults matter: glTF, one .glb per model, animations on.
    // withObjects: a zone run, which folds <zone>_obj.s3d's placed objects into the zone's glb.
    const lines = [
      'EverQuestDirectory = ' + dir.replace(/\\/g, '/'),
      'RawS3DExtract = false',
      'ModelExportFormat = 2',
      'ExportZoneMeshGroups = false',
      'ExportHiddenGeometry = false',
      'ExportCharacterToSingleFolder = true',
      'ExportEquipmentToSingleFolder = true',
      'ExportSoundsToSingleFolder = true',
      'ExportAllAnimationFrames = true',
      'ExportZoneWithObjects = ' + (withObjects ? 'true' : 'false'),
      'ExportGltfVertexColors = false',
      'ExportGltfInGlbFormat = true',
      'ClientDataToCopy = ',
      'CopyMusic = false',
      'LoggerVerbosity = 2',
    ];
    fs.writeFileSync(path.join(lanternDir, 'settings.txt'), lines.join('\r\n') + '\r\n');
  }

  async function ensureLantern(progress) {
    if (fs.existsSync(lanternExe)) return;
    if (!lanternReady) {
      lanternReady = (async () => {
        fs.mkdirSync(lanternDir, { recursive: true });
        const zip = path.join(root, 'lantern-' + LANTERN.version + '.zip');
        progress('Downloading the model converter (30 MB, once)…');
        await download(LANTERN.url, zip);
        const got = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
        if (got !== LANTERN.sha256) {
          try { fs.unlinkSync(zip); } catch { /* gone */ }
          throw new Error('the model converter download did not match its checksum, so it was not used');
        }
        progress('Unpacking the model converter…');
        await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
          'Expand-Archive -LiteralPath $env:WP_ZIP -DestinationPath $env:WP_OUT -Force'],
        { env: Object.assign({}, process.env, { WP_ZIP: zip, WP_OUT: lanternDir }) });
        try { fs.unlinkSync(zip); } catch { /* fine */ }
        if (!fs.existsSync(lanternExe)) throw new Error('the model converter did not unpack');
        say('[models] LanternExtractor ' + LANTERN.version + ' installed');
      })().finally(() => { lanternReady = null; });
    }
    await lanternReady;
  }

  async function ensureArchive(dir, archive, progress) {
    if (running.has(archive)) return running.get(archive);
    const p = queue.then(async () => {
      progress('Building models from your EverQuest folder (' + archive + ')…');
      writeSettings(dir);
      await run(lanternExe, [archive], { cwd: lanternDir });
      say('[models] converted ' + archive);
    }).finally(() => running.delete(archive));
    queue = p.catch(() => {});
    running.set(archive, p);
    return p;
  }

  // -> { ok, glb: Buffer, set, model } or { ok: false, error }
  async function load({ race, gender, set }, onProgress) {
    const progress = typeof onProgress === 'function' ? onProgress : () => {};
    if (process.platform !== 'win32') return { ok: false, error: 'Models work on Windows only for now.' };
    const r = RACES.find((x) => x.id === Number(race));
    if (!r) return { ok: false, error: 'unknown race' };
    const g = gender === 'female' ? 'female' : 'male';
    const s = set === 'new' ? 'new' : 'old';
    const dir = eqDir();
    if (!dir) return { ok: false, error: 'No EverQuest folder with model files was found. Set it in Settings.' };
    const src = source(r.code, g, s);
    if (!fs.existsSync(path.join(dir, src.archive + '.s3d'))) return { ok: false, error: src.archive + '.s3d is not in your EverQuest folder.' };
    const file = path.join(exportsDir, src.folder, 'Characters', src.model + '.glb');
    try {
      if (!fs.existsSync(file)) {
        await ensureLantern(progress);
        await ensureArchive(dir, src.archive, progress);
      }
      if (!fs.existsSync(file)) return { ok: false, error: 'The converter ran but made no ' + src.model + ' model.' };
      return { ok: true, glb: fs.readFileSync(file), set: s, model: src.model };
    } catch (e) {
      say('[models] ' + (e && e.message) + (e && e.output ? ' :: ' + String(e.output).slice(0, 400) : ''));
      return { ok: false, error: (e && e.message) || 'conversion failed' };
    }
  }

  // -> { ok, file } or { ok: false, error }. Converts <EQ folder>/<zone>.s3d once and keeps <data>/zones/<zone>/<zone>.glb
  // (textures inside it); a zone already kept answers at once, with no gate and no converter.
  async function loadZone(zone, onProgress) {
    const progress = typeof onProgress === 'function' ? onProgress : () => {};
    const z = String(zone || '').toLowerCase();
    if (!ZONE_RE.test(z)) return { ok: false, error: 'unknown zone' };
    const kept = path.join(zonesRoot, z, z + '.glb');
    if (fs.existsSync(kept)) return { ok: true, file: kept };
    if (process.platform !== 'win32') return { ok: false, error: 'Textures work on Windows only for now.' };
    const dir = eqDir();
    if (!dir) return { ok: false, error: 'No EverQuest folder with model files was found. Set it in Settings.' };
    if (!fs.existsSync(path.join(dir, z + '.s3d'))) return { ok: false, error: z + '.s3d is not in your EverQuest folder.' };
    let state = null;
    try { state = typeof zoneGate === 'function' ? await zoneGate() : null; } catch { state = null; }
    const blocked = zoneExportBlocked(state);
    if (blocked) return { ok: false, error: blocked };
    const key = 'zone:' + z;
    if (running.has(key)) { try { await running.get(key); } catch { /* reported below */ } return fs.existsSync(kept) ? { ok: true, file: kept } : { ok: false, error: 'The zone did not convert.' }; }
    const p = queue.then(async () => {
      await ensureLantern(progress);
      progress('Building ' + z + ' from your EverQuest folder…');
      writeSettings(dir, true);
      await run(lanternExe, [z + '.s3d'], { cwd: lanternDir });
      const made = [path.join(exportsDir, z, 'Zone', z + '.glb')].find((f) => fs.existsSync(f));
      if (!made) throw new Error('The converter ran but made no ' + z + ' model.');
      fs.mkdirSync(path.dirname(kept), { recursive: true });
      fs.copyFileSync(made, kept + '.part');
      fs.renameSync(kept + '.part', kept);            // the route never serves a half-written file
      try { fs.rmSync(path.join(exportsDir, z), { recursive: true, force: true }); } catch { /* the copy is what counts */ }
      say('[zones] converted ' + z);
    }).finally(() => running.delete(key));
    queue = p.catch(() => {});
    running.set(key, p);
    try {
      await p;
      return { ok: true, file: kept };
    } catch (e) {
      say('[zones] ' + (e && e.message) + (e && e.output ? ' :: ' + String(e.output).slice(0, 400) : ''));
      return { ok: false, error: (e && e.message) || 'conversion failed' };
    }
  }

  // Delete the converted models (not the converter), so the next open rebuilds them from the EQ folder.
  function clearCache() {
    try { fs.rmSync(exportsDir, { recursive: true, force: true }); fs.rmSync(zonesRoot, { recursive: true, force: true }); return true; } catch { return false; }
  }

  // Which look My replay draws raiders in ('old' or 'new'). Kept in <models>/prefs.json, which the agent reads
  // (WOLFPACK_MODELS_PREFS) when the replay asks for looks.
  const prefsFile = path.join(root, 'prefs.json');
  function getPrefs() {
    try { const j = JSON.parse(fs.readFileSync(prefsFile, 'utf8')); return { replay: j && j.replay === 'new' ? 'new' : 'old' }; } catch { return { replay: 'old' }; }
  }
  function setPrefs(p) {
    const next = { replay: p && p.replay === 'new' ? 'new' : 'old' };
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(prefsFile, JSON.stringify(next));
    return next;
  }

  // Build every race and gender in one look, so the replay has a body for everyone. -> { ok, built, failed: [] }
  async function buildAll(set, onProgress) {
    const progress = typeof onProgress === 'function' ? onProgress : () => {};
    const s = set === 'new' ? 'new' : 'old';
    let built = 0;
    const failed = [];
    for (const r of RACES) {
      for (const g of ['male', 'female']) {
        progress('Building ' + r.name + ' ' + g + ' (' + (built + failed.length + 1) + ' of ' + RACES.length * 2 + ')…');
        const out = await load({ race: r.id, gender: g, set: s }, progress);
        if (out.ok) built++; else failed.push(r.name + ' ' + g + ': ' + out.error);
      }
    }
    return { ok: failed.length === 0, built, failed };
  }

  return { status, load, loadZone, clearCache, getPrefs, setPrefs, buildAll, exportsDir, prefsFile, zonesRoot };
}

// The folders a library made for this data folder uses, without making one (main.js hands them to the agent at spawn).
function modelPaths(dataDir) {
  const root = path.join(dataDir, 'models');
  return { exportsDir: path.join(root, 'lantern-' + LANTERN.version, 'Exports'), prefsFile: path.join(root, 'prefs.json'), zonesDir: path.join(dataDir, 'zones') };
}

module.exports = { createModelLibrary, modelPaths, RACES, LANTERN, ZONE_RE, zoneExportBlocked, _source: source };
