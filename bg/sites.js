// pobb.in 中文化 / poe.ninja 雙語的背景端:依開關與授權註冊 content/site-zh.js,並在需要時抓名稱表。
//
// ⚠ 兩站都走 optional_host_permissions + 動態註冊,**不寫進 manifest 的 content_scripts**:
//   manifest 裡的 matches 等同新增 host 權限,Chrome 會在擴充更新後把整個擴充停用等使用者重新授權
//   (同 poe.ninja 物價、dict 分支那兩次的理由)。
// ⚠ poe.ninja 已有內建繁中,擴充不再翻譯它的頁面(2026-11-01),只做雙語對照(2026-11-04):
//   開關共用交易站的「詞綴雙語顯示」(bilingualMods),權限與物價查詢共用同一條 origin。
//   兩站的開關各自獨立:pobb.in 看 siteZh、poe.ninja 看 bilingualMods。
//
// storage:
//   siteZh         bool   pobb.in 中文化開關(預設關)
//   bilingualMods  bool   詞綴雙語顯示(交易站結果列 + pobb.in + poe.ninja 共用)
//   dict:sitenames1.json / dict:sitenames2.json   名稱表(遠端字典快取,bg/dict-source.js 管)
//   siteNamesChecked { poe1, poe2 }   上次向遠端確認名稱表的時間

import { chineseDataAllowed } from './translation.js';
import { loadDict } from './dict-source.js';

export const SITES = {
  pobbin: { id: 'pmz-site-pobbin', origins: ['https://pobb.in/*'], flag: 'siteZh' },
  ninja: { id: 'pmz-site-ninja', origins: ['https://poe.ninja/*'], flag: 'bilingualMods' },
};
export const SITE_ORIGINS = Object.values(SITES).flatMap((s) => s.origins);
// 共用檔在前:site-zh.js 讀 globalThis.PMZ_BISTYLE(雙語小字的顏色 / 字級設定)
const SCRIPT_FILES = ['shared/bi-style.js', 'content/site-zh.js'];

async function granted(site) {
  try {
    return await chrome.permissions.contains({ origins: SITES[site].origins });
  } catch (_) {
    return false;
  }
}

// 把「應該註冊的」與「已經註冊的」對齊。任何時候呼叫都安全(冪等)。
// ⚠ 權限、開關、介面語言可能同時變(切 English 時語言與清資料一起來),兩次對齊並行跑會互相蓋掉
//   (實測:一次讀到「還是中文」、晚一步才註冊,結果 English 下仍掛著腳本)。一律串行,每次都讀最新狀態。
let syncChain = Promise.resolve();
export function syncSiteScripts() {
  const run = syncChain.then(syncOnce, syncOnce);
  syncChain = run.catch(() => {});
  return run;
}

// ── PoE2 新官網 https://pathofexile2.com(2026-12 起 PoE2 市集搬到這裡)──
// 放進 host_permissions / manifest 的 matches 會讓 Chrome 在更新後停用**所有人**的擴充(只玩 PoE1 的也一樣),
// 所以走選用權限 + 動態註冊。腳本清單直接取自 manifest 國際服那幾組,不另寫一份。
// ⚠ 掛整個網域而不是 /trade/*:新官網是單頁應用,從首頁點進 Trade 不會重新載入頁面,只掛 /trade/* 就不會啟動。
//   不在交易頁時各腳本自己不動作(sidebar.js onTradePage、ui-strings.js onTradePage)。
// ⚠ 同一個 world + 時機合成一組:各組之間的先後順序沒有保證,合在一起才能維持 manifest 的載入順序。
export const POE2_SITE = { origins: ['https://pathofexile2.com/*'], prefix: 'pmz-poe2site-' };
export function poe2SiteScripts(manifest) {
  const groups = new Map();
  for (const e of manifest.content_scripts ?? []) {
    if (!(e.matches ?? []).some((m) => m.startsWith('https://www.pathofexile.com/trade2/'))) continue;
    const world = e.world ?? 'ISOLATED';
    const runAt = e.run_at ?? 'document_idle';
    const id = `${POE2_SITE.prefix}${world}-${runAt}`.toLowerCase();
    const g = groups.get(id) ?? { id, matches: POE2_SITE.origins, js: [], css: [], world, runAt, persistAcrossSessions: true };
    for (const f of e.js ?? []) if (!g.js.includes(f)) g.js.push(f);
    for (const f of e.css ?? []) if (!g.css.includes(f)) g.css.push(f);
    groups.set(id, g);
  }
  return [...groups.values()].map((g) => (g.css.length ? g : (({ css, ...rest }) => rest)(g)));
}

async function syncPoe2Site() {
  const want = (await chrome.permissions.contains({ origins: POE2_SITE.origins }).catch(() => false))
    ? poe2SiteScripts(chrome.runtime.getManifest()) : [];
  const have = (await chrome.scripting.getRegisteredContentScripts()).filter((s) => s.id.startsWith(POE2_SITE.prefix));
  const same = (a) => want.some((b) => a.id === b.id && JSON.stringify([a.js ?? [], a.css ?? []]) === JSON.stringify([b.js ?? [], b.css ?? []]));
  // 擴充更新後清單可能變了:不一樣的整組拿掉重掛
  const drop = have.filter((s) => !same(s)).map((s) => s.id);
  if (drop.length) await chrome.scripting.unregisterContentScripts({ ids: drop });
  const kept = new Set(have.map((s) => s.id).filter((id) => !drop.includes(id)));
  const add = want.filter((s) => !kept.has(s.id));
  if (add.length) await chrome.scripting.registerContentScripts(add);
}

