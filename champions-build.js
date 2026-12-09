/* Alts renderer: Champions page, Matchups and Builds tabs and the Customize dialog.
   Builds that come from your games are worked out here ("Auto"); anything you change
   is saved in champions.json ("Custom") and can be reset to auto. */
'use strict';

const SR_SPELLS = [4, 14, 12, 3, 21, 1, 6, 7, 11]; // Flash, Ignite, Teleport, Exhaust, Barrier, Cleanse, Ghost, Heal, Smite
const DEF_SKILLS = 'QWEQQRQWQWRWWEEREE';
const PHASES = ['Lvl 1–5', 'Lvl 6+', 'Mid game'];
const ICATS = ['Starter', 'Consumables', 'Boots', 'Basic', 'Epic', 'Legendary'];
const editIc = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.2 1.8l2 2L4 10H2V8z"/></svg>';

// ---------- working out builds from games ----------
const most = (arr) => { const c = {}; arr.forEach((x) => { if (x != null && x !== 0) c[x] = (c[x] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k]) => k); };
function startFor(champ, role) {
  if (role === 'JUNGLE') return [1102, 2003];
  if (role === 'UTILITY') return [3865, 2003];
  if (role === 'BOTTOM') return [1055, 2003];
  const t = ddTags(champ);
  if (t.includes('Mage')) return [1056, 2003];
  if (t.includes('Tank')) return [1054, 2003];
  return [1055, 2003];
}
function autoBuild(champ, games) {
  const rs = games.map((g) => meOf(g).runes).filter(Boolean);
  const key = Number(most(rs.map((r) => r.ps[0]))[0]) || null;
  const withKey = rs.filter((r) => r.ps[0] === key);
  const prim = withKey[0] ? withKey[0].p : null;
  const ps = [key, ...[1, 2, 3].map((i) => Number(most(withKey.map((r) => r.ps[i]))[0]) || null)];
  const sec = Number(most(withKey.map((r) => r.s))[0]) || null;
  const withSec = withKey.filter((r) => r.s === sec);
  const ss = most(withSec.flatMap((r) => r.ss)).slice(0, 2).map(Number);
  const sh = [0, 1, 2].map((i) => Number(most(withKey.map((r) => r.sh && r.sh[i]))[0]) || SHARD_ROWS[i][0][0]);
  const spells = most(games.map((g) => meOf(g).spells.slice().sort((a, b) => (a === 4 ? -1 : b === 4 ? 1 : a - b)).join(',')))[0];
  // finished items: how often and how early they are built
  const cnt = {}, pos = {};
  for (const g of games) meOf(g).items.slice(0, 6).forEach((id, i) => { const d = CH.dd && CH.dd.item[id]; if (!id || !d || !d.final || (d.gold || 0) < 900) return; cnt[id] = (cnt[id] || 0) + 1; pos[id] = (pos[id] || 0) + i; });
  const ranked = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]).map(Number);
  const core = ranked.slice(0, 3).sort((a, b) => pos[a] / cnt[a] - pos[b] / cnt[b]);
  const role = (most(games.map((g) => meOf(g).pos))[0]) || 'MIDDLE';
  // start items and skill order from the game timelines, when they are saved
  const tls = games.map((g) => g.tl).filter((t) => t && t.start);
  const start = tls.length ? (most(tls.map((t) => t.start.join(',')).filter(Boolean))[0] || '').split(',').filter(Boolean).map(Number) : [];
  const sk = most(tls.map((t) => t.skills).filter((x) => x && x.length >= 16))[0] || null;
  return { key, prim, ps, sec, ss, sh, spells: spells ? spells.split(',').map(Number) : [4, 14], start: start.length ? start : startFor(champ, role), core, situ: ranked.slice(3, 7), skills: sk ? (sk + DEF_SKILLS.slice(sk.length)).slice(0, 18) : null, autoStart: !!start.length, autoSkills: !!sk };
}
const treeOfKey = (key) => (CH.dd ? Object.values(CH.dd.tree).find((t) => t.slots[0].runes.some((r) => r.id === key)) : null);
const sameRunes = (g, b) => { const r = meOf(g).runes; return r && r.ps[0] === b.key && (!b.sec || r.s === b.sec); };

