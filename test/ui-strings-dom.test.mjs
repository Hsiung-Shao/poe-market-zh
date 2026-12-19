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
