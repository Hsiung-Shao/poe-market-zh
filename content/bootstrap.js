// document_start(isolated):把 background 建好的翻譯資料覆寫進官網的 lscache
// 快取(官網以 lscache 快取 trade data API 的回應,直接以其內容渲染下拉選單與
// 篩選面板),並把 UI 模式與遞補字典同步給 MAIN world 的 ui-strings.js。
//
// ── 兩款遊戲,依網址判定 ──
//   PoE1  https://www.pathofexile.com/trade/search/Allflame/mkg9kekMf6
//   PoE2  https://www.pathofexile.com/trade2/search/poe2/Runes%20of%20Aldur
// `trade2` 與 `/poe2/` 兩個訊號在 PoE2 一定同時出現、在 PoE1 一定都不出現,
// 判定沒有模糊地帶(`bookmarks-model.js` 的 TRADE_PATH_RE 用的是同一組訊號)。
// ⚠ 兩者是**同一個 origin**,所以每一組鍵都必須分開:官網自己把 PoE2 的快取命名成
//   `lscache-trade2*`(2026-08-26 活站實測,兩份同時存在互不覆寫),我們的簽章鍵與
//   UI 遞補字典鍵也跟著分兩組。
//
// ⚠⚠ **這個檔不得依賴任何其他 content script 先跑過。**
//   2026-08-26 實測:把常數表放在同一個 `content_scripts` 條目的前一個檔、由它設
//   `globalThis.X`,在 **isolated world 的 document_start** 讀不到 ——
//   `TypeError: Cannot read properties of undefined`,整支腳本一行都不執行,
//   而且 `node --check`、manifest 檢查、離線驗證全部看不出來,只有頁面 console
//   看得到。(同樣寫法在 MAIN world 的 document_start 與 isolated 的 document_end
//   都正常,所以極易誤判可行。)
//   → 常數表**內嵌在本檔**;`shared/games.js` 那份只給 Service Worker 用,
//     兩份的 `store` 鍵名由 tools/verify-poe2.mjs 鎖住逐鍵相同。

// 開發診斷 log:發佈打包(tools/pack.mjs)會把下行替換為 no-op,勿改動格式
const dbg = (...a) => console.info(...a);

// ⚠ 與 shared/games.js 的 STORE_KEYS 必須逐鍵相同(verify-poe2 有交叉鎖)
const PMZ_TABLE = {
  poe1: {
    id: 'poe1',
    label: 'PoE1',
    store: {
      translation: 'translation',
      statMap: 'statMap',
      statIdMap: 'statIdMap',
      itemMap: 'itemMap',
      uniqueMap: 'uniqueMap',
      uiExtra: 'uiExtra',
      updated: 'updated',
      buildStatus: 'buildStatus',
      lscacheError: 'lscacheError',
      modNames: 'modNames',
      passiveMap: 'passiveMap',
    },
    lscache: {
      items: 'lscache-tradeitems',
      stats: 'lscache-tradestats',
      static: 'lscache-tradedata',
      filters: 'lscache-tradefilters',
    },
    page: { sig: 'ptm-lscache-sig', uiExtra: 'ptm-ui-extra' },
  },
  poe2: {
    id: 'poe2',
    label: 'PoE2',
    store: {
      translation: 'translation2',
      statMap: 'statMap2',
      statIdMap: 'statIdMap2',
      itemMap: 'itemMap2',
      uniqueMap: 'uniqueMap2',
      uiExtra: 'uiExtra2',
      updated: 'updated2',
      buildStatus: 'buildStatus2',
      lscacheError: 'lscacheError2',
      modNames: 'modNames2',
      passiveMap: 'passiveMap2',
    },
    lscache: {
      items: 'lscache-trade2items',
      stats: 'lscache-trade2stats',
      static: 'lscache-trade2data',
      filters: 'lscache-trade2filters',
    },
    page: { sig: 'ptm-lscache-sig2', uiExtra: 'ptm-ui-extra2' },
  },
};