// ---------- shared build card ----------
function runeStack(key, sec, s = 56) {
  const bs = Math.round(s / 2);
  return `<span class="ch-rstack" style="width:${s}px;height:${s}px">${runeImg(key, s)}${sec ? `<span class="ch-secb" style="width:${bs}px;height:${bs}px">${runeImg(sec, Math.round(bs * 0.68))}</span>` : ''}</span>`;
}
function runeSum(b) {
  const prim = (b.ps || []).slice(1).filter(Boolean).map((id) => runeImg(id, 28)).join('');
  const sec = (b.ss || []).filter(Boolean).map((id) => runeImg(id, 28)).join('');
  const sh = (b.sh || []).map((id, i) => { const o = SHARD_ROWS[i].find((x) => x[0] === id) || SHARD_ROWS[i][0]; return `<span class="ch-shc">${shardImg(o[2], o[1], 18)}</span>`; }).join('');
  return `<div class="ch-rsum"><span class="ch-rdiv"></span><span class="ch-rstk"><span class="ch-rg">${prim}</span><span class="ch-rg">${sec}</span></span><span class="ch-rdiv"></span><span class="ch-rg sh">${sh}</span></div>`;
}
const itemBig = (id) => itemImg(id, 44);
function buildCard(b, custAttr) {
  const pt = CH.dd && CH.dd.tree[b.prim], st = CH.dd && CH.dd.tree[b.sec];
  const kn = (CH.dd && CH.dd.rune[b.key] || {}).name || '';
  return `<div class="ch-bbox">
    <button class="ch-custb" type="button" ${custAttr}>${editIc}Customize</button>
    <div class="ch-rtop"><div class="ch-bcol"><span class="ch-cap">Runes</span><div class="ch-rline">${runeStack(b.key, b.sec)}<div><b style="display:block;font-size:15px">${esc(kn)}</b><span class="muted ch-small">${pt ? esc(pt.name) : ''}${st ? ' · ' + esc(st.name) : ''}</span></div>${runeSum(b)}</div></div>
      <span class="ch-rbig"></span><div class="ch-bcol"><span class="ch-cap">Summoners</span><div class="ch-irow" style="align-items:center">${(b.spells || []).map((id) => spellImg(id, 40)).join('')}</div></div></div>
    <div class="ch-bline"></div>
    <div class="ch-btop">
      <div class="ch-bcol"><span class="ch-cap">Start</span><div class="ch-irow">${(b.start || []).map(itemBig).join('')}</div></div>
      <span class="ch-barrow">${chevR}</span>
      <div class="ch-bcol"><span class="ch-cap">Core</span><div class="ch-irow">${(b.core || []).map(itemBig).join('') || '<span class="muted ch-small">Not enough games yet</span>'}</div></div>
      <span class="ch-bsep"></span>
      <div class="ch-bcol"><span class="ch-cap">Situational</span><div class="ch-irow">${(b.situ || []).map(itemBig).join('')}</div></div>
    </div></div>`;
}

