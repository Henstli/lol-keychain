/* Alts renderer: Champions page (champion pool, Overview, Games, hero).
   Matchups and Builds live in champions-build.js, Goals and the Add champion dialog in champions-goals.js.
   Data comes from the match history the main process keeps on disk (matchStore.js).
   Images load through alts-asset:// so they are saved on disk after the first time. */
'use strict';

const DDA = 'alts-asset://dd';
const CH = { loaded: false, loading: false, games: [], reviews: {}, syncing: false, dd: null, cd: {} };
// actions from the other Champions files: data-chact="name" -> CH_ACTS.name(el, value, event)
const CH_ACTS = {};
// saved notes, plans, builds, goals and the pool (champions.json)
let cdTimer = null;
function cdSave() { clearTimeout(cdTimer); cdTimer = setTimeout(() => ipc.invoke('champDataSave', CH.cd), 400); }
const cdChamp = (id) => { CH.cd.champs = CH.cd.champs || {}; return (CH.cd.champs[id] = CH.cd.champs[id] || {}); };
const CHS = { champ: null, tab: 'overview', q: 'all', f: 'all', open: null, gt: 'review', idx: 0, show: 30, tl: {}, anim: false, prev: null };
const CH_QUEUES = [['all', 'All queues'], ['Ranked Solo', 'Ranked Solo'], ['Ranked Flex', 'Ranked Flex'], ['Normal', 'Normal']];
const TAGS_BAD = ['died to gank', 'bad wave', 'tilt', 'late back', 'bad trade', 'missed CS', 'no vision', 'bad teamfight'];
const TAGS_GOOD = ['won lane', 'good roams', 'good wave control', 'good vision', 'clean teamfights', 'stayed calm'];
const POS = { TOP: 'Top', JUNGLE: 'Jungle', MIDDLE: 'Mid', BOTTOM: 'Bot', UTILITY: 'Support' };
// Riot's icon file names are the other way round: flat Health (5011) uses the "Scaling" file and Health Scaling (5001) the "Plus" file
const SHARD_ROWS = [
  [[5008, 'Adaptive Force', 'StatModsAdaptiveForceIcon'], [5005, 'Attack Speed', 'StatModsAttackSpeedIcon'], [5007, 'Ability Haste', 'StatModsCDRScalingIcon']],
  [[5008, 'Adaptive Force', 'StatModsAdaptiveForceIcon'], [5010, 'Move Speed', 'StatModsMovementSpeedIcon'], [5001, 'Health Scaling', 'StatModsHealthPlusIcon']],
  [[5011, 'Health', 'StatModsHealthScalingIcon'], [5013, 'Tenacity and Slow Resist', 'StatModsTenacityIcon'], [5001, 'Health Scaling', 'StatModsHealthPlusIcon']],
];
const TREE_COL = { 8000: '#C8AA6E', 8100: '#D44242', 8200: '#9FAAFC', 8300: '#49AAB9', 8400: '#A1D586' };
const chevR = '<svg width="18" height="18" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5L8 6l-3.5 3.5"/></svg>';
const chevL = '<svg width="18" height="18" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 2.5L4 6l3.5 3.5"/></svg>';

// ---------- data ----------
async function chLoad(force) {
  if (CH.loading || (CH.loaded && !force)) return;
  CH.loading = true;
  try {
    const r = await ipc.invoke('matches');
    CH.games = r.games || []; CH.reviews = r.reviews || {}; CH.syncing = !!r.syncing; CH.sync = r.sync || null;
    if (!force) CH.cd = (await ipc.invoke('champData')) || {};
    if (!force && !CH.syncing && !CH.games.length) { ipc.invoke('syncNow'); CH.syncing = true; CH.sync = { phase: 'recent', i: 0, n: S.accounts.length, done: 0, total: 0 }; }
    if (!CH.dd) await chLoadDD();
    CH.loaded = true;
  } finally { CH.loading = false; }
  if (S.view === 'champions' && !(document.activeElement && document.activeElement.matches && document.activeElement.matches('.ch-note'))) renderKeep();
}
async function chLoadDD() {
  const ver = await ipc.invoke('ddVersion');
  if (!ver) return;
  const get = (f) => fetch(`${DDA}/cdn/${ver}/data/en_US/${f}`).then((r) => r.json()).catch(() => null);
  const [champs, items, runes, spells] = await Promise.all([get('champion.json'), get('item.json'), get('runesReforged.json'), get('summoner.json')]);
  const dd = { ver, champ: {}, item: {}, rune: {}, tree: {}, spell: {}, list: [], abil: {} };
  if (champs) for (const c of Object.values(champs.data)) dd.champ[c.id.toLowerCase()] = { id: c.id, name: c.name, tags: c.tags || [] };
  if (items) for (const [id, it] of Object.entries(items.data)) dd.item[id] = { id, name: it.name, gold: it.gold && it.gold.total, buy: !it.gold || it.gold.purchasable !== false, final: !(it.into && it.into.length), boots: (it.tags || []).includes('Boots'), tags: it.tags || [], depth: it.depth || 1, into: it.into || [], from: it.from || [], sr: !it.maps || it.maps['11'] !== false, store: it.inStore !== false && !it.requiredChampion && !it.requiredAlly };
  if (runes) for (const t of runes) { dd.tree[t.id] = t; for (const sl of t.slots) for (const r of sl.runes) dd.rune[r.id] = r; }
  if (spells) for (const s of Object.values(spells.data)) dd.spell[s.key] = { name: s.name, img: s.image.full };
  CH.dd = dd;
}
const ddId = (name) => (CH.dd && CH.dd.champ[String(name).toLowerCase()] || {}).id || name;
const ddName = (name) => (CH.dd && CH.dd.champ[String(name).toLowerCase()] || {}).name || name;
const verOr = () => (CH.dd && CH.dd.ver) || '15.1.1';
const ddTags = (name) => (CH.dd && CH.dd.champ[String(name).toLowerCase()] || {}).tags || [];