// 判定依據:PoE2 新官網(pathofexile2.com,2026-12)整個網域都是 PoE2,路徑是 `/trade/…`;
// 舊網域看 pathname,`/trade2` 必須先判,否則 `/trade` 的前綴會先命中。
const ON_POE2_SITE = /(^|\.)pathofexile2\.com$/.test(location.hostname);
function pmzGameOf(pathname) {
  if (ON_POE2_SITE) return 'poe2';
  const p = String(pathname ?? '');
  return /^\/trade2(\/|$)/.test(p) || /^\/trade\/[^/]+\/poe2(\/|$)/.test(p) ? 'poe2' : 'poe1';
}

const PMZ_GAME = PMZ_TABLE[pmzGameOf(location.pathname)];
const PMZ_TAG = PMZ_GAME.label;
// 交給 document_end 的 results.js / sidebar.js 用(那個時點跨檔 globalThis 是可靠的,
// 壞掉的只有 document_start 那一刻)。它們仍各自有備援,不會因為這裡沒設就整支死掉。
globalThis.PMZ_GAME = PMZ_GAME;
// 站別:國際服 `pathofexile.com` / 台服 `pathofexile.tw`。台服頁面本身就是中文,
// 不載任何詞綴資料、不碰官網快取、不送建置(見 main() 開頭)。
// ⚠ 其他 content script 各自有同一條判定當備援(results.js / sidebar.js …)。
const PMZ_SITE = /(^|\.)pathofexile\.tw$/.test(location.hostname) ? 'tw' : 'intl';
globalThis.PMZ_SITE = PMZ_SITE;
// 官方語言頁(2026-12-22):舊網域是子網域(jp.pathofexile.com),PoE2 新官網是路徑(pathofexile2.com/jp/trade)。
// 文字由官網自己提供,擴充一個字都不翻,只給書籤、歷史與下拉模糊搜尋。空字串 = 英文主站 / 台服。
// ⚠ 同一條規則另有三份:bookmarks-model.js 的 langOf、page/stat-search.js、page/trade-data.js(MAIN world 讀不到這裡)。
const PMZ_LANG_SUB = /^(br|ru|th|de|fr|es|jp)\.pathofexile\.com$/.exec(location.hostname)?.[1] ?? '';
const PMZ_LANG_PATH = ON_POE2_SITE ? /^\/(?!en\/|en$)([a-z]{2})(?:\/|$)/.exec(location.pathname)?.[1] ?? '' : '';
globalThis.PMZ_LOCALE = PMZ_LANG_SUB || PMZ_LANG_PATH;

const LSCACHE_KEYS = PMZ_GAME.lscache;
const LOCAL_UPDATED = 'ptm-local-updated'; // 舊版鍵,只保留清除用
// lscache 覆寫的內容簽章。只比 updated 時間戳不夠:使用者在 popup 切換設定時
// updated 不變,lscache 就不會重寫,造成「已寫入的資料」與「現行設定」不同步。
// 簽章納入擴充 id,順便讓完整版與純翻譯版並存時不互相搶鍵。
const LSCACHE_SIG = PMZ_GAME.page.sig;
const UI_MODE_KEY = 'ptm-ui-mode'; // 語系是全域設定,兩款共用
const UI_EXTRA_KEY = PMZ_GAME.page.uiExtra;
// 舊版留下、現在沒有任何程式碼會讀寫的頁面鍵,開頁時順手清掉。
// ⚠ 不是潔癖:localStorage 是 **per-origin 5 MB**,而本站光是 lscache 就吃掉
//   4.4 MB(2026-08-30 在使用者機器上實測 4.96 MB / 5 MB,寫 100 KB 就
//   QuotaExceededError)。每一個孤兒鍵都在跟官網搶那最後幾十 KB。
//   `ptm-stat-groups` / `ptm-grouping-ready`:0.3.x「同類詞綴合併選單」的殘留。
//   `ptm2-ui-extra`:更早版本的 uiExtra 命名(現行是 `ptm-ui-extra` / `ptm-ui-extra2`)。
const LEGACY_PAGE_KEYS = ['ptm-stat-groups', 'ptm-grouping-ready', 'ptm2-ui-extra'];
// 翻譯快照逾時門檻:開交易頁時資料舊於此即觸發背景重建(本頁先用現有資料,
// 下次重新整理生效)。賽季開版官方 items 會加新物品,舊快照會讓新物品從官網
// 下拉消失(連英文都搜不到)。
// ⚠ 這是**唯一**的更新觸發點(2026-09-08 起沒有每日 alarm):攔截 fetch 餵給官網的
//   是我們的快照,快照新不新全靠這裡。改門檻前先想清楚。
const STALE_MS = 6 * 60 * 60 * 1000;
// 「這款遊戲的交易站被實際開過」一天最多記一次,避免每次開頁都動 storage。
const SEEN_REFRESH_MS = 24 * 60 * 60 * 1000;

