// Service Worker 入口:只做訊息路由,狀態一律放 chrome.storage,
// SW 隨時休眠不影響功能。

import { buildTranslation, chineseDataAllowed, handleTranslationMessage, purgeChineseData } from './bg/translation.js';
import { handleNinjaMessage } from './bg/ninja.js';
import { handleSitesMessage, syncSiteScripts, reloadPoe2Tabs, POE2_SITE } from './bg/sites.js';
import { handleTiersMessage } from './bg/tiers.js';
import { handlePermissionMessage } from './bg/perms.js';
import { openTradeSettings } from './bg/open-settings.js';
import { GAMES } from './shared/games.js';

// 要建哪幾款遊戲的資料:**依使用者實際開過的交易站決定**(使用者 2026-08-26 裁定)。
// content/bootstrap.js 每次在 /trade/ 或 /trade2/ 上跑起來就記一筆 gamesSeen[game]。
// ⚠ 這是「定期更新」的清單。從沒建過的那款由 bg/translation.js 的 prebuildOthers 補建一次
//   (2026-12-12 起),所以第一次換過去也是中文。
async function gamesToBuild() {
  const { gamesSeen } = await chrome.storage.local.get('gamesSeen');
  const seen = Object.keys(gamesSeen ?? {});
  return seen.length ? seen : ['poe1'];
}

chrome.runtime.onInstalled.addListener(async (details) => {
  const defaults = await chrome.storage.local.get(['language', 'uiLang']);
  // 舊版(≤ 329.5.2)的遠端字典快取鍵:translate.json 已併入 ggpk.json 的 legacyItems,
  // 這個鍵沒有任何程式會再讀,不清會永久留 400 KB 在 storage 裡
  await chrome.storage.local.remove('dict:translate.json').catch(() => {});
  // 首次安裝的功能導覽(content/tour.js):**只有全新安裝**排一次,更新一律不寫
  // (使用者 2026-10-01 裁定:既有使用者升級不自動顯示)。獨立鍵,不放 settings ——
  // settings 會進備份檔、DEFAULT_SETTINGS 的鍵受升級回歸鎖約束。
  // ⚠ 必須寫在下面「全新安裝開交易站就提早 return」之前,否則全新安裝永遠寫不到。
  if (details?.reason === 'install') await chrome.storage.local.set({ tourPending: true }).catch(() => {});
  // 介面語言(使用者 2026-09-21 裁定):**不自動判斷,由使用者自己選**。
  //   · 全新安裝:開交易站,由導覽第一步問語言;選好之前不建任何資料(chineseDataAllowed 要求 uiLang === 'zh')
  //   · 舊使用者更新:沒有 uiLang → 補成 'zh',行為與以前完全相同
  if (defaults.uiLang !== 'zh' && defaults.uiLang !== 'en') {
    if (details?.reason === 'install') {
      // 2026-12-06 起(使用者要求):不再開語言選擇頁,改成直接開交易站 —— 功能導覽(content/tour.js)
      // 第一步就問語言,物價權限也在導覽的「物價」那步用開關問,所以這裡記成問過、不另開授權頁。
      await chrome.storage.local.set({ ninjaAsked: true }).catch(() => {});
      chrome.tabs.create({ url: TRADE_START_URL }).catch(() => { /* 開不起來:使用者自己開交易站時導覽照樣會跑 */ });
      return;
    }
    await chrome.storage.local.set({ uiLang: 'zh', language: defaults.language ?? 'zh_tw' });
  }
  // 安裝/更新後立即建置,使用者開啟交易頁時內建字典已就緒(English / 不翻時守門會擋下)
  if (await chineseDataAllowed()) for (const g of await gamesToBuild()) buildTranslation(g);
  syncSites();
  maybeAskForNinja();
  if ((await gamesToBuild()).includes('poe2')) maybeAskForPoe2Site();
});

// ── pobb.in 中文化 / poe.ninja 雙語(bg/sites.js)──
// 動態註冊的 content script 會跨工作階段保留,但開關、權限、介面語言任一變動都要重新對齊;
// 啟動時也對一次(使用者可能在擴充管理頁收回了網站權限)。
function syncSites() {
  syncSiteScripts().catch((err) => console.warn('[PTM] 網站中文化註冊失敗:', err));
}
chrome.runtime.onStartup?.addListener(syncSites);
// 開瀏覽器時先把過期的資料更新好,當天第一次開交易站就是最新的(門檻同 content/bootstrap.js 的 STALE_MS)
chrome.runtime.onStartup?.addListener(async () => {
  for (const g of await gamesToBuild()) {
    const key = GAMES[g]?.store.updated;
    if (key && Date.now() - ((await chrome.storage.local.get(key))[key] ?? 0) > 6 * 60 * 60 * 1000) buildTranslation(g);
  }
});
chrome.permissions.onAdded?.addListener(async (added) => {
  await syncSiteScripts().catch((err) => console.warn('[PTM] 網站中文化註冊失敗:', err));
  if (added?.origins?.some((o) => POE2_SITE.origins.includes(o))) reloadPoe2Tabs();
});
chrome.permissions.onRemoved?.addListener(syncSites);

