const STORES = [
  { id: "amazon", name: "Amazon.in", domain: "amazon.in", searchUrl: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}` },
  { id: "flipkart", name: "Flipkart", domain: "flipkart.com", searchUrl: (q) => `https://www.flipkart.com/search?q=${encodeURIComponent(q)}` },
  { id: "croma", name: "Croma", domain: "croma.com", searchUrl: (q) => `https://www.croma.com/searchB?q=${encodeURIComponent(q)}%3Arelevance&text=${encodeURIComponent(q)}` },
  { id: "reliance", name: "Reliance Digital", domain: "reliancedigital.in", searchUrl: (q) => `https://www.reliancedigital.in/search?q=${encodeURIComponent(q)}:relevance` },
  { id: "vijaysales", name: "Vijay Sales", domain: "vijaysales.com", searchUrl: (q) => `https://www.vijaysales.com/search-listing?q=${encodeURIComponent(q)}` },
  { id: "myntra", name: "Myntra", domain: "myntra.com", searchUrl: (q) => `https://www.myntra.com/${encodeURIComponent(q.trim().replace(/\s+/g, "-"))}` },
  { id: "meesho", name: "Meesho", domain: "meesho.com", searchUrl: (q) => `https://www.meesho.com/search?q=${encodeURIComponent(q)}` }
];

chrome.runtime.onInstalled.addListener(() => chrome.alarms.create("watchlistCheck", { periodInMinutes: 360 }));

