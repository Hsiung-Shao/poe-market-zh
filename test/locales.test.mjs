// 官方語言頁(jp.pathofexile.com、pathofexile2.com/jp/trade):書籤開回原語言、下拉模糊搜尋、選用權限註冊。
// 執行:node --test test/locales.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf-8');
const manifest = JSON.parse(read('manifest.json'));

function model() {
  const box = { console, URL };
  vm.runInNewContext(read('content/bookmarks-model.js'), box);
  return box.pmzBookmarks;
}
const M = model();
const ID = 'H4sIAAAA-_x';
const WWW = 'https://www.pathofexile.com';
const NEW = 'https://pathofexile2.com';

test('語言頁的搜尋存成書籤,從任何一站都開回同一個網址', () => {
  const pages = [
    'https://jp.pathofexile.com/trade/search/Standard/' + ID,
    'https://ru.pathofexile.com/trade2/search/poe2/Standard/' + ID,
    NEW + '/de/trade/search/poe2/Standard/' + ID,
    NEW + '/tr/trade/search/poe2/Standard/' + ID,
  ];
  for (const href of pages) {
    const u = new URL(href);
    const bm = M.sanitizeBookmark(JSON.parse(JSON.stringify(M.sanitizeBookmark(M.parseSearchUrl(href)))));
    assert.equal(M.buildTradeUrl(u.origin, bm, 'Standard'), href);
  }
  const jp1 = M.sanitizeBookmark(M.parseSearchUrl(pages[0]));
  for (const from of [WWW, NEW, 'https://de.pathofexile.com']) assert.equal(M.buildTradeUrl(from, jp1, 'Standard'), pages[0]);
  // 土耳其文只有新官網有
  const tr2 = M.sanitizeBookmark(M.parseSearchUrl(pages[3]));
  assert.equal(M.buildTradeUrl(WWW, tr2, 'Standard'), pages[3]);
});

test('既有書籤(沒有語言)形狀與網址都不變;在語言頁點它會回英文主站', () => {
  const bm = M.sanitizeBookmark({ name: 'x', searchId: ID, poeVersion: 'Poe1' });
  assert.equal('lang' in bm, false);
  assert.equal('lang' in M.sanitizeHistory([{ searchId: ID }])[0], false);
  assert.equal('lang' in M.parseSearchUrl(`${WWW}/trade/search/Standard/${ID}`), false);
  for (const o of [WWW, 'https://pathofexile.com', 'https://pathofexile.tw']) {
    assert.equal(M.buildTradeUrl(o, bm, 'Standard'), `${o}/trade/search/Standard/${ID}`);
  }
  assert.equal(M.buildTradeUrl('https://jp.pathofexile.com', bm, 'Standard'), `${WWW}/trade/search/Standard/${ID}`);
});

test('用目前搜尋取代書籤時,語言跟著換', () => {
  const bm = M.sanitizeBookmark({ name: 'x', searchId: ID, lang: 'jp' });
  assert.equal(M.replaceBookmarkSearch(bm, { searchId: 'H4sIB' }).lang, undefined);
  assert.equal(M.replaceBookmarkSearch(bm, { searchId: 'H4sIB', lang: 'de' }).lang, 'de');
});

// ── 下拉模糊搜尋:對真正的 stat-search.js 掛一個最小的 Vue 3 下拉 ──
function search(href, labels, q) {
  const loc = new URL(href);
  const win = {};
  const box = { window: win, location: loc, localStorage: { getItem: () => 'zh' }, console: { info() {} }, document: { addEventListener() {} }, HTMLElement: class {} };
  vm.runInNewContext(read('page/stat-search.js'), box);
  const options = labels.map((text) => ({ text }));
  const ctx = {};
  // 官網原生過濾:連續子字串
  Object.defineProperty(ctx, 'filteredOptions', { configurable: true, enumerable: true, get: () => options.filter((o) => o.text.toLowerCase().includes(q.toLowerCase())) });
  win.__ptmSearch.patch({ $: { ctx }, options, label: 'text', search: q });
  return Array.from(ctx.filteredOptions, (o) => o.text);
}

test('各語言:不連續、重音、大小寫、假名都找得到', () => {
  const cases = [
    ['https://br.pathofexile.com/trade/search/A', '# de mana máximo', 'maximo'],
    ['https://ru.pathofexile.com/trade/search/A', '# к максимуму маны', 'маны МАКС'],
    ['https://th.pathofexile.com/trade/search/A', 'มานาสูงสุด #', 'มานา #'],
    ['https://de.pathofexile.com/trade/search/A', '# zu maximalem Mana', 'mana maximal'],
    ['https://fr.pathofexile.com/trade/search/A', '#% de Dégâts de feu', 'degats feu'],
    ['https://es.pathofexile.com/trade/search/A', '# al maná máximo', 'mana maximo'],
    ['https://jp.pathofexile.com/trade/search/A', '最大マナ #', 'まな 最大'],
    ['https://jp.pathofexile.com/trade/search/A', '火耐性 +#% (ローカル)', '火ロカ'],
    [`${NEW}/kr/trade/search/poe2/A`, '마나 최대치 #', '최대 마나'],
    [`${NEW}/tr/trade/search/poe2/A`, 'Maksimum manaya #', 'manaya maks'],
  ];
  for (const [href, label, q] of cases) assert.deepEqual(search(href, [label, 'zzz'], q), [label], `${href} ${q}`);
});

