// matchStore.js — Alts (Electron main process)
// Keeps the match history of every account on disk, so totals and stats per champion
// stay correct even after Riot stops returning old games.
//
// On disk (in the app's data folder):
//   matches/index.json          one short summary per game (what the Champions page needs)
//   matches/full/<id>.json.gz   the whole match as Riot returned it (only in "Full" mode)
//
// "Compact" mode keeps only index.json: every player of the game is still there
// (champion, name, K/D/A, CS, items, runes...), just not the raw Riot data.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Summoner's Rift queues that count for the Champions page
const SR_QUEUES = { 400: 'Normal', 420: 'Ranked Solo', 430: 'Normal', 440: 'Ranked Flex', 490: 'Normal' };

let dir = null, idx = null, dirty = false, saveTimer = null;

function init(userData) {
  dir = path.join(userData, 'matches');
  fs.mkdirSync(path.join(dir, 'full'), { recursive: true });
  try { idx = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')); } catch { idx = null; }
  if (!idx || typeof idx !== 'object') idx = {};
  idx.games = idx.games || {};   // "<matchId>:<accountId>" -> summary
  idx.skip = idx.skip || {};     // match ids that are not Summoner's Rift (never fetched again)
  idx.acc = idx.acc || {};       // accountId -> { newest, oldest, backDone }
  idx.reviews = idx.reviews || {}; // "<matchId>:<accountId>" -> { tags, note }
  // 2.2.0–2.2.3 wrongly skipped games whose data came back shortened (no map, no start time): try them again
  for (const k of Object.keys(idx.skip)) if (idx.skip[k] === 1) delete idx.skip[k];
}

function flush() {
  if (!dirty || !dir) return;
  const f = path.join(dir, 'index.json'), tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(idx));
  fs.renameSync(tmp, f);
  dirty = false;
}
function touch() {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 1500);
}

const key = (matchId, accId) => matchId + ':' + accId;
const has = (matchId, accId) => !!idx.games[key(matchId, accId)] || !!idx.skip[matchId];
const accState = (accId) => (idx.acc[accId] = idx.acc[accId] || { newest: 0, oldest: 0, cursor: 0, backDone: false });

function slim(p, teamKills) {
  const st = p.perks && p.perks.styles || [];
  return {
    name: (p.riotIdGameName || p.summonerName || '') + (p.riotIdTagline ? '#' + p.riotIdTagline : ''),
    puuid: p.puuid, team: p.teamId, pos: p.teamPosition || '', champ: p.championName,
    k: p.kills, d: p.deaths, a: p.assists, cs: (p.totalMinionsKilled || 0) + (p.neutralMinionsKilled || 0),
    gold: p.goldEarned, dmg: p.totalDamageDealtToChampions, mag: p.magicDamageDealtToChampions,
    phys: p.physicalDamageDealtToChampions, tru: p.trueDamageDealtToChampions, taken: p.totalDamageTaken,
    obj: p.damageDealtToObjectives, vis: p.visionScore, wp: p.wardsPlaced, wk: p.wardsKilled, cw: p.visionWardsBoughtInGame,
    lvl: p.champLevel, items: [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5, p.item6],
    spells: [p.summoner1Id, p.summoner2Id], rb: p.roleBoundItem || 0,
    runes: st.length ? {
      p: st[0].style, ps: (st[0].selections || []).map(s => s.perk),
      s: st[1] && st[1].style, ss: (st[1] && st[1].selections || []).map(s => s.perk),
      sh: p.perks.statPerks ? [p.perks.statPerks.offense, p.perks.statPerks.flex, p.perks.statPerks.defense] : [],
    } : null,
    multi: p.largestMultiKill || 0, dead: p.totalTimeSpentDead || 0, teamK: teamKills,
    win: !!p.win,
  };
}

// Saves one match for one account. Returns true if it was a Summoner's Rift game.
function add(match, accId, puuid, mode) {
  const info = match && match.info;
  const id = match && match.metadata && match.metadata.matchId;
  if (!info || !id) return false;
  // shortened data (for example from an older Alts server): not saved and not skipped, so it can be tried again later
  if (info.mapId === undefined || !Array.isArray(info.participants) || !info.participants.some(p => p.item0 !== undefined)) { const e = new Error('The connection sends shortened game data'); e.kind = 'short'; throw e; }
  if (!SR_QUEUES[info.queueId] || info.mapId !== 11) { idx.skip[id] = info.gameStartTimestamp || info.gameCreation || 1; touch(); return false; }
  const me = info.participants.find(p => p.puuid === puuid);
  if (!me) return false;
  const tk = {};
  info.participants.forEach(p => { tk[p.teamId] = (tk[p.teamId] || 0) + p.kills; });
  const players = info.participants.map(p => slim(p, tk[p.teamId]));
  const opp = players.find(p => p.team !== me.teamId && p.pos && p.pos === me.teamPosition);
  const bot = { BOTTOM: 'UTILITY', UTILITY: 'BOTTOM' }[me.teamPosition];
  const opp2 = bot ? players.find(p => p.team !== me.teamId && p.pos === bot) : null;
  const start = info.gameStartTimestamp || info.gameCreation;
  idx.games[key(id, accId)] = {
    id, acc: accId, q: info.queueId, queue: SR_QUEUES[info.queueId], start,
    end: info.gameEndTimestamp || start + info.gameDuration * 1000, dur: info.gameDuration,
    patch: String(info.gameVersion || '').split('.').slice(0, 2).join('.'),
    remake: info.gameDuration < 300 || !!me.gameEndedInEarlySurrender,
    me: players.findIndex(p => p.puuid === puuid), opp: opp ? players.indexOf(opp) : -1, opp2: opp2 ? players.indexOf(opp2) : -1,
    players,
  };
  if (mode !== 'compact') {
    try { fs.writeFileSync(path.join(dir, 'full', id + '.json.gz'), zlib.gzipSync(JSON.stringify(match))); } catch {}
  }
  const s = accState(accId);
  if (start > s.newest) s.newest = start;
  if (!s.oldest || start < s.oldest) s.oldest = start;
  touch();
  return true;
}

