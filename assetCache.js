// assetCache.js — Alts Keychain (Electron main process)
// Local cache for every Riot Data Dragon asset: champion icons, splash/loading arts,
// items, runes, shards, summoner spells, ability icons and the JSON data files.
//
// How it works
//  - The renderer never talks to ddragon.leagueoflegends.com directly.
//    It loads   alts-asset://dd/<same path as on Data Dragon>
//    e.g.       alts-asset://dd/cdn/15.1.1/img/champion/Ahri.png
//  - First request: the file is downloaded once, saved to disk, then served.
//  - Every next request (even after restart): served straight from disk, no network.
//  - New patch: small assets (icons, items, runes, spells, data JSON) are prefetched
//    in the background, then older patch folders are deleted.
//  - Big arts (splash / loading screens) are not versioned on Data Dragon, so they
//    are cached once, forever, and only for champions you actually open.
//  - Offline: if a file is missing for the current patch, the same file from an
//    older cached patch is served instead.
//
// Usage (main.js):
//   const assets = require('./assetCache');
//   assets.registerScheme();              // BEFORE app.whenReady()
//   app.whenReady().then(async () => {
//     assets.init();                      // registers the protocol handler
//     createWindow();
//     assets.syncPatch().catch(console.error); // background, does not block the UI
//   });
//
// Renderer: change only the base URL
//   const DD = 'alts-asset://dd';
//
// IPC helpers (optional, via preload): assets.getVersion(), assets.cacheSize(), assets.clear()

const { app, protocol, net } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const SCHEME = 'alts-asset';
const REMOTE = 'https://ddragon.leagueoflegends.com';
const ROOT = () => path.join(app.getPath('userData'), 'assets');
const META = () => path.join(ROOT(), 'meta.json');
const CONCURRENCY = 8;

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json',
};

// ---------- helpers ----------
const inflight = new Map(); // dedupe parallel downloads of the same file

function localPathFor(remotePath) {
  // remotePath like "cdn/15.1.1/img/item/6655.png" — keep the Data Dragon structure on disk
  const clean = path.normalize(remotePath).replace(/^(\.\.[/\\])+/, '');
  return path.join(ROOT(), clean);
}

async function exists(p) {
  try { await fsp.access(p); return true; } catch { return false; }
}

async function readMeta() {
  try { return JSON.parse(await fsp.readFile(META(), 'utf8')); } catch { return { version: null }; }
}
async function writeMeta(m) {
  await fsp.mkdir(ROOT(), { recursive: true });
  await fsp.writeFile(META(), JSON.stringify(m, null, 2));
}

async function download(remotePath) {
  const dest = localPathFor(remotePath);
  if (inflight.has(dest)) return inflight.get(dest);
  const job = (async () => {
    const res = await net.fetch(`${REMOTE}/${remotePath}`);
    if (!res.ok) throw new Error(`${res.status} ${remotePath}`);
    const buf = Buffer.from(await res.arrayBuffer());
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    const tmp = dest + '.part';
    await fsp.writeFile(tmp, buf);
    await fsp.rename(tmp, dest); // atomic: never leaves half-written images
    return dest;
  })();
  inflight.set(dest, job);
  try { return await job; } finally { inflight.delete(dest); }
}

// Same file from an older cached patch (offline fallback)
async function olderCopy(remotePath) {
  const m = remotePath.match(/^cdn\/([^/]+)\/(.+)$/);
  if (!m || !/^\d/.test(m[1])) return null;
  let dirs = [];
  try { dirs = await fsp.readdir(path.join(ROOT(), 'cdn')); } catch { return null; }
  for (const v of dirs.filter(d => /^\d/.test(d)).sort(cmpVersion).reverse()) {
    const p = path.join(ROOT(), 'cdn', v, m[2]);
    if (await exists(p)) return p;
  }
  return null;
}

function cmpVersion(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

async function runPool(items, worker, limit = CONCURRENCY) {
  let i = 0, done = 0, failed = 0;
  const next = async () => {
    while (i < items.length) {
      const it = items[i++];
      try { await worker(it); done++; } catch { failed++; }
    }
  };
  await Promise.all(Array.from({ length: limit }, next));
  return { done, failed };
}

// ---------- protocol ----------
function registerScheme() {
  protocol.registerSchemesAsPrivileged([{
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  }]);
}

function init() {
  protocol.handle(SCHEME, async (req) => {
    // alts-asset://dd/cdn/15.1.1/img/champion/Ahri.png  ->  "cdn/15.1.1/img/champion/Ahri.png"
    const remotePath = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '');
    const file = localPathFor(remotePath);
    try {
      if (!(await exists(file))) await download(remotePath);
      return serve(file);
    } catch (e) {
      const old = await olderCopy(remotePath);
      if (old) return serve(old);
      // safety net: if saving to disk fails for any reason, load the image straight from Riot like before
      try { return await net.fetch(`${REMOTE}/${remotePath}`); } catch { return new Response('Not found', { status: 404 }); }
    }
  });
}