function parsePrice(str) {
  const n = Number(String(str || "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n >= 50 && n <= 10000000 ? Math.round(n) : 0;
}

function extractVariants(text) {
  const m = String(text || "").match(/\b(\d+\s?(?:GB|TB|MB|MP|W|L|KG|INCH|CM|MM|HZ)|5G|4G|OLED|AMOLED|QLED|4K|FHD|XXL|XL|XS|S|M|L)\b/gi) || [];
  return [...new Set(m.map((x) => x.replace(/\s+/g, "").toUpperCase()))].slice(0, 6);
}

function normalizeProductKey(title) {
  const cleaned = String(title || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const stop = new Set(["with", "and", "for", "the", "new", "edition", "india", "black", "white", "blue", "silver", "grey"]);
  return cleaned.split(" ").filter((w) => w && !stop.has(w)).slice(0, 6).join("-") || "product";
}

function stripTags(html) {
  return String(html || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

function parseJsonLdProducts(html) {
  const items = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      const data = JSON.parse(m[1].trim());
      const walk = (obj) => {
        if (!obj || typeof obj !== "object") return;
        if (Array.isArray(obj)) return obj.forEach(walk);
        const t = String(obj["@type"] || "").toLowerCase();
        if (t.includes("product")) {
          const offers = Array.isArray(obj.offers) ? obj.offers[0] : obj.offers;
          const price = parsePrice(offers && (offers.price || offers.lowPrice));
          const img = Array.isArray(obj.image) ? obj.image[0] : (obj.image || "");
          if (price) items.push({ title: obj.name || "", des: obj.description || "", price, mrp: parsePrice(offers && offers.highPrice), image: img, url: (offers && offers.url) || obj.url || "", reviews: Array.isArray(obj.review) ? obj.review : [] });
        }
        if (obj["@graph"]) walk(obj["@graph"]);
        if (obj.itemListElement) walk(obj.itemListElement);
      };
      walk(data);
    } catch (_) {}
  }
  return items;
}

async function logProductHistory(title, store, price, mrp) {
  if (!price || !title) return;
  const pKey = "prodhist_" + normalizeProductKey(title);
  const res = await chrome.storage.local.get(pKey);
  const hist = Array.isArray(res[pKey]) ? res[pKey] : [];
  const last = hist[hist.length - 1];
  if (!last || Date.now() - last.date > 1800000 || last.price !== price || last.store !== store) {
    hist.push({ date: Date.now(), price, mrp: mrp || 0, store });
    await chrome.storage.local.set({ [pKey]: hist.slice(-80) });
  }
}

function parseStoreSearchHtml(store, html, query) {
  const searchUrl = store.searchUrl(query);
  const ld = parseJsonLdProducts(html);
  if (ld.length) {
    const p = ld[0];
    return { store: store.name, storeId: store.id, status: "ok", title: p.title || query, des: (p.des || "").slice(0, 180), price: p.price, mrp: p.mrp || 0, image: p.image || "", url: (p.url && p.url.startsWith("http")) ? p.url : searchUrl, variants: extractVariants(p.title + " " + p.des) };
  }

  if (store.id === "amazon") {
    const blocks = html.split('data-component-type="s-search-result"').slice(1, 7);
    for (const b of blocks) {
      const pm = b.match(/class="a-price-whole">([\d,]+)<\/span>/) || b.match(/class="a-offscreen">₹([\d,]+)/);
      const mrpM = b.match(/class="a-price a-text-price"[^>]*>[\s\S]*?class="a-offscreen">₹([\d,]+)/);
      const lm = b.match(/href="([^"]*\/dp\/[A-Z0-9]{10}[^"]*)"/);
      const tm = b.match(/<h2[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i) || b.match(/aria-label="([^"]{10,180})"/);
      const im = b.match(/class="s-image"[^>]+src="([^"]+)"/);
      const rm = b.match(/([\d.]+ out of 5 stars)/i);
      const price = pm ? parsePrice(pm[1]) : 0;
      if (price && lm) {
        const title = tm ? stripTags(tm[1]) : query;
        const des = [rm ? "★ " + rm[1].replace(" out of 5 stars", "/5") : "", "Sold on Amazon.in"].filter(Boolean).join(" • ");
        const href = lm[1].split('"')[0];
        return { store: store.name, storeId: store.id, status: "ok", title, des, price, mrp: mrpM ? parsePrice(mrpM[1]) : 0, image: im ? im[1] : "", url: href.startsWith("http") ? href : "https://www.amazon.in" + href, variants: extractVariants(title) };
      }
    }
  }

  if (store.id === "flipkart") {
    const lm = /href="([^"]*\/p\/itm[^"]+)"/g.exec(html);
    if (lm) {
      const slice = html.slice(Math.max(0, lm.index - 250), lm.index + 2200);
      const pm = slice.match(/₹([\d,]{3,9})/), mrpM = slice.match(/₹([\d,]{3,9})[\s\S]{0,120}?₹([\d,]{3,9})/);
      const tm = slice.match(/title="([^"]{8,180})"/) || slice.match(/alt="([^"]{8,180})"/);
      const im = slice.match(/src="(https:\/\/rukminim[^"]+)"/);
      const specs = (slice.match(/<li[^>]*>([^<]{4,80})<\/li>/g) || []).map(stripTags).slice(0, 3).join(" • ");
      const price = pm ? parsePrice(pm[1]) : 0;
      if (price) {
        const title = tm ? stripTags(tm[1]) : query;
        const href = lm[1].startsWith("http") ? lm[1] : "https://www.flipkart.com" + lm[1];
        return { store: store.name, storeId: store.id, status: "ok", title, des: specs || "Listed on Flipkart", price, mrp: mrpM ? parsePrice(mrpM[2]) : 0, image: im ? im[1] : "", url: href, variants: extractVariants(title + " " + specs) };
      }
    }
  }

  const pm = html.match(/"(?:salePrice|offerPrice|finalPrice|discountedPrice|price)"\s*:\s*"?(?:₹\s*)?([\d,]+(?:\.\d+)?)"?/i) || html.match(/₹\s*([\d,]{3,9})/);
  const tm = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) || html.match(/"(?:productName|name|title)"\s*:\s*"([^"]{8,160})"/i);
  const dm = html.match(/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]+content=["']([^"']+)["']/i);
  const price = pm ? parsePrice(pm[1]) : 0;
  if (price && !/captcha|robot|access denied|cloudflare/i.test(html.slice(0, 4000))) {
    const title = tm ? stripTags(tm[1]) : query;
    const des = dm ? stripTags(dm[1]).slice(0, 180) : `Available on ${store.name}`;
    return { store: store.name, storeId: store.id, status: "ok", title, des, price, mrp: 0, image: "", url: searchUrl, variants: extractVariants(title + " " + des) };
  }

  return { store: store.name, storeId: store.id, status: "blocked", title: `${store.name} requires live browser scan`, des: "Click 'Deep Scan Blocked (Free)' or enable Firecrawl API.", price: 0, mrp: 0, image: "", url: searchUrl, variants: [] };
}