// 剛允許:已經開著的新市集分頁要重新整理才掛得上腳本,替使用者做
export async function reloadPoe2Tabs() {
  const tabs = await chrome.tabs.query({ url: 'https://pathofexile2.com/trade*' }).catch(() => []);
  for (const t of tabs) chrome.tabs.reload(t.id).catch(() => {});
}

async function syncOnce() {
  if (!chrome.scripting?.registerContentScripts) return { ok: false, error: 'scripting API 不可用' };
  // 不看介面語言:English 也要有書籤、側邊欄。失敗不能拖垮下面兩站
  await syncPoe2Site().catch((err) => console.warn('[PTM] PoE2 新官網註冊失敗:', err));
  const flags = await chrome.storage.local.get(Object.values(SITES).map((s) => s.flag));
  const want = [];
  // English 介面 / 還原英文:與交易站同一道守門,一個中文字都不換(中文資料也已被清掉)
  const allowed = await chineseDataAllowed();
  for (const site of allowed ? Object.keys(SITES) : []) {
    // 各站看自己的開關;使用者可以在擴充管理頁只收回其中一站的權限 → 權限也各自看
    if (flags[SITES[site].flag] === true && (await granted(site))) want.push(site);
  }
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: Object.values(SITES).map((s) => s.id) });
  const have = new Set(existing.map((s) => s.id));
  const drop = Object.keys(SITES).filter((s) => have.has(SITES[s].id) && !want.includes(s)).map((s) => SITES[s].id);
  const add = want.filter((s) => !have.has(SITES[s].id));
  if (drop.length) await chrome.scripting.unregisterContentScripts({ ids: drop });
  // persistAcrossSessions 的註冊會一直沿用當初的 js 清單:擴充更新後清單變了要改掉,否則舊使用者少載新檔
  const stale = existing.filter((s) => !drop.includes(s.id) && JSON.stringify(s.js ?? []) !== JSON.stringify(SCRIPT_FILES));
  if (stale.length) await chrome.scripting.updateContentScripts(stale.map((s) => ({ id: s.id, js: SCRIPT_FILES })));
  if (add.length) {
    await chrome.scripting.registerContentScripts(add.map((s) => ({
      id: SITES[s].id,
      matches: SITES[s].origins,
      js: SCRIPT_FILES,
      runAt: 'document_idle',
      persistAcrossSessions: true,
    })));
  }
  return { ok: true, active: want };
}

// ── 名稱表:只有遠端(dict 分支),而且只抓網頁當下那一款 ──
// 沒開網站中文化的人一個位元組都不下載;只逛 PoE1 的人不會下載 PoE2 那份(使用者 2026-09-26 要求)。
// 走 bg/dict-source.js 的 loadDict:遠端索引比雜湊,沒變就用快取(dict:<檔名>),網頁端直接讀那份快取。
export const SITE_NAMES_FILES = { poe1: 'sitenames1.json', poe2: 'sitenames2.json' };
const CHECK_MS = 6 * 60 * 60 * 1000; // 與交易站資料同一個新鮮度門檻(content/bootstrap.js STALE_MS)

export async function ensureSiteNames(game) {
  const file = SITE_NAMES_FILES[game];
  if (!file) return { ok: false, error: `unknown game: ${game}` };
  if (!(await chineseDataAllowed())) return { ok: false, error: 'translation disabled' };
  const cacheKey = `dict:${file}`;
  const got = await chrome.storage.local.get([cacheKey, 'siteNamesChecked']);
  const checked = got.siteNamesChecked ?? {};
  if (got[cacheKey] && Date.now() - (checked[game] ?? 0) < CHECK_MS) return { ok: true, cached: true };
  try {
    // 遠端 → 快取;兩層都沒有會 throw(沒有內建版本)。
    // freshIndex:不沿用交易站建置時抓的索引(可能是舊的、還沒有名稱表),見 loadDict 的說明
    await loadDict(file, { freshIndex: true });
  } catch (err) {
    if (!(await loadLocalDevNames(file, cacheKey))) throw err;
  }
  await chrome.storage.local.set({ siteNamesChecked: { ...checked, [game]: Date.now() } });
  return { ok: true, cached: false };
}

// ── 本機開發備援(只給「載入未封裝項目」的開發版)──
// 名稱表推上 dict 分支之前,開發版也要能手動測完整效果:遠端與快取都拿不到時,改讀擴充資料夾裡
// tools/gen-site-names.mjs 產生的 store/dict/<檔名>(gitignored)。
// ⚠ 發布包(tools/pack.mjs 的 INCLUDE)沒有 store/,這條在正式版一定 404 → 照原本丟出錯誤,行為不變。
//   商店安裝的 Chrome 版 manifest 帶 update_url,連試都不試。
const isUnpacked = () => !('update_url' in chrome.runtime.getManifest());
async function loadLocalDevNames(file, cacheKey) {
  if (!isUnpacked()) return false;
  try {
    const res = await fetch(chrome.runtime.getURL(`store/dict/${file}`));
    if (!res.ok) return false;
    const text = await res.text();
    JSON.parse(text); // 形狀不對就當沒有
    await chrome.storage.local.set({ [cacheKey]: { text, size: text.length, storedAt: Date.now(), devLocal: true } });
    console.warn(`[PTM] 名稱表 ${file}:遠端拿不到,開發版改用本機 store/dict/(正式版不會走這條)`);
    return true;
  } catch (_) {
    return false;
  }
}

export async function handleSitesMessage(msg) {
  switch (msg.t) {
    case 'sites:sync':
      return syncSiteScripts();
    case 'sites:names':
      return ensureSiteNames(msg.game);
    default:
      return null;
  }
}
