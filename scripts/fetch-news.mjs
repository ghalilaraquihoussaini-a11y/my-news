// Robot de collecte "My news"
// Lit topics.json, interroge Bing News (avec photos) et Google News (RSS),
// fusionne, trie du plus récent au plus ancien et écrit data/news.json.
// Node 20+ (fetch intégré), aucune dépendance.

import { readFile, writeFile, mkdir } from "node:fs/promises";

const ROOT = new URL("..", import.meta.url);
const MAX_PER_TOPIC = 40;
const MAX_AGE_DAYS = 7;
// Un navigateur mobile reçoit une page HTML au lieu du flux RSS : on se présente comme un robot.
const UA = "Mozilla/5.0 (compatible; MyNewsBot/1.0; +https://github.com)";

// ---------- utilitaires ----------
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decode(s = "") {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, e) => ENT[e])
    .trim();
}
const stripTags = (s = "") => decode(decode(s).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

function tag(block, name) {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i");
  const m = block.match(re);
  return m ? m[1] : "";
}
function attr(block, name, a) {
  const re = new RegExp(`<${name}\\s[^>]*${a}="([^"]*)"`, "i");
  const m = block.match(re);
  return m ? decode(m[1]) : "";
}
const items = (xml) => xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}
const siteMatches = (domain, site) => {
  const s = site.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();
  return s && (domain === s || domain.endsWith("." + s));
};
const normText = (t) =>
  t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim();
export const normTitle = (t) =>
  t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim().slice(0, 80);

// ---------- requête ----------
function buildQuery(t) {
  let q = t.query || t.name;
  const inc = (t.include || []).filter(Boolean);
  const exc = (t.exclude || []).filter(Boolean);
  if (inc.length) q += " (" + inc.map((s) => "site:" + s).join(" OR ") + ")";
  if (exc.length) q += " " + exc.map((s) => "-site:" + s).join(" ");
  return q;
}

// ---------- Bing News ----------
export function parseBing(xml) {
  return items(xml).map((it) => {
    const link = decode(tag(it, "link"));
    let url = link;
    try {
      const u = new URL(link);
      if (u.searchParams.get("url")) url = u.searchParams.get("url");
    } catch {}
    let image = decode(tag(it, "News:Image"));
    if (image) {
      image = image.replace(/^http:/, "https:");
      image += (image.includes("?") ? "&" : "?") + "w=800&h=450&c=14";
    }
    return {
      title: stripTags(tag(it, "title")),
      url,
      source: stripTags(tag(it, "News:Source")) || hostOf(url),
      domain: hostOf(url),
      image,
      date: new Date(decode(tag(it, "pubDate"))).toISOString(),
      desc: stripTags(tag(it, "description")).slice(0, 220),
      via: "bing",
    };
  });
}
async function fetchBingPage(t, first) {
  const mkt = `${t.lang || "fr"}-${t.country || "FR"}`;
  const u = new URL("https://www.bing.com/news/search");
  u.searchParams.set("q", buildQuery(t));
  u.searchParams.set("format", "rss");
  u.searchParams.set("qft", 'sortbydate="1"');
  u.searchParams.set("setlang", t.lang || "fr");
  u.searchParams.set("mkt", mkt);
  u.searchParams.set("cc", t.country || "FR");
  if (first > 1) u.searchParams.set("first", String(first));
  const r = await fetch(u, { headers: { "User-Agent": UA, "Accept-Language": mkt } });
  if (!r.ok) throw new Error("Bing " + r.status);
  return parseBing(await r.text());
}
// Bing donne ~14 articles (avec photo) par page : on lit 3 pages.
async function fetchBing(t) {
  const pages = await Promise.allSettled([1, 15, 29].map((f) => fetchBingPage(t, f)));
  const ok = pages.filter((p) => p.status === "fulfilled").map((p) => p.value);
  if (!ok.length) throw pages[0].reason;
  return ok.flat();
}