async function directFetchStore(store, query) {
  const url = store.searchUrl(query);
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 5000);
  try {
    const r = await fetch(url, { credentials: "include", signal: ac.signal });
    clearTimeout(timer);
    if (!r.ok) return { store: store.name, storeId: store.id, status: "blocked", title: `${store.name} (HTTP ${r.status})`, des: "Use 'Deep Scan Blocked (Free)' or Firecrawl API.", price: 0, mrp: 0, image: "", url, variants: [] };
    return parseStoreSearchHtml(store, await r.text(), query);
  } catch (_) {
    clearTimeout(timer);
    return { store: store.name, storeId: store.id, status: "blocked", title: `${store.name} timed out`, des: "Use 'Deep Scan Blocked (Free)'.", price: 0, mrp: 0, image: "", url, variants: [] };
  }
}

async function firecrawlSearch(query, apiKey) {
  const sites = STORES.map((s) => "site:" + s.domain).join(" OR ");
  const res = await fetch("https://api.firecrawl.dev/v2/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
    body: JSON.stringify({ query: `${query} price (${sites})`, limit: 12, scrapeOptions: { formats: ["markdown"] } })
  });
  if (!res.ok) throw new Error("Firecrawl HTTP " + res.status);
  const json = await res.json();
  const rows = (json && (json.data?.web || json.data)) || [];
  const results = [];
  for (const item of rows) {
    const url = item.url || "", store = STORES.find((s) => url.includes(s.domain));
    if (!store) continue;
    const md = (item.markdown || "").replace(/[#*`\[\]()]/g, " ").replace(/\s+/g, " ").trim();
    const text = md + " " + (item.description || "") + " " + (item.title || "");
    const prices = [...text.matchAll(/(?:₹|INR|Rs\.?)\s*([\d,]{3,9})/gi)].map((m) => parsePrice(m[1])).filter((n) => n > 0);
    const price = prices[0] || 0, mrp = prices.find((p) => p > price && p < price * 3) || 0;
    const title = item.title || query, des = (item.description || md.slice(0, 170) || `Listed on ${store.name}`).slice(0, 180);
    results.push({ store: store.name, storeId: store.id, status: price ? "ok" : "blocked", title, des, price, mrp, image: "", url, variants: extractVariants(title + " " + des) });
  }
  return results;
}

function scrapeRenderedSearchInTab(storeId, storeName, query) {
  const parseP = (s) => { const n = Number(String(s || "").replace(/[^\d.]/g, "")); return Number.isFinite(n) && n >= 50 && n <= 10000000 ? Math.round(n) : 0; };
  const txt = (el) => (el && el.textContent ? el.textContent.replace(/\s+/g, " ").trim() : "");

  if (storeId === "amazon") {
    for (const c of document.querySelectorAll('[data-component-type="s-search-result"]')) {
      const p = parseP(txt(c.querySelector(".a-price .a-price-whole")));
      const a = c.querySelector('h2 a, a[href*="/dp/"]');
      if (p && a) {
        const title = txt(c.querySelector("h2 span")) || txt(a) || query;
        const mrp = parseP(txt(c.querySelector(".a-text-price .a-offscreen")));
        const rating = c.querySelector('[aria-label*="out of 5"]')?.getAttribute("aria-label") || "";
        const extra = txt(c.querySelector(".a-row.a-size-base.a-color-secondary"));
        return { store: storeName, storeId, status: "ok", title, des: [rating, extra].filter(Boolean).join(" • ").slice(0, 180) || "Amazon.in", price: p, mrp, image: c.querySelector("img.s-image")?.src || "", url: a.href };
      }
    }
  }
  if (storeId === "flipkart") {
    for (const a of document.querySelectorAll('a[href*="/p/itm"]')) {
      const card = a.closest("[data-id]") || a.parentElement?.parentElement || a, fullTxt = txt(card);
      const pm = fullTxt.match(/₹([\d,]{3,9})/);
      if (pm) {
        const p = parseP(pm[1]), mrpM = fullTxt.match(/₹[\d,]+\s*₹([\d,]{3,9})/);
        const title = txt(card.querySelector(".KzDlHZ, .wjcEIp, a[title]")) || a.getAttribute("title") || txt(a) || query;
        const specs = Array.from(card.querySelectorAll("li")).map(txt).filter(Boolean).slice(0, 4).join(" • ");
        return { store: storeName, storeId, status: "ok", title, des: specs.slice(0, 180) || fullTxt.slice(0, 160), price: p, mrp: mrpM ? parseP(mrpM[1]) : 0, image: card.querySelector("img")?.src || "", url: a.href };
      }
    }
  }
  const candidateLinks = Array.from(document.querySelectorAll("a[href]")).filter((a) => {
    const card = a.closest("li, article, div[class*='product'], div[class*='card'], div[class*='Product']") || a;
    return /₹\s*[\d,]{3,9}/.test(card.textContent || "") && txt(card).length > 18;
  });
  for (const a of candidateLinks.slice(0, 8)) {
    const card = a.closest("li, article, div[class*='product'], div[class*='card'], div[class*='Product']") || a, full = txt(card);
    const prices = [...full.matchAll(/₹\s*([\d,]{3,9})/g)].map((m) => parseP(m[1])).filter((n) => n > 0);
    if (!prices.length) continue;
    const price = Math.min(...prices), mrp = prices.find((x) => x > price) || 0;
    const titleEl = card.querySelector("h2, h3, h4, .product-title, [class*='title'], [class*='Title'], [class*='name']");
    const title = txt(titleEl) || a.getAttribute("title") || full.split("₹")[0].trim().slice(0, 120) || query;
    const des = full.replace(title, "").replace(/₹[\d,]+/g, "").replace(/\s+/g, " ").trim().slice(0, 180) || `Available on ${storeName}`;
    return { store: storeName, storeId, status: "ok", title, des, price, mrp, image: card.querySelector("img")?.src || "", url: a.href };
  }
  return null;
}

function scrapeProductReviewsInTab() {
  const txt = (el) => (el && el.textContent ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const reviews = [];

  // Amazon.in reviews
  document.querySelectorAll('[data-hook="review"]').forEach((r) => {
    const starTxt = txt(r.querySelector('[data-hook="review-star-rating"], [data-hook="cmps-review-star-rating"]'));
    const rating = parseFloat(starTxt) || 0;
    const title = txt(r.querySelector('[data-hook="review-title"]')).replace(/^\d\.\d out of 5 stars\s*/i, "");
    const body = txt(r.querySelector('[data-hook="review-body"]'));
    const author = txt(r.querySelector(".a-profile-name")) || "Amazon Buyer";
    if (body || title) reviews.push({ rating: rating || 4, title, body, author });
  });

  // Flipkart reviews
  if (!reviews.length) {
    document.querySelectorAll("div.col.EPCmJX, div.cPHDOP div._27M-vq, div.RcXBOT").forEach((r) => {
      const starEl = r.querySelector("div.XQDdHH, div._3LWZlK");
      const rating = parseFloat(txt(starEl)) || 0;
      const title = txt(r.querySelector("p.z9E0IG, p._2-N8zT"));
      const body = txt(r.querySelector("div.ZmyHeo, div.t-ZTKy")).replace(/READ MORE$/i, "").trim();
      const author = txt(r.querySelector("p._2NsDsF, p._2sc7ZR")) || "Flipkart Buyer";
      if ((body || title) && rating > 0) reviews.push({ rating, title, body, author });
    });
  }

  // Generic / JSON-LD reviews fallback (Croma, Reliance, Vijay Sales, etc.)
  if (!reviews.length) {
    document.querySelectorAll('[class*="review-item"], [class*="reviewCard"], [itemprop="review"]').forEach((r) => {
      const body = txt(r.querySelector('[itemprop="reviewBody"], p, [class*="desc"], [class*="text"]')) || txt(r);
      const rm = txt(r).match(/\b([1-5](?:\.\d)?)\s*(?:\/\s*5|stars?|★)/i);
      const rating = rm ? parseFloat(rm[1]) : 4;
      if (body.length > 15) reviews.push({ rating, title: "", body: body.slice(0, 320), author: "Verified Buyer" });
    });
  }

  return reviews.slice(0, 24);
}

async function fetchReviews(url) {
  // 1. Try direct fetch first
  try {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 4500);
    const r = await fetch(url, { credentials: "include", signal: ac.signal });
    clearTimeout(t);
    if (r.ok) {
      const html = await r.text();
      const ld = parseJsonLdProducts(html);
      if (ld.length && ld[0].reviews && ld[0].reviews.length) {
        return ld[0].reviews.map((rv) => ({
          rating: Number(rv.reviewRating?.ratingValue) || 4,
          title: stripTags(rv.name || ""),
          body: stripTags(rv.reviewBody || ""),
          author: stripTags(rv.author?.name || "Buyer")
        })).filter((x) => x.body || x.title);
      }
    }
  } catch (_) {}

  // 2. Live background tab render to grab real DOM reviews (Amazon, Flipkart, Croma, etc.)
  let tabId = null;
  try {
    const tab = await chrome.tabs.create({ url, active: false });
    tabId = tab.id;
    await new Promise((resolve) => {
      const timer = setTimeout(() => { chrome.tabs.onUpdated.removeListener(onUpd); resolve(); }, 7000);
      function onUpd(id, info) {
        if (id === tabId && info.status === "complete") {
          chrome.tabs.onUpdated.removeListener(onUpd);
          clearTimeout(timer);
          setTimeout(resolve, 1500);
        }
      }
      chrome.tabs.onUpdated.addListener(onUpd);
    });
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: scrapeProductReviewsInTab });
    try { await chrome.tabs.remove(tabId); } catch (_) {}
    return Array.isArray(result) ? result : [];
  } catch (_) {
    if (tabId) try { await chrome.tabs.remove(tabId); } catch (_) {}
    return [];
  }
}