const champImg = (name, s = 40, r = 10) => `<img class="chimg" src="${DDA}/cdn/${verOr()}/img/champion/${ddId(name)}.png" alt="${esc(ddName(name))}" title="${esc(ddName(name))}" style="width:${s}px;height:${s}px;border-radius:${r}px" loading="lazy">`;
const itemImg = (id, s = 30) => id ? `<img class="chitem" src="${DDA}/cdn/${verOr()}/img/item/${id}.png" alt="${esc((CH.dd && CH.dd.item[id] || {}).name || '')}" title="${esc((CH.dd && CH.dd.item[id] || {}).name || '')}" style="width:${s}px;height:${s}px" loading="lazy">` : `<span class="chempty" style="width:${s}px;height:${s}px"></span>`;
const spellImg = (id, s = 19) => { const sp = CH.dd && CH.dd.spell[id]; return sp ? `<img class="chspell" src="${DDA}/cdn/${verOr()}/img/spell/${sp.img}" alt="${esc(sp.name)}" title="${esc(sp.name)}" style="width:${s}px;height:${s}px">` : `<span class="chempty" style="width:${s}px;height:${s}px"></span>`; };
const runeImg = (id, s = 28) => { const r = CH.dd && (CH.dd.rune[id] || CH.dd.tree[id]); return r ? `<img src="${DDA}/cdn/img/${r.icon}" alt="${esc(r.name)}" title="${esc(r.name)}" style="width:${s}px;height:${s}px;display:block">` : ''; };
const shardImg = (f, name, s = 20) => `<img src="${DDA}/cdn/img/perk-images/StatMods/${f}.png" alt="${esc(name)}" title="${esc(name)}" style="width:${s}px;height:${s}px;display:block">`;

const meOf = (g) => g.players[g.me];
const oppOf = (g) => (g.opp >= 0 ? g.players[g.opp] : null);
const opp2Of = (g) => (g.opp2 >= 0 ? g.players[g.opp2] : null);
const rkey = (g) => g.id + ':' + g.acc;
// LP for one ranked game: known when exactly one game of that queue happened between two rank refreshes
function gameLp(g) {
  const q = g.queue === 'Ranked Solo' ? 'solo' : g.queue === 'Ranked Flex' ? 'flex' : null;
  if (!q) return null;
  const a = S.accounts.find((x) => x.id === g.acc);
  const ev = a && (a.lpEvents || []).find((e) => e.q === q && e.n === 1 && g.end > e.t0 && g.end <= e.t1);
  return ev ? ev.diff : null;
}
const review = (g) => CH.reviews[rkey(g)] || { tags: [], note: '' };
const needsReview = (g) => { const r = review(g); return !meOf(g).win && !g.remake && /^Ranked/.test(g.queue) && !r.tags.length && !r.note; };
const kdaOf = (p) => ((p.k + p.a) / Math.max(1, p.d));
const wrCol = (w) => (w >= 55 ? 'var(--win)' : w < 48 ? 'var(--loss)' : 'var(--text)');
const fmtDur = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const k1 = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));

// games of accounts that still exist, without remakes, newest first
function chGames() {
  const ids = new Set(S.accounts.map((a) => a.id));
  return CH.games.filter((g) => ids.has(g.acc) && !g.remake && g.players && g.players[g.me]).sort((a, b) => b.start - a.start);
}
function chAgg(list) {
  const n = list.length, w = list.filter((g) => meOf(g).win).length;
  const k = list.reduce((s, g) => s + meOf(g).k, 0), d = list.reduce((s, g) => s + meOf(g).d, 0), a = list.reduce((s, g) => s + meOf(g).a, 0);
  const csm = list.reduce((s, g) => s + meOf(g).cs / (g.dur / 60), 0) / Math.max(1, n);
  return { n, w, l: n - w, wr: n ? Math.round(w / n * 100) : 0, kda: ((k + a) / Math.max(1, d)).toFixed(1), csm: csm.toFixed(1) };
}
function chPool(all) {
  const by = {};
  for (const g of all) { const c = ddId(meOf(g).champ); (by[c] = by[c] || []).push(g); }
  const main = S.status.champPool && S.status.champPool.main;
  // the pool is what you picked; until then, the champions you play most (5+ games, at most 8)
  let ids = CH.cd.pool;
  if (!Array.isArray(ids)) { ids = Object.entries(by).sort((a, b) => b[1].length - a[1].length).filter(([, gs], i) => gs.length >= 5 || i === 0).slice(0, 8).map(([id]) => id); }
  if (main && !ids.includes(main)) ids = [main, ...ids];
  return ids.map((id) => { const gs = by[id] || []; return { id, games: gs, ...chAgg(gs), role: topRole(gs) }; })
    .sort((a, b) => (b.id === main) - (a.id === main) || b.n - a.n);
}
function topRole(gs) {
  const c = {}; gs.forEach((g) => { const p = meOf(g).pos; if (p) c[p] = (c[p] || 0) + 1; });
  const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
  return top ? POS[top[0]] || '' : '';
}

// ---------- sync progress, shown while games are being saved ----------
function chSyncBar() {
  const s = CH.sync;
  if (s && !CH.syncing && s.err) return `<div class="ch-syncbar err" role="alert">${ic('alert', 18)}<div class="t"><b>Some games could not be saved</b><span>${esc(s.err)}</span></div><button class="btn sm" type="button" data-chact="syncNow">Try again</button></div>`;
  if (!CH.syncing || !s) return '';
  const what = s.phase === 'older' ? 'Older games and game details' : 'Recent games of every account';
  const pct = s.n ? Math.round(((s.phase === 'older' ? s.n : 0) + Math.max(0, s.i - 1)) / (s.n * 2) * 100) : 0;
  return `<div class="ch-syncbar" role="status"><span class="ch-spin sm"></span><div class="t"><b>Saving your match history</b><span>${what} · account ${s.i} of ${s.n}${s.name && !streamer() ? ' (' + esc(s.name) + ')' : ''}${s.detail ? ` · game details ${s.detail.i} of ${s.detail.n}` : ''} · ${s.done} new ${s.done === 1 ? 'game' : 'games'} saved, ${s.total} in total</span></div><div class="ch-syncp"><i style="width:${pct}%"></i></div></div>`;
}

