// LoL Keychain server: forwards a small, fixed set of Riot API requests for people with an invite code.
// The Riot API key lives only in the RIOT_API_KEY secret and is never sent to the app.
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const RIOT_KEY = (Deno.env.get("RIOT_API_KEY") ?? "").replace(/[\s"']/g, "");

const CLUSTER = "(europe|americas|asia)";
const PLATFORM = "(euw1|eun1|tr1|ru|me1|na1|br1|la1|la2|kr|jp1|oc1|ph2|sg2|th2|tw2|vn2)";
const ID = "[A-Za-z0-9_-]{20,100}";
const MCLUSTER = "(europe|americas|asia|sea)";
// allowed requests and how long a copy is kept (seconds)
const ALLOWED: [RegExp, number][] = [
  [new RegExp(`^https://${CLUSTER}\\.api\\.riotgames\\.com/riot/account/v1/accounts/by-riot-id/[^/?#]{1,80}/[^/?#]{1,20}$`), 6 * 3600],
  [new RegExp(`^https://${CLUSTER}\\.api\\.riotgames\\.com/riot/account/v1/accounts/by-puuid/${ID}$`), 6 * 3600],
  [new RegExp(`^https://${PLATFORM}\\.api\\.riotgames\\.com/lol/summoner/v4/summoners/by-puuid/${ID}$`), 10 * 60],
  [new RegExp(`^https://${PLATFORM}\\.api\\.riotgames\\.com/lol/league/v4/entries/by-puuid/${ID}$`), 3 * 60],
  [new RegExp(`^https://${PLATFORM}\\.api\\.riotgames\\.com/lol/status/v4/platform-data$`), 60],
  // match history: the list of games (newest, or newer / older than a time), single games and game timelines
  [new RegExp(`^https://${MCLUSTER}\\.api\\.riotgames\\.com/lol/match/v5/matches/by-puuid/${ID}/ids\\?((startTime|endTime)=\\d{9,11}&)?count=\\d{1,3}$`), 5 * 60],
  [new RegExp(`^https://${MCLUSTER}\\.api\\.riotgames\\.com/lol/match/v5/matches/[A-Z0-9]{2,6}_\\d{5,15}$`), 30 * 86400],
  [new RegExp(`^https://${MCLUSTER}\\.api\\.riotgames\\.com/lol/match/v5/matches/[A-Z0-9]{2,6}_\\d{5,15}/timeline$`), 30 * 86400],
];
const MATCH = /\/lol\/match\/v5\/matches\/[A-Z0-9]{2,6}_\d+$/;
const TIMELINE = /\/lol\/match\/v5\/matches\/[A-Z0-9]{2,6}_\d+\/timeline$/;

// A full game is large. Kept: everything the app shows (Champions page included), about 6 KB a game.
const P_KEYS = ["participantId", "puuid", "riotIdGameName", "riotIdTagline", "summonerName", "teamId", "teamPosition", "championName",
  "kills", "deaths", "assists", "totalMinionsKilled", "neutralMinionsKilled", "goldEarned", "totalDamageDealtToChampions",
  "magicDamageDealtToChampions", "physicalDamageDealtToChampions", "trueDamageDealtToChampions", "totalDamageTaken",
  "damageDealtToObjectives", "visionScore", "wardsPlaced", "wardsKilled", "visionWardsBoughtInGame", "champLevel",
  "item0", "item1", "item2", "item3", "item4", "item5", "item6", "roleBoundItem", "summoner1Id", "summoner2Id", "perks",
  "largestMultiKill", "totalTimeSpentDead", "win", "gameEndedInEarlySurrender"];
const I_KEYS = ["gameCreation", "gameStartTimestamp", "gameEndTimestamp", "gameDuration", "gameVersion", "queueId", "mapId", "gameMode"];
const pick = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
// deno-lint-ignore no-explicit-any
const slimMatch = (m: any) => m && m.info ? { metadata: { matchId: m.metadata?.matchId }, info: {
  ...pick(m.info, I_KEYS),
  // deno-lint-ignore no-explicit-any
  participants: (m.info.participants || []).map((p: any) => pick(p, P_KEYS)),
} } : m;
// Timeline: gold and CS per player for the first 15 minutes, start purchases and skill level-ups. About 3 KB instead of 1 MB.
const T_EVENTS = ["ITEM_PURCHASED", "ITEM_UNDO", "ITEM_SOLD", "SKILL_LEVEL_UP"];
// deno-lint-ignore no-explicit-any
const slimTimeline = (t: any) => t && t.info ? { metadata: { matchId: t.metadata?.matchId }, info: {
  // deno-lint-ignore no-explicit-any
  frames: (t.info.frames || []).map((f: any, i: number) => ({
    timestamp: f.timestamp,
    participantFrames: i <= 15 ? Object.fromEntries(Object.entries(f.participantFrames || {}).map(([k, v]) => {
      // deno-lint-ignore no-explicit-any
      const pf = v as any; return [k, { totalGold: pf.totalGold, minionsKilled: pf.minionsKilled, jungleMinionsKilled: pf.jungleMinionsKilled }];
    })) : undefined,
    // deno-lint-ignore no-explicit-any
    events: (f.events || []).filter((e: any) => T_EVENTS.includes(e.type) && (e.type === "SKILL_LEVEL_UP" || e.timestamp <= 90000))
      // deno-lint-ignore no-explicit-any
      .map((e: any) => pick(e, ["type", "timestamp", "participantId", "itemId", "beforeId", "skillSlot", "levelUpType"])),
  })),
} } : t;

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...extra } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  let input: { code?: string; url?: string; check?: boolean };
  try { input = await req.json(); } catch { return json(400, { error: "bad_request" }); }

  const url = input.check ? null : String(input.url ?? "");
  const rule = url === null ? null : ALLOWED.find(([re]) => re.test(url));
  if (url !== null && !rule) return json(400, { error: "not_allowed" });

  // one database call: is the code valid, and is there a fresh copy of this answer?
  const look = await db.rpc("lk_lookup", { c: String(input.code ?? ""), u: url });
  if (look.error) return json(503, { error: "server" });
  if (!look.data) return json(401, { error: "invite" });
  if (input.check) return json(200, { ok: true, name: look.data.who });
  // copies of games saved by the older, shorter format (no map) are fetched again
  const oldCopy = url && MATCH.test(url) && look.data.status === 200 && look.data.body?.info && look.data.body.info.mapId === undefined;
  if (look.data.status && !oldCopy) return json(look.data.status, look.data.body, { "X-Cache": "hit" });
  if (!RIOT_KEY) return json(503, { error: "server_key" });

  const wait = await db.rpc("rl_take");
  if (wait.error) return json(503, { error: "server" });
  if (Number(wait.data) > 0) return json(429, { error: "busy" }, { "Retry-After": String(wait.data) });

  let r: Response;
  try { r = await fetch(url!, { headers: { "X-Riot-Token": RIOT_KEY } }); }
  catch (e) { console.log("riot unreachable", String(e)); return json(503, { error: "riot_unreachable" }); }

  if (r.status === 401 || r.status === 403) { console.log("riot rejected key", r.status, "key length", RIOT_KEY.length, "starts", RIOT_KEY.slice(0, 6)); return json(503, { error: "server_key" }); }
  if (r.status === 429) return json(429, { error: "busy" }, { "Retry-After": r.headers.get("Retry-After") ?? "10" });
  if (r.status !== 200 && r.status !== 404 && r.status !== 400) return json(r.status, { error: "riot" });

  let body = await r.json().catch(() => null);
  if (r.status === 200 && MATCH.test(url!)) body = slimMatch(body);
  if (r.status === 200 && TIMELINE.test(url!)) body = slimTimeline(body);
  if (r.status === 200 || r.status === 404) {
    const ttl = r.status === 404 ? Math.min(rule![1], 300) : rule![1];
    // saving the copy does not hold up the answer
    const save = db.from("riot_cache").upsert({ url, status: r.status, body, expires: new Date(Date.now() + ttl * 1000).toISOString() })
      .then(() => Math.random() < 0.02 ? db.from("riot_cache").delete().lt("expires", new Date().toISOString()) : null);
    // @ts-ignore EdgeRuntime exists on Supabase
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(save); else await save;
  }
  return json(r.status, body, { "X-Cache": "miss" });
});