// 切到 English:把已經下載的中文資料清掉(使用者 2026-09-21 要求)。
// 掛在 storage 變更上而不是各個按鈕裡 —— popup 與側邊欄都能切,這裡一處保證都會清。
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.siteZh || changes.uiLang || changes.language || changes.bilingualMods) syncSites();
  // 第一次開舊網址的 PoE2 市集:順便問一次新官網的權限
  if (changes.gamesSeen?.newValue?.poe2) maybeAskForPoe2Site();
  if (!changes.uiLang) return;
  if (changes.uiLang.newValue === 'en' && changes.uiLang.oldValue !== 'en') {
    purgeChineseData().catch((err) => console.warn('[PTM] 清除中文資料失敗:', err));
  }
});

// 資料更新不再走每日 alarm(2026-09-08 使用者裁定,alarms 權限一併移除):
// content/bootstrap.js 開交易頁時看到快照逾 STALE_MS(6 小時)就送 translation:build,
// 沒開網站就不更新 —— 攔截 fetch 餵給官網的是我們的快照,所以新鮮度靠「開頁時檢查」維持。

// poe.ninja 是選用權限(optional_host_permissions):放進 host_permissions 會讓
// Chrome 在擴充更新後停用它、等使用者手動重新授權,不能為了一個附加功能
// 打斷所有現有使用者。content script 不能呼叫 chrome.permissions,所以由這裡代查。
const NINJA_ORIGIN = 'https://poe.ninja/*';

const NINJA_ASK_URL = 'popup/popup.html?ask=ninja';
// 全新安裝直接開的交易站搜尋頁(導覽在搜尋頁才自動開始;content/tour.js SEARCH_PAGE_RE)。
// popup.html?ask=lang 仍保留給舊路徑,但背景不再主動開它。
const TRADE_START_URL = 'https://www.pathofexile.com/trade/search';


// 權限的查詢 / 要求 / 收回在 bg/perms.js(poe.ninja 與 pobb.in 共用同一套,含 Firefox 退路)

// 點工具列的擴充圖示 = 打開交易站側邊欄的 ⚙ 設定(manifest 沒有 default_popup 才會觸發;bg/open-settings.js)
// 在還沒允許的 PoE2 新官網點圖示:直接跳 Chrome 的允許視窗(那一頁還沒有我們的側邊欄,沒有別的入口)。
// 網址靠 activeTab 拿(點圖示當下才有,不會多出權限警告);request 必須是手勢後第一個非同步動作。
// 已允許過的 request 會直接回 true、不跳視窗。剛允許的分頁由 permissions.onAdded 重新整理。
chrome.action?.onClicked?.addListener(async (tab) => {
  if (/^https:\/\/(www\.)?pathofexile2\.com\//.test(tab?.url ?? '')) {
    const granted = await chrome.permissions.request({ origins: POE2_SITE.origins }).catch(() => false);
    if (!granted) return;
  }
  openTradeSettings().catch((err) => console.warn('[PTM] 開啟交易站設定失敗:', err));
});

// PoE2 市集搬到 pathofexile2.com(2026-12),沒有授權那裡就完全沒有中文化 → 對玩 PoE2 的人主動問一次。
// 只玩 PoE1 的人不會看到;按掉之後仍可從側邊欄 設定 →「中文化與網站」允許。
async function maybeAskForPoe2Site() {
  try {
    const { poe2SiteAsked } = await chrome.storage.local.get('poe2SiteAsked');
    if (poe2SiteAsked) return;
    if (await chrome.permissions.contains({ origins: POE2_SITE.origins })) return;
    await chrome.storage.local.set({ poe2SiteAsked: true });
    await chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html?ask=poe2') });
  } catch (_) { /* 開不起來就算了,設定裡還有入口 */ }
}

// 安裝或更新後主動問一次物價權限(只問一次,問過就不再打擾)。
// 沒有 tabs 權限也不會壞:失敗就靜靜跳過,使用者仍可從 popup 自己開。
async function maybeAskForNinja() {
  try {
    const { ninjaAsked } = await chrome.storage.local.get('ninjaAsked');
    if (ninjaAsked) return;
    if (await chrome.permissions.contains({ origins: [NINJA_ORIGIN] })) return;
    await chrome.storage.local.set({ ninjaAsked: true });
    await chrome.tabs.create({ url: chrome.runtime.getURL(NINJA_ASK_URL) });
  } catch (_) { /* 開不起來就算了,不影響翻譯 */ }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.t !== 'string') return false;
  const route = msg.t.startsWith('translation:')
    ? handleTranslationMessage(msg)
    : msg.t.startsWith('ninja:')
      ? handleNinjaMessage(msg)
      : msg.t.startsWith('perm:')
        ? handlePermissionMessage(msg)
        : msg.t === 'ui:open-settings'
          ? openTradeSettings().then(() => ({ ok: true }))
          : msg.t.startsWith('sites:')
            ? handleSitesMessage(msg)
            : msg.t.startsWith('tiers:')
              ? handleTiersMessage(msg)
              : null;
  if (!route) return false;
  route
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: String(err?.message ?? err) }));
  return true; // 保持通道等待非同步回應
});