CH_ACTS.syncNow = async () => { CH.syncing = true; CH.sync = { phase: 'recent', i: 0, n: S.accounts.length, done: 0, total: CH.games.length }; await ipc.invoke('syncNow'); };
// ---------- page ----------
function championsPage() {
  if (!CH.loaded) { chLoad(); return `<div class="page">${topbar('Champions')}<div class="card-box ch-empty"><div class="ch-spin"></div>Loading your games…</div></div>`; }
  const all = chGames();
  const pool = chPool(all);
  if (!pool.length && all.length) return `<div class="page">${topbar('Champions')}<div class="card-box ch-empty">${ic('crown', 20)}<b>Your pool is empty</b><span>Add the champions you want to track.</span><button class="btn sm" type="button" data-chact="addOpen" style="margin-top:6px">${ic('plus', 14)}Add champion</button></div></div>`;
  if (!pool.length) {
    return `<div class="page">${topbar('Champions')}<div class="card-box ch-empty">${ic('chart', 20)}<b>No games saved yet</b><button class="btn sm" type="button" data-chact="addOpen" style="margin-top:6px">${ic('plus', 14)}Add champion</button>${chSyncBar()}<span>${CH.syncing ? 'Champions appear here as games come in.' : 'Your match history loads in the background a little after the app starts. Games on Summoner’s Rift (ranked and normal) show up here.'}</span></div></div>`;
  }
  if (!CHS.champ || !pool.find((p) => p.id === CHS.champ)) CHS.champ = pool[0].id;
  const c = pool.find((p) => p.id === CHS.champ);
  const tabs = { overview: () => chOverview(c, pool), matchups: () => chMatchups(c), builds: () => chBuilds(c), games: () => chGamesTab(c), goals: () => chGoals(c) };
  const body = (!c.n && CH.syncing ? `<div class="card-box ch-empty" style="padding:28px"><b>No games on ${esc(ddName(c.id))} yet</b><span>Your games are still being saved. They show up here as soon as one with ${esc(ddName(c.id))} comes in.</span></div>` : '') + (tabs[CHS.tab] || tabs.overview)();
  const sync = '';
  const html = `<div class="page ch-page">${topbar('Champions', sync)}${chSyncBar()}${chHero(c)}<div class="ch-body ${CHS.anim ? 'anim' : ''}">${body}</div></div>`;
  CHS.anim = false; CHS.prev = null;
  return html;
}

function chDots(gs) {
  return `<span class="ch-dots">${gs.slice(0, 20).reverse().map((g) => `<i class="${meOf(g).win ? 'w' : 'l'}"></i>`).join('')}</span>`;
}
// solo LP won or lost over the last 7 days, summed over all accounts (from the daily rank points)
function lp7() {
  const cut = new Date(); cut.setDate(cut.getDate() - 7); const ck = cut.toISOString().slice(0, 10);
  let sum = 0, any = false;
  for (const a of S.accounts) {
    const h = (a.history || []).filter((x) => x.d >= ck).sort((x, y) => (x.d < y.d ? -1 : 1));
    const cur = solo(a);
    if (!h.length || !cur) continue;
    const from = ladder(h[0]), to = ladder(cur);
    if (from == null || to == null) continue;
    sum += to - from; any = true;
  }
  return any ? sum : null;
}
function chHero(c) {
  const isMain = S.status.champPool && S.status.champPool.main === c.id;
  const l20 = c.games.slice(0, 20), w20 = l20.filter((g) => meOf(g).win).length;
  const big = (v, l, col) => `<div class="ch-big"><span class="ch-cap">${l}</span><b style="${col ? 'color:' + col : ''}">${v}</b></div>`;
  const since = Date.now() - 7 * 86400e3, known = c.games.filter((g) => g.end > since).map(gameLp).filter((x) => x != null);
  const lp = known.length ? known.reduce((s, x) => s + x, 0) : lp7();
  const a = CHS.anim ? 'anim' : '';
  const prevBg = CHS.prev ? `<div class="ch-bg" style="background-image:url('${DDA}/cdn/img/champion/splash/${CHS.prev}_0.jpg')"></div>` : '';
  return `<section class="ch-hero">${prevBg}<div class="ch-bg now ${a}" style="background-image:url('${DDA}/cdn/img/champion/splash/${c.id}_0.jpg')"></div><div class="ch-heroin">
    <div class="ch-swap ${a}"><div class="ch-cap ch-capl">${[isMain ? 'Main' : '', c.role, 'Patch ' + esc(String(verOr()).split('.').slice(0, 2).join('.'))].filter(Boolean).join(' · ')}</div>
      <div class="ch-name">${esc(ddName(c.id))}<button class="ch-star ${isMain ? 'on' : ''}" type="button" data-chact="main" data-v="${esc(c.id)}" title="${isMain ? 'Main champion' : 'Set as main champion'}" aria-pressed="${isMain}">${ic('star', 18)}</button></div></div>
    <div class="ch-bigs ch-swap ${a} d2">${c.n ? big(c.wr + ' %', 'Win rate', wrCol(c.wr)) + big(c.kda, 'KDA') + big(c.csm, 'CS / min') : big('—', 'Win rate') + big('—', 'KDA') + big('—', 'CS / min')}${big(c.n, 'Games')}${lp == null ? '' : big((lp > 0 ? '+' : lp < 0 ? '−' : '') + Math.abs(lp), 'LP · 7 days', lp > 0 ? 'var(--win)' : lp < 0 ? 'var(--loss)' : '')}</div>
    <div class="ch-herobot"><div class="ch-tabs" role="tablist">${[['overview', 'Overview'], ['matchups', 'Matchups'], ['builds', 'Builds'], ['games', 'Games'], ['goals', 'Goals']].map(([v, l]) => `<button type="button" role="tab" data-chact="tab" data-v="${v}" aria-selected="${CHS.tab === v}">${l}</button>`).join('')}</div>
      ${l20.length ? `<div class="ch-last"><span class="ch-cap">Last ${l20.length} · <span style="color:#fff">${w20}W ${l20.length - w20}L</span></span>${chDots(c.games)}</div>` : ''}</div>
  </div></section>`;
}

