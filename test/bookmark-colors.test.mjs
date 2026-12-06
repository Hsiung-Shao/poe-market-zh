// content/bookmarks-model.js 的資料夾 / 書籤顏色欄位單元測試(2026-12-06)。
// 執行:node --test test/bookmark-colors.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../content/bookmarks-model.js');

test('C1 normColor 只收 #rrggbb,統一小寫', () => {
  assert.strictEqual(M.normColor('#C9A66B'), '#c9a66b');
  assert.strictEqual(M.normColor(' #4fae9e '), '#4fae9e');
  for (const bad of ['red', '#fff', '#12345g', 'url(x)', '', null, undefined, 12]) {
    assert.strictEqual(M.normColor(bad), null, String(bad));
  }
});

test('C2 資料夾與書籤的顏色經過正規化後保留,壞值丟掉', () => {
  const folders = M.normalizeFolders([
    {
      id: 'fd-a', name: 'A', color: '#4FAE9E',
      bookmarks: [
        { id: 'bm-1', name: 'x', searchId: 'abc', color: '#C8574D' },
        { id: 'bm-2', name: 'y', searchId: 'def', color: 'javascript:alert(1)' },
      ],
    },
    { id: 'fd-b', name: 'B', color: 'blue', bookmarks: [] },
  ]);
  assert.strictEqual(folders[0].color, '#4fae9e');
  assert.strictEqual(folders[0].bookmarks[0].color, '#c8574d');
  assert.ok(!('color' in folders[0].bookmarks[1]), '壞顏色不寫進書籤');
  assert.ok(!('color' in folders[1]), '壞顏色不寫進資料夾');
});

test('C3 沒設定顏色的舊資料不多出 color 欄位', () => {
  const [f] = M.normalizeFolders([{ id: 'fd-a', name: 'A', bookmarks: [{ id: 'bm-1', name: 'x', searchId: 'abc' }] }]);
  assert.ok(!('color' in f));
  assert.ok(!('color' in f.bookmarks[0]));
});

test('C4 以目前搜尋取代書籤時保留顏色', () => {
  const bm = M.sanitizeBookmark({ id: 'bm-1', name: 'x', searchId: 'abc', color: '#9a7fc9' });
  const next = M.replaceBookmarkSearch(bm, { searchId: 'zzz', poeVersion: 'Poe1', type: 'search' });
  assert.strictEqual(next.color, '#9a7fc9');
});