// ---------- Matchups ----------
function muList(c) {
  const by = {};
  for (const g of c.games) { const o = oppOf(g); if (!o) continue; const id = ddId(o.champ); (by[id] = by[id] || []).push(g); }
  const saved = Object.keys(cdChamp(c.id).mu || {});
  for (const id of saved) if (!by[id]) by[id] = [];
  return Object.entries(by).map(([id, gs]) => { const a = chAgg(gs); return { id, games: gs, ...a, diff: !a.n ? 'New' : a.wr < 45 ? 'Hard' : a.wr > 55 ? 'Easy' : 'Even' }; }).sort((a, b) => b.n - a.n);
}
const DIFF_COL = { Hard: 'var(--loss)', Even: 'var(--text2)', Easy: 'var(--win)', New: 'var(--muted)' };
function muData(c, opp) { const cd = cdChamp(c.id); cd.mu = cd.mu || {}; return (cd.mu[opp] = cd.mu[opp] || {}); }
function muBuild(c, m) { const d = muData(c, m.id); return d.build ? { ...d.build, custom: true } : autoBuild(c.id, m.games.length >= 2 ? m.games : c.games); }
function chMatchups(c) {
  const list = muList(c);
  if (!list.length) return '<div class="card-box ch-empty">No lane opponents yet. Matchups appear after your first games.</div>';
  if (!CHS.m || !list.find((x) => x.id === CHS.m)) CHS.m = list[0].id;
  const m = list.find((x) => x.id === CHS.m), d = muData(c, m.id), b = muBuild(c, m);
  const tl = m.games.map((g) => g.tl).filter((t) => t && t.g15 != null);
  const g15 = tl.length ? Math.round(tl.reduce((s, t) => s + t.g15, 0) / tl.length) : null;
  const bg = m.games.filter((g) => sameRunes(g, b)), ba = chAgg(bg);
  const big = (v, l, col) => `<div class="ch-big2"><span class="ch-cap">${l}</span><b style="${col ? 'color:' + col : ''}">${v}</b></div>`;
  return `<div class="ch-mu">
    <div class="ch-mulist" role="listbox" aria-label="Lane opponents">${list.map((y) => `<button type="button" class="ch-mi ${y.id === m.id ? 'on' : ''}" data-chact="mu" data-v="${esc(y.id)}">${champImg(y.id, 36)}<span class="t"><b>${esc(ddName(y.id))}</b><span class="muted ch-small">${y.diff === 'New' ? 'No games yet' : y.diff + ' · ' + y.n + ' games'}</span></span>${y.n ? `<b style="color:${wrCol(y.wr)}">${y.wr} %</b>` : ''}</button>`).join('')}
      <button type="button" class="ch-mi add" data-chact="muAdd">${ic('plus', 14)}Add matchup</button></div>
    <div class="ch-mudet">
      <div class="ch-muhead">${champImg(m.id, 64, 16)}<div style="flex:1 1 160px"><div class="ch-cap" style="color:${DIFF_COL[m.diff]}">${m.diff === 'New' ? 'No games yet' : m.diff + ' matchup'}</div><div class="ch-vs">vs ${esc(ddName(m.id))}</div></div>
        <div class="ch-bigs2">${big(m.n ? m.wr + ' %' : '—', 'Win rate', m.n ? wrCol(m.wr) : '')}${big(m.n, 'Games')}${big(g15 == null ? '—' : (g15 >= 0 ? '+' : '−') + Math.abs(g15), 'Gold @15', g15 == null ? '' : g15 >= 0 ? 'var(--win)' : 'var(--loss)')}</div></div>
      ${planBlock(c, m, d, list)}
      <div><div class="ch-sechead"><div class="ch-hrow"><span class="ch-cap">Build for this matchup</span>${b.custom ? '<span class="ch-src cus">Custom</span><button class="ch-resetb" type="button" data-chact="muReset">Reset to auto</button>' : '<span class="ch-src">Auto · from your games</span>'}</div>${ba.n ? `<span class="muted ch-small"><b style="color:${wrCol(ba.wr)}">${ba.wr} %</b> · ${ba.n} games</span>` : ''}</div>${buildCard(b, 'data-chact="custMu"')}</div>
    </div></div>`;
}
function phasesOf(d) { if (!d.phases) d.phases = PHASES.map((h) => ({ h, t: '' })); return d.phases; }
function planBlock(c, m, d, list) {
  const ph = phasesOf(d);
  const others = list.filter((y) => y.id !== m.id && (muData(c, y.id).phases || []).some((p) => p.t));
  return `<div><div class="ch-sechead"><span class="ch-cap">Game plan</span>
      ${others.length ? `<div style="position:relative"><button class="ch-linkb" type="button" data-chact="copyMenu">${ic('file', 12)}Copy from…</button>${CHS.copyOpen ? `<div class="ch-cmenu">${others.map((y) => `<button type="button" data-chact="copyFrom" data-v="${esc(y.id)}">${champImg(y.id, 24, 6)}<span>vs ${esc(ddName(y.id))}</span></button>`).join('')}</div>` : ''}</div>` : ''}</div>
    <div class="ch-pgrid">${ph.map((p, i) => `<div class="ch-pbox"><button class="ch-pdel" type="button" data-chact="pdel" data-v="${i}" aria-label="Delete phase">×</button>
        <div class="ch-ph" contenteditable="true" spellcheck="false" data-chph="${i}" data-placeholder="Phase name">${esc(p.h)}</div>
        <div class="ch-pt" contenteditable="true" spellcheck="false" data-chpt="${i}" data-placeholder="Add your plan…">${esc(p.t)}</div></div>`).join('')}
      <button class="ch-pnew" type="button" data-chact="padd"><span class="ch-addic" style="width:32px;height:32px">${ic('plus', 14)}</span>Add phase</button></div></div>`;
}
const curChamp = () => CHS.champ;
// the selected champion with its games (as on the page)
const curC = () => chPool(chGames()).find((p) => p.id === CHS.champ) || { id: CHS.champ, games: [], n: 0 };
CH_ACTS.mu = (el, v) => { CHS.m = v; CHS.copyOpen = false; };
CH_ACTS.copyMenu = () => { CHS.copyOpen = !CHS.copyOpen; };
CH_ACTS.copyFrom = (el, v) => { const src = muData(curC(), v); muData(curC(), CHS.m).phases = (src.phases || []).map((p) => ({ ...p })); CHS.copyOpen = false; cdSave(); };
CH_ACTS.pdel = (el, v) => { const d = muData(curC(), CHS.m); phasesOf(d).splice(Number(v), 1); cdSave(); };
CH_ACTS.padd = () => { const d = muData(curC(), CHS.m); phasesOf(d).push({ h: 'New phase', t: '' }); cdSave(); };
CH_ACTS.muReset = () => { delete muData(curC(), CHS.m).build; cdSave(); toast('Build reset to auto'); };
CH_ACTS.muAdd = () => { chOpenAdd('matchup'); return false; };
document.addEventListener('input', (e) => {
  const t = e.target, ds = t.dataset || {};
  if (ds.chph === undefined && ds.chpt === undefined) return;
  const d = muData(curC(), CHS.m), ph = phasesOf(d);
  if (ds.chph !== undefined) ph[+ds.chph].h = t.innerText.trim();
  else ph[+ds.chpt].t = t.innerText.trim();
  cdSave();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.chph !== undefined) { e.preventDefault(); e.target.blur(); } });