async function serve(file) {
  const body = await fsp.readFile(file);
  return new Response(body, {
    headers: {
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
    },
  });
}

// ---------- patch sync ----------
// Checks the latest patch once per app start. If it changed, prefetches all small
// assets for the new patch in the background, then removes older patch folders.
async function syncPatch({ onProgress } = {}) {
  const meta = await readMeta();
  let latest;
  try {
    const res = await net.fetch(`${REMOTE}/api/versions.json`);
    latest = (await res.json())[0];
  } catch {
    return { version: meta.version, offline: true }; // offline: keep using cache
  }
  if (meta.version === latest && meta.complete) return { version: latest, upToDate: true };

  const v = latest, L = 'en_US';
  const json = [
    `cdn/${v}/data/${L}/champion.json`,
    `cdn/${v}/data/${L}/item.json`,
    `cdn/${v}/data/${L}/runesReforged.json`,
    `cdn/${v}/data/${L}/summoner.json`,
  ];
  // 1) data files first (needed to know which images exist)
  await runPool(json, download);
  const read = async (p) => JSON.parse(await fsp.readFile(localPathFor(p), 'utf8'));
  const [champs, items, runes, spells] = await Promise.all(json.map(read));

  // 2) every small image of this patch
  const imgs = [];
  for (const c of Object.values(champs.data)) imgs.push(`cdn/${v}/img/champion/${c.image.full}`);
  for (const it of Object.values(items.data)) imgs.push(`cdn/${v}/img/item/${it.image.full}`);
  for (const s of Object.values(spells.data)) imgs.push(`cdn/${v}/img/spell/${s.image.full}`);
  for (const tree of runes) {
    imgs.push(`cdn/img/${tree.icon}`);
    for (const slot of tree.slots) for (const r of slot.runes) imgs.push(`cdn/img/${r.icon}`);
  }
  // stat shards
  for (const f of ['StatModsAdaptiveForceIcon', 'StatModsAttackSpeedIcon', 'StatModsCDRScalingIcon',
    'StatModsMovementSpeedIcon', 'StatModsHealthPlusIcon', 'StatModsHealthScalingIcon', 'StatModsTenacityIcon'])
    imgs.push(`cdn/img/perk-images/StatMods/${f}.png`);

  // skip files that are already cached
  const todo = [];
  for (const p of imgs) if (!(await exists(localPathFor(p)))) todo.push(p);
  let n = 0;
  const r = await runPool(todo, async (p) => { await download(p); onProgress?.(++n, todo.length); });

  await writeMeta({ version: v, complete: r.failed === 0, syncedAt: new Date().toISOString() });

  // 3) remove older patch folders (only after the new one is complete)
  if (r.failed === 0) await removeOldPatches(v);
  return { version: v, downloaded: r.done, failed: r.failed };
}

async function removeOldPatches(keep) {
  const dir = path.join(ROOT(), 'cdn');
  let dirs = [];
  try { dirs = await fsp.readdir(dir); } catch { return; }
  for (const d of dirs) {
    if (/^\d/.test(d) && d !== keep) await fsp.rm(path.join(dir, d), { recursive: true, force: true });
  }
}

// Ability icons for one champion (champion/{id}.json + Q/W/E/R/passive), on demand
async function prefetchChampion(id, version) {
  const p = `cdn/${version}/data/en_US/champion/${id}.json`;
  if (!(await exists(localPathFor(p)))) await download(p);
  const c = JSON.parse(await fsp.readFile(localPathFor(p), 'utf8')).data[id];
  const list = [
    ...c.spells.map(s => `cdn/${version}/img/spell/${s.image.full}`),
    `cdn/${version}/img/passive/${c.passive.image.full}`,
    `cdn/img/champion/splash/${id}_0.jpg`,
    `cdn/img/champion/loading/${id}_0.jpg`,
  ];
  await runPool(list.filter(Boolean), async (x) => { if (!(await exists(localPathFor(x)))) await download(x); });
}

// ---------- utilities for Settings ----------
async function getVersion() { return (await readMeta()).version; }

async function cacheSize(dir = ROOT()) {
  let total = 0;
  let entries = [];
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? await cacheSize(p) : (await fsp.stat(p)).size;
  }
  return total;
}

async function clear() { await fsp.rm(ROOT(), { recursive: true, force: true }); }

module.exports = { registerScheme, init, syncPatch, prefetchChampion, getVersion, cacheSize, clear };
