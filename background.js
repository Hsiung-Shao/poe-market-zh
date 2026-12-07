// Service Worker 入口:只做訊息路由,狀態一律放 chrome.storage,
// SW 隨時休眠不影響功能。

import { buildTranslation, chineseDataAllowed, handleTranslationMessage, purgeChineseData } from './bg/translation.js';
import { handleNinjaMessage } from './bg/ninja.js';
import { handleSitesMessage, syncSiteScripts } from './bg/sites.js';
import { handleTiersMessage } from './bg/tiers.js';
import { handlePermissionMessage } from './bg/perms.js';
import { openTradeSettings } from './bg/open-settings.js';

// 要建哪幾款遊戲的資料:**依使用者實際開過的交易站決定**(使用者 2026-08-26 裁定)。
// content/bootstrap.js 每次在 /trade/ 或 /trade2/ 上跑起來就記一筆 gamesSeen[game]。
// 兩款全建會讓每次重建從 8 個端點變 16 個、chrome.storage 用量約翻倍,
// 而多數人只玩其中一款。
// ⚠ 全新安裝時 gamesSeen 是空的 —— 這時只建 PoE1,維持「裝完打開交易站就有中文」
//   的既有行為;PoE2 在第一次開 /trade2/ 時觸發建置,重新整理後生效
//   (與首次安裝完全相同的體驗,不是回歸)。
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
});

// ── pobb.in 中文化 / poe.ninja 雙語(bg/sites.js)──
// 動態註冊的 content script 會跨工作階段保留,但開關、權限、介面語言任一變動都要重新對齊;
// 啟動時也對一次(使用者可能在擴充管理頁收回了網站權限)。
function syncSites() {
  syncSiteScripts().catch((err) => console.warn('[PTM] 網站中文化註冊失敗:', err));
}
chrome.runtime.onStartup?.addListener(syncSites);
chrome.permissions.onAdded?.addListener(syncSites);
chrome.permissions.onRemoved?.addListener(syncSites);

// 切到 English:把已經下載的中文資料清掉(使用者 2026-09-21 要求)。
// 掛在 storage 變更上而不是各個按鈕裡 —— popup 與側邊欄都能切,這裡一處保證都會清。
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.siteZh || changes.uiLang || changes.language || changes.bilingualMods) syncSites();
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
chrome.action?.onClicked?.addListener(() => {
  openTradeSettings().catch((err) => console.warn('[PTM] 開啟交易站設定失敗:', err));
});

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
          : msg.t.startsWith('ui:shortcut-')
            ? handleShortcutMessage(msg)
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

// 快捷鍵(manifest commands,預設 Alt+Shift+M;使用者可在 chrome://extensions/shortcuts 改)。
// 選 Alt+Shift+字母是避開網頁與瀏覽器的基本操作(使用者 2026-12-08):Ctrl+字母多半是瀏覽器 / 網頁的,
// Alt+字母在 Firefox 是選單(Alt+B = 書籤選單),Chrome 的 Alt+Shift 只用了 B(書籤列)、T(工具列)、A、I。
// M = Market。
// 開關目前分頁的交易站側邊欄。不是交易站分頁就沒有人接,訊息送失敗直接忽略。
chrome.commands?.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle-sidebar') return;
  try {
    let id = tab?.id;
    if (id == null) [{ id } = {}] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (id != null) await chrome.tabs.sendMessage(id, { t: 'ui:toggle-sidebar' });
  } catch (_) { /* 不是交易站分頁 */ }
});

// 設定 → 快捷鍵:目前實際的按鍵(使用者可能改過,也可能因衝突沒被指派 = 空字串)、打開更改頁
async function handleShortcutMessage(msg) {
  if (msg.t === 'ui:shortcut-get') {
    const all = (await chrome.commands?.getAll?.().catch(() => [])) ?? [];
    return { ok: true, shortcut: all.find((c) => c.name === 'toggle-sidebar')?.shortcut ?? '' };
  }
  if (msg.t === 'ui:shortcut-edit') {
    // Firefox 不讓擴充開 about:addons,只能請使用者自己去(設定頁寫了路徑)
    if (chrome.runtime.getURL('').startsWith('moz-extension:')) return { ok: false };
    await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
    return { ok: true };
  }
  return null;
}