// ---------- Builds ----------
function buildList(c) {
  const cd = cdChamp(c.id); cd.builds = cd.builds || []; cd.over = cd.over || {}; cd.hiddenAuto = cd.hiddenAuto || [];
  const groups = {};
  for (const g of c.games) { const r = meOf(g).runes; if (!r) continue; const k = r.ps[0] + ':' + r.s; (groups[k] = groups[k] || []).push(g); }
  const autos = Object.entries(groups).filter(([, gs]) => gs.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 4)
    .filter(([k]) => !cd.hiddenAuto.includes(k))
    .map(([k, gs]) => { const base = autoBuild(c.id, gs); const o = cd.over[k]; return { ...(o || base), id: 'auto:' + k, auto: true, custom: !!o, name: (o && o.name) || (CH.dd && CH.dd.rune[base.key] || {}).name || 'Build' }; });
  const own = cd.builds.map((b, i) => ({ ...b, id: 'own:' + i, own: true, custom: true }));
  return [...autos, ...own].map((b) => { const gs = c.games.filter((g) => sameRunes(g, b)); return { ...b, ...chAgg(gs), pick: c.n ? Math.round(gs.length / c.n * 100) : 0 }; });
}
function chBuilds(c) {
  loadAbil(c.id);
  const list = buildList(c);
  if (!list.length) return `<div class="card-box ch-empty">No builds yet. Builds appear after 3 games with the same runes, or make your own.<button class="btn sm" type="button" data-chact="bnew" style="margin-top:6px">${ic('plus', 14)}New build</button></div>`;
  CHS.build = Math.min(CHS.build || 0, list.length - 1);
  const b = list[CHS.build];
  const statc = (v, l, col) => `<div class="ch-big2" style="align-items:flex-end"><span class="ch-cap">${l}</span><b style="${col ? 'color:' + col : ''}">${v}</b></div>`;
  return `<div class="ch-btab">
    <div class="ch-blist"><span class="ch-cap" style="padding:0 14px 10px">Your builds</span>${list.map((x, i) => `<div class="ch-bitem ${i === CHS.build ? 'on' : ''}" data-chact="bsel" data-v="${i}" role="button" tabindex="0">${runeStack(x.key, x.sec, 40)}<span class="t"><b>${esc(x.name || 'Untitled build')}</b><span class="muted ch-small">${x.auto && x.custom ? 'Changed · ' : x.own ? 'Yours · ' : ''}${x.n} games</span></span>${x.n ? `<b style="color:${wrCol(x.wr)}">${x.wr} %</b>` : ''}<button class="ch-bdel ${CHS.bdel === i ? 'arm' : ''}" type="button" data-chact="bdel" data-v="${i}" aria-label="Delete build">${CHS.bdel === i ? 'Delete?' : '×'}</button></div>`).join('')}
      <button class="ch-bnew" type="button" data-chact="bnew">+ New build</button></div>
    <div class="ch-bdetail">
      <div class="ch-sechead" style="align-items:flex-end;margin:0"><div><div style="font-size:24px;font-weight:700">${esc(b.name || 'Untitled build')}</div><div class="muted" style="font-size:13px;margin-top:4px">${b.own ? 'Your own build' : b.custom ? 'Changed by you · from your games' : CHS.build === 0 ? 'Your most played build' : 'From your games'}${b.custom && b.auto ? ` · <button class="ch-resetb" type="button" data-chact="bReset">Reset to auto</button>` : ''}</div></div>
        <div class="ch-bigs2">${statc(b.n ? b.wr + ' %' : '—', 'Win rate', b.n ? wrCol(b.wr) : '')}${statc(b.n, 'Games')}${statc(b.pick + ' %', 'Pick rate')}</div></div>
      ${buildCard(b, 'data-chact="custBuild"')}
      ${skillsBlock(c, b)}
    </div></div>`;
}
function buildRef(c, i) {
  const list = buildList(c), b = list[i]; const cd = cdChamp(c.id);
  if (!b) return null;
  if (b.own) return { get: () => cd.builds[+b.id.split(':')[1]], set: (v) => { cd.builds[+b.id.split(':')[1]] = v; }, del: () => cd.builds.splice(+b.id.split(':')[1], 1), reset: null };
  const k = b.id.slice(5);
  return { get: () => cd.over[k] || null, set: (v) => { cd.over[k] = v; }, del: () => { cd.hiddenAuto.push(k); delete cd.over[k]; }, reset: () => { delete cd.over[k]; } };
}
CH_ACTS.bsel = (el, v) => { CHS.build = Number(v); CHS.bdel = null; skEdit = false; };
CH_ACTS.bdel = (el, v) => { const i = Number(v); if (CHS.bdel !== i) { CHS.bdel = i; return; } const r = buildRef(curC(), i); if (r) r.del(); CHS.bdel = null; CHS.build = 0; cdSave(); toast('Build deleted'); };
CH_ACTS.bReset = () => { const r = buildRef(curC(), CHS.build); if (r && r.reset) { r.reset(); cdSave(); toast('Build reset to auto'); } };


