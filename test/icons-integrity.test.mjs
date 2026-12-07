// 資料夾圖示清單完整性:data/icons.json 的本機圖都在、data/icons-legacy.json 的舊路徑都對得到現存圖,
// 且 manifest 有開放這兩個檔給頁面讀。
// 執行:node --test test/icons-integrity.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const icons = JSON.parse(fs.readFileSync(root('data/icons.json'), 'utf8'));
const legacy = JSON.parse(fs.readFileSync(root('data/icons-legacy.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(root('manifest.json'), 'utf8'));

test('I1 icons.json 的本機圖檔全部存在、沒有重複', () => {
  const urls = icons.flatMap((s) => s.icons.map((i) => i.url));
  assert.equal(new Set(urls).size, urls.length);
  for (const u of urls.filter((u) => !/^https?:/.test(u))) assert.ok(fs.existsSync(root(u)), u);
});

test('I2 舊圖示對照:來源都已不在、目標都在且是 icons.json 裡的圖', () => {
  const current = new Set(icons.flatMap((s) => s.icons.map((i) => i.url)));
  assert.ok(Object.keys(legacy).length > 0);
  for (const [from, to] of Object.entries(legacy)) {
    assert.ok(!fs.existsSync(root(from)), `舊圖還在:${from}`);
    assert.ok(fs.existsSync(root(to)), `目標不存在:${to}`);
    assert.ok(current.has(to), `目標不在清單:${to}`);
  }
});

test('I3 manifest 對頁面開放 icons.json 與 icons-legacy.json', () => {
  const war = manifest.web_accessible_resources.flatMap((w) => w.resources);
  for (const f of ['data/icons.json', 'data/icons-legacy.json']) assert.ok(war.includes(f), f);
  assert.equal(manifest.version, '330.5.6');
});
