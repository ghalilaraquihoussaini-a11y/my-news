const base = "https://www.bing.com/news/search?q=intelligence+artificielle&format=rss";
const variants = {
  plain: [base, {}],
  setlang: [base + "&setlang=fr", {}],
  setlang_cc: [base + "&setlang=fr&cc=FR", {}],
  mkt: [base + "&mkt=fr-FR", {}],
  sort: [base + "&setlang=fr&qft=sortbydate%3d%221%22", {}],
  botUA: [base + "&setlang=fr", { "User-Agent": "Mozilla/5.0 (compatible; MyNewsBot/1.0)" }],
  mobileUA: [base + "&setlang=fr", { "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36" }],
  rssAccept: [base + "&setlang=fr", { Accept: "application/rss+xml" }],
};
for (const [k, [u, h]] of Object.entries(variants)) {
  try {
    const r = await fetch(u, { headers: h });
    const t = await r.text();
    console.log(k, r.status, r.headers.get("content-type"), (t.match(/<item>/g) || []).length, "items", (t.match(/News:Image/g) || []).length / 2, "images");
  } catch (e) { console.log(k, "ERR", e.message); }
}