// gold and CS at 10 and 15 minutes, from Riot's match timeline (loaded when a game is opened)
function addTimeline(matchId, accId, tl) {
  const g = idx.games[key(matchId, accId)];
  if (!g || !tl || !tl.info) return null;
  const frames = tl.info.frames || [];
  const at = (min, pid) => { const f = frames[Math.min(min, frames.length - 1)]; const pf = f && f.participantFrames && f.participantFrames[pid]; return pf ? { gold: pf.totalGold, cs: (pf.minionsKilled || 0) + (pf.jungleMinionsKilled || 0) } : null; };
  // participant ids in the timeline follow the order of the players list
  const pid = (i) => String(i + 1);
  const me10 = at(10, pid(g.me)), me15 = at(15, pid(g.me));
  const op10 = g.opp >= 0 ? at(10, pid(g.opp)) : null, op15 = g.opp >= 0 ? at(15, pid(g.opp)) : null;
  // start items: what was bought in the first 90 seconds (undo and sell are taken into account, trinkets left out)
  const myId = g.me + 1, start = [], skills = [];
  for (const f of frames) for (const ev of f.events || []) {
    if (ev.participantId !== myId) continue;
    if (ev.timestamp <= 90000) {
      if (ev.type === 'ITEM_PURCHASED') start.push(ev.itemId);
      else if (ev.type === 'ITEM_UNDO' && ev.beforeId) { const i = start.lastIndexOf(ev.beforeId); if (i >= 0) start.splice(i, 1); }
      else if (ev.type === 'ITEM_SOLD') { const i = start.lastIndexOf(ev.itemId); if (i >= 0) start.splice(i, 1); }
    }
    // skill order as letters, for example "QWEQQRQW..."
    if (ev.type === 'SKILL_LEVEL_UP' && ev.levelUpType === 'NORMAL' && ev.skillSlot >= 1 && ev.skillSlot <= 4) skills.push('QWER'[ev.skillSlot - 1]);
  }
  g.tl = {
    g10: me10 && op10 ? me10.gold - op10.gold : null, g15: me15 && op15 ? me15.gold - op15.gold : null,
    cs10: me10 ? me10.cs : null, cs15: me15 ? me15.cs : null,
    start: start.filter((id) => ![3340, 3363, 3364, 3330].includes(id)), skills: skills.join('').slice(0, 18),
  };
  touch();
  return g.tl;
}

function timeOf(matchId, accId) { const g = idx.games[key(matchId, accId)]; return g ? g.start : (typeof idx.skip[matchId] === 'number' && idx.skip[matchId] > 1 ? idx.skip[matchId] : 0); }
function markTried(matchId, accId) { const g = idx.games[key(matchId, accId)]; if (g) { g.tlTried = Date.now(); touch(); } }
function list() { return Object.values(idx.games); }
function get(matchId, accId) { return idx.games[key(matchId, accId)] || null; }
function setReview(k, r) {
  if (!r || (!(r.tags || []).length && !r.note)) delete idx.reviews[k];
  else idx.reviews[k] = { tags: r.tags || [], note: r.note || '' };
  touch();
}
function reviews() { return idx.reviews; }
function removeAccount(accId) {
  for (const k of Object.keys(idx.games)) if (idx.games[k].acc === accId) delete idx.games[k];
  delete idx.acc[accId];
  touch();
}
function size() {
  let total = 0;
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); total += e.isDirectory() ? (walk(p), 0) : fs.statSync(p).size; } };
  try { walk(dir); } catch {}
  return total;
}
// switching to Compact removes the raw Riot files; summaries stay
function dropFull() {
  try { for (const f of fs.readdirSync(path.join(dir, 'full'))) fs.unlinkSync(path.join(dir, 'full', f)); } catch {}
}

module.exports = { SR_QUEUES, init, flush, has, add, timeOf, markTried, addTimeline, list, get, accState, setReview, reviews, removeAccount, size, dropFull, touch };
