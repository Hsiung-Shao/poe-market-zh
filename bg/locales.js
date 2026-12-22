// 官方語言子網域(jp.pathofexile.com 等)的背景端:授權之後才動態註冊書籤側邊欄與下拉模糊搜尋。
//
// ⚠ 一律選用權限(使用者 2026-12-22 裁定「不要影響到現有用戶」):寫進 host_permissions 或 manifest 的
//   content_scripts,Chrome 會在更新後停用擴充、等每個現有使用者重新確認。
// PoE2 新官網的語言頁(pathofexile2.com/jp/trade)在既有網域內,走 manifest,不經過這裡。
// 文字由官網自己提供:翻譯、結果列、階級那些腳本一支都不掛。

export const LOCALE_ORIGINS = ['br', 'ru', 'th', 'de', 'fr', 'es', 'jp'].map((l) => `https://${l}.pathofexile.com/*`);
const pathsOf = (origin) => ['trade', 'trade2'].map((p) => origin.replace(/\*$/, `${p}/*`));

const SCRIPTS = [
  { id: 'pmz-lang-page', js: ['page/vue-tree.js', 'page/stat-search.js'], world: 'MAIN', runAt: 'document_start' },
  { id: 'pmz-lang-boot', js: ['content/bootstrap.js'], runAt: 'document_start' },
  {
    id: 'pmz-lang-sidebar',
    js: ['shared/i18n.js', 'shared/i18n-sidebar.js', 'shared/i18n-locales.js', 'shared/bi-style.js', 'content/bookmarks-model.js',
      'content/bulk-model.js', 'content/pob-import.js', 'content/sidebar.js'],
    css: ['content/sidebar.css'],
    runAt: 'document_end',
  },
];
const IDS = SCRIPTS.map((s) => s.id);

// 權限、更新、啟動都會呼叫,一律串行
let chain = Promise.resolve();
export function syncLocaleScripts() {
  const run = chain.then(syncOnce, syncOnce);
  chain = run.catch(() => {});
  return run;
}

async function syncOnce() {
  if (!chrome.scripting?.registerContentScripts) return { ok: false };
  const granted = [];
  for (const o of LOCALE_ORIGINS) {
    if (await chrome.permissions.contains({ origins: [o] }).catch(() => false)) granted.push(o);
  }
  const old = await chrome.scripting.getRegisteredContentScripts({ ids: IDS });
  const matches = granted.flatMap(pathsOf);
  // 已經一致就不動:瀏覽器啟動時還原的分頁正在載入,先拆再註冊的空檔會讓那一頁沒有側邊欄
  const key = (s) => JSON.stringify([[...(s.js ?? [])], [...(s.css ?? [])], [...(s.matches ?? [])].sort()]);
  const want = granted.length ? SCRIPTS.map((s) => ({ ...s, matches })) : [];
  if (old.length === want.length && want.every((w) => old.some((o) => o.id === w.id && key(o) === key(w)))) {
    return { ok: true, active: granted };
  }
  if (old.length) await chrome.scripting.unregisterContentScripts({ ids: old.map((s) => s.id) });
  if (granted.length) {
    await chrome.scripting.registerContentScripts(SCRIPTS.map((s) => ({ ...s, matches, persistAcrossSessions: true })));
  }
  return { ok: true, active: granted };
}

// 剛允許:把開著的語言站重新整理,不必玩家自己按
export async function reloadLocaleTabs(origins) {
  const url = LOCALE_ORIGINS.filter((o) => origins.includes(o)).flatMap(pathsOf);
  if (!url.length) return;
  for (const t of await chrome.tabs.query({ url }).catch(() => [])) chrome.tabs.reload(t.id).catch(() => {});
}