// 「現在沒在看的那一款」的 lscache 鍵。localStorage 是 **per-origin 5 MB**,
// 擴充的 unlimitedStorage 權限管不到頁面自己的 localStorage —— 而 PoE1 + PoE2
// 兩份中文化快取加起來就 4.4 MB。空間不夠時先清掉沒在用的那一款讓路:
// 下次開那一款時 main() 會重寫(見下面 lscacheDataPresent);空間只夠放一款的使用者,
// 每次換款都要多搬一次 translation、重寫好幾 MB —— 這是已知代價。
// ⚠ 2026-12-12 實測兩款合計 5,241,878 字元、上限 5,242,880:**兩款都玩的人每次換款都會清到**。
//   以前換過去的那一頁會因為重寫晚於官網的 fetch 而整批英文;現在 page/trade-data.js 會等這裡
//   的 tellPage() 才回答官網,清掉只剩「多搬一次資料」的代價,不再影響翻譯。
// ⚠ 那一款的簽章鍵刻意不在這裡清:開那一款時 main() 會發現「簽章相符但資料鍵全無」而自動重寫,
//   連已經孤立的舊狀態也一併補好;只清簽章救不了既有的孤立狀態。
const OTHER_LSCACHE_KEYS = Object.values(
  PMZ_TABLE[PMZ_GAME.id === 'poe1' ? 'poe2' : 'poe1'].lscache
);

let freedOtherGame = false;
function freeOtherGameCache() {
  if (freedOtherGame) return false;
  freedOtherGame = true;
  for (const key of OTHER_LSCACHE_KEYS) {
    localStorage.removeItem(key);
    localStorage.removeItem(`${key}-cacheexpiration`);
  }
  console.warn('[PTM] localStorage 空間不足,已清除另一款遊戲的官網快取讓路(下次開那一款會自動重抓)');
  return true;
}

// 寫一筆頁面鍵。配額爆掉時清掉另一款的官網快取再試一次。回傳是否成功。
//
// ⚠⚠ **這一層 try 不是防禦性程式碼,是必需品。** `localStorage.setItem` 在配額
//   用盡時會拋,而 main() 是一條直線 —— 任何一次裸寫拋出來,整支 bootstrap 就
//   中止在那裡:後面的 lscache 覆寫不會做,連「空間不足」的診斷都不會留下,
//   使用者只看得到「下拉還是英文」。2026-08-30 的離線驗證 E 段抓到的就是這個:
//   當時 `ptm-ui-mode` 那一行是裸寫的,使用者的 localStorage 已經 4.96/5 MB。
//   → **頁面鍵一律走這支,不要直接呼叫 localStorage.setItem。**
function setPageItem(key, value) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (err) {
      // 配額以外的錯誤(或讓路過後仍失敗)沒有第二條路,直接放棄這一筆
      if (err?.name !== 'QuotaExceededError' || !freeOtherGameCache()) {
        console.warn('[PTM] 頁面鍵寫入失敗:', key, err);
        return false;
      }
    }
  }
  return false;
}

// 寫一筆 lscache。回傳是否成功。
function setLscacheItem(key, payload) {
  if (!setPageItem(key, payload)) return false;
  // 官網自己的過期戳記:留著它官網會判定快取過期、自己重抓一份蓋掉我們的
  localStorage.removeItem(`${key}-cacheexpiration`);
  return true;
}

// 粗估目前用量(UTF-16,兩 bytes 一字元)。只在失敗路徑呼叫 —— 它會把整個
// localStorage 讀過一遍,不是可以順手做的事。
function usedLocalStorageKB() {
  try {
    let chars = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      chars += (k?.length ?? 0) + (localStorage.getItem(k)?.length ?? 0);
    }
    return Math.round((chars * 2) / 1024);
  } catch (_) {
    return null;
  }
}