function chTile(p) {
  const isMain = S.status.champPool && S.status.champPool.main === p.id;
  return `<div class="ch-tilew"><button class="ch-tile ${p.id === CHS.champ ? 'sel' : ''}" type="button" data-chact="champ" data-v="${esc(p.id)}">
    <span class="art" style="background-image:url('${DDA}/cdn/img/champion/loading/${p.id}_0.jpg')"></span>
    <span class="info"><span class="nm">${esc(ddName(p.id))}${isMain ? `<span class="ch-mainb">${ic('star', 11)}Main</span>` : ''}</span>
    <span class="row1"><span>${p.n} games${p.role ? ' · ' + p.role : ''}</span>${p.n ? `<b style="color:${wrCol(p.wr)}">${p.wr} %</b>` : ''}</span>${chDots(p.games)}</span></button><button class="ch-tilerm" type="button" data-chact="poolRm" data-v="${esc(p.id)}" title="Remove from pool" aria-label="Remove ${esc(ddName(p.id))} from pool">${ic('x', 12)}</button></div>`;
}
function chOverview(c, pool) {
  const per = 4, maxI = Math.max(0, pool.length + 1 - per);
  CHS.idx = Math.min(CHS.idx, maxI);
  // matchups: lane opponent of each game
  const mu = {};
  for (const g of c.games) { const o = oppOf(g); if (!o) continue; const id = ddId(o.champ); (mu[id] = mu[id] || []).push(g); }
  const mus = Object.entries(mu).filter(([, gs]) => gs.length >= 2).map(([id, gs]) => ({ id, ...chAgg(gs) }));
  const best = [...mus].sort((a, b) => b.wr - a.wr || b.n - a.n).slice(0, 4), worst = [...mus].sort((a, b) => a.wr - b.wr || b.n - a.n).slice(0, 4);
  const muList = (arr) => arr.length ? arr.map((x) => `<div class="ch-lrow">${champImg(x.id, 36, 9)}<span class="nm">${esc(ddName(x.id))}</span><span class="muted">${x.n} games</span><b style="color:${wrCol(x.wr)}">${x.wr} %</b></div>`).join('') : '<p class="muted ch-small">Play at least 2 games against the same champion to see it here.</p>';
  // queues
  const qs = ['Ranked Solo', 'Ranked Flex', 'Normal'].map((q) => [q, chAgg(c.games.filter((g) => g.queue === q))]).filter(([, a]) => a.n);
  // most built finished items and keystones
  const it = {}, ks = {};
  for (const g of c.games) {
    const p = meOf(g);
    new Set(p.items.slice(0, 6)).forEach((id) => { const d = CH.dd && CH.dd.item[id]; if (id && d && d.final && (d.gold || 0) >= 1000) it[id] = (it[id] || 0) + 1; });
    if (p.runes && p.runes.ps && p.runes.ps[0]) { const k = p.runes.ps[0]; (ks[k] = ks[k] || []).push(g); }
  }
  const topItems = Object.entries(it).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const topKs = Object.entries(ks).sort((a, b) => b[1].length - a[1].length).slice(0, 2);
  // most common mistake from reviews
  const tc = {}; c.games.forEach((g) => review(g).tags.filter((t) => TAGS_BAD.includes(t)).forEach((t) => { tc[t] = (tc[t] || 0) + 1; }));
  const mistake = Object.entries(tc).sort((a, b) => b[1] - a[1])[0];
  return `<section aria-label="Champion pool"><div class="ch-sechead"><span class="ch-cap">Champion pool</span><button class="ch-linkb" type="button" data-chact="addOpen">${ic('plus', 12)}Add</button></div>
    <div class="ch-pool" id="chPool"><div class="ch-track" id="chTrack" style="transform:translateX(calc(${-CHS.idx} * (100% + 16px) / ${per}))">${pool.map(chTile).join('')}<button class="ch-addslot" type="button" data-chact="addOpen"><span class="ch-addic">${ic('plus', 16)}</span>Add champion to pool</button></div>
      <button class="ch-pnav l ${CHS.idx > 0 ? '' : 'off'}" type="button" data-chact="pool" data-v="-1" aria-label="Previous champions"><span>${chevL}</span></button>
      <button class="ch-pnav r ${CHS.idx < maxI ? '' : 'off'}" type="button" data-chact="pool" data-v="1" aria-label="Next champions"><span>${chevR}</span></button></div></section>
  <div class="ch-cols ch-grid3">
    <section class="card-box ch-card"><span class="ch-cap">Best matchups</span>${muList(best)}</section>
    <section class="card-box ch-card"><span class="ch-cap">Worst matchups</span>${muList(worst)}</section>
    <section class="card-box ch-card"><span class="ch-cap">Focus on</span>${chFocusHtml(c)}</section>
  </div>
  <div class="ch-cols ch-grid3">
    <section class="card-box ch-card"><span class="ch-cap">Most built items</span><div class="ch-items">${topItems.map(([id, n]) => `<div class="ch-itemc">${itemImg(id, 40)}<b>${Math.round(n / c.n * 100)} %</b></div>`).join('') || '<p class="muted ch-small">No finished items yet.</p>'}</div></section>
    <section class="card-box ch-card"><span class="ch-cap">Keystones</span>${topKs.map(([k, gs]) => { const a = chAgg(gs); return `<div class="ch-lrow">${runeImg(k, 36)}<span class="nm">${esc((CH.dd && CH.dd.rune[k] || {}).name || '')}</span><span class="muted">${a.n} games</span><b style="color:${wrCol(a.wr)}">${a.wr} %</b></div>`; }).join('') || '<p class="muted ch-small">No runes saved yet.</p>'}</section>
        <section class="card-box ch-card"><span class="ch-cap">By queue</span>${qs.length ? '' : '<p class="muted ch-small">No games yet.</p>'}${qs.map(([q, a]) => `<div class="ch-lrow"><span class="nm">${q}</span><span class="muted">${a.n} games · ${a.kda} KDA</span><b style="color:${wrCol(a.wr)}">${a.wr} %</b></div>`).join('')}
      ${mistake ? `<span class="ch-cap" style="margin-top:10px">Most common mistake</span><div class="ch-lrow"><span class="ch-tag">${esc(mistake[0])}</span><span class="muted" style="margin-left:auto">${mistake[1]}× in reviews</span></div>` : ''}</section>
  </div>`;
}