async function deepScanTab(store, query) {
  const url = store.searchUrl(query);
  let tabId = null;
  try {
    const tab = await chrome.tabs.create({ url, active: false });
    tabId = tab.id;
    await new Promise((resolve) => {
      const timer = setTimeout(() => { chrome.tabs.onUpdated.removeListener(onUpd); resolve(); }, 6500);
      function onUpd(id, info) {
        if (id === tabId && info.status === "complete") {
          chrome.tabs.onUpdated.removeListener(onUpd); clearTimeout(timer); setTimeout(resolve, 1400);
        }
      }
      chrome.tabs.onUpdated.addListener(onUpd);
    });
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: scrapeRenderedSearchInTab, args: [store.id, store.name, query] });
    try { await chrome.tabs.remove(tabId); } catch (_) {}
    if (result && result.price > 0) {
      result.variants = extractVariants(result.title + " " + result.des);
      await logProductHistory(result.title, result.store, result.price, result.mrp);
      return result;
    }
  } catch (_) {
    if (tabId) try { await chrome.tabs.remove(tabId); } catch (_) {}
  }
  return { store: store.name, storeId: store.id, status: "blocked", title: `${store.name} — Open store directly`, des: "Could not auto-read search page.", price: 0, mrp: 0, image: "", url, variants: [] };
}

