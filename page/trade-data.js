// MAIN world / document_start:攔截官網對四份 trade data API 的 fetch,
// 把回應換成中文化過的內容。這是下拉選單、篩選面板、詞綴清單的中文化注入點。
//
// ── 為什麼從 lscache 改成 fetch(3.29.3b) ──
// 3.29.3b 之前,官網把 `/api/trade/data/{items,stats,static,filters}` 的回應存進
// localStorage 的 lscache,開頁時**直接讀快取**渲染 —— 所以中文化只要把那四個鍵
// 覆寫掉就成立(content/bootstrap.js 至今仍在做這件事)。3.29.3b 起官網改成
// **每次開頁都重新 fetch**,lscache 只剩下 `reload` 旗標與 settings/state:
//
//     u.setBucket(f.basePath.substring(1)); u.setExpiryMilliseconds(1e3); u.flushExpired();
//     const T = u.get("reload") ? "reload" : "default";
//     Promise.all([fetch(n("data/items"), {cache:T}).then(r => r.json()), ...])
//
// 我們寫進 lscache 的中文從此**沒有人讀**,下拉、篩選面板、詞綴清單整批回英文;
// 而結果列(content/results.js 的 DOM 層)與介面字串(page/ui-strings.js 的 `__`
// 掛勾)走另外兩條路徑,那時仍是中文 —— 症狀就是一頁中英夾雜,很容易誤判成
// 「翻譯資料壞了」。實際上資料是好的,只是注入點被繞過。
// → 注入點改成 `window.fetch`:官網要什麼我們就給什麼,不再依賴它怎麼快取。
//
// ⚠ **lscache 的那四個鍵仍然是資料來源**,只是意義變了:從「借官網的快取槽」
//   變成「我們自己的資料槽」。bootstrap.js 照舊寫、這裡照舊讀,兩邊鍵名不變 ——
//   官網哪天改回讀快取也自動相容。官網的 `flushExpired()` 只刪有
//   `<key>-cacheexpiration` 的鍵,而我們刻意不寫那個鍵,不會被掃掉。
//
// ⚠ **零頂層宣告**:content script 的同一個 world 跨檔共享頂層 lexical scope,
//   與 page/ui-strings.js 的 `const __` 撞名會讓後載入的那支**整支不執行**,
//   而且靜態檢查與離線驗證都看不出來。整支包在 IIFE 裡。