// ---------- games tab ----------
function chGamesTab(c) {
  const byQ = c.games.filter((g) => CHS.q === 'all' || g.queue === CHS.q);
  const needs = byQ.filter(needsReview).length;
  const list = byQ.filter((g) => CHS.f === 'all' || (CHS.f === 'wins' && meOf(g).win) || (CHS.f === 'losses' && !meOf(g).win) || (CHS.f === 'review' && needsReview(g)));
  const a = chAgg(byQ);
  const tc = {}; byQ.forEach((g) => review(g).tags.filter((t) => TAGS_BAD.includes(t)).forEach((t) => { tc[t] = (tc[t] || 0) + 1; }));
  const top = Object.entries(tc).sort((x, y) => y[1] - x[1])[0];
  const stat = (v, l, col) => `<div class="ch-stat"><span class="ch-cap">${l}</span><b style="${col ? 'color:' + col : ''}">${v}</b></div>`;
  const pills = [['all', 'All'], ['wins', 'Wins'], ['losses', 'Losses'], ['review', 'Needs review']].map(([v, l]) => `<button type="button" class="ch-pill" data-chact="f" data-v="${v}" aria-pressed="${CHS.f === v}">${l}${v === 'review' && needs ? `<span class="ch-count">${needs}</span>` : ''}</button>`).join('');
  return `<div class="card-box ch-sumbox">${stat(`${a.w}W ${a.l}L`, `${a.n} games`)}${stat(a.wr + ' %', 'Win rate', wrCol(a.wr))}${stat(a.kda, 'KDA')}${stat(a.csm, 'CS / min')}${(() => { const l = byQ.map(gameLp).filter((x) => x != null); const t = l.reduce((s, x) => s + x, 0); return l.length ? stat((t >= 0 ? '+' : '−') + Math.abs(t), 'LP', t >= 0 ? 'var(--win)' : 'var(--loss)') : ''; })()}
      <div class="ch-sumr"><span class="ch-cap">Most common mistake</span>${top ? `<span class="ch-tag">${esc(top[0])} · ${top[1]}×</span>` : '<span class="muted ch-small">No reviews yet</span>'}</div></div>
    <div class="ch-filters"><div class="ch-pills">${pills}</div><div class="seg" role="group" aria-label="Queue">${CH_QUEUES.map(([v, l]) => `<button type="button" data-chact="q" data-v="${v}" aria-pressed="${CHS.q === v}">${l}</button>`).join('')}</div></div>
    <div class="card-box ch-glist">${list.slice(0, CHS.show).map(chRow).join('') || '<div class="ch-small muted" style="padding:24px">No games here.</div>'}</div>
    ${list.length > CHS.show ? `<button class="btn ch-more" type="button" data-chact="more">Show more games (${list.length - CHS.show})</button>` : ''}`;
}
function chRow(g) {
  const p = meOf(g), o = oppOf(g), o2 = opp2Of(g), open = CHS.open === rkey(g), r = review(g), lpv = gameLp(g);
  const accName = (S.accounts.find((x) => x.id === g.acc) || {}).riotId || '';
  const rev = r.tags.length ? `<span class="ch-tag">${esc(r.tags[0])}</span>${r.tags.length > 1 ? `<span class="muted ch-small">+${r.tags.length - 1}</span>` : ''}` : needsReview(g) ? '<span class="ch-needs"><i></i>Needs review</span>' : r.note ? '<span class="muted ch-small">Note</span>' : '';
  return `<div class="ch-grow ${open ? 'open' : ''}">
    <div class="ch-ghead" data-chact="open" data-v="${esc(rkey(g))}" role="button" tabindex="0" aria-expanded="${open}">
      <span class="ch-gbar ${p.win ? 'w' : 'l'}"></span>
      <div class="ch-gres"><b class="${p.win ? 'w' : 'l'}">${p.win ? 'Victory' : 'Defeat'}</b><span>${esc(g.queue)} · ${fmtDur(g.dur)}</span><span title="${esc(accName)}">${ago(g.end)}</span></div>
      <div class="ch-gme">${champImg(p.champ, 40)}<span class="ch-sp">${spellImg(p.spells[0])}${spellImg(p.spells[1])}</span></div>
      <div class="ch-gvs"><span class="muted ch-small">vs</span>${o ? `<span class="ch-opp">${champImg(o.champ, 40)}${o2 ? `<span class="ch-opp2">${champImg(o2.champ, 22, 6)}</span>` : ''}</span><span class="ch-oppn"><span>${esc(ddName(o.champ))}</span>${o2 ? `<span class="muted ch-small">+ ${esc(ddName(o2.champ))}</span>` : ''}</span>` : '<span class="muted ch-small">—</span>'}</div>
      <div class="ch-gk"><b>${p.k} / <span class="l">${p.d}</span> / ${p.a}</b><span>${kdaOf(p).toFixed(1)} KDA</span></div>
      <div class="ch-gk"><b>${p.cs}</b><span>${(p.cs / (g.dur / 60)).toFixed(1)} CS/min</span></div>
      <div class="ch-gitems">${p.items.map((id) => itemImg(id, 28)).join('')}${p.rb ? `<span class="ch-rb" title="Role quest boots slot">${itemImg(p.rb, 28)}</span>` : ''}</div>
      <b class="ch-glp ${lpv == null ? '' : lpv >= 0 ? 'w' : 'l'}" title="${lpv == null ? (g.queue === 'Normal' ? 'Normal game' : 'LP is known for games played while Alts was running') : 'LP for this game'}">${lpv == null ? '—' : (lpv >= 0 ? '+' : '−') + Math.abs(lpv) + ' LP'}</b>
      <div class="ch-grev">${rev}</div>
      <span class="ch-chev">${chevR}</span>
    </div>${open ? chDetail(g) : ''}</div>`;
}
function chDetail(g) {
  const tabs = [['review', 'Review'], ['score', 'Scoreboard'], ['runes', 'Runes'], ['stats', 'Stats']];
  const acc = S.accounts.find((x) => x.id === g.acc);
  const [nm, tg] = String(acc ? acc.riotId : '').split('#');
  const srv = acc ? String(acc.region || '').toUpperCase() : '';
  let body = '';
  if (CHS.gt === 'score') body = chScore(g);
  else if (CHS.gt === 'runes') body = chRunes(g);
  else if (CHS.gt === 'stats') body = chStats(g);
  else body = chReview(g);
  return `<div class="ch-gdet"><div class="ch-dethead"><div class="seg" role="tablist">${tabs.map(([v, l]) => `<button type="button" role="tab" data-chact="gt" data-v="${v}" aria-pressed="${CHS.gt === v}">${l}</button>`).join('')}</div>
    ${acc && !streamer() ? `<span class="ch-acc"><b>${esc(nm)}<span class="muted">#${esc(tg || '')}</span></b><span class="ch-srv">${esc(srv)}</span></span>` : ''}</div>${body}</div>`;
}
function chReview(g) {
  const p = meOf(g), r = review(g), tl = g.tl || CHS.tl[rkey(g)];
  const same = chGames().filter((x) => ddId(meOf(x).champ) === ddId(p.champ));
  const avg = (f) => same.reduce((s, x) => s + f(x), 0) / Math.max(1, same.length);
  const rows = [
    ['Damage', p.dmg, avg((x) => meOf(x).dmg), k1],
    ['Vision score', p.vis, avg((x) => meOf(x).vis), (v) => Math.round(v)],
    ['CS / min', p.cs / (g.dur / 60), avg((x) => meOf(x).cs / (x.dur / 60)), (v) => v.toFixed(1)],
    ['KDA', kdaOf(p), avg((x) => kdaOf(meOf(x))), (v) => v.toFixed(1)],
  ];
  const perf = rows.map(([l, v, a, f]) => { const up = v >= a; return `<div class="ch-prow"><span>${l}</span><b>${f(v)}</b><span class="ch-pd ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${f(Math.abs(v - a))}</span></div>`; }).join('')
    + (tl && tl.g10 != null ? `<div class="ch-prow"><span>Gold @10 vs lane</span><b style="color:${tl.g10 >= 0 ? 'var(--win)' : 'var(--loss)'}">${tl.g10 >= 0 ? '+' : ''}${tl.g10}</b><span></span></div>` : '');
  const list = p.win ? TAGS_GOOD : TAGS_BAD;
  return `<div class="ch-rvgrid">
    <section class="ch-rvcard"><div class="ch-sechead"><span class="ch-cap">Performance</span><span class="muted ch-small">vs your average on ${esc(ddName(p.champ))}</span></div><div>${perf}</div></section>
    <section class="ch-rvcard"><span class="ch-cap">${p.win ? 'What won the game?' : 'What went wrong?'}</span>
      <div class="ch-tags">${list.map((t) => `<button type="button" class="ch-tagb ${p.win ? 'pos' : ''}" data-chact="tag" data-v="${esc(t)}" data-k="${esc(rkey(g))}" aria-pressed="${r.tags.includes(t)}">${esc(t)}</button>`).join('')}</div>
      <textarea class="ch-note" data-chnote="${esc(rkey(g))}" rows="2" placeholder="${p.win ? 'Anything you want to repeat next time?' : 'What happened? Add a short note…'}">${esc(r.note)}</textarea></section></div>`;
}
function chScore(g) {
  const me = meOf(g), maxD = Math.max(...g.players.map((p) => p.dmg));
  const order = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
  const team = (id) => g.players.filter((p) => p.team === id).sort((a, b) => order.indexOf(a.pos) - order.indexOf(b.pos));
  const block = (ps, mine) => { const won = ps[0] && ps[0].win; const kills = ps.reduce((s, p) => s + p.k, 0); return `<div class="ch-sbteam">
    <div class="ch-sbhead"><span><b class="${won ? 'w' : 'l'}">${won ? 'Victory' : 'Defeat'}</b> · ${kills} kills</span><span>KDA</span><span>Damage</span><span>CS</span><span>Gold</span><span>Items</span></div>
    ${ps.map((p) => { const isMe = p.puuid === me.puuid; const shown = streamer() && !isMe ? 'Player' : p.name; return `<div class="ch-sbrow ${isMe ? 'me' : ''}">
      <span class="ch-sbp">${champImg(p.champ, 32, 8)}<span class="ch-sp">${spellImg(p.spells[0], 15)}${spellImg(p.spells[1], 15)}</span><span class="ch-sbn"><b>${isMe ? 'You' : esc(ddName(p.champ))}</b><span title="${esc(shown)}">${esc(shown)}</span></span></span>
      <span><b>${p.k}/${p.d}/${p.a}</b><i>${kdaOf(p).toFixed(1)}</i></span>
      <span><b>${k1(p.dmg)}</b><em><s class="${mine ? 'w' : 'l'}" style="width:${Math.round(p.dmg / maxD * 100)}%"></s></em></span>
      <span><b>${p.cs}</b><i>${(p.cs / (g.dur / 60)).toFixed(1)}/m</i></span>
      <span><b>${k1(p.gold)}</b></span>
      <span class="ch-sbi">${p.items.map((id) => itemImg(id, 24)).join('')}${p.rb ? `<span class="ch-rb" title="Role quest boots slot">${itemImg(p.rb, 24)}</span>` : ''}</span></div>`; }).join('')}</div>`; };
  return block(team(me.team), true) + block(team(me.team === 100 ? 200 : 100), false);
}
function chRunes(g) {
  const r = meOf(g).runes, dd = CH.dd;
  if (!r || !dd || !dd.tree[r.p]) return '<p class="muted ch-small">Runes for this game are not available.</p>';
  const P = dd.tree[r.p], Sx = dd.tree[r.s];
  const row = (runes, sel, big) => `<div class="ch-rrow">${runes.map((x) => `<span class="ch-rv ${sel.includes(x.id) ? 'on' : ''} ${big ? 'big' : ''}">${runeImg(x.id, big ? 40 : 30)}</span>`).join('')}</div>`;
  const head = (t) => `<div class="ch-rhead">${runeImg(t.id, 26)}<b style="color:${TREE_COL[t.id] || 'var(--text)'}">${esc(t.name)}</b></div>`;
  const prim = `<div class="ch-rcol">${head(P)}${P.slots.map((s, i) => row(s.runes, r.ps, i === 0)).join('')}</div>`;
  const sec = Sx ? `<div class="ch-rcol">${head(Sx)}${Sx.slots.slice(1).map((s) => row(s.runes, r.ss)).join('')}</div>` : '';
  const sh = `<div class="ch-rcol"><div class="ch-rhead"><b>Shards</b></div>${SHARD_ROWS.map((opts, i) => `<div class="ch-rrow">${opts.map(([id, n, f]) => `<span class="ch-shv ${r.sh && r.sh[i] === id ? 'on' : ''}">${shardImg(f, n)}</span>`).join('')}</div>`).join('')}</div>`;
  return `<div class="ch-runes">${prim}${sec}${sh}</div>`;
}
function chStats(g) {
  const p = meOf(g), tl = g.tl || CHS.tl[rkey(g)];
  const team = g.players.filter((x) => x.team === p.team);
  const teamD = team.reduce((s, x) => s + x.dmg, 0);
  const kp = Math.round((p.k + p.a) / Math.max(1, p.teamK) * 100), share = Math.round(p.dmg / Math.max(1, teamD) * 100);
  const n = (v) => Number(v || 0).toLocaleString('en');
  const tile = (v, l) => `<div class="ch-tile2"><b>${v}</b><span>${l}</span></div>`;
  const seg = (w, c, l) => (w > 0 ? `<span style="flex:${w};background:${c}" title="${l}"></span>` : '');
  const sg = (v) => (v == null ? '—' : (v >= 0 ? '+' : '') + v);
  const laning = [['Gold @10', tl && tl.g10, true], ['Gold @15', tl && tl.g15, true], ['CS @10', tl && tl.cs10, false]];
  return `<div class="ch-st">
    <div class="ch-tiles">${tile(kdaOf(p).toFixed(1), 'KDA')}${tile(kp + ' %', 'Kill participation')}${tile(k1(p.dmg), 'Damage')}${tile(k1(p.gold), 'Gold')}${tile((p.cs / (g.dur / 60)).toFixed(1), 'CS / min')}${tile(p.vis, 'Vision score')}</div>
    <div class="ch-rvgrid even">
      <section class="ch-rvcard"><div class="ch-sechead"><span class="ch-cap">Damage breakdown</span><span class="muted ch-small">${share} % of team damage</span></div>
        <div class="ch-stbar">${seg(p.mag, '#8C8CFF', 'Magic')}${seg(p.phys, '#FF8F6B', 'Physical')}${seg(p.tru, '#E7E9F0', 'True')}</div>
        <div class="ch-legend"><span><i style="background:#8C8CFF"></i>Magic ${n(p.mag)}</span><span><i style="background:#FF8F6B"></i>Physical ${n(p.phys)}</span><span><i style="background:#E7E9F0"></i>True ${n(p.tru)}</span></div>
        <div class="ch-strow"><span>Damage taken</span><b>${n(p.taken)}</b></div><div class="ch-strow"><span>Damage to objectives</span><b>${n(p.obj)}</b></div></section>
      <section class="ch-rvcard"><span class="ch-cap">Laning${oppOf(g) ? ' vs ' + esc(ddName(oppOf(g).champ)) : ''}</span>
        ${laning.map(([l, v, signed]) => `<div class="ch-strow"><span>${l}</span><b style="color:${signed && v != null ? (v >= 0 ? 'var(--win)' : 'var(--loss)') : 'var(--text)'}">${signed ? sg(v) : v == null ? '—' : v}</b></div>`).join('')}
        ${!tl ? '<span class="muted ch-small">Loading the game timeline…</span>' : tl.g10 == null && tl.cs10 == null ? '<span class="muted ch-small">Riot has no timeline for this game.</span>' : ''}</section>
    </div></div>`;
}

