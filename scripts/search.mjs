// 대회 자동 검색 스크립트 (GitHub Actions에서 하루 2번 실행)
// 흐름: 웹 검색(Tavily, 없으면 DuckDuckGo) → 새 페이지 본문 읽기 → GitHub Models(무료 AI)로 정보 추출 → data/contests.json 갱신 → ntfy 알림
import fs from "node:fs";
import crypto from "node:crypto";

const { TAVILY_API_KEY, GITHUB_TOKEN, NTFY_TOPIC, PREFS_JSON } = process.env;
const MODEL = process.env.AI_MODEL || "openai/gpt-4.1-mini";
const MAX_QUERIES = +(process.env.MAX_QUERIES || 8);
const MAX_NEW_PAGES = +(process.env.MAX_NEW_PAGES || 15);
const DATA_FILE = "data/contests.json";

const FIELDS = ["과학","공학/로봇","코딩/SW","수학","우주/항공","발명/특허","디자인/예술","창업/경영","글쓰기/공모전","기타"];
const COUNTRIES = ["Global","한국","미국","일본","중국","영국","독일","캐나다","호주","싱가포르","인도","기타"];
const EN = {"과학":"science","공학/로봇":"engineering robotics","코딩/SW":"coding hackathon","수학":"math","우주/항공":"space aerospace","발명/특허":"invention","디자인/예술":"design art","창업/경영":"entrepreneurship","글쓰기/공모전":"writing essay","기타":""};

if (!GITHUB_TOKEN) { console.error("GITHUB_TOKEN이 없어요. 워크플로의 permissions에 models: read가 있는지 확인하세요."); process.exit(1); }

let prefs = {};
try { prefs = JSON.parse(PREFS_JSON || "{}"); } catch { console.warn("PREFS_JSON 형식 오류, 기본값 사용"); }
const pFields = prefs.fields?.length ? prefs.fields : ["과학","공학/로봇","코딩/SW"];
const pCountries = prefs.countries?.length ? prefs.countries : ["Global","한국"];
const pAge = prefs.age ? +prefs.age : null;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);
const year = new Date().getFullYear();

function buildQueries() {
  const qs = [];
  for (const c of pCountries) for (const f of pFields) {
    if (c === "한국") qs.push(`${f} 대회 공모전 ${year} 접수 청소년 학생`);
    else if (c === "Global") qs.push(`international ${EN[f] || f} competition for students ${year} registration deadline`);
    else qs.push(`${EN[f] || f} competition ${c} students ${year} registration`);
  }
  // 매번 같은 검색만 하지 않도록 섞어서 앞쪽 일부만 사용
  for (let i = qs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [qs[i], qs[j]] = [qs[j], qs[i]]; }
  return qs.slice(0, MAX_QUERIES);
}

async function ddg(query) {
  const r = await fetch("https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query), { headers: { "User-Agent": "Mozilla/5.0 (compatible; ContestFinderBot/1.0)" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`DuckDuckGo ${r.status}`);
  const html = await r.text();
  const out = [];
  for (const m of html.matchAll(/class="result__a"[^>]*href="([^"]+)"/g)) {
    let href = m[1];
    try { const u = new URL(href, "https://duckduckgo.com"); href = u.searchParams.get("uddg") || u.href; } catch { continue; }
    if (href.startsWith("https://")) out.push({ url: href, content: "" });
  }
  return out.slice(0, 8);
}
async function webSearch(query) { return TAVILY_API_KEY ? tavily(query) : ddg(query); }