// 第一次開某一款時最多等背景建置這麼久(建置要抓兩服各四個端點);超過就先放行英文。
// 要比 page/trade-data.js 的 BUILD_WAIT_MS 短,否則那邊先逾時,這裡送什麼都沒人收。
const FIRST_BUILD_WAIT_MS = 8000;

// 告訴 MAIN world 的 page/trade-data.js 與 page/ui-strings.js 這一頁用什麼資料(狀態說明見 trade-data.js)。
// ⚠ main() 的每一條出口都要送一次,漏掉的那條會讓官網多等到逾時(國際服;台服沒掛那兩支,不必送)。
function tellPage(state, data) {
  try {
    const base = PMZ_GAME.id === 'poe2' ? 'trade2' : 'trade';
    window.postMessage({ __pmz: 'tradeData', state, base, data }, location.origin);
  } catch (err) {
    console.warn('[PTM] 通知頁面失敗:', err);
  }
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((r) => { timer = setTimeout(r, ms); }),
  ]).finally(() => clearTimeout(timer));
}

// 回傳寫不進去的那幾份 { 種類: JSON 字串 }(空物件 = 全部成功);呼叫端把它直接送給頁面用
function writeLscache(translation) {
  const failed = {};
  for (const [kind, key] of Object.entries(LSCACHE_KEYS)) {
    const data = translation?.[kind]?.result;
    if (!data) continue;
    const payload = JSON.stringify(data);
    if (!setLscacheItem(key, payload)) {
      failed[kind] = payload;
      continue;
    }
    const entries = data.reduce((n, g) => n + (g.entries?.length ?? g.filters?.length ?? 0), 0);
    dbg(`[PTM/${PMZ_TAG}] lscache 寫入 ${kind}:${data.length} 組 / ${entries} 條`);
  }
  return failed;
}

function clearLscache() {
  for (const key of Object.values(LSCACHE_KEYS)) {
    localStorage.removeItem(key);
    localStorage.removeItem(`${key}-cacheexpiration`);
  }
}

// 這一款的官網快取資料鍵還有沒有任何一把。只掃鍵名、不讀值(值動輒數 MB)。
// 簽章相符不代表資料還在:freeOtherGameCache 為了讓路會清掉另一款的資料鍵,卻不碰它的簽章;
// 之後開那一款時簽章仍然相符 → 不重寫 → page/trade-data.js 讀不到資料而放行英文,
// 要等快照逾時重建、簽章改變才恢復。資料鍵一把都不在 = 被清掉了,視同簽章不符。
// ⚠ 用「任何一把」而不是「四把都在」:某種資料本來就沒有時,「四把都在」會讓每次開頁都重寫好幾 MB。
function lscacheDataPresent() {
  const want = new Set(Object.values(LSCACHE_KEYS));
  for (let i = 0; i < localStorage.length; i++) if (want.has(localStorage.key(i))) return true;
  return false;
}

function lscacheSignature(updated, parts) {
  return [updated ?? 0, chrome.runtime.id, ...parts].join('|');
}

// background 依這份清單決定要建/重建哪幾份資料 —— 只玩一款的人不必為另一款
// 每天多抓 4 個端點、多存一份資料。
async function markGameSeen() {
  try {
    const { gamesSeen } = await chrome.storage.local.get('gamesSeen');
    const prev = gamesSeen?.[PMZ_GAME.id];
    if (prev && Date.now() - prev < SEEN_REFRESH_MS) return;
    await chrome.storage.local.set({
      gamesSeen: { ...(gamesSeen ?? {}), [PMZ_GAME.id]: Date.now() },
    });
  } catch (_) { /* 記不到不影響翻譯,下次開頁再試 */ }
}

