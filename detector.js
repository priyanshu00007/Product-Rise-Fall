(function () {
  if (window.__PRICEHUNTER_INIT__) return;
  window.__PRICEHUNTER_INIT__ = true;

  function detectStore(h) {
    if (h.includes("amazon.in")) return "Amazon.in";
    if (h.includes("flipkart.com")) return "Flipkart";
    if (h.includes("croma.com")) return "Croma";
    if (h.includes("reliancedigital.in")) return "Reliance Digital";
    if (h.includes("vijaysales.com")) return "Vijay Sales";
    if (h.includes("myntra.com")) return "Myntra";
    if (h.includes("meesho.com")) return "Meesho";
    if (h.includes("ajio.com")) return "Ajio";
    if (h.includes("tatacliq.com")) return "Tata CLiQ";
    return h;
  }
  const parsePrice = (s) => { const n = Number(String(s || "").replace(/[^\d.]/g, "")); return Number.isFinite(n) && n >= 50 && n <= 10000000 ? Math.round(n) : 0; };
  const getText = (sels) => { for (const s of sels) { const el = document.querySelector(s); if (el && el.textContent.trim()) return el.textContent.replace(/\s+/g, " ").trim(); } return ""; };
  const normKey = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 6).join("-");

  function readJsonLd() {
    for (const sc of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const d = JSON.parse(sc.textContent), arr = Array.isArray(d) ? d : d["@graph"] ? d["@graph"] : [d];
        for (const item of arr) {
          if (String(item["@type"] || "").toLowerCase().includes("product")) {
            const offers = Array.isArray(item.offers) ? item.offers[0] : item.offers;
            return { title: item.name || "", des: item.description || "", price: parsePrice(offers && (offers.price || offers.lowPrice)), image: Array.isArray(item.image) ? item.image[0] : (item.image || "") };
          }
        }
      } catch (_) {}
    }
    return null;
  }

  function extractProduct() {
    const store = detectStore(location.hostname), ld = readJsonLd() || {};
    const title = getText(["#productTitle", ".VU-ZEz", "span.B_NuCI", "h1.pdp-title", "h1.pd-title", "h1[class*='title']", "h1"]) || ld.title || document.title;
    const price = parsePrice(getText([".a-price.priceToPay .a-price-whole", "#corePriceDisplay_desktop_feature_div .a-price-whole", ".Nx9bqj.CxhGGd", "._30jeq3._16Jk6d", ".pdp-price strong", ".new-price", "[data-testid='price']", "[class*='ProductPrice']"])) || ld.price || 0;
    const mrp = parsePrice(getText([".basisPrice .a-offscreen", ".yRaY8j.A6+E6v", "._3I9_wc._2p6lqe", ".pdp-mrp s", ".old-price"]));
    const des = getText(["#feature-bullets", ".xFVion", ".U79_y5", ".pdp-product-description-content", "[class*='description']"]) || ld.des || document.querySelector("meta[name='description']")?.content || "";
    const imgEl = document.querySelector("#landingImage, img._396cs4, img.DByuf4, .pdp-image img, meta[property='og:image']");
    const image = (imgEl && (imgEl.src || imgEl.content)) || ld.image || "";
    const key = store.toLowerCase().replace(/[^a-z0-9]/g, "") + "_" + btoa(unescape(encodeURIComponent(location.pathname.slice(0, 60)))).replace(/[^a-z0-9]/gi, "").slice(0, 20);
    const variants = [...new Set((title.match(/\b(\d+\s?(?:GB|TB|MB|W|L|KG|INCH)|5G|OLED|4K|XXL|XL|S|M|L)\b/gi) || []).map((x) => x.replace(/\s+/g, "").toUpperCase()))];
    return { key, store, title: title.slice(0, 160), des: des.slice(0, 220), price, mrp, image, variants, url: location.href };
  }

  function logAndShowPill() {
    const prod = extractProduct();
    if (!prod.price || !prod.title) return;
    const pKey = "prodhist_" + normKey(prod.title);
    chrome.storage.local.get(pKey, (res) => {
      const hist = Array.isArray(res[pKey]) ? res[pKey] : [], last = hist[hist.length - 1];
      if (!last || Date.now() - last.date > 1800000 || last.price !== prod.price) hist.push({ date: Date.now(), price: prod.price, mrp: prod.mrp || 0, store: prod.store });
      chrome.storage.local.set({ [pKey]: hist.slice(-80), currentProduct: prod });
    });

    if (document.getElementById("ph-india-pill")) return;
    const pill = document.createElement("button");
    pill.id = "ph-india-pill";
    pill.textContent = `Compare & Reviews ₹${prod.price.toLocaleString("en-IN")}`;
    pill.style.cssText = "position:fixed;bottom:20px;right:20px;z-index:2147483646;padding:10px 16px;background:linear-gradient(135deg,#0f172a,#1e1b4b);color:#38bdf8;border:1px solid #38bdf8;border-radius:9999px;font:700 13px system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.3);";
    pill.onclick = () => {
      pill.textContent = "Comparing...";
      chrome.runtime.sendMessage({ type: "MULTI_SEARCH", query: prod.title.split("|")[0].split("(")[0].trim().slice(0, 65) }, () => {
        pill.textContent = `Compare & Reviews ₹${prod.price.toLocaleString("en-IN")}`;
        chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" });
      });
    };
    document.body.appendChild(pill);
  }

  setTimeout(logAndShowPill, 1100);
  chrome.runtime.onMessage.addListener((msg, s, sendResponse) => { if (msg && msg.type === "GET_PRODUCT") sendResponse(extractProduct()); });
})();