function sortResults(list) {
  return list.sort((a, b) => (a.price > 0 && b.price > 0) ? a.price - b.price : a.price > 0 ? -1 : b.price > 0 ? 1 : a.store.localeCompare(b.store));
}

async function runMultiSearch(query, useFirecrawl) {
  const { firecrawlKey } = await chrome.storage.local.get("firecrawlKey");
  let results = [];
  if (useFirecrawl && firecrawlKey) {
    try {
      const fcRows = await firecrawlSearch(query, firecrawlKey), byStore = new Map();
      fcRows.forEach((r) => { const prev = byStore.get(r.store); if (!prev || (r.price > 0 && (!prev.price || r.price < prev.price))) byStore.set(r.store, r); });
      STORES.forEach((s) => { if (!byStore.has(s.name)) byStore.set(s.name, { store: s.name, storeId: s.id, status: "blocked", title: "No direct hit — Open search", des: "Try Deep Scan.", price: 0, mrp: 0, image: "", url: s.searchUrl(query), variants: [] }); });
      results = sortResults(Array.from(byStore.values()));
    } catch (_) {}
  }
  if (!results.length) results = sortResults(await Promise.all(STORES.map((s) => directFetchStore(s, query))));
  for (const r of results) if (r.price > 0) await logProductHistory(r.title, r.store, r.price, r.mrp);
  return results;
}

