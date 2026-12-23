// 官網新版介面字樣的畫面層替換(page/ui-strings.js 的 __pmzUiDom)與結果數字樣(content/result-ui.js)。
// 背景:官網 2026-12 換掉 legacy bundle 後,搜尋面板 / 頂欄 / 按鈕不再查 `__` 字典,只能在畫面上換字。
// 執行:node --test test/ui-strings-dom.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const UI = fs.readFileSync(fileURLToPath(new URL('../page/ui-strings.js', import.meta.url)), 'utf-8');
const RES = fs.readFileSync(fileURLToPath(new URL('../content/result-ui.js', import.meta.url)), 'utf-8');

// 沒有 MutationObserver → 不掛監聽,只取查表函式
function loadUi({ mode = 'zh', extra = {}, pathname = '/trade/search/Standard' } = {}) {
  const store = { 'ptm-ui-mode': mode, 'ptm-ui-extra': JSON.stringify(extra), 'ptm-ui-extra2': JSON.stringify(extra) };
  const sandbox = { location: { pathname }, localStorage: { getItem: (k) => store[k] ?? null }, document: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(UI, sandbox, { filename: 'page/ui-strings.js' });
  return sandbox;
}

test('U1 搜尋面板的按鈕與標題用同一份字典換字', () => {
  const { __pmzUiDom: d } = loadUi();
  assert.equal(d.lookup('Search'), '搜尋');
  assert.equal(d.lookup('Clear'), '清除');
  assert.equal(d.lookup('Hide Filters'), '隱藏篩選');
  assert.equal(d.lookup('Stat Filters'), '詞綴篩選');
  assert.equal(d.lookup('History'), '搜尋紀錄');
});

test('U2 官網加了「+ 」前綴的字樣去掉前綴查表,換完保留前綴', () => {
  const { __pmzUiDom: d } = loadUi();
  assert.equal(d.lookup('+ Add Stat Filter'), '+ 新增詞綴篩選');
});

test('U3 主字典(台服官方用字)優先於自寫字典,前綴樣式也跟著', () => {
  const { __pmzUiDom: d } = loadUi({ extra: { 'Add Stat Filter': '新增數值過濾', Search: '搜尋' } });
  assert.equal(d.lookup('+ Add Stat Filter'), '+ 新增數值過濾');
});

test('U4 對不上字典的一律不動(物品名、詞綴、帳號、聯盟名)', () => {
  const { __pmzUiDom: d } = loadUi();
  for (const s of ['Covens', 'Dread Shelter', '+21 to maximum Energy Shield', 'hsiungshao#1323', 'PoE 1 PC', '']) {
    assert.equal(d.lookup(s), null, s);
  }
});

test('U5 English 介面不掛字典、也不做畫面層替換', () => {
  const sb = loadUi({ mode: 'en' });
  assert.equal(sb.__pmzUiDom, undefined);
  assert.equal(sb.__, undefined);
});

test('U6 中文模式照舊掛 `__` 字典(舊版前端與其他頁面仍會讀)', () => {
  const sb = loadUi();
  assert.equal(typeof sb.__, 'object');
  assert.equal(sb.__.Search, '搜尋');
});

// ── 語言切換:開頁時的開關可能過時,以 bootstrap 的通知為準 ──
// 最小的假畫面:<body> 底下幾個文字節點與一個帶 placeholder 的輸入框
function loadPage({ mode = null, hostname = 'pathofexile2.com', pathname = '/trade/search/poe2/Standard' } = {}) {
  const store = {};
  if (mode) store['ptm-ui-mode'] = mode;
  const el = { tagName: 'DIV', closest: () => null };
  const texts = ['Search', 'Clear', 'Doom Chant'].map((nodeValue) => ({ nodeType: 3, nodeValue, parentElement: el }));
  const input = { attrs: { placeholder: 'Search Items' }, closest: () => null, getAttribute(k) { return this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = v; } };
  const body = { nodeType: 1, hasAttribute: () => false, querySelectorAll: () => [input] };
  const listeners = [];
  const observers = new Set();
  const sandbox = {
    location: { hostname, pathname }, NodeFilter: { SHOW_TEXT: 4 },
    localStorage: { getItem: (k) => store[k] ?? null },
    document: { body, documentElement: {}, createTreeWalker: () => { let i = 0; return { nextNode: () => texts[i++] ?? null }; } },
    MutationObserver: class { observe() { observers.add(this); } disconnect() { observers.delete(this); } },
    addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn); },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(UI, sandbox, { filename: 'page/ui-strings.js' });
  const source = vm.runInContext('window', sandbox); // vm 裡的 window 是 context 的 global,不是外面這個物件
  const tell = (state) => listeners.forEach((fn) => fn({ source, data: { __pmz: 'tradeData', state } }));
  const shown = () => [...texts.map((t) => t.nodeValue), input.attrs.placeholder];
  return { sandbox, tell, shown, texts, observers };
}
const EN = ['Search', 'Clear', 'Doom Chant', 'Search Items'];
const ZH = ['搜尋', '清除', 'Doom Chant', '搜尋物品'];

