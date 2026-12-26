const qInput = document.getElementById("qInput"), miniList = document.getElementById("miniList"), actionRow = document.getElementById("actionRow");
const curSec = document.getElementById("curSec"), fcKeyEl = document.getElementById("fcKey"), useFcChk = document.getElementById("useFcChk"), statusEl = document.getElementById("status");
let lastResults = [];

function renderMini(results) {
  lastResults = results || [];
  miniList.innerHTML = "";
  actionRow.style.display = lastResults.length ? "flex" : "none";
  lastResults.forEach((r, idx) => {
    const box = document.createElement("div"); box.className = "res-item";
    const priceTxt = r.price > 0 ? `₹${r.price.toLocaleString("en-IN")}${idx === 0 ? " ★" : ""}` : "Blocked ↗";
    box.innerHTML = `<div class="res-top"><a href="${r.url}" target="_blank">${r.store}</a><span style="font-weight:700;color:${r.price > 0 ? "#34d399" : "#94a3b8"}">${priceTxt}</span></div><div class="res-sub"></div><div class="res-des"></div>`;
    box.querySelector(".res-sub").textContent = r.title || "";
    box.querySelector(".res-des").textContent = r.des || "";
    box.onclick = (e) => { if (e.target.tagName !== "A") chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" }); };
    miniList.appendChild(box);
  });
}

function doSearch(query) {
  if (!query.trim()) return;
  statusEl.textContent = "Searching 7 Indian stores...";
  chrome.runtime.sendMessage({ type: "MULTI_SEARCH", query: query.trim(), useFirecrawl: useFcChk.checked }, (res) => {
    statusEl.textContent = "Done! Click any card or 'Full Dashboard' for History & Reviews.";
    if (res && res.results) renderMini(res.results);
  });
}

document.getElementById("searchBtn").onclick = () => doSearch(qInput.value);
qInput.onkeydown = (e) => { if (e.key === "Enter") doSearch(qInput.value); };
document.getElementById("openAllBtn").onclick = () => chrome.runtime.sendMessage({ type: "OPEN_ALL_STORES", query: qInput.value.trim() });
document.getElementById("dashBtn").onclick = () => chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" });
document.getElementById("deepScanBtn").onclick = () => {
  if (!qInput.value.trim()) return;
  statusEl.textContent = "Deep scanning blocked stores in background tabs (~5s)...";
  chrome.runtime.sendMessage({ type: "DEEP_SCAN_BLOCKED", query: qInput.value.trim(), results: lastResults }, (res) => {
    statusEl.textContent = "Deep Scan complete! Open Full Dashboard for Reviews & Chart.";
    if (res && res.results) renderMini(res.results);
  });
};

chrome.storage.local.get(["firecrawlKey", "useFirecrawl", "lastSearchQuery", "lastSearchResults"], (s) => {
  if (s.firecrawlKey) fcKeyEl.value = s.firecrawlKey;
  useFcChk.checked = Boolean(s.useFirecrawl);
  if (s.lastSearchQuery) qInput.value = s.lastSearchQuery;
  if (Array.isArray(s.lastSearchResults)) renderMini(s.lastSearchResults);
});
document.getElementById("saveFcBtn").onclick = () => chrome.storage.local.set({ firecrawlKey: fcKeyEl.value.trim() }, () => (statusEl.textContent = "Firecrawl key saved locally!"));
useFcChk.onchange = () => chrome.storage.local.set({ useFirecrawl: useFcChk.checked });

chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  if (!tab) return;
  chrome.tabs.sendMessage(tab.id, { type: "GET_PRODUCT" }, (prod) => {
    if (chrome.runtime.lastError || !prod || !prod.price) return;
    curSec.style.display = "block";
    document.getElementById("curStore").textContent = prod.store;
    document.getElementById("curTitle").textContent = prod.title;
    document.getElementById("curDes").textContent = prod.des || "";
    document.getElementById("curPrice").textContent = "₹" + prod.price.toLocaleString("en-IN");
    document.getElementById("cmpCurBtn").onclick = () => { const q = prod.title.split("|")[0].split("(")[0].trim().slice(0, 65); qInput.value = q; doSearch(q); };
    document.getElementById("trackBtn").onclick = () => {
      const targetPrice = Number(document.getElementById("targetInput").value) || 0;
      chrome.storage.local.get("watchlist", (s) => {
        const list = Array.isArray(s.watchlist) ? s.watchlist.filter((x) => x.key !== prod.key) : [];
        list.unshift({ ...prod, targetPrice, lastChecked: Date.now() });
        chrome.storage.local.set({ watchlist: list }, () => (statusEl.textContent = "Added to Watchlist!"));
      });
    };
  });
});
