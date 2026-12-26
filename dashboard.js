const qInput = document.getElementById("qInput"), bankSel = document.getElementById("bankSel"), fcChk = document.getElementById("fcChk");
const bgFcChk = document.getElementById("bgFcChk"), cmpBody = document.getElementById("cmpBody"), wlGrid = document.getElementById("wlGrid");
const modalBg = document.getElementById("modalBg");
let currentResults = [], currentWatchlist = [], histChart = null, revChart = null;

const fmt = (n) => n > 0 ? "₹" + Number(n).toLocaleString("en-IN") : "—";
const getQueryVariants = (q) => (q.match(/\b(\d+\s?(?:GB|TB|MB)|5G|OLED|4K)\b/gi) || []).map((x) => x.replace(/\s+/g, "").toUpperCase());
const normKey = (t) => {
  const stop = new Set(["with", "and", "for", "the", "new", "edition", "india", "black", "white", "blue", "silver", "grey"]);
  return String(t || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim().split(" ").filter((w) => w && !stop.has(w)).slice(0, 6).join("-") || "product";
};

function renderComparison() {
  cmpBody.innerHTML = "";
  const disc = Number(bankSel.value) || 0, qVars = getQueryVariants(qInput.value);
  const priced = currentResults.filter((r) => r.price > 0), lowest = priced.length ? Math.min(...priced.map((r) => r.price)) : 0;

  currentResults.forEach((r) => {
    const tr = document.createElement("tr"); tr.className = "clickable";
    const eff = r.price > 0 ? Math.round(r.price * (1 - disc / 100)) : 0;
    const isWin = r.price > 0 && r.price === lowest;
    const mismatch = qVars.length && r.variants && r.variants.length && !qVars.every((v) => r.variants.includes(v));
    const chips = (r.variants || []).map((v) => `<span class="tag">${v}</span>`).join("");
    const offPct = (r.mrp > r.price && r.price > 0) ? Math.round(((r.mrp - r.price) / r.mrp) * 100) : 0;
    const imgHtml = r.image ? `<img class="thumb" src="${r.image}" />` : "";

    tr.innerHTML = `
      <td><strong>${r.store}</strong>${isWin ? '<br><span class="tag win">LOWEST</span>' : ""}</td>
      <td><div class="prod-cell">${imgHtml}<div><strong class="t-title"></strong><div class="des-txt"></div>${chips}${mismatch ? '<span class="tag warn">Check Variant</span>' : ""}</div></div></td>
      <td><strong>${fmt(r.price)}</strong>${r.mrp > r.price ? `<span class="mrp">${fmt(r.mrp)}</span><span class="tag win">${offPct}% OFF</span>` : ""}</td>
      <td style="color:#34d399;font-weight:800;font-size:14px;">${fmt(eff)}</td>
      <td>
        <a href="${r.url}" target="_blank" style="color:#38bdf8;font-weight:700;text-decoration:none;display:block;margin-bottom:6px;">Visit ↗</a>
        ${r.price > 0 ? '<button class="sec trk" style="padding:4px 8px;font-size:11px;">+ Track</button>' : ""}
      </td>
    `;
    tr.querySelector(".t-title").textContent = r.title || "";
    tr.querySelector(".des-txt").textContent = r.des || "";
    tr.onclick = (e) => {
      if (e.target.tagName === "A" || e.target.tagName === "BUTTON") return;
      openProductModal(r);
    };
    const trk = tr.querySelector(".trk");
    if (trk) {
      trk.onclick = () => {
        const key = (r.storeId || r.store).toLowerCase() + "_" + btoa(unescape(encodeURIComponent((r.url || r.title).slice(0, 60)))).replace(/[^a-z0-9]/gi, "").slice(0, 20);
        chrome.storage.local.get("watchlist", (s) => {
          const list = Array.isArray(s.watchlist) ? s.watchlist.filter((x) => x.key !== key) : [];
          list.unshift({ key, store: r.store, title: r.title, des: r.des, price: r.price, mrp: r.mrp || 0, image: r.image || "", url: r.url, targetPrice: 0, lastChecked: Date.now() });
          chrome.storage.local.set({ watchlist: list }, loadState);
        });
      };
    }
    cmpBody.appendChild(tr);
  });
}

function renderWatchlist() {
  wlGrid.innerHTML = "";
  if (!currentWatchlist.length) { wlGrid.innerHTML = '<p style="color:#94a3b8;">No tracked items yet. Click "+ Track" on any result.</p>'; return; }
  currentWatchlist.forEach((item) => {
    const card = document.createElement("div"); card.className = "card";
    card.innerHTML = `<div style="font-size:10.5px;color:#38bdf8;font-weight:700;text-transform:uppercase;margin-bottom:4px;">${item.store}</div><h3></h3><div class="des-txt"></div><div style="display:flex;justify-content:space-between;align-items:baseline;"><span style="font-size:20px;font-weight:800;color:#34d399;">${fmt(item.price)}</span><span style="font-size:11.5px;color:#94a3b8;">Target: ${item.targetPrice ? fmt(item.targetPrice) : "Any drop"}</span></div><div style="display:flex;justify-content:space-between;margin-top:10px;"><a href="${item.url}" target="_blank" style="color:#38bdf8;font-weight:700;font-size:12px;text-decoration:none;">Open Store ↗</a><button class="del">Remove</button></div>`;
    card.querySelector("h3").textContent = item.title;
    card.querySelector(".des-txt").textContent = item.des || "";
    card.onclick = (e) => { if (e.target.tagName !== "A" && e.target.tagName !== "BUTTON") openProductModal(item); };
    card.querySelector(".del").onclick = () => chrome.storage.local.set({ watchlist: currentWatchlist.filter((x) => x.key !== item.key) }, loadState);
    wlGrid.appendChild(card);
  });
}

function openProductModal(item) {
  modalBg.style.display = "flex";
  document.getElementById("mStore").textContent = `${item.store} • ${fmt(item.price)}`;
  document.getElementById("mTitle").textContent = item.title || "";
  document.getElementById("mDes").textContent = item.des || "";

  // 1-Year External History button (copies product link/name & opens pricehistoryapp.com)
  document.getElementById("extHistBtn").onclick = async () => {
    try { await navigator.clipboard.writeText(item.url || item.title); } catch (_) {}
    window.open("https://pricehistoryapp.com", "_blank");
  };

  // Load exact-name Price History & draw Chart.js line chart
  const pKey = "prodhist_" + normKey(item.title);
  chrome.storage.local.get(pKey, (res) => {
    const hist = Array.isArray(res[pKey]) ? res[pKey] : [];
    const prices = hist.map((h) => h.price);
    const min = prices.length ? Math.min(...prices) : item.price;
    const avg = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : item.price;
    const verdictEl = document.getElementById("mVerdict");
    if (prices.length >= 2 && item.price <= min) { verdictEl.style.color = "#34d399"; verdictEl.textContent = `Genuine Deal (All-Time Low: ${fmt(min)} • Avg: ${fmt(avg)})`; }
    else if (prices.length >= 2 && item.price > avg * 1.05) { verdictEl.style.color = "#fbbf24"; verdictEl.textContent = `Above Average (Recorded Low: ${fmt(min)} • Avg: ${fmt(avg)})`; }
    else { verdictEl.style.color = "#38bdf8"; verdictEl.textContent = `Tracked Points: ${hist.length || 1} • Current: ${fmt(item.price)} (Paste URL into "Check 1-Yr History" for older data)`; }

    if (histChart) histChart.destroy();
    if (typeof Chart !== "undefined") {
      const ctx = document.getElementById("histCanvas").getContext("2d");
      const pts = hist.length ? hist : [{ date: Date.now(), price: item.price || 0, store: item.store }];
      histChart = new Chart(ctx, {
        type: "line",
        data: {
          labels: pts.map((p) => new Date(p.date).toLocaleDateString() + " (" + p.store + ")"),
          datasets: [{ label: "Price (₹)", data: pts.map((p) => p.price), borderColor: "#38bdf8", backgroundColor: "rgba(56,189,248,0.15)", fill: true, tension: 0.25 }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: "#cbd5e1" } } }, scales: { x: { ticks: { color: "#64748b", maxTicksLimit: 4 } }, y: { ticks: { color: "#94a3b8" } } } }
      });
    }
  });

  // Fetch & categorize real Good vs Bad reviews
  const goodEl = document.getElementById("goodRevs"), badEl = document.getElementById("badRevs"), revStatus = document.getElementById("revStatus");
  goodEl.innerHTML = ""; badEl.innerHTML = "";
  if (!item.url || item.url.includes("/search")) {
    revStatus.textContent = "Open a specific product listing (not a generic search link) to fetch customer reviews.";
    return;
  }
  revStatus.textContent = "Fetching real customer reviews from store page (~3–5s)...";

  chrome.runtime.sendMessage({ type: "FETCH_REVIEWS", url: item.url }, (res) => {
    const revs = (res && res.reviews) || [];
    const good = revs.filter((r) => r.rating >= 4);
    const bad = revs.filter((r) => r.rating < 4);
    const redFlags = revs.filter((r) => /fake|duplicate|defect|stopped working|heating|broken|damaged|worst/i.test(r.body + " " + r.title)).length;

    revStatus.textContent = revs.length
      ? `Loaded ${revs.length} real reviews (${good.length} Good, ${bad.length} Bad)${redFlags ? ` • ⚠️ ${redFlags} defect/quality warning(s)` : ""}`
      : "No reviews found on this product page (or CAPTCHA blocked).";

    const drawRevs = (container, list, emptyMsg) => {
      if (!list.length) { container.innerHTML = `<div style="color:#64748b;font-size:12px;">${emptyMsg}</div>`; return; }
      list.slice(0, 8).forEach((rv) => {
        const d = document.createElement("div"); d.className = "rev-item";
        d.innerHTML = `<div style="font-weight:700;color:#e2e8f0;margin-bottom:3px;">★ ${rv.rating} — <span class="rt"></span></div><div class="rb" style="color:#cbd5e1;line-height:1.45;"></div><div style="font-size:10.5px;color:#64748b;margin-top:3px;" class="ra"></div>`;
        d.querySelector(".rt").textContent = rv.title || "Customer Review";
        d.querySelector(".rb").textContent = rv.body;
        d.querySelector(".ra").textContent = rv.author;
        container.appendChild(d);
      });
    };
    drawRevs(goodEl, good, "No 4★–5★ reviews loaded.");
    drawRevs(badEl, bad, "No 1★–3★ reviews loaded.");

    if (revChart) revChart.destroy();
    if (typeof Chart !== "undefined") {
      const counts = [5, 4, 3, 2, 1].map((star) => revs.filter((r) => Math.round(r.rating) === star).length);
      revChart = new Chart(document.getElementById("revCanvas").getContext("2d"), {
        type: "bar",
        data: { labels: ["5★", "4★", "3★", "2★", "1★"], datasets: [{ label: "Reviews", data: counts, backgroundColor: ["#10b981", "#34d399", "#fbbf24", "#f97316", "#ef4444"] }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: "#cbd5e1" } } }, scales: { x: { ticks: { color: "#94a3b8" } }, y: { ticks: { color: "#94a3b8", stepSize: 1 } } } }
      });
    }
  });
}