test('S1 還沒選過語言(開關沒有值):頁面維持官方原文,說不翻也不動', () => {
  const p = loadPage();
  assert.deepEqual(p.shown(), EN);
  assert.equal(p.sandbox.__, undefined);
  p.tell('en');
  assert.deepEqual(p.shown(), EN);
  assert.equal(p.observers.size, 0);
});

test('S2 中文使用者第一次開這個網域(開關沒有值):正在建資料或就緒時就換成中文', () => {
  for (const state of ['building', 'ready']) {
    const p = loadPage();
    p.tell(state);
    assert.deepEqual(p.shown(), ZH, state);
    assert.equal(p.sandbox.__.Search, '搜尋');
    assert.equal(p.observers.size, 1);
  }
});

test('S3 剛從中文切到其他語言(開關還留著 zh):已經換掉的字還原、字典拿掉、不再監聽', () => {
  for (const pathname of ['/trade/search/poe2/Standard', '/trade']) {
    const p = loadPage({ mode: 'zh', pathname });
    assert.deepEqual(p.shown(), ZH);
    p.tell('en');
    assert.deepEqual(p.shown(), EN);
    assert.equal(p.sandbox.__, undefined);
    assert.equal(p.sandbox.__pmzUiDom, undefined);
    assert.equal(p.observers.size, 0);
  }
});

test('S4 還原時不蓋掉官網已經改過的字', () => {
  const p = loadPage({ mode: 'zh' });
  p.texts[0].nodeValue = 'Searching…';
  p.tell('en');
  assert.deepEqual(p.shown(), ['Searching…', ...EN.slice(1)]);
});

test('S5 中文介面照舊:開頁就換,就緒或沒有結論(none)都不變回英文', () => {
  for (const state of ['ready', 'none']) {
    const p = loadPage({ mode: 'zh' });
    assert.deepEqual(p.shown(), ZH);
    p.tell(state);
    assert.deepEqual(p.shown(), ZH, state);
    assert.equal(p.observers.size, 1);
  }
});

test('R1 結果數「10000+ matched」也換成中文', () => {
  const sandbox = { location: { pathname: '/trade/search/Standard' }, localStorage: { getItem: () => 'zh' }, document: {} };
  vm.runInNewContext(RES, sandbox, { filename: 'content/result-ui.js' });
  const t = sandbox.__pmzResultUi.translateText;
  assert.equal(t('Showing 100 results (10000+ matched)'), '顯示 100 筆結果(共 10000+ 筆符合)');
  assert.equal(t('Showing 100 results (1,234 matched)'), '顯示 100 筆結果(共 1,234 筆符合)');
});

test('R2 不超過 100 筆的結果數、物品卡「Corrupted」也換成中文', () => {
  const sandbox = { location: { pathname: '/trade2/search/poe2/Standard' }, localStorage: { getItem: () => 'zh' }, document: {} };
  vm.runInNewContext(RES, sandbox, { filename: 'content/result-ui.js' });
  const t = sandbox.__pmzResultUi.translateText;
  assert.equal(t('Showing 48 results'), '顯示 48 筆結果');
  assert.equal(t('Showing 1 result'), '顯示 1 筆結果');
  assert.equal(t('Corrupted'), '已汙染');
  assert.equal(t('Corrupted Blood'), null);
});