// ---------- skill order ----------
const ABIL = {};
function loadAbil(id) {
  if (ABIL[id] || !CH.dd) return;
  ABIL[id] = 'loading';
  fetch(`${DDA}/cdn/${verOr()}/data/en_US/champion/${id}.json`).then((r) => r.json()).then((j) => { ABIL[id] = j.data[id].spells.map((s) => s.image.full); if (S.view === 'champions' && CHS.tab === 'builds') renderKeep(); }).catch(() => { ABIL[id] = null; });
}
const abil = (k, s = 28) => { const a = ABIL[CHS.champ]; const i = 'QWER'.indexOf(k); return Array.isArray(a) ? `<img src="${DDA}/cdn/${verOr()}/img/spell/${a[i]}" alt="${k}" style="width:${s}px;height:${s}px;border-radius:6px;display:block">` : `<span class="chempty" style="width:${s}px;height:${s}px"></span>`; };
function maxOrder(o) {
  const done = {}, cnt = { Q: 0, W: 0, E: 0 };
  [...o].forEach((k, i) => { if (cnt[k] !== undefined) { cnt[k]++; if (cnt[k] === 5 && done[k] === undefined) done[k] = i; } }); // empty levels ("-") are skipped
  return ['Q', 'W', 'E'].sort((a, b) => (done[a] ?? 99 + (5 - cnt[a])) - (done[b] ?? 99 + (5 - cnt[b])));
}
let skEdit = false;
// Checks a skill order the way the game does. Returns the problems and the levels that cause them.
// Q, W and E: at most 5 points, and point n needs champion level 2n-1 (1, 3, 5, 7, 9).
// R: one point at 6, a second at 11, a third at 16, never earlier.
function skillIssues(o) {
  const bad = new Set(), msgs = [], cnt = { Q: 0, W: 0, E: 0, R: 0 };
  [...o].forEach((k, i) => {
    const lvl = i + 1;
    if (!cnt.hasOwnProperty(k)) { bad.add(i); msgs.push(`Level ${lvl} has no skill`); return; }
    cnt[k]++;
    if (k === 'R') {
      const allowed = lvl >= 16 ? 3 : lvl >= 11 ? 2 : lvl >= 6 ? 1 : 0;
      if (cnt.R > allowed) { bad.add(i); msgs.push(lvl < 6 ? `R can't be leveled before level 6` : `R point ${cnt.R} needs level ${[6, 11, 16][cnt.R - 1] || 16}`); }
    } else if (cnt[k] > 5) { bad.add(i); msgs.push(`${k} has more than 5 points`); }
    else if (lvl < 2 * cnt[k] - 1) { bad.add(i); msgs.push(`${k} point ${cnt[k]} needs level ${2 * cnt[k] - 1}`); }
  });
  return { bad, msgs: [...new Set(msgs)] };
}
function skillsBlock(c, b) {
  const o = b.skills || DEF_SKILLS;
  const iss = skillIssues(o);
  const grid = 'QWER'.split('').map((k) => `<div class="ch-skrow"><span class="ch-skk ${k === 'R' ? 'r' : ''}">${k}</span>${[...o].map((x, i) => `<span class="ch-sk ${x === k ? (k === 'R' ? 'r' : 'on') : ''} ${x === k && iss.bad.has(i) ? 'bad' : ''} ${skEdit ? 'ed' : ''}" ${skEdit ? `data-chact="sk" data-v="${k}:${i}" title="Level ${i + 1}: ${x === k ? 'click to clear' : k}"` : ''}>${x === k ? i + 1 : ''}</span>`).join('')}</div>`).join('');
  const mo = maxOrder(o).map((k) => `<span class="ch-mo">${abil(k)}<b>${k}</b></span>`).join('<span class="muted">›</span>');
  const btn = skEdit ? '<button class="ch-custb" type="button" data-chact="skDone" style="color:var(--text)">Done</button>' : `<button class="ch-custb" type="button" data-chact="skEdit">${editIc}Customize</button>`;
  const help = iss.msgs.length ? `<span class="ch-skerr">${ic('alert', 14)}${esc(iss.msgs.slice(0, 2).join(' · '))}</span>` : `<span class="muted ch-small">Click a square to put that level’s point there. Click it again to clear the level.</span>`;
  return `<div class="ch-bbox ${skEdit ? 'editing' : ''}" style="gap:14px">${btn}<div class="ch-hrow"><span class="ch-cap">Skill order</span><span class="ch-src">${b.custom && b.skills ? 'Custom' : b.autoSkills ? 'From your games' : 'Default'}</span></div>
    <div class="ch-skwrap"><div class="ch-skgrid">${grid}</div><div class="ch-mos" title="The order you max your skills, worked out from the grid">${mo}</div></div>
    ${skEdit ? `<div class="ch-sechead" style="margin:0">${help}<button class="ch-resetb" type="button" data-chact="skReset">Reset to default</button></div>` : iss.msgs.length ? help : ''}</div>`;
}
function setSkills(fn) {
  const c = curC(), list = buildList(c), b = list[CHS.build], r = buildRef(c, CHS.build);
  if (!b || !r) return;
  const cur = r.get() || stripStats(b);
  cur.skills = fn(cur.skills || b.skills || DEF_SKILLS);
  r.set(cur); cdSave();
}
CH_ACTS.skEdit = () => { skEdit = true; };
CH_ACTS.skDone = () => {
  const b = buildList(curC())[CHS.build];
  const iss = skillIssues((b && b.skills) || DEF_SKILLS);
  if (iss.msgs.length) { toast('Fix the red squares first: ' + iss.msgs[0]); return false; }
  skEdit = false;
};
CH_ACTS.skReset = () => setSkills(() => null);
// one click changes only that level: no points move anywhere else
CH_ACTS.sk = (el, v) => setSkills((o) => {
  const k = v.split(':')[0], i = Number(v.split(':')[1]);
  const arr = [...o];
  if (k === 'R' && i < 5) { toast('R can’t be leveled before level 6'); return o; }
  arr[i] = arr[i] === k ? '-' : k;
  return arr.join('');
});
const stripStats = (b) => ({ name: b.name || '', key: b.key, prim: b.prim, ps: b.ps, sec: b.sec, ss: b.ss, sh: b.sh, spells: b.spells, start: b.start, core: b.core, situ: b.situ, skills: b.skills || null });

