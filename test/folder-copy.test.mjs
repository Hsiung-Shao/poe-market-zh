// 複製資料夾(bookmarks-model duplicateFolders):單一或複數複製,全部內容複製成新的。
// 執行:node --test test/folder-copy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../content/bookmarks-model.js');

const bm = (id, name, extra = {}) => ({ id, name, searchId: 'Abc123', league: null, poeVersion: 'Poe1', pinned: false, ...extra });
function sample() {
  return [
    { id: 'A', name: '武器', icon: '⚔', parentId: null, collapsed: false, bookmarks: [bm('a1', '劍', { pinned: true }), bm('a2', '弓', { poeVersion: 'Poe2', league: 'Standard' })] },
    { id: 'A1', name: '單手', icon: '🗡', parentId: 'A', collapsed: true, bookmarks: [bm('a11', '匕首')] },
    { id: 'A2', name: '雙手', icon: '🪓', parentId: 'A', collapsed: false, bookmarks: [] },
    { id: 'B', name: '防具', icon: '🛡', parentId: null, collapsed: false, site: 'intl', poeVersion: 'Poe1', bookmarks: [bm('b1', '頭盔')] },
  ];
}
const ids = (list) => list.map((f) => f.id);

test('C1 複製第一層資料夾:連同子資料夾與全部書籤,插在原資料夾那一組後面', () => {
  const src = sample();
  const { folders, created, bookmarks } = M.duplicateFolders(src, ['A']);
  assert.equal(created.length, 3);
  assert.equal(bookmarks, 3);
  assert.deepEqual(ids(folders).slice(0, 3), ['A', 'A1', 'A2']);
  const [top, k1, k2] = folders.slice(3, 6);
  assert.equal(folders[6].id, 'B');
  assert.equal(top.name, '武器(複製)');
  assert.equal(top.parentId, null);
  assert.equal(k1.name, '單手'); // 子資料夾名稱不加字
  assert.equal(k1.parentId, top.id);
  assert.equal(k2.parentId, top.id);
  assert.equal(k1.collapsed, true); // 收合狀態照抄
  assert.equal(top.icon, '⚔');
  // 書籤內容一樣、id 全新
  assert.deepEqual(top.bookmarks.map((b) => [b.name, b.poeVersion, b.league, b.pinned]), [['劍', 'Poe1', null, true], ['弓', 'Poe2', 'Standard', false]]);
  assert.ok(top.bookmarks.every((b) => !['a1', 'a2'].includes(b.id)));
  assert.notEqual(k1.bookmarks[0].id, 'a11');
});

test('C2 原資料完全不動,複本與原本互不影響', () => {
  const src = sample();
  const before = JSON.stringify(src);
  const { created } = M.duplicateFolders(src, ['A']);
  assert.equal(JSON.stringify(src), before);
  created[0].bookmarks[0].name = '改掉';
  assert.equal(src[0].bookmarks[0].name, '劍');
});

test('C3 複製子資料夾:留在同一個父底下,緊接在原子資料夾後面', () => {
  const { folders, created } = M.duplicateFolders(sample(), ['A1']);
  assert.equal(created.length, 1);
  assert.deepEqual(folders.map((f) => f.name), ['武器', '單手', '單手(複製)', '雙手', '防具']);
  assert.equal(folders[2].parentId, 'A');
  // 走訪序也正確:複本跟著父 A
  assert.deepEqual(M.orderedFolders(folders).map((e) => e.folder.name), ['武器', '單手', '單手(複製)', '雙手', '防具']);
});

test('C4 複數複製:各自插在自己後面;同時選了父與子,子不重複複製', () => {
  const { folders, created, bookmarks } = M.duplicateFolders(sample(), ['A', 'A1', 'B']);
  assert.equal(created.length, 4); // A 組 3 個 + B 1 個(A1 已含在 A 組)
  assert.equal(bookmarks, 4);
  assert.deepEqual(M.orderedFolders(folders).filter((e) => !e.depth).map((e) => e.folder.name), ['武器', '武器(複製)', '防具', '防具(複製)']);
  const bCopy = folders.find((f) => f.name === '防具(複製)');
  assert.equal(bCopy.site, 'intl'); // 空間欄位照抄
  assert.equal(bCopy.poeVersion, 'Poe1');
});

test('C5 所有 id 不重複,過 normalizeFolders 後結構不變', () => {
  const { folders } = M.duplicateFolders(sample(), ['A', 'B']);
  const all = [...folders.map((f) => f.id), ...folders.flatMap((f) => f.bookmarks.map((b) => b.id))];
  assert.equal(new Set(all).size, all.length);
  const norm = M.normalizeFolders(folders);
  assert.deepEqual(norm.map((f) => [f.id, f.parentId]), folders.map((f) => [f.id, f.parentId]));
});

test('C6 沒選或選到不存在的 id:原樣回傳', () => {
  const src = sample();
  for (const pick of [[], ['nope']]) {
    const { folders, created } = M.duplicateFolders(src, pick);
    assert.equal(created.length, 0);
    assert.deepEqual(ids(folders), ids(src));
  }
});