test('英文主站的比對行為不變(不去重音)', () => {
  assert.deepEqual(search(`${WWW}/trade/search/A`, ['Maelström Staff'], 'maelstrom'), []);
  assert.deepEqual(search(`${WWW}/trade/search/A`, ['增加 #% 移動速度 (#% increased Movement Speed)'], '移速').length, 1);
});

// ── 翻譯不得進到語言頁 ──
test('新官網語言頁的資料請求原封不動交給官網,英文頁照舊攔截', async () => {
  const calls = [];
  const win = { fetch: (u) => { calls.push(u); return Promise.resolve('native'); }, addEventListener() {} };
  const loc = { hostname: 'pathofexile2.com', pathname: '/jp/trade/search/poe2/A', href: `${NEW}/jp/trade` };
  vm.runInNewContext(read('page/trade-data.js'), { window: win, location: loc, URL, Response, setTimeout, clearTimeout, console: { info() {} }, localStorage: { getItem: () => null } });
  assert.equal(await win.fetch('/api/trade/data/items'), 'native');
  assert.equal(calls.length, 1);
  loc.pathname = '/trade/search/poe2/A';
  win.fetch('/api/trade/data/items');
  assert.equal(calls.length, 1); // 先等中文資料,不直接放行
});

// ── 權限 ──
test('更新不新增任何必要權限;語言子網域只在選用清單', () => {
  assert.deepEqual(manifest.host_permissions, ['https://www.pathofexile.com/*', 'https://pathofexile.com/*', 'https://pathofexile.tw/*', 'https://pathofexile2.com/*', 'https://raw.githubusercontent.com/*']);
  assert.ok(manifest.optional_host_permissions.includes('https://jp.pathofexile.com/*'));
  assert.doesNotMatch(JSON.stringify(manifest.content_scripts), /(br|ru|th|de|fr|es|jp)\.pathofexile/);
});

test('只註冊已授權的語言站,收回後全部移除;不掛翻譯腳本', async () => {
  let granted = new Set();
  let reg = [];
  const reloaded = [];
  globalThis.chrome = {
    permissions: { contains: async ({ origins }) => origins.every((o) => granted.has(o)) },
    scripting: {
      getRegisteredContentScripts: async ({ ids }) => reg.filter((s) => ids.includes(s.id)),
      unregisterContentScripts: async ({ ids }) => { reg = reg.filter((s) => !ids.includes(s.id)); },
      registerContentScripts: async (list) => {
        for (const s of list) { assert.ok(!reg.some((r) => r.id === s.id), '重複註冊'); reg.push(s); }
      },
    },
    tabs: { query: async () => [{ id: 7 }], reload: async (id) => { reloaded.push(id); } },
  };
  const L = await import('../bg/locales.js');
  await L.syncLocaleScripts();
  assert.equal(reg.length, 0);
  granted = new Set(['https://jp.pathofexile.com/*']);
  await Promise.all([L.syncLocaleScripts(), L.syncLocaleScripts()]);
  for (const s of reg) assert.deepEqual(s.matches, ['https://jp.pathofexile.com/trade/*', 'https://jp.pathofexile.com/trade2/*']);
  const files = reg.flatMap((s) => [...s.js, ...(s.css ?? [])]);
  for (const f of files) assert.ok(read(f).length, f);
  for (const no of ['page/trade-data.js', 'page/ui-strings.js', 'content/results.js']) assert.ok(!files.includes(no));
  await L.reloadLocaleTabs(['https://poe.ninja/*']);
  assert.deepEqual(reloaded, []);
  await L.reloadLocaleTabs(['https://jp.pathofexile.com/*']);
  assert.deepEqual(reloaded, [7]);
  granted = new Set();
  await L.syncLocaleScripts();
  assert.equal(reg.length, 0);
});

// ── 側邊欄介面語言(2026-12-22:官方市集的各語言)──
function i18n() {
  const box = { console };
  box.globalThis = box;
  vm.createContext(box);
  for (const f of ['shared/i18n.js', 'shared/i18n-sidebar.js', 'shared/i18n-locales.js']) vm.runInContext(read(f), box);
  const src = read('popup/popup.js').replace(/\r/g, '');
  const at = src.indexOf('I18N.register(') + 'I18N.register('.length;
  box.PMZ_I18N.register(vm.runInContext(`(${src.slice(at, src.indexOf('\n});', at) + 2)})`, box));
  return { I: box.PMZ_I18N };
}
const UI_LANGS = ['pt', 'ru', 'th', 'de', 'fr', 'es', 'ja'];