async function tavily(query) {
  const r = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${TAVILY_API_KEY}` },
    body: JSON.stringify({ query, max_results: 8, search_depth: "basic" }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`Tavily ${r.status}`);
  return (await r.json()).results || [];
}

function stripHtml(html) {
  return html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}
function ogImage(html, base) {
  const m = html.match(/<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i)
         || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
  if (!m) return null;
  try { const u = new URL(m[1], base); return u.protocol === "https:" ? u.href : null; } catch { return null; }
}
async function readPage(url) {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ContestFinderBot/1.0)" }, signal: AbortSignal.timeout(15000), redirect: "follow" });
  if (!r.ok) throw new Error(`page ${r.status}`);
  const ct = r.headers.get("content-type") || "";
  if (!ct.includes("html")) throw new Error("not html");
  const html = await r.text();
  return { text: stripHtml(html).slice(0, 5000), poster: ogImage(html, url) };
}

async function extract(url, text, snippet) {
  const prompt = `오늘 날짜: ${today}
아래 웹페이지 내용이 "학생/청소년/일반인이 참가하는 대회·공모전·경진대회 모집 안내"인지 판단하고 정보를 JSON으로 추출해.
규칙: 페이지에 없는 정보는 절대 추측하지 말고 null. 날짜는 YYYY-MM-DD. 나이는 숫자(상한 없으면 99).
fields는 ${JSON.stringify(FIELDS)} 중에서, countries는 ${JSON.stringify(COUNTRIES)} 중에서 고름(전 세계 누구나 참가 가능하면 "Global").
summary는 한국어 2문장 이내. applyUrl은 페이지에 신청 링크가 명시된 경우만, 없으면 null.
뉴스 기사, 수상 결과 발표, 이미 끝난 대회, 대회가 아닌 페이지는 is_contest=false.
JSON 스키마: {"is_contest":bool,"title":str,"organizer":str|null,"fields":[str],"ageMin":int|null,"ageMax":int|null,"countries":[str],"deadline":str|null,"eventDate":str|null,"fee":str|null,"prize":str|null,"summary":str,"requirements":str|null,"applyUrl":str|null}

URL: ${url}
검색 요약: ${snippet || ""}
페이지 내용: ${text}`;
  const r = await fetch("https://models.github.ai/inference/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${GITHUB_TOKEN}` },
    body: JSON.stringify({ model: MODEL, temperature: 0.1, response_format: { type: "json_object" }, messages: [
      { role: "system", content: "너는 웹페이지에서 대회 정보를 추출해 JSON으로만 답하는 도구야." },
      { role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`GitHub Models ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const raw = j.choices?.[0]?.message?.content;
  return JSON.parse(raw);
}

const isDate = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const httpsOrNull = s => { try { const u = new URL(s); return u.protocol === "https:" ? u.href : null; } catch { return null; } };

function matchesPrefs(c) {
  if (pAge != null) { if (c.ageMin != null && pAge < c.ageMin) return false; if (c.ageMax != null && pAge > c.ageMax) return false; }
  if (!c.fields.some(f => pFields.includes(f))) return false;
  if (!(c.countries.includes("Global") || c.countries.some(x => pCountries.includes(x)))) return false;
  return true;
}

async function notify(c) {
  if (!NTFY_TOPIC) return;
  const left = c.deadline ? `마감 ${c.deadline}` : "마감 미정";
  await fetch("https://ntfy.sh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic: NTFY_TOPIC, title: `새 대회: ${c.title}`, message: `${c.organizer || ""} · ${left}\n${c.summary || ""}`.trim(), click: c.applyUrl || c.sourceUrl, tags: ["trophy"] }),
  }).catch(e => console.warn("ntfy 실패", e.message));
}

// ---- 실행 ----
let db = [];
try { db = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch {}
const known = new Set(db.map(c => c.sourceUrl));

const candidates = new Map();
for (const q of buildQueries()) {
  try {
    for (const r of await webSearch(q)) if (r.url && !known.has(r.url) && !candidates.has(r.url)) candidates.set(r.url, r.content);
  } catch (e) { console.warn("검색 실패:", q, e.message); }
  await sleep(500);
}
console.log(`새 후보 페이지 ${candidates.size}개`);

const added = [];
for (const [url, snippet] of [...candidates].slice(0, MAX_NEW_PAGES)) {
  try {
    const { text, poster } = await readPage(url);
    await sleep(5000); // 무료 AI 분당 호출 제한 대비
    const x = await extract(url, text, snippet);
    if (!x || !x.is_contest || typeof x.title !== "string") { console.log("건너뜀(대회 아님):", url); known.add(url); db.push({ id: "skip-" + crypto.createHash("sha1").update(url).digest("hex").slice(0, 10), skipped: true, sourceUrl: url, addedAt: today }); continue; }
    const deadline = isDate(x.deadline) ? x.deadline : null;
    if (deadline && deadline < today) { console.log("건너뜀(마감됨):", x.title); db.push({ id: "skip-" + crypto.createHash("sha1").update(url).digest("hex").slice(0, 10), skipped: true, sourceUrl: url, addedAt: today }); continue; }
    const c = {
      id: crypto.createHash("sha1").update(url).digest("hex").slice(0, 10),
      title: x.title.slice(0, 120), organizer: x.organizer || null,
      fields: (x.fields || []).filter(f => FIELDS.includes(f)).length ? x.fields.filter(f => FIELDS.includes(f)) : ["기타"],
      ageMin: Number.isInteger(x.ageMin) ? x.ageMin : null, ageMax: Number.isInteger(x.ageMax) ? x.ageMax : null,
      countries: (x.countries || []).filter(f => COUNTRIES.includes(f)).length ? x.countries.filter(f => COUNTRIES.includes(f)) : ["기타"],
      deadline, eventDate: isDate(x.eventDate) ? x.eventDate : null,
      fee: x.fee || null, prize: x.prize || null, summary: x.summary || "", requirements: x.requirements || null,
      applyUrl: httpsOrNull(x.applyUrl) || httpsOrNull(url), sourceUrl: httpsOrNull(url), poster, addedAt: today,
    };
    db.push(c); added.push(c); console.log("추가:", c.title);
  } catch (e) { console.warn("처리 실패:", url, e.message); }
}

// 오래된 마감 대회 정리 (60일 지난 것)
const cutoff = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
db = db.filter(c => c.skipped ? c.addedAt >= cutoff : !(c.deadline && c.deadline < cutoff));

fs.mkdirSync("data", { recursive: true });
fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 1));
for (const c of added.filter(matchesPrefs)) await notify(c);
console.log(`완료: 새 대회 ${added.length}개, 알림 ${added.filter(matchesPrefs).length}개`);