async function runDeepScanBlocked(query, existingResults) {
  const list = Array.isArray(existingResults) && existingResults.length ? [...existingResults] : await runMultiSearch(query, false);
  const blocked = STORES.filter((s) => { const f = list.find((r) => r.store === s.name); return !f || !f.price; });
  for (let i = 0; i < blocked.length; i += 3) {
    const scanned = await Promise.all(blocked.slice(i, i + 3).map((s) => deepScanTab(s, query)));
    scanned.forEach((res) => { const idx = list.findIndex((x) => x.store === res.store); if (idx >= 0) list[idx] = res; else list.push(res); });
  }
  return sortResults(list);
}

async function fetchProductPrice(url, allowFc, apiKey) {
  try {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 5000);
    const r = await fetch(url, { credentials: "include", signal: ac.signal });
    clearTimeout(t);
    if (r.ok) {
      const html = await r.text(), ld = parseJsonLdProducts(html);
      if (ld.length && ld[0].price) return ld[0].price;
      const pm = html.match(/class="a-price-whole">([\d,]+)<\/span>/) || html.match(/property=["']product:price:amount["'][^>]+content=["']([\d.,]+)["']/i) || html.match(/₹\s*([\d,]{3,9})/);
      if (pm) { const p = parsePrice(pm[1]); if (p) return p; }
    }
  } catch (_) {}
  if (allowFc && apiKey) {
    try {
      const r = await fetch("https://api.firecrawl.dev/v2/scrape", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey }, body: JSON.stringify({ url, formats: ["markdown"] }) });
      if (r.ok) { const j = await r.json(); const pm = (j?.data?.markdown || "").match(/₹\s*([\d,]{3,9})/); if (pm) return parsePrice(pm[1]); }
    } catch (_) {}
  }
  return 0;
}

async function refreshWatchlist(manual = false) {
  const s = await chrome.storage.local.get(["watchlist", "firecrawlKey", "bgFirecrawl"]);
  const list = Array.isArray(s.watchlist) ? s.watchlist : [];
  for (const item of list) {
    const newPrice = await fetchProductPrice(item.url, manual || Boolean(s.bgFirecrawl), s.firecrawlKey);
    if (newPrice > 0) {
      item.price = newPrice; item.lastChecked = Date.now();
      await logProductHistory(item.title, item.store, newPrice, item.mrp);
      if (item.targetPrice > 0 && newPrice <= item.targetPrice) {
        chrome.notifications.create({ type: "basic", iconUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", title: `Price Drop Alert: ₹${newPrice.toLocaleString("en-IN")}`, message: `${item.title.slice(0, 60)} on ${item.store} dropped below ₹${item.targetPrice.toLocaleString("en-IN")}!` });
      }
    }
  }
  await chrome.storage.local.set({ watchlist: list });
  return list;
}

chrome.alarms.onAlarm.addListener((a) => { if (a.name === "watchlistCheck") refreshWatchlist(false); });

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === "MULTI_SEARCH") {
    runMultiSearch(msg.query, Boolean(msg.useFirecrawl)).then((results) => chrome.storage.local.set({ lastSearchQuery: msg.query, lastSearchResults: results }, () => sendResponse({ ok: true, results })));
    return true;
  }
  if (msg.type === "DEEP_SCAN_BLOCKED") {
    runDeepScanBlocked(msg.query, msg.results).then((results) => chrome.storage.local.set({ lastSearchQuery: msg.query, lastSearchResults: results }, () => sendResponse({ ok: true, results })));
    return true;
  }
  if (msg.type === "FETCH_REVIEWS") {
    fetchReviews(msg.url).then((reviews) => sendResponse({ ok: true, reviews }));
    return true;
  }
  if (msg.type === "OPEN_ALL_STORES") { STORES.forEach((s) => chrome.tabs.create({ url: s.searchUrl(msg.query), active: false })); sendResponse({ ok: true }); return; }
  if (msg.type === "REFRESH_WATCHLIST") { refreshWatchlist(true).then((watchlist) => sendResponse({ ok: true, watchlist })); return true; }
  if (msg.type === "OPEN_DASHBOARD") { chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") }); sendResponse({ ok: true }); }
});