// ---------- Customize dialog ----------
let cz = null;
function itemCat(d) {
  if (d.tags.includes('Consumable')) return 'Consumables';
  if (d.boots) return 'Boots';
  if (d.depth >= 3 || (!d.into.length && d.from.length)) return 'Legendary';
  if (d.depth === 2) return 'Epic';
  if (d.into.length) return 'Basic';
  return 'Starter';
}
function itemCatalog() {
  if (!CH.dd) return [];
  if (CH.dd.list.length) return CH.dd.list;
  const seen = new Set();
  CH.dd.list = Object.values(CH.dd.item).filter((d) => d.sr && d.buy && d.store && d.gold > 0 && !seen.has(d.name) && seen.add(d.name)).map((d) => ({ id: d.id, name: d.name, cat: itemCat(d), gold: d.gold })).sort((a, b) => a.gold - b.gold);
  return CH.dd.list;
}
function openCust(target) {
  // target: { kind: 'mu' } | { kind: 'build', idx } | { kind: 'new' }
  const c = curC();
  let b;
  if (target.kind === 'mu') { const m = muList(c).find((x) => x.id === CHS.m); b = muBuild(c, m); }
  else if (target.kind === 'build') b = { ...buildList(c)[target.idx] };
  else { const g = chGames().filter((x) => ddId(meOf(x).champ) === c.id); b = { ...autoBuild(c.id, g), name: '' }; }
  const prim = b.prim || (treeOfKey(b.key) || {}).id || 8100;
  cz = { target, prim, key: b.key, ps: [...(b.ps || [])], sec: b.sec, ss: [...(b.ss || [])], sh: [...(b.sh || [5008, 5008, 5011])], spells: [...(b.spells || [4, 14])], start: [...(b.start || [])], core: [...(b.core || [])], situ: [...(b.situ || [])], skills: b.skills || null, name: b.name || '', adding: null, q: '', icat: 'All' };
  if (CH.dd && CH.dd.tree[cz.prim] && !cz.key) cz.key = CH.dd.tree[cz.prim].slots[0].runes[0].id;
  drawCust(true);
}
const nameOfBuild = (l) => l.name || (CH.dd && CH.dd.rune[l.key] || {}).name || 'Build';
function closeCust() { const s = document.getElementById('chCust'); if (s) { s.classList.add('out'); setTimeout(() => s.remove(), 180); } cz = null; }
function treeBtns(sel, exclude, act) {
  const trees = Object.values(CH.dd.tree).filter((t) => t.id !== exclude);
  const s = CH.dd.tree[sel];
  return `<div class="ch-trow">${trees.map((t) => `<button type="button" class="ch-tbtn ${t.id === sel ? 'on' : ''}" data-cz="${act}" data-v="${t.id}" title="${esc(t.name)}" style="--tc:${TREE_COL[t.id] || '#fff'}">${runeImg(t.id, 24)}</button>`).join('')}</div><div class="ch-tname" style="color:${TREE_COL[sel] || 'var(--text)'}">${s ? esc(s.name) : ''}</div>`;
}
function czRow(runes, isOn, act, row, big) { return `<div class="ch-rrow2">${runes.map((r, i) => `<button type="button" class="ch-rbtn ${isOn(r) ? 'on' : ''} ${big ? 'big' : ''}" data-cz="${act}" data-v="${row}:${r.id}" title="${esc(r.name)}">${runeImg(r.id, big ? 40 : 30)}</button>`).join('')}</div>`; }
function itemGroup(name, key) {
  return `<div class="ch-cgrp"><span class="ch-cap">${name}</span><div class="ch-cirow" data-row="${key}">${cz[key].map((id, i) => `<div class="ch-citem" draggable="true" data-drag="${key}:${i}">${itemImg(id, 48)}<button type="button" class="ch-crm" data-cz="rm" data-v="${key}:${i}" aria-label="Remove">×</button></div>`).join('')}<button type="button" class="ch-cadd ${cz.adding === key ? 'on' : ''}" data-cz="addi" data-v="${key}" aria-label="Add item">+</button></div></div>`;
}
function pickerGrid() {
  const q = cz.q.toLowerCase();
  const res = itemCatalog().filter((i) => (cz.icat === 'All' || i.cat === cz.icat) && i.name.toLowerCase().includes(q));
  return res.map((i) => `<button type="button" class="ch-ipk" data-cz="ipk" data-v="${i.id}" title="${esc(i.name)}">${itemImg(i.id, 40)}</button>`).join('') || '<span class="muted ch-small">No item found.</span>';
}
function pickerHtml() {
  if (!cz.adding) return '';
  return `<div class="ch-ipick"><label class="ch-search">${ic('search', 16)}<input id="chIq" placeholder="Search items…" value="${esc(cz.q)}"></label><div class="ch-clsrow">${['All', ...ICATS].map((c) => `<button type="button" class="ch-cls ${cz.icat === c ? 'on' : ''}" data-cz="icat" data-v="${c}">${c}</button>`).join('')}</div><div class="ch-igrid" id="chIgrid">${pickerGrid()}</div></div>`;
}
function drawCust(first) {
  const dd = CH.dd; const P = dd && dd.tree[cz.prim], Sx = dd && dd.tree[cz.sec];
  let runes = '<p class="muted ch-small">Runes are loading…</p>';
  if (P) {
    runes = `<div class="ch-rcols"><div class="ch-rcol2"><span class="ch-cap">Primary</span>${treeBtns(cz.prim, null, 'prim')}
        ${czRow(P.slots[0].runes, (r) => r.id === cz.key, 'key', 0, true)}${P.slots.slice(1).map((s, i) => czRow(s.runes, (r) => cz.ps[i + 1] === r.id, 'ps', i + 1)).join('')}</div>
      <span class="ch-bsep"></span>
      <div class="ch-rcol2"><span class="ch-cap">Secondary</span>${treeBtns(cz.sec, cz.prim, 'sec')}
        ${Sx ? Sx.slots.slice(1).map((s, i) => czRow(s.runes, (r) => cz.ss.includes(r.id), 'ss', i)).join('') : ''}
        <span class="ch-cap" style="margin-top:6px">Shards</span>${SHARD_ROWS.map((opts, r) => `<div class="ch-shrow">${opts.map(([id, n, f]) => `<button type="button" class="ch-sbtn ${cz.sh[r] === id ? 'on' : ''}" data-cz="sh" data-v="${r}:${id}" title="${esc(n)}">${shardImg(f, n, 22)}</button>`).join('')}<span class="muted ch-small">${esc((opts.find((o) => o[0] === cz.sh[r]) || opts[0])[1])}</span></div>`).join('')}</div></div>`;
  }
  const t = cz.target, isBuild = t.kind !== 'mu';
  const html = `<div class="ch-dlg ch-cdlg" role="dialog" aria-modal="true" aria-label="Customize build">
    <div class="ch-dhead"><div class="ch-hrow" style="gap:14px">${champImg(t.kind === 'mu' ? CHS.m : CHS.champ, 44, 12)}<div>${!isBuild ? `<div class="ch-dtitle">Customize build</div><div class="muted" style="font-size:13px;margin-top:2px">${esc(ddName(CHS.champ))} vs ${esc(ddName(CHS.m))}</div>` : `<div class="muted" style="font-size:13px;margin-bottom:4px">${esc(ddName(CHS.champ))} · build name</div><input id="chBname" class="ch-bname" value="${esc(cz.name)}" placeholder="Name your build" spellcheck="false">`}</div></div><button type="button" class="ch-x" data-cz="close" aria-label="Close">${ic('x', 14)}</button></div>
    <div class="ch-cbody">
      <section><div class="ch-sect">Runes</div>${runes}</section>
      <section><div class="ch-sect">Summoner spells</div><div class="ch-hrow" style="gap:8px;flex-wrap:wrap">${SR_SPELLS.map((id) => `<button type="button" class="ch-spb ${cz.spells.includes(id) ? 'on' : ''}" data-cz="spell" data-v="${id}">${spellImg(id, 40)}</button>`).join('')}</div></section>
      <section><div class="ch-sect">Items <span class="muted" style="font-weight:400;text-transform:none;letter-spacing:0">· drag to reorder</span></div>
        <div class="ch-cgroups">${itemGroup('Start', 'start')}<span class="ch-barrow" style="margin-top:44px">${chevR}</span>${itemGroup('Core', 'core')}<span class="ch-bsep"></span>${itemGroup('Situational', 'situ')}</div>${pickerHtml()}</section>
    </div>
    <div class="ch-dfoot">${t.kind === 'mu' || (t.kind === 'build' && buildRef(curC(), t.idx).reset) ? '<button type="button" class="btn ghost" data-cz="reset" style="padding-left:0">Reset to auto</button>' : '<span></span>'}<div class="ch-hrow" style="gap:10px"><button type="button" class="btn ghost" data-cz="close">Cancel</button><button type="button" class="btn primary" data-cz="save">Save build</button></div></div>
  </div>`;
  let s = document.getElementById('chCust');
  if (!s) { s = document.createElement('div'); s.className = 'ch-scrim'; s.id = 'chCust'; document.body.appendChild(s); }
  const body = s.querySelector('.ch-cbody'); const sc = body ? body.scrollTop : 0;
  if (first) s.innerHTML = html;
  else { const tmp = document.createElement('div'); tmp.innerHTML = html; const nd = tmp.firstElementChild; nd.style.animation = 'none'; s.replaceChild(nd, s.firstElementChild); s.querySelector('.ch-cbody').scrollTop = sc; }
  if (cz.adding) setTimeout(() => { const i = document.getElementById('chIq'); if (i && document.activeElement !== i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 0);
}
function czSave() {
  const c = curC(), t = cz.target;
  const b = { name: (cz.name || '').trim(), key: cz.key, prim: cz.prim, ps: [cz.key, ...cz.ps.slice(1)], sec: cz.sec, ss: cz.ss, sh: cz.sh, spells: cz.spells, start: cz.start, core: cz.core, situ: cz.situ, skills: cz.skills };
  if (t.kind === 'mu') { delete b.name; muData(c, CHS.m).build = b; }
  else if (t.kind === 'new') { if (!b.name) b.name = 'Untitled build'; const cd = cdChamp(c.id); cd.builds = cd.builds || []; cd.builds.push(b); CHS.build = buildList(c).length - 1; }
  else { const r = buildRef(c, t.idx); const old = r.get(); if (!b.name) b.name = (old && old.name) || nameOfBuild(buildList(c)[t.idx]); b.skills = (old && old.skills) || cz.skills; r.set(b); }
  skEdit = false; cdSave(); closeCust(); renderKeep(); toast('Build saved');
}
CH_ACTS.custMu = () => { openCust({ kind: 'mu' }); return false; };
CH_ACTS.custBuild = () => { openCust({ kind: 'build', idx: CHS.build }); return false; };
CH_ACTS.bnew = () => { openCust({ kind: 'new' }); return false; };
document.addEventListener('click', (e) => {
  if (!cz) return;
  if (e.target.id === 'chCust') { closeCust(); return; }
  const el = e.target.closest('[data-cz]'); if (!el) return;
  const a = el.dataset.cz, v = el.dataset.v, dd = CH.dd;
  switch (a) {
    case 'close': closeCust(); return;
    case 'save': czSave(); return;
    case 'reset': { const c = curC(); if (cz.target.kind === 'mu') delete muData(c, CHS.m).build; else { const r = buildRef(c, cz.target.idx); if (r.reset) r.reset(); } cdSave(); closeCust(); renderKeep(); toast('Build reset to auto'); return; }
    case 'prim': cz.prim = Number(v); cz.key = dd.tree[cz.prim].slots[0].runes[0].id; cz.ps = [cz.key, ...dd.tree[cz.prim].slots.slice(1).map((s) => s.runes[0].id)]; if (cz.sec === cz.prim) { cz.sec = Object.values(dd.tree).find((t) => t.id !== cz.prim).id; cz.ss = []; } break;
    case 'sec': cz.sec = Number(v); cz.ss = []; break;
    case 'key': cz.key = Number(v.split(':')[1]); break;
    case 'ps': { const [r, id] = v.split(':').map(Number); cz.ps[r] = id; break; }
    case 'ss': {
      const [row, id] = v.split(':').map(Number); const S2 = dd.tree[cz.sec];
      const rowOf = (rid) => S2.slots.slice(1).findIndex((s) => s.runes.some((x) => x.id === rid));
      const same = cz.ss.findIndex((x) => rowOf(x) === row);
      if (same >= 0) cz.ss[same] = id; else { cz.ss.push(id); if (cz.ss.length > 2) cz.ss.shift(); }
      break;
    }
    case 'sh': { const [r, id] = v.split(':').map(Number); cz.sh[r] = id; break; }
    case 'spell': { const id = Number(v); if (!cz.spells.includes(id)) { cz.spells.shift(); cz.spells.push(id); } break; }
    case 'rm': { const [k, i] = v.split(':'); cz[k].splice(Number(i), 1); break; }
    case 'addi': cz.adding = cz.adding === v ? null : v; cz.q = ''; break;
    case 'icat': cz.icat = v; break;
    case 'ipk': cz[cz.adding].push(Number(v)); break;
    default: return;
  }
  drawCust(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && cz) { e.stopPropagation(); closeCust(); } }, true);
document.addEventListener('input', (e) => {
  if (!cz) return;
  if (e.target.id === 'chIq') { cz.q = e.target.value; const g = document.getElementById('chIgrid'); if (g) g.innerHTML = pickerGrid(); }
  if (e.target.id === 'chBname') cz.name = e.target.value;
});
let czDrag = null;
document.addEventListener('dragstart', (e) => { const d = e.target.closest && e.target.closest('[data-drag]'); if (d && cz) { czDrag = d.dataset.drag; e.dataTransfer.effectAllowed = 'move'; d.classList.add('dragging'); } });
document.addEventListener('dragover', (e) => { if (czDrag && e.target.closest('[data-drag], .ch-cirow')) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (!czDrag || !cz) return; e.preventDefault();
  const [sk, si] = czDrag.split(':'); czDrag = null;
  const tgt = e.target.closest('[data-drag]'), row = e.target.closest('.ch-cirow');
  const id = cz[sk].splice(Number(si), 1)[0];
  if (tgt) { const [tk, ti] = tgt.dataset.drag.split(':'); cz[tk].splice(Number(ti), 0, id); }
  else if (row) cz[row.dataset.row].push(id);
  else cz[sk].splice(Number(si), 0, id);
  drawCust(false);
});
document.addEventListener('dragend', () => { czDrag = null; });