// ---------- actions ----------
async function chTimeline(k) {
  const [id, acc] = [k.slice(0, k.lastIndexOf(':')), k.slice(k.lastIndexOf(':') + 1)];
  const g = CH.games.find((x) => x.id === id && x.acc === acc);
  if (!g || g.tl || CHS.tl[k] !== undefined) return;
  CHS.tl[k] = null;
  const tl = await ipc.invoke('matchTimeline', id, acc);
  if (tl) { g.tl = tl; CHS.tl[k] = tl; } else { CHS.tl[k] = { g10: null, g15: null, cs10: null }; }
  if (S.view === 'champions' && CHS.open === k) renderKeep();
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-chact]');
  if (!el) return;
  const act = el.dataset.chact, v = el.dataset.v;
  switch (act) {
    case 'tab': CHS.tab = v; CHS.open = null; CHS.bdel = null; break;
    case 'champ': if (chDragged) return; if (CHS.champ !== v) { CHS.prev = CHS.champ; CHS.champ = v; CHS.open = null; CHS.anim = true; CHS.m = null; CHS.build = 0; } break;
    case 'pool': CHS.idx = Math.max(0, CHS.idx + Number(v)); chPlace(); return;
    case 'main': { const cur = S.status.champPool || {}; const next = { ...cur, main: cur.main === v ? null : v }; S.status.champPool = await ipc.invoke('champPool', next); toast(next.main ? ddName(v) + ' is your main champion' : 'Main champion removed'); break; }
    case 'q': CHS.q = v; CHS.open = null; CHS.show = 30; break;
    case 'f': CHS.f = v; CHS.open = null; CHS.show = 30; break;
    case 'more': CHS.show += 30; break;
    case 'open': CHS.open = CHS.open === v ? null : v; if (CHS.open) chTimeline(v); break;
    case 'gt': CHS.gt = v; break;
    case 'tag': {
      const k = el.dataset.k, r = CH.reviews[k] || { tags: [], note: '' };
      r.tags = r.tags.includes(v) ? r.tags.filter((t) => t !== v) : [...r.tags, v];
      CH.reviews[k] = r; ipc.invoke('review', k, r); break;
    }
    default: if (CH_ACTS[act]) { if (await CH_ACTS[act](el, v, e) === false) return; break; } return;
  }
  renderKeep();
});
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.ch-ghead')) { e.preventDefault(); e.target.click(); } });
let chNoteTimer = null;
document.addEventListener('input', (e) => {
  const k = e.target.dataset && e.target.dataset.chnote;
  if (!k) return;
  const r = CH.reviews[k] || { tags: [], note: '' };
  r.note = e.target.value; CH.reviews[k] = r;
  clearTimeout(chNoteTimer); chNoteTimer = setTimeout(() => ipc.invoke('review', k, r), 400);
});
// new games saved in the background
let chReloadAt = 0, chReloadTimer = null;
ipc.on('matches', async (m) => {
  CH.syncing = !!m.running; CH.sync = m;
  if (!CH.loaded) return;
  // new games: reload the list at most every 4 s; otherwise just update the progress bar
  const bar = document.querySelector('.ch-syncbar');
  if (bar && m.running) { const tmp = document.createElement('div'); tmp.innerHTML = chSyncBar(); if (tmp.firstElementChild) bar.replaceWith(tmp.firstElementChild); }
  // the bar is not on the page yet (saving started after the page was drawn): draw it now
  else if (!bar && m.running && S.view === 'champions' && !CHS.open && !gEdit && !(document.activeElement && document.activeElement.matches && document.activeElement.matches('input, textarea, [contenteditable]'))) renderKeep();
  const due = () => { chReloadAt = Date.now(); chLoad(true); };
  if (!m.running) { clearTimeout(chReloadTimer); due(); return; }
  if (m.done && !chReloadTimer) chReloadTimer = setTimeout(() => { chReloadTimer = null; if (!CHS.open && !gEdit && !(document.activeElement && document.activeElement.matches && document.activeElement.matches('input, textarea, [contenteditable]'))) due(); }, Math.max(0, 4000 - (Date.now() - chReloadAt)));
});