document.getElementById("mCloseBtn").onclick = () => (modalBg.style.display = "none");
modalBg.onclick = (e) => { if (e.target === modalBg) modalBg.style.display = "none"; };

function loadState() {
  chrome.storage.local.get(["lastSearchQuery", "lastSearchResults", "watchlist", "useFirecrawl", "bgFirecrawl"], (s) => {
    qInput.value = s.lastSearchQuery || "";
    currentResults = s.lastSearchResults || [];
    currentWatchlist = s.watchlist || [];
    fcChk.checked = Boolean(s.useFirecrawl); bgFcChk.checked = Boolean(s.bgFirecrawl);
    renderComparison(); renderWatchlist();
  });
}

document.getElementById("searchBtn").onclick = () => {
  if (!qInput.value.trim()) return;
  cmpBody.innerHTML = '<tr><td colspan="5">Searching Indian stores...</td></tr>';
  chrome.runtime.sendMessage({ type: "MULTI_SEARCH", query: qInput.value.trim(), useFirecrawl: fcChk.checked }, loadState);
};
document.getElementById("deepScanBtn").onclick = () => {
  if (!qInput.value.trim()) return;
  cmpBody.innerHTML = '<tr><td colspan="5">Deep scanning blocked stores in background tabs (~5–8s)...</td></tr>';
  chrome.runtime.sendMessage({ type: "DEEP_SCAN_BLOCKED", query: qInput.value.trim(), results: currentResults }, loadState);
};
document.getElementById("openAllBtn").onclick = () => chrome.runtime.sendMessage({ type: "OPEN_ALL_STORES", query: qInput.value.trim() });
document.getElementById("refreshWlBtn").onclick = () => chrome.runtime.sendMessage({ type: "REFRESH_WATCHLIST" }, loadState);
bankSel.onchange = renderComparison;
fcChk.onchange = () => chrome.storage.local.set({ useFirecrawl: fcChk.checked });
bgFcChk.onchange = () => chrome.storage.local.set({ bgFirecrawl: bgFcChk.checked });

document.getElementById("expCsvBtn").onclick = () => {
  const rows = [["Store", "Title", "Description", "Price", "MRP", "URL"], ...currentResults.map((r) => [r.store, `"${(r.title || "").replace(/"/g, '""')}"`, `"${(r.des || "").replace(/"/g, '""')}"`, r.price, r.mrp || "", r.url])];
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" }));
  a.download = "pricehunter-deals.csv"; a.click();
};
document.getElementById("expJsonBtn").onclick = () => {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({ comparison: currentResults, watchlist: currentWatchlist }, null, 2)], { type: "application/json" }));
  a.download = "pricehunter-deals.json"; a.click();
};

loadState();
