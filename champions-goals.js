/* Alts renderer: Champions page, Goals tab and the Add champion dialog. */
'use strict';

// ---------- Goals ----------
const G_METRICS = {
  'CS / min': { f: (g) => meOf(g).cs / (g.dur / 60), d: 1 },
  'Deaths': { f: (g) => meOf(g).d, d: 0, low: true },
  'Vision score': { f: (g) => meOf(g).vis, d: 0 },
  'KDA': { f: (g) => kdaOf(meOf(g)), d: 1 },
  'Kill participation': { f: (g) => (meOf(g).k + meOf(g).a) / Math.max(1, meOf(g).teamK) * 100, d: 0, unit: ' %' },
  'Damage': { f: (g) => meOf(g).dmg / Math.max(1, g.players.filter((p) => p.team === meOf(g).team).reduce((s, p) => s + p.dmg, 0)) * 100, d: 0, unit: ' % of team' },
  'Gold @10': { f: (g) => (g.tl && g.tl.g10 != null ? g.tl.g10 : null), d: 0, sign: true },
};
const TIER_T = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
const capT = (t) => t ? t[0] + t.slice(1).toLowerCase() : '';
const targetsFor = (r) => { const i = r ? TIER_T.indexOf(r.tier) : -1; return TIER_T.slice(i + 1).map((t) => (APEX.includes(t) ? capT(t) : capT(t) + ' IV')); };
// ladder value of a target like "Diamond IV" or "Grandmaster" (apex tiers: rough LP marks)
const targetLadder = (t) => { const [tier, div] = t.toUpperCase().split(' '); if (APEX.includes(tier)) return 2800 + ({ MASTER: 0, GRANDMASTER: 200, CHALLENGER: 500 }[tier] || 0); return TIER_T.indexOf(tier) * 400 + Math.max(0, DIVS.indexOf(div)) * 100; };
let gEdit = null, accOpen = false, accQ = '';
const chGoals = (c) => goalsTab(c);
function goalPool(c, x) { return c.games.filter((g) => x.scope === 'All queues' || /^Ranked/.test(g.queue)).slice(0, 20); }
function goalCalc(c, x) {
  if (x.type === 'Rank') {
    const a = S.accounts.find((y) => y.id === x.acc), r = a && solo(a);
    const cur = r ? ladder(r) : null, to = targetLadder(x.target), from = Math.min(cur ?? to - 400, to - 400);
    if (cur == null) return { pct: 0, big: 'Unranked', sub: '', foot: 'Play placements first', done: false };
    return { pct: Math.max(0, Math.min(100, (cur - from) / (to - from) * 100)), big: rankText(r), sub: (r.lp || 0) + ' LP', foot: cur >= to ? 'Reached' : `${to - cur} LP to go`, done: cur >= to, from: ladderName(from) };
  }
  const M = G_METRICS[x.metric]; const pool = goalPool(c, x);
  const vals = pool.map(M.f).filter((v) => v != null);
  const ok = (v) => (M.low ? v <= x.target : v >= x.target);
  if (!vals.length) return { pct: 0, big: '—', sub: '/ ' + x.target, foot: x.metric === 'Gold @10' ? 'Open games in the Games tab to load their timeline' : 'No games yet', done: false, n: 0 };
  if (x.type === 'Average') {
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const older = c.games.filter((g) => x.scope === 'All queues' || /^Ranked/.test(g.queue)).slice(20, 40).map(M.f).filter((v) => v != null);
    const prev = older.length ? older.reduce((a, b) => a + b, 0) / older.length : null;
    const better = prev == null ? null : M.low ? avg <= prev : avg >= prev;
    const pct = M.low ? Math.min(100, x.target / Math.max(0.01, avg) * 100) : x.target <= 0 ? (avg >= x.target ? 100 : Math.max(0, 100 + avg / 5)) : Math.min(100, avg / x.target * 100);
    return { pct: Math.max(0, pct), big: (M.sign && avg > 0 ? '+' : '') + avg.toFixed(M.d), sub: '/ ' + x.target + (M.unit || ''), foot: prev == null ? '' : `<span style="color:${better ? 'var(--win)' : 'var(--loss)'}">${avg >= prev ? '▲' : '▼'} ${Math.abs(avg - prev).toFixed(M.d)}</span> vs previous ${older.length}`, done: ok(avg), spark: vals.slice().reverse(), n: vals.length };
  }
  const hits = vals.map(ok), n = hits.filter(Boolean).length;
  return { pct: n / hits.length * 100, big: n, sub: '/ ' + hits.length + ' games', foot: '', dots: hits.slice().reverse(), done: n === hits.length, n: hits.length };
}
function goalTitle(x) {
  if (x.type === 'Rank') { const a = S.accounts.find((y) => y.id === x.acc); const [nm, tg] = String(a ? a.riotId : '').split('#'); return `${esc(x.target)} on ${streamer() ? 'your account' : `${esc(nm)}<span class="muted" style="font-weight:500">#${esc(tg || '')}</span>`}`; }
  const M = G_METRICS[x.metric];
  return x.type === 'Average' ? `${esc(x.metric)} ${M.low ? '≤' : '≥'} ${x.target}${M.unit || ''} on average` : `${M.low ? 'Max' : 'At least'} ${x.target} ${esc(x.metric.toLowerCase())} ${M.low ? 'per game' : 'every game'}`;
}
function sparkHtml(x, c) {
  const M = G_METRICS[x.metric], v = c.spark; if (v.length < 2) return '';
  const mn = Math.min(...v, x.target), mx = Math.max(...v, x.target), pad = (mx - mn) * 0.1 || 1, lo = mn - pad, hi = mx + pad;
  const Y = (y) => 28 - (y - lo) / (hi - lo) * 26, X = (i) => i / (v.length - 1) * 200;
  return `<div class="ch-glsw" data-spark="${v.map((y) => y.toFixed(M.d)).join(',')}" data-smin="${lo}" data-smax="${hi}"><svg class="ch-glspark" viewBox="0 0 200 30" preserveAspectRatio="none"><line x1="0" x2="200" y1="${Y(x.target)}" y2="${Y(x.target)}" stroke="var(--muted)" stroke-opacity=".5" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/><polyline fill="none" stroke="var(--accent)" stroke-width="1.6" vector-effect="non-scaling-stroke" points="${v.map((y, i) => X(i) + ',' + Y(y).toFixed(1)).join(' ')}"/></svg><i class="ch-glsdot"></i><span class="ch-glstip"></span></div>`;
}
function goalCard(c, x) {
  const r = goalCalc(c, x);
  const a = x.type === 'Rank' && S.accounts.find((y) => y.id === x.acc);
  const cap = x.type === 'Rank' ? `Rank · ${a ? esc(String(a.region).toUpperCase()) : ''}` : `${x.type} · last ${r.n || 20} ${x.scope === 'Ranked' ? 'ranked ' : ''}games`;
  const viz = r.dots ? `<div class="ch-gldots" style="grid-template-columns:repeat(${r.dots.length},1fr)">${r.dots.map((h) => `<i class="${h ? 'on' : ''}"></i>`).join('')}</div>` : r.spark ? sparkHtml(x, r) : x.type === 'Rank' && r.from ? `<div class="ch-glrank"><span>${esc(r.from)}</span><span style="color:var(--text)">${esc(x.target)}</span></div>` : '';
  return `<div class="ch-glcard">
    <div class="ch-sechead" style="margin:0"><span class="ch-cap">${cap}</span><button class="ch-gledit" type="button" data-chact="gEdit" data-v="${x.id}" aria-label="Edit goal">${editIc}</button></div>
    <div class="ch-gltitle">${goalTitle(x)}</div>
    <div class="ch-glval"><b class="ch-glbig">${r.big}</b><span class="muted" style="font-size:13px">${r.sub}</span>${r.done ? `<button class="ch-glok" type="button" data-chact="gDone" data-v="${x.id}" title="Move to Completed">${ic('check', 12)}Done</button>` : ''}</div>
    <div class="ch-glbar"><i style="width:${r.pct}%"></i></div>${viz}
    ${r.foot ? `<div class="muted ch-small">${r.foot}</div>` : ''}</div>`;
}
const accRow = (a) => { const [nm, tg] = String(a.riotId).split('#'); const r = solo(a); return `<span class="ch-accn"><b>${streamer() ? 'Account' : esc(nm)}<span class="muted" style="font-weight:500">${streamer() ? '' : '#' + esc(tg || '')}</span></b><span class="ch-srv">${esc(String(a.region).toUpperCase())}</span></span><span class="ch-accr">${r ? rankText(r) + (APEX.includes(r.tier) ? '' : ' · ' + r.lp + ' LP') : 'Unranked'}</span>`; };
function accRows() {
  const list = S.accounts.filter((a) => a.riotId.toLowerCase().includes(accQ.toLowerCase()));
  return list.map((a) => `<button type="button" class="ch-accopt ${gEdit.acc === a.id ? 'on' : ''}" data-chact="gAcc" data-v="${a.id}">${accRow(a)}</button>`).join('') || '<div class="muted ch-small" style="padding:12px 14px">No account found.</div>';
}
function accPicker() {
  const a = S.accounts.find((y) => y.id === gEdit.acc) || S.accounts[0];
  return `<div class="ch-accpick"><button type="button" class="ch-accsel ${accOpen ? 'open' : ''}" data-chact="gAccOpen">${a ? accRow(a) : ''}<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="color:var(--muted);flex:none"><path d="M3 4.5l3 3 3-3"/></svg></button>
    ${accOpen ? `<div class="ch-accpop"><label class="ch-search sm">${ic('search', 14)}<input data-chaccq placeholder="Search ${S.accounts.length} accounts…" value="${esc(accQ)}"></label><div class="ch-acclist" id="chAccList">${accRows()}</div></div>` : ''}</div>`;
}
function goalForm(c) {
  const x = gEdit, isNew = !(cdChamp(c.id).goals || []).some((g) => g.id === x.id);
  const seg = (k, opts) => `<div class="seg">${opts.map((o) => `<button type="button" data-chact="gSet" data-k="${k}" data-v="${esc(o)}" aria-pressed="${String(x[k]) === String(o)}">${esc(o)}</button>`).join('')}</div>`;
  const field = (l, body) => `<div class="ch-field"><span class="ch-cap">${l}</span>${body}</div>`;
  const acc = S.accounts.find((y) => y.id === x.acc);
  const body = x.type === 'Rank'
    ? `<div class="ch-frow">${field('Account', accPicker())}${field('Target rank', `<div class="ch-tgrid">${targetsFor(acc && solo(acc)).map((o) => `<button type="button" data-chact="gSet" data-k="target" data-v="${esc(o)}" aria-pressed="${x.target === o}">${esc(o)}</button>`).join('') || '<span class="muted ch-small">Already at the top.</span>'}</div>`)}</div>`
    : field('Stat', seg('metric', Object.keys(G_METRICS))) + `<div class="ch-frow">${field(x.type === 'Average' ? 'Target average' : G_METRICS[x.metric].low ? 'Max per game' : 'Min per game', `<input class="input ch-glin" data-chgtarget value="${x.target}" inputmode="decimal">`)}${field('Games', seg('scope', ['Ranked', 'All queues']))}</div>`;
  return `<div class="ch-glcard ch-glform">
    <div class="ch-sechead" style="margin:0"><b style="font-size:15px">${isNew ? 'New goal' : 'Edit goal'}</b>${seg('type', ['Average', 'Per game', 'Rank'])}</div>${body}
    <div class="ch-sechead" style="margin:4px 0 0">${isNew ? '<span></span>' : '<button type="button" class="btn ghost" data-chact="gDel" style="color:var(--bad);padding-left:0">Delete goal</button>'}<div class="ch-hrow" style="gap:8px"><button type="button" class="btn ghost" data-chact="gCancel">Cancel</button><button type="button" class="btn primary" data-chact="gSave">${isNew ? 'Add goal' : 'Save'}</button></div></div></div>`;
}
function goalsTab(c) {
  const cd = cdChamp(c.id); cd.goals = cd.goals || []; cd.done = cd.done || [];
  const active = cd.goals.map((x) => goalCalc(c, x)), onTrack = active.filter((r) => r.pct >= 70).length;
  const sugg = chFocus(c).filter((f) => f.goal && !cd.goals.some((g) => g.metric === f.goal.metric && g.type === f.goal.type)).slice(0, 2);
  const stat = (v, l) => `<div class="ch-stat"><span class="ch-cap">${l}</span><b>${v}</b></div>`;
  const cards = cd.goals.map((x) => (gEdit && gEdit.id === x.id ? goalForm(c) : goalCard(c, x))).join('') + (gEdit && !cd.goals.some((g) => g.id === gEdit.id) ? goalForm(c) : '');
  return `<div class="card-box ch-sumbox">${stat(cd.goals.length, 'Active')}${stat(onTrack, 'On track')}${stat(cd.done.length, 'Completed')}
      <div class="ch-sumr"><span class="ch-cap">Suggested from Focus on</span><div class="ch-hrow" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">${sugg.map((f, i) => `<button type="button" class="ch-tagb" data-chact="gSug" data-v="${i}">+ ${esc(goalTitle({ ...f.goal }).replace(/<[^>]+>/g, ''))}</button>`).join('') || '<span class="muted ch-small">Nothing to suggest right now</span>'}</div></div></div>
    <div class="ch-sechead" style="margin:0"><span class="ch-cap">Active goals</span><button class="ch-pill" type="button" data-chact="gNew">+ New goal</button></div>
    ${cards ? `<div class="ch-glgrid">${cards}</div>` : '<div class="card-box ch-empty" style="padding:28px">No goals yet. Add one, or take a suggestion from Focus on.</div>'}
    ${cd.done.length ? `<div><span class="ch-cap">Completed</span><div style="margin-top:6px">${cd.done.map((d) => `<div class="ch-strow" style="padding:12px 0"><span style="color:var(--text);display:flex;align-items:center;gap:10px"><span class="ch-glchk">${ic('check', 10)}</span>${d.t}</span><span>Completed ${new Date(d.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span></div>`).join('')}</div></div>` : ''}`;
}
const newGoal = (p) => ({ id: Date.now(), type: 'Average', metric: 'CS / min', target: 8, scope: 'Ranked', acc: (S.accounts.find((a) => a.id === S.status.primaryId) || S.accounts[0] || {}).id, target2: null, ...p });
CH_ACTS.gNew = () => { gEdit = newGoal(); accOpen = false; };
CH_ACTS.gSug = (el, v) => { const c = curC(); const sugg = chFocus(c).filter((f) => f.goal && !(cdChamp(c.id).goals || []).some((g) => g.metric === f.goal.metric && g.type === f.goal.type)); const f = sugg[Number(v)]; if (f) gEdit = newGoal(f.goal); };
CH_ACTS.gEdit = (el, v) => { gEdit = { ...(cdChamp(CHS.champ).goals || []).find((g) => String(g.id) === v) }; accOpen = false; };
CH_ACTS.gCancel = () => { gEdit = null; accOpen = false; };
CH_ACTS.gDel = () => { const cd = cdChamp(CHS.champ); cd.goals = cd.goals.filter((g) => g.id !== gEdit.id); gEdit = null; cdSave(); };
CH_ACTS.gSave = () => {
  const cd = cdChamp(CHS.champ); cd.goals = cd.goals || [];
  if (gEdit.type === 'Rank' && !gEdit.target) { toast('Pick a target rank'); return false; }
  const i = cd.goals.findIndex((g) => g.id === gEdit.id); if (i >= 0) cd.goals[i] = gEdit; else cd.goals.push(gEdit);
  gEdit = null; accOpen = false; cdSave();
};
CH_ACTS.gDone = (el, v) => { const cd = cdChamp(CHS.champ); const g = cd.goals.find((x) => String(x.id) === v); if (!g) return; cd.done = cd.done || []; cd.done.unshift({ t: goalTitle(g), at: Date.now() }); cd.goals = cd.goals.filter((x) => x !== g); cdSave(); toast('Goal completed'); };
CH_ACTS.gSet = (el, v) => {
  const k = el.dataset.k;
  gEdit[k] = v;
  if (k === 'type' && v === 'Rank') { const a = S.accounts.find((y) => y.id === gEdit.acc); const ts = targetsFor(a && solo(a)); if (!ts.includes(gEdit.target)) gEdit.target = ts[0] || ''; }
  if (k === 'type' && v !== 'Rank' && typeof gEdit.target !== 'number') { gEdit.metric = gEdit.metric || 'CS / min'; gEdit.target = 8; }
  if (k === 'metric') gEdit.target = { 'CS / min': 8, Deaths: 5, 'Vision score': 25, KDA: 3, 'Kill participation': 50, Damage: 25, 'Gold @10': 0 }[v] ?? gEdit.target;
};
CH_ACTS.gAccOpen = () => { accOpen = !accOpen; accQ = ''; setTimeout(() => { const i = document.querySelector('[data-chaccq]'); if (i) i.focus(); }, 0); };
CH_ACTS.gAcc = (el, v) => { gEdit.acc = v; const a = S.accounts.find((y) => y.id === v); const ts = targetsFor(a && solo(a)); if (!ts.includes(gEdit.target)) gEdit.target = ts[0] || ''; accOpen = false; };
document.addEventListener('click', (e) => { if (accOpen && !e.target.closest('.ch-accpick')) { accOpen = false; if (S.view === 'champions') renderKeep(); } });
document.addEventListener('input', (e) => {
  const ds = e.target.dataset || {};
  if (ds.chaccq !== undefined && gEdit) { accQ = e.target.value; const l = document.getElementById('chAccList'); if (l) l.innerHTML = accRows(); }
  if (ds.chgtarget !== undefined && gEdit) { const v = parseFloat(e.target.value.replace(',', '.')); if (!isNaN(v)) gEdit.target = v; }
});
// value under the mouse on a goal graph
document.addEventListener('mousemove', (e) => {
  const w = e.target.closest && e.target.closest('.ch-glsw'); if (!w) return;
  const raw = w.dataset.spark.split(','), vals = raw.map(Number), mn = +w.dataset.smin, mx = +w.dataset.smax;
  const r = w.getBoundingClientRect(), h = w.querySelector('svg').getBoundingClientRect().height;
  const i = Math.max(0, Math.min(vals.length - 1, Math.round((e.clientX - r.left) / r.width * (vals.length - 1))));
  const x = i / (vals.length - 1) * r.width, y = 6 + (28 - (vals[i] - mn) / (mx - mn) * 26) / 30 * h;
  const dot = w.querySelector('.ch-glsdot'), tip = w.querySelector('.ch-glstip');
  dot.style.left = x + 'px'; dot.style.top = y + 'px';
  tip.style.left = Math.max(30, Math.min(r.width - 30, x)) + 'px';
  tip.innerHTML = esc(raw[i]) + '<small>' + (vals.length - i === 1 ? 'Last game' : (vals.length - i) + ' games ago') + '</small>';
});

// ---------- Add champion dialog (pool or a new matchup) ----------
let dlg = null;
const CK = '<span class="ch-ck"><svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.5l2.5 2.5 4.5-5.5"/></svg></span>';
function chOpenAdd(mode = 'pool') { if (!CH.dd) { toast('Champion data is still loading'); return; } dlg = { mode, q: '', cls: 'All', sel: new Set(), main: false }; drawDlg(true); }
function chCloseAdd() { const s = document.getElementById('chAdd'); if (s) { s.classList.add('out'); setTimeout(() => s.remove(), 180); } dlg = null; }
const dlgIn = () => (dlg.mode === 'pool' ? new Set(chPool(chGames()).map((p) => p.id)) : new Set(muList(curC()).map((m) => m.id).concat([CHS.champ])));
function dlgGrid() {
  const inn = dlgIn();
  const all = Object.values(CH.dd.champ).sort((a, b) => a.name.localeCompare(b.name));
  return all.filter((c) => (dlg.cls === 'All' || c.tags.includes(dlg.cls)) && c.name.toLowerCase().includes(dlg.q.toLowerCase()))
    .map((c) => `<button type="button" class="ch-chb ${dlg.sel.has(c.id) ? 'on' : ''} ${inn.has(c.id) ? 'in' : ''}" data-dl="pick" data-v="${c.id}"><span class="pic">${champImg(c.id, 56, 14)}${CK}</span><span>${inn.has(c.id) ? (dlg.mode === 'pool' ? 'In pool' : 'Added') : esc(c.name)}</span></button>`).join('') || '<div class="muted" style="grid-column:1/-1;font-size:14px">No champion found.</div>';
}
function dlgSugg() {
  const inn = dlgIn(), since = Date.now() - 30 * 86400e3, by = {};
  for (const g of chGames()) { if (g.end < since) continue; const p = dlg.mode === 'pool' ? meOf(g) : oppOf(g); if (!p || (dlg.mode !== 'pool' && ddId(meOf(g).champ) !== CHS.champ)) continue; const id = ddId(p.champ); by[id] = (by[id] || 0) + 1; }
  return Object.entries(by).filter(([id]) => !inn.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 3);
}
function drawDlg(first) {
  const n = dlg.sel.size, pool = dlg.mode === 'pool', sugg = dlgSugg();
  const curMain = S.status.champPool && S.status.champPool.main;
  const html = `<div class="ch-dlg" role="dialog" aria-modal="true" aria-label="${pool ? 'Add champion' : 'Add matchup'}">
    <div class="ch-dhead col"><div class="ch-sechead" style="margin:0;align-items:flex-start"><div><div class="ch-dtitle">${pool ? 'Add champion' : 'Add matchup'}</div><div class="muted" style="font-size:13px;margin-top:4px">${pool ? 'Pick one or more champions for your pool.' : `Pick the champions you want a plan against as ${esc(ddName(CHS.champ))}.`}</div></div><button type="button" class="ch-x" data-dl="close" aria-label="Close">${ic('x', 14)}</button></div>
      <label class="ch-search">${ic('search', 16)}<input id="chDq" placeholder="Search champions…" value="${esc(dlg.q)}"></label>
      ${sugg.length ? `<div><span class="ch-cap" style="display:block;margin-bottom:10px">Suggested · ${pool ? 'played' : 'played against'} in the last 30 days</span><div class="ch-hrow" style="gap:10px">${sugg.map(([id, k]) => `<button type="button" class="ch-sug ${dlg.sel.has(id) ? 'on' : ''}" data-dl="pick" data-v="${id}">${champImg(id, 40)}<span style="flex:1;text-align:left"><b style="display:block;font-size:14px">${esc(ddName(id))}</b><span class="muted ch-small">${k} games</span></span>${CK}</button>`).join('')}</div></div>` : ''}
      <div class="ch-clsrow">${['All', 'Assassin', 'Fighter', 'Mage', 'Marksman', 'Support', 'Tank'].map((c) => `<button type="button" class="ch-cls ${dlg.cls === c ? 'on' : ''}" data-dl="cls" data-v="${c}">${c}</button>`).join('')}</div></div>
    <div class="ch-cgrid" id="chCgrid">${dlgGrid()}</div>
    <div class="ch-dfoot">${pool ? `<button type="button" class="ch-tgl ${dlg.main && n === 1 ? 'on' : ''} ${n === 1 ? '' : 'dis'}" data-dl="main" role="switch" aria-checked="${dlg.main && n === 1}"><span class="sw"><span></span></span><span class="t"><b>${ic('star', 13)}Set as main</b><span class="muted">${n === 1 ? (curMain ? 'Replaces ' + esc(ddName(curMain)) : 'Shown first, with the Main badge') : 'Pick one champion to set as main'}</span></span></button>` : '<span></span>'}
      <div class="ch-hrow" style="gap:10px"><button type="button" class="btn ghost" data-dl="close">Cancel</button><button type="button" class="btn primary" data-dl="ok" ${n ? '' : 'disabled'}>${n ? `Add ${n} ${pool ? 'champion' : 'matchup'}${n > 1 ? 's' : ''}` : pool ? 'Add champions' : 'Add matchups'}</button></div></div></div>`;
  let s = document.getElementById('chAdd');
  if (!s) { s = document.createElement('div'); s.className = 'ch-scrim'; s.id = 'chAdd'; document.body.appendChild(s); }
  if (first) { s.innerHTML = html; setTimeout(() => { const i = document.getElementById('chDq'); if (i) i.focus(); }, 50); }
  else { const sc = document.getElementById('chCgrid').scrollTop; const tmp = document.createElement('div'); tmp.innerHTML = html; const nd = tmp.firstElementChild; nd.style.animation = 'none'; s.replaceChild(nd, s.firstElementChild); document.getElementById('chCgrid').scrollTop = sc; }
}
CH_ACTS.addOpen = () => { chOpenAdd('pool'); return false; };
CH_ACTS.poolRm = async (el, v) => {
  const ids = chPool(chGames()).map((p) => p.id).filter((id) => id !== v);
  CH.cd.pool = ids; cdSave();
  if (S.status.champPool && S.status.champPool.main === v) S.status.champPool = await ipc.invoke('champPool', { ...S.status.champPool, main: null });
  if (CHS.champ === v) CHS.champ = ids[0] || null;
  toast(ddName(v) + ' removed from your pool');
};
document.addEventListener('click', async (e) => {
  if (!dlg) return;
  if (e.target.id === 'chAdd') { chCloseAdd(); return; }
  const el = e.target.closest('[data-dl]'); if (!el) return;
  const a = el.dataset.dl, v = el.dataset.v;
  if (a === 'close') { chCloseAdd(); return; }
  if (a === 'pick') { if (dlgIn().has(v)) return; dlg.sel.has(v) ? dlg.sel.delete(v) : dlg.sel.add(v); if (dlg.sel.size !== 1) dlg.main = false; }
  else if (a === 'cls') dlg.cls = v;
  else if (a === 'main') { if (dlg.sel.size === 1) dlg.main = !dlg.main; }
  else if (a === 'ok') {
    const ids = [...dlg.sel];
    if (dlg.mode === 'pool') {
      CH.cd.pool = [...chPool(chGames()).map((p) => p.id), ...ids]; cdSave();
      if (dlg.main && ids.length === 1) S.status.champPool = await ipc.invoke('champPool', { ...(S.status.champPool || {}), main: ids[0] });
      CHS.prev = CHS.champ; CHS.champ = ids[0]; CHS.anim = true; CHS.tab = 'overview';
      const n = CH.cd.pool.length; CHS.idx = Math.max(0, n + 1 - 4);
    } else { const c = curC(); ids.forEach((id) => phasesOf(muData(c, id))); CHS.m = ids[0]; cdSave(); }
    chCloseAdd(); renderKeep(); return;
  } else return;
  drawDlg(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dlg) { e.stopPropagation(); chCloseAdd(); } }, true);
document.addEventListener('input', (e) => { if (e.target.id === 'chDq' && dlg) { dlg.q = e.target.value; document.getElementById('chCgrid').innerHTML = dlgGrid(); } });