// ---------- Focus on: tips worked out from your last 20 games on this champion, by role ----------
const FOCUS_TAG = {
  'died to gank': ['You keep dying to ganks', 'Ward the river before the enemy jungler can arrive, and play closer to your tower when they go missing.'],
  'bad wave': ['Your waves cost you', 'Push before you back, and freeze when you are ahead instead of shoving into an unwarded lane.'],
  'tilt': ['Tilt shows up in your reviews', 'After two losses in a row, take a short break before the next game.'],
  'late back': ['You back too late', 'Back right after a push or a kill, not when you are already low on health and mana.'],
  'bad trade': ['Your trades go wrong', 'Trade when the enemy uses a key spell or goes for CS, not when their abilities are up.'],
  'missed CS': ['You miss CS', 'Last-hit practice in the tool for 5 minutes before ranked helps more than you think.'],
  'no vision': ['You play without vision', 'Buy a control ward on every back and place it where the jungler enters your lane.'],
  'bad teamfight': ['Teamfights go wrong', 'Stay next to your team and wait for the enemy to use their engage before you go in.'],
};
function chFocus(c) {
  const gs = c.games.slice(0, 20);
  if (gs.length < 5) return [];
  const role = (gs.map((g) => meOf(g).pos).sort((a, b) => gs.filter((g) => meOf(g).pos === b).length - gs.filter((g) => meOf(g).pos === a).length)[0]) || 'MIDDLE';
  const avg = (f) => gs.reduce((s, g) => s + f(g), 0) / gs.length;
  const deaths = avg((g) => meOf(g).d), csm = avg((g) => meOf(g).cs / (g.dur / 60)), vpm = avg((g) => meOf(g).vis / (g.dur / 60));
  const kp = avg((g) => (meOf(g).k + meOf(g).a) / Math.max(1, meOf(g).teamK)) * 100;
  const share = avg((g) => meOf(g).dmg / Math.max(1, g.players.filter((p) => p.team === meOf(g).team).reduce((s, p) => s + p.dmg, 0))) * 100;
  const tls = gs.map((g) => g.tl).filter((t) => t && t.g10 != null);
  const out = [];
  const csT = { TOP: 7, MIDDLE: 7.5, BOTTOM: 8, JUNGLE: 5.5 }[role];
  const vT = { UTILITY: 1.8, JUNGLE: 1.0 }[role] || 0.7;
  const kpT = role === 'UTILITY' || role === 'JUNGLE' ? 55 : 45;
  if (deaths > (role === 'UTILITY' ? 7 : 6)) out.push({ s: deaths - 6, t: 'You die too often', d: `${deaths.toFixed(1)} deaths per game in your last ${gs.length}. Each death gives the enemy gold and time.`, goal: { type: 'Per game', metric: 'Deaths', target: 5, scope: 'Ranked' } });
  if (csT && csm < csT) out.push({ s: (csT - csm) * 2, t: 'Farm more', d: `${csm.toFixed(1)} CS per minute. Aim for ${csT} and catch side waves between fights.`, goal: { type: 'Average', metric: 'CS / min', target: csT, scope: 'Ranked' } });
  if (vpm < vT) { const target = Math.round(vT * 30); out.push({ s: (vT - vpm) * 5, t: 'Place more wards', d: `${(vpm * 30).toFixed(0)} vision score in a 30 minute game. ${role === 'UTILITY' ? 'As support, vision is your main job.' : 'Use your trinket every time it is ready.'}`, goal: { type: 'Per game', metric: 'Vision score', target, scope: 'Ranked' } }); }
  if (kp < kpT) out.push({ s: (kpT - kp) / 5, t: 'Join more fights', d: `You take part in ${Math.round(kp)} % of your team’s kills. ${role === 'JUNGLE' || role === 'UTILITY' ? 'Look for plays with your lanes.' : 'Move with your team after you push your wave.'}`, goal: { type: 'Average', metric: 'Kill participation', target: kpT, scope: 'Ranked' } });
  if (role !== 'UTILITY' && role !== 'JUNGLE' && share < 20) out.push({ s: (20 - share) / 4, t: 'Deal more damage', d: `${Math.round(share)} % of your team’s damage. Look for more trades and stay in fights longer.`, goal: { type: 'Average', metric: 'Damage', target: 20, scope: 'Ranked' } });
  if (tls.length >= 5) { const g10 = tls.reduce((s, t) => s + t.g10, 0) / tls.length; if (g10 < -150) out.push({ s: -g10 / 150, t: 'You fall behind in lane', d: `${Math.round(g10)} gold behind your lane opponent at 10 minutes on average.`, goal: { type: 'Average', metric: 'Gold @10', target: 0, scope: 'Ranked' } }); }
  const tc = {}; gs.forEach((g) => review(g).tags.filter((t) => TAGS_BAD.includes(t)).forEach((t) => { tc[t] = (tc[t] || 0) + 1; }));
  const top = Object.entries(tc).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 3 && FOCUS_TAG[top[0]]) out.push({ s: top[1], t: FOCUS_TAG[top[0]][0], d: `${top[1]} of your last ${gs.length} games. ${FOCUS_TAG[top[0]][1]}` });
  return out.sort((a, b) => b.s - a.s);
}
function chFocusHtml(c) {
  const f = chFocus(c).slice(0, 2);
  if (!f.length) return `<p class="muted ch-small" style="margin:0">${c.games.length < 5 ? 'Play at least 5 games to get tips.' : 'Nothing stands out in your last games. Keep it up.'}</p>`;
  return f.map((x) => `<div class="ch-focus"><b>${esc(x.t)}</b><span>${esc(x.d)}</span></div>`).join('');
}