(() => {
  // 開發診斷 log:發佈打包(tools/pack.mjs)會把下行替換為 no-op,勿改動格式
  const dbg = (...a) => console.info(...a);

  // `/api/trade/data/stats`、`/api/trade2/data/filters` —— basePath 只有這兩種,
  // realm 不進 API 路徑(官網的 apiUrl 是 `/api${basePath}/${path}`)。
  const DATA_RE = /^\/api\/(trade2?)\/data\/(items|stats|static|filters)$/;
  // PoE2 新官網(pathofexile2.com,2026-12)的 API 是 `/api/trade/…`,沒有 2 → 那個網域一律算 PoE2
  const ON_POE2_SITE = /(^|\.)pathofexile2\.com$/.test(location.hostname ?? '');
  // 新官網的語言頁(/jp/trade/…)由官網自己提供文字:不攔。每次請求都看當下網址 —— 切語言不重新載入
  const onLangPage = () => ON_POE2_SITE && /^\/(?!en\/|en$)[a-z]{2}(\/|$)/.test(location.pathname ?? '');
  const UI_MODE_KEY = 'ptm-ui-mode';

  const origFetch = window.fetch;
  if (typeof origFetch !== 'function') return;

  // fetch 的第一個參數可以是字串、URL 或 Request
  function urlOf(input) {
    try {
      if (typeof input === 'string') return new URL(input, location.href);
      if (input instanceof URL) return input;
      if (input && typeof input.url === 'string') return new URL(input.url, location.href);
    } catch (_) { /* 解析不了就不是我們要攔的 */ }
    return null;
  }

  // ── 等 content/bootstrap.js 說「資料就緒」再回答官網(2026-12-12)──
  // 以前這裡同步讀 localStorage,而 bootstrap 要先等 chrome.storage 回來才寫得進去 ——
  // 官網搶先 fetch 的那一頁就整批是英文,重新整理才好。兩款中文資料合計約 5.2 M 字元,
  // 正好是 localStorage 每個網域的上限,所以換款一定會清掉另一款(見 bootstrap 的 freeOtherGameCache),
  // 等於**每次換款都中**(tools/e2e-game-switch.mjs 實測)。另外重建後的第一次開頁也會拿到舊資料。
  // 現在:bootstrap 處理完會送 { __pmz:'tradeData', state, base, data }:
  //   ready    → 用中文;`data` 是寫不進 localStorage 的那幾份,直接從這裡拿,不受容量限制
  //   building → 第一次開這一款,背景正在建,多等一下
  //   none     → 沒有資料(照舊:有快取用快取,沒有就放行英文)
  //   en       → English 介面,放行
  // 等不到(bootstrap 沒跑起來)就逾時,行為與以前相同 —— 絕不能讓官網一直卡著。
  const WAIT_MS = 3000;
  const BUILD_WAIT_MS = 10000; // 要比 bootstrap 的 FIRST_BUILD_WAIT_MS 長
  let settle;
  const decided = new Promise((r) => { settle = r; });
  let asked = false;
  let waitMs = WAIT_MS;
  let timer = null;
  function arm() {
    clearTimeout(timer);
    timer = setTimeout(() => settle(null), waitMs);
  }
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('message', (e) => {
      if (e.source !== window || e.data?.__pmz !== 'tradeData') return;
      if (e.data.state === 'building') {
        waitMs = BUILD_WAIT_MS;
        if (asked) arm();
        return;
      }
      clearTimeout(timer);
      settle(e.data);
    });
  } else settle(null);
  function verdict() {
    if (!asked) {
      asked = true;
      arm();
      decided.then(() => clearTimeout(timer));
    }
    return decided;
  }

  // 回傳中文化後的 JSON 字串,拿不到就回 null(呼叫端放行原始請求)。
  //
  // ⚠ 刻意**不 parse**:stats 那份光是 PoE1 就 2.4 MB,parse 再 stringify 是
  //   純浪費,而且發生在開頁的關鍵路徑上。存進去的是端點回應的 `result` 陣列,
  //   外面補一層 `{"result": …}` 就是官網要的形狀,字串拼接即可。
  // 端點名 → 官網 lscache 鍵的後綴。四份裡只有 static 不同名:官網把
  // `/data/static` 的回應存成 `lscache-tradedata`(content/bootstrap.js 的
  // PMZ_TABLE.lscache 寫的就是這個)。2026-09-08 之前這裡直接拿 kind 組鍵,
  // static 讀的是根本沒人寫的 `lscache-tradestatic` → 通貨下拉自 329.5.1 起
  // 一直是英文,而離線驗證的 fixture 用了同樣錯的鍵名所以沒抓到。
  const LS_SUFFIX = { items: 'items', stats: 'stats', static: 'data', filters: 'filters' };

  function localizedBody(base, kind, v) {
    // 寫不進 localStorage 的那幾份由 bootstrap 直接送來,優先於可能還留著舊資料的快取鍵
    let raw = v?.base === base ? v.data?.[kind] : null;
    try {
      raw ??= localStorage.getItem(`lscache-${base}${LS_SUFFIX[kind]}`);
    } catch (_) {
      return null; // 隱私模式等情境讀不到 localStorage
    }
    // 形狀先驗:必須是 JSON 陣列。壞資料寧可放行英文,也不要餵官網一個
    // 它解析到一半才炸掉的東西(那會讓整個交易站白畫面)。
    if (!raw || raw[0] !== '[') return null;
    return `{"result":${raw}}`;
  }

  // ⚠ 結果列物品 JSON 的旁路(`/api/trade2?/fetch/`)2026-10-01 起搬到 page/fetch-tap.js
  //   (兩站都掛,詞綴階級徽章與 PoE2 複製物品共用)。這裡只管四份 data API,
  //   不要再加回一份 —— 兩份旁路會讓同一批物品送兩次。

  window.fetch = function (input, init) {
    const url = urlOf(input);
    const m = url && DATA_RE.exec(url.pathname);
    if (!m || onLangPage()) return origFetch.apply(this, arguments);

    const args = arguments;
    return verdict().then((v) => {
      // 語系:bootstrap 說了算;它沒回話才退回 localStorage 裡上一次同步的開關。
      let mode = v?.state === 'ready' ? 'zh' : v?.state === 'en' ? 'en' : null;
      if (!mode) {
        try {
          mode = localStorage.getItem(UI_MODE_KEY);
        } catch (_) { /* 讀不到就當沒有,放行 */ }
      }
      if (mode !== 'zh') return origFetch.apply(this, args);

      const base = ON_POE2_SITE ? 'trade2' : m[1];
      const body = localizedBody(base, m[2], v);
      if (!body) {
        // 背景還沒建好(等過了仍沒有)或資料壞掉:放行英文,下次重新整理就會是中文
        dbg(`[PTM] ${base}/${m[2]}:沒有可用的中文資料,本次維持官方原文`);
        return origFetch.apply(this, args);
      }

      dbg(`[PTM] ${base}/${m[2]}:已改用中文化資料(${Math.round(body.length / 1024)} KB)`);
      return new Response(body, {
        status: 200,
        statusText: 'OK',
        headers: { 'Content-Type': 'application/json' },
      });
    });
  };
})();