async function main() {
  // 「content script 在交易站上跑得起來」的證據。背景那邊看不到這件事,而它是唯一能
  // 分辨兩種失敗的訊號:瀏覽器管理原則的 runtime_blocked_hosts 會連 **JavaScript
  // 注入**一起擋,那種情況下拿到再多資料也沒有地方用;若只是背景請求被擋,翻譯
  // 其實還活著。診斷訊息靠這筆分流(見 diagnoseApiFailure)。
  chrome.storage.local.set({ contentAliveAt: Date.now() }).catch(() => {});
  // 台服:頁面本身就是中文,這支腳本的工作(lscache 覆寫、UI 字典、觸發建置)一件都不做。
  // gamesSeen 也不記 —— 它決定背景要建哪幾款的**中文翻譯資料**,台服用不到。
  // 官方語言子網域同理。新官網的語言頁不在這裡擋:它和英文頁同一個網域、切語言不重新載入,資料要先備好。
  if (PMZ_SITE === 'tw' || PMZ_LANG_SUB) return;
  markGameSeen();

  const K = PMZ_GAME.store;
  // ⚠ **這一輪刻意不拿 K.translation。** 那是四份官方 API 的中文化結果,離線量到
  //   1.67 MB(英文快照;中文更大,頁面端的 lscache 實測 4.4 MB),而
  //   `chrome.storage.local.get` 是跨程序搬運 —— 光 structuredClone 就 11 ms,
  //   加上另一端的讀取與解析更多。這裡是 document_start,每開一個交易站分頁都在
  //   付,偏偏**簽章相符時它會被原封不動丟掉**(常態就是相符)。
  //   改成算完簽章、確定真的要寫 lscache 才去拿,見下方 needTranslation。
  const stored = await chrome.storage.local.get(['language', 'uiLang', K.updated, K.uiExtra]);
  // 只有使用者選了中文介面才翻(使用者 2026-09-21 裁定):English 不載任何中文資料;
  // 還沒選語言(全新安裝)也不翻、不觸發建置。舊使用者更新時已補成 'zh'。
  // ⚠ 沒有 uiLang 但有 language = 329.5.9 以前的舊使用者 = 中文(與 shared/i18n.js 的
  //   effectiveUiLang 同一條規則):更新後這一頁可能搶在背景補值之前載入,不能被當成沒選語言。
  const ui = /^(zh|en|pt|ru|th|de|fr|es|ja)$/.test(stored.uiLang)
    ? stored.uiLang
    : stored.language !== undefined ? 'zh' : undefined;
  const language = ui === 'zh' ? stored.language : 'us';
  let updated = stored[K.updated];
  const syncUiExtra = (v) => { if (v) setPageItem(UI_EXTRA_KEY, JSON.stringify(v)); };

  // 清掉舊版遺留的孤兒鍵(見 LEGACY_PAGE_KEYS 的說明:是在搶 5 MB 額度)
  for (const k of LEGACY_PAGE_KEYS) localStorage.removeItem(k);

  // 同步 UI 模式與遞補字典給 MAIN world(ui-strings.js 讀 localStorage,重新整理生效)
  // UI 字串直接替換為純中文,無雙語模式
  const mode = language === 'zh_tw' ? 'zh' : 'en';
  if (localStorage.getItem(UI_MODE_KEY) !== mode) setPageItem(UI_MODE_KEY, mode);
  if (mode === 'en') localStorage.removeItem(UI_EXTRA_KEY);
  else syncUiExtra(stored[K.uiExtra]);

  if (language !== 'zh_tw') {
    // 切回英文:清掉覆寫,讓官網重抓原文資料
    if (localStorage.getItem(LSCACHE_SIG) || localStorage.getItem(LOCAL_UPDATED)) {
      clearLscache();
      localStorage.removeItem(LSCACHE_SIG);
      localStorage.removeItem(LOCAL_UPDATED);
    }
    tellPage('en');
    return;
  }

  let sig = lscacheSignature(updated, []);
  const localSig = localStorage.getItem(LSCACHE_SIG);
  // 簽章相符且資料鍵還在,才算本頁的 lscache 是最新的(見 lscacheDataPresent)
  const upToDate = sig === localSig && lscacheDataPresent();
  dbg(
    `[PTM/${PMZ_TAG}] 翻譯快照:建置於 ${updated ? new Date(updated).toLocaleString() : '無'}、` +
      `本頁簽章 ${localSig ?? '無'}`
  );

  // 真的要寫 lscache(或還沒建置過)才把那幾 MB 搬過來。
  // 拿 updated 當「這一款建置過沒有」的輕量代理:第二階段是把 translation 與
  // updated **同一次 set** 寫進去的,`translation:clear` 也是整組一起 remove。
  // ⚠ 唯一的例外是**首次安裝、第一階段與第二階段之間**:那時
  //   `if (!existing[K.updated]) stageOne[K.updated] = Date.now()` 會先寫 updated,
  //   translation 還不存在。那個窗口裡本頁一定還沒寫過 lscache(localSig 是 null)
  //   → sig 必不相符 → 照樣會去拿 translation,拿到 undefined 就走下面的建置分支,
  //   與改動前完全一樣。不要把這裡改成「有 updated 就跳過」。
  const needTranslation = !updated || !upToDate;
  let translation = needTranslation
    ? (await chrome.storage.local.get(K.translation))[K.translation]
    : null;

  if (!translation && needTranslation) {
    // 這一款尚未建置(全新安裝,或第一次開這款的交易站):觸發背景建置,並讓官網等它一下。
    // 等得到 → 這一頁就是中文;逾時 → 先放行英文,建好後自動重載(見下)。
    tellPage('building');
    const build = chrome.runtime.sendMessage({ t: 'translation:build', game: PMZ_GAME.id }).catch(() => {});
    await withTimeout(build, FIRST_BUILD_WAIT_MS);
    const built = await chrome.storage.local.get([K.translation, K.updated, K.uiExtra]);
    translation = built[K.translation];
    if (!translation) {
      tellPage('none');
      dbg(`[PTM/${PMZ_TAG}] 翻譯資料建置中,完成後自動重新載入`);
      // 這一頁的下拉已經是英文。建好後使用者還沒碰過頁面就替他重載一次;碰過就不動(會丟掉他正在填的條件)。
      // 重載後資料已在,不會再走到這裡,所以不會連續重載。
      await build;
      const late = (await chrome.storage.local.get(K.translation))[K.translation];
      // (新官網的首頁等非交易頁沒有下拉,不必重載)
      const onTrade = !ON_POE2_SITE || /^\/trade(\/|$)/.test(location.pathname);
      if (late && onTrade && !navigator.userActivation?.hasBeenActive) location.reload();
      return;
    }
    updated = built[K.updated];
    sig = lscacheSignature(updated, []);
    syncUiExtra(built[K.uiExtra]);
  }

  if (!upToDate) {
    const pending = writeLscache(translation);
    tellPage('ready', pending);
    const failed = Object.keys(pending);
    if (failed.length) {
      // 寫不進去的那幾份已經直接送給頁面,這一頁照樣是中文。簽章刻意不寫,下次開頁再試一次;
      // 狀態仍送進 storage 供 popup 診斷(其他擴充把空間塞滿,每次開頁都要多搬一次資料)。
      localStorage.removeItem(LSCACHE_SIG);
      const usedKB = usedLocalStorageKB();
      console.warn(
        `[PTM] localStorage 空間不足,${failed.join('、')} 未能寫入` +
          `${usedKB ? `(目前用量約 ${usedKB} KB,上限約 5120 KB)` : ''}`
      );
      chrome.storage.local.set({ [K.lscacheError]: { at: Date.now(), failed, usedKB } }).catch(() => {});
    } else {
      setPageItem(LSCACHE_SIG, sig);
      localStorage.removeItem(LOCAL_UPDATED); // 舊版鍵不再使用
      chrome.storage.local.remove(K.lscacheError).catch(() => {});
      dbg(`[PTM/${PMZ_TAG}] 已更新中文化資料`);
    }
  } else tellPage('ready');

  // 快照逾時 → 觸發背景重建(SW 端有防抖,多分頁同開不會重複抓)
  if (updated && Date.now() - updated > STALE_MS) {
    chrome.runtime.sendMessage({ t: 'translation:build', game: PMZ_GAME.id }).catch(() => {});
    dbg(`[PTM/${PMZ_TAG}] 翻譯資料已逾時,背景更新中,完成後重新整理生效`);
  }
}

main().catch((err) => {
  console.warn('[PTM] bootstrap 失敗:', err);
  tellPage('none');
});