test('七種語言的介面字串一條不缺,佔位符與英文一致', () => {
  const box = { PMZ_I18N: { addLocale: (id, load) => { got[id] = load(); } } };
  const got = {};
  box.globalThis = box;
  vm.runInNewContext(read('shared/i18n-locales.js'), box);
  const { en } = i18n().I.tables;
  // 語言選擇的標題刻意雙語、zh / en 兩顆按鈕的說明各用自己的語言
  const keys = Object.keys(en).filter((k) => !/^sb\.tour\.lang\.(title|zh|en)$/.test(k));
  const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  assert.deepEqual(Object.keys(got).sort(), [...UI_LANGS].sort());
  for (const l of UI_LANGS) {
    assert.deepEqual(keys.filter((k) => !got[l][k]), [], `${l} 缺字`);
    assert.deepEqual(Object.keys(got[l]).filter((k) => !(k in en)), [], `${l} 多餘的鍵`);
    assert.deepEqual(keys.filter((k) => ph(got[l][k]) !== ph(en[k])), [], `${l} 佔位符`);
  }
});

test('切換語言拿到該語言文字;後來才登記的英文鍵也有後援', () => {
  const { I } = i18n();
  I.setLang('de');
  assert.notEqual(I.t('sb.tab.settings'), I.tables.en['sb.tab.settings']);
  I.register({ zh: { 'x.new': '新' }, en: { 'x.new': 'New' } });
  assert.equal(I.t('x.new'), 'New');
  I.setLang('zh');
  assert.equal(I.t('x.new'), '新');
});

test('切換語言時通知已經畫好的地方;同一個語言不重複通知,字串檔晚到也補通知', () => {
  const { I } = i18n();
  const seen = [];
  I.onLang((l) => seen.push(`${l}:${I.t('modrow.addPlain')}`));
  I.setLang('de');
  I.setLang('de');
  I.setLang('en');
  assert.deepEqual(seen, [`de:${I.tables.de['modrow.addPlain']}`, `en:${I.tables.en['modrow.addPlain']}`]);
  I.addLocale('ja', () => ({}));
  assert.equal(seen.length, 2);
  I.addLocale('en', () => ({}));
  assert.equal(seen.length, 3);
});

test('詞綴階級的用字與遊戲內一致(遊戲檔 ModDescriptionLineTierLevel)', () => {
  const { tables } = i18n().I;
  const official = { pt: 'Categoria', ru: 'Ранг', th: 'อันดับ', de: 'Level', fr: 'Palier', es: 'Grado', ja: 'ティア' };
  for (const [l, word] of Object.entries(official)) assert.equal(tables[l]['tierpick.col.tier'], word, l);
  // 德文的 Rang 是另一個欄位(ModDescriptionLineRank),不能拿來稱呼階級
  assert.deepEqual(Object.entries(tables.de).filter(([, v]) => /\b(Rang|Ränge)/.test(v)).map(([k]) => k), []);
});

test('選其他語言:不翻譯、不建中文資料;沒有 uiLang 的舊使用者仍是中文', async () => {
  const { I } = i18n();
  assert.equal(I.langs().filter((l) => l.translatesSite).map((l) => l.id).join(), 'zh');
  assert.equal(I.effectiveUiLang(undefined, 'zh_tw'), 'zh');
  for (const l of UI_LANGS) assert.equal(I.effectiveUiLang(l, 'zh_tw'), l);
  // 內嵌在各檔的同一條規則(讀不到 i18n.js)都要認得全部語言,否則會被當成舊使用者而翻成中文
  for (const f of ['background.js', 'bg/translation.js', 'content/bootstrap.js', 'content/site-zh.js', 'content/results.js', 'content/result-links.js']) {
    const m = /\/\^\(([a-z|]+)\)\$\/\.test\([\w.]*uiLang\)/.exec(read(f));
    assert.ok(m, f);
    assert.deepEqual(m[1].split('|').sort(), Array.from(I.langs(), (l) => l.id).sort(), f);
  }
});

test('字串檔在用得到的地方都有載入', () => {
  for (const e of manifest.content_scripts) {
    if (e.js.includes('shared/i18n-sidebar.js')) assert.ok(e.js.indexOf('shared/i18n-locales.js') > e.js.indexOf('shared/i18n.js'));
  }
  assert.ok(manifest.content_scripts.some((e) => e.js.includes('shared/i18n-locales.js')));
  assert.match(read('popup/popup.html'), /i18n-locales\.js/);
  assert.match(read('bg/locales.js'), /i18n-locales\.js/);
});