// ---------- Google News ----------
export function parseGoogle(xml) {
  return items(xml).map((it) => {
    const source = stripTags(tag(it, "source"));
    const srcUrl = attr(it, "source", "url");
    let title = stripTags(tag(it, "title"));
    if (source && title.endsWith(" - " + source)) title = title.slice(0, -(" - " + source).length);
    return {
      title,
      url: decode(tag(it, "link")),
      g: decode(tag(it, "link")),
      source: source || hostOf(srcUrl),
      domain: hostOf(srcUrl),
      image: "",
      date: new Date(decode(tag(it, "pubDate"))).toISOString(),
      desc: "",
      via: "google",
    };
  });
}
async function fetchGoogle(t) {
  const lang = t.lang || "fr";
  const country = t.country || "FR";
  const u = new URL("https://news.google.com/rss/search");
  u.searchParams.set("q", buildQuery(t) + (t.must ? " when:30d" : " when:3d"));
  u.searchParams.set("hl", lang);
  u.searchParams.set("gl", country);
  u.searchParams.set("ceid", `${country}:${lang}`);
  const r = await fetch(u, { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error("Google " + r.status);
  return parseGoogle(await r.text());
}

// ---------- fusion ----------
export function merge(lists, t, now = Date.now(), maxAge = MAX_AGE_DAYS) {
  const seen = new Map();
  const exc = t.exclude || [];
  const inc = t.include || [];
  const must = (t.must || []).map(normText).filter(Boolean); // mots obligatoires dans le titre ou le résumé
  const not = (t.not || []).map(normText).filter(Boolean); // mots interdits
  for (const it of lists.flat()) {
    const txt = normText(it.title + " " + it.desc);
    if (must.length && !must.some((w) => txt.includes(w))) continue;
    if (not.some((w) => txt.includes(w))) continue;
    if (!it.title || !it.url || isNaN(Date.parse(it.date))) continue;
    if (now - Date.parse(it.date) > maxAge * 864e5) continue;
    if (it.domain && exc.some((s) => siteMatches(it.domain, s))) continue;
    if (inc.length && it.domain && !inc.some((s) => siteMatches(it.domain, s))) continue;
    const k = normTitle(it.title);
    const prev = seen.get(k);
    if (!prev) seen.set(k, it);
    else if (!prev.image && it.image) seen.set(k, { ...it, date: prev.date > it.date ? prev.date : it.date });
  }
  return [...seen.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_PER_TOPIC);
}

// ---------- Photos pour les articles Google News ----------
// Google News ne fournit pas de photo : on cherche le même titre dans Bing News,
// qui en fournit une. Les résultats sont gardés d'un passage à l'autre (cache).
const words = (t) => new Set(normText(t).split(" ").filter((w) => w.length > 2));
function similar(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}
async function findOnBing(it, lang) {
  const u = new URL("https://www.bing.com/news/search");
  u.searchParams.set("q", it.title.slice(0, 120));
  u.searchParams.set("format", "rss");
  u.searchParams.set("setlang", lang || "fr");
  const c = new AbortController(); const tm = setTimeout(() => c.abort(), 8000);
  try {
    const r = await fetch(u, { headers: { "User-Agent": UA }, signal: c.signal });
    if (!r.ok) return null;
    const best = parseBing(await r.text()).filter((b) => b.image).map((b) => [similar(it.title, b.title), b]).sort((a, b) => b[0] - a[0])[0];
    return best && best[0] >= 0.6 ? best[1] : null;
  } finally { clearTimeout(tm); }
}
async function loadCache() {
  const repo = process.env.GITHUB_REPOSITORY;
  const m = new Map();
  if (!repo) return m;
  try {
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/data/news.json?t=${Date.now()}`);
    for (const t of (await r.json()).topics) for (const it of t.items) if (it.g) m.set(it.g, { image: it.image || "", url: it.url, domain: it.domain });
  } catch {}
  return m;
}
async function addPhotos(topics, langOf, cache, maxNew = 160, budgetMs = 150000) {
  const start = Date.now();
  const apply = (it, c) => { if (c.image) { it.image = c.image; it.url = c.url || it.url; it.domain = c.domain || it.domain; } };
  const todo = new Map();
  for (const t of topics) for (const it of t.items) {
    if (!it.g || it.image) continue;
    const c = cache.get(it.g);
    if (c) apply(it, c); else if (!todo.has(it.g)) todo.set(it.g, { it, lang: langOf[t.id] });
  }
  const queue = [...todo.values()].sort((a, b) => b.it.date.localeCompare(a.it.date)).slice(0, maxNew); // les plus récents d'abord
  let found = 0, done = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length && Date.now() - start < budgetMs) {
      const { it, lang } = queue.shift();
      let hit = null;
      try { hit = await findOnBing(it, lang); } catch {}
      done++;
      const c = hit ? { image: hit.image, url: hit.url, domain: hit.domain } : { image: "", url: it.url, domain: it.domain };
      if (hit) found++;
      cache.set(it.g, c);
    }
  }));
  for (const t of topics) for (const it of t.items) if (it.g && !it.image && cache.has(it.g)) apply(it, cache.get(it.g));
  console.log(`Photos ajoutées : ${found} trouvées sur ${done} recherches (${todo.size} articles nouveaux)`);
}

async function main() {
  const cfg = JSON.parse(await readFile(new URL("topics.json", ROOT), "utf8"));
  const out = { updated: new Date().toISOString(), topics: [] };
  for (const t of cfg.topics) {
    const res = await Promise.allSettled([fetchBing(t), fetchGoogle(t)]);
    res.forEach((r, i) => r.status === "rejected" && console.warn(`[${t.name}] ${i ? "Google" : "Bing"}: ${r.reason}`));
    const lists = res.filter((r) => r.status === "fulfilled").map((r) => r.value);
    let list = merge(lists, t);
    if (list.length < 5) list = merge(lists, t, Date.now(), 45); // sujet rare : on remonte jusqu'à 45 jours
    const n = res.map((r) => (r.status === "fulfilled" ? r.value.length : "err"));
    console.log(`[${t.name}] ${list.length} articles (Bing ${n[0]}, Google ${n[1]}, photos ${list.filter((x) => x.image).length})`);
    out.topics.push({ id: t.id, name: t.name, items: list.map(({ via, ...x }) => x) });
  }
  await addPhotos(out.topics, Object.fromEntries(cfg.topics.map((t) => [t.id, t.lang])), await loadCache());
  await mkdir(new URL("data/", ROOT), { recursive: true });
  await writeFile(new URL("data/news.json", ROOT), JSON.stringify(out));
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => (console.error(e), process.exit(1)));