// ---------- pool: arrows, dragging, and moving without a full redraw ----------
let chDragged = false, chDrag = null;
function chPlace() {
  const t = document.getElementById('chTrack'); if (!t) { renderKeep(); return; }
  const n = t.children.length, maxI = Math.max(0, n - 4);
  CHS.idx = Math.min(Math.max(0, CHS.idx), maxI);
  t.style.transition = ''; t.style.transform = `translateX(calc(${-CHS.idx} * (100% + 16px) / 4))`;
  const l = document.querySelector('.ch-pnav.l'), r = document.querySelector('.ch-pnav.r');
  if (l) l.classList.toggle('off', CHS.idx <= 0); if (r) r.classList.toggle('off', CHS.idx >= maxI);
}
document.addEventListener('mousedown', (e) => {
  const p = e.target.closest && e.target.closest('#chPool');
  if (!p || e.button !== 0 || e.target.closest('.ch-pnav')) return;
  const t = document.getElementById('chTrack'); const first = t.firstElementChild;
  chDrag = { x: e.clientX, step: first ? first.getBoundingClientRect().width + 16 : 300, start: CHS.idx, moved: false, t };
});
document.addEventListener('mousemove', (e) => {
  if (!chDrag) return;
  const dx = e.clientX - chDrag.x;
  if (Math.abs(dx) > 5) chDrag.moved = true;
  if (!chDrag.moved) return;
  chDrag.t.style.transition = 'none';
  chDrag.t.style.transform = `translateX(${-chDrag.start * chDrag.step + dx}px)`;
});
document.addEventListener('mouseup', (e) => {
  if (!chDrag) return;
  const d = chDrag; chDrag = null;
  if (!d.moved) return;
  chDragged = true; setTimeout(() => { chDragged = false; }, 50);
  CHS.idx = d.start - Math.round((e.clientX - d.x) / d.step);
  d.t.style.transition = '';
  chPlace();
});
