// content/bookmarks-model.js 的新分頁點擊判斷、全部收合/展開單元測試。
// 執行:node --test test/bookmarks-collapse.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../content/bookmarks-model.js');

// 尚未匯出時回 undefined,讓失敗以斷言呈現而非 TypeError
const call = (name, ...a) => (typeof M[name] === 'function' ? M[name](...a) : undefined);

test('K1 中鍵與 Ctrl/⌘ 點擊判為開新分頁', () => {
  // 少判任一種修飾鍵,或把一般左鍵也判成 true,都會失敗
  assert.strictEqual(call('isNewTabClick', { button: 1 }), true);
  assert.strictEqual(call('isNewTabClick', { button: 0, ctrlKey: true }), true);
  assert.strictEqual(call('isNewTabClick', { button: 0, metaKey: true }), true);
  assert.strictEqual(call('isNewTabClick', { button: 0 }), false);
});

test('K2 有展開的資料夾時判為可收合', () => {
  const mixed = [{ collapsed: true }, { collapsed: false }, { collapsed: true }];
  // 若改成「全部展開才算」或只看第一個,這裡會失敗
  assert.strictEqual(call('anyExpanded', mixed), true);
  assert.strictEqual(call('anyExpanded', [{ collapsed: true }, { collapsed: true }]), false);
});

test('K3 全部收合只動傳入的資料夾', () => {
  const a = { collapsed: false };
  const b = { collapsed: false };
  const other = { collapsed: false };
  call('setAllCollapsed', [a, b], true);
  // 若改到清單外的資料夾,other 會變 true
  assert.strictEqual(a.collapsed, true);
  assert.strictEqual(b.collapsed, true);
  assert.strictEqual(other.collapsed, false);
  call('setAllCollapsed', [a, b], false);
  assert.strictEqual(a.collapsed, false);
  assert.strictEqual(b.collapsed, false);
});

test('K4 父層收合時看不到的子資料夾不算展開', () => {
  // 父收合、子從沒收合過:畫面上全是收合的,鈕應該是「全部展開」
  const folders = [
    { id: 'p', parentId: null, collapsed: true, bookmarks: [] },
    { id: 'c', parentId: 'p', bookmarks: [] },
  ];
  assert.strictEqual(call('anyShownExpanded', folders), false);
  folders[0].collapsed = false;
  assert.strictEqual(call('anyShownExpanded', folders), true);
});
