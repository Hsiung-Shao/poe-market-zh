// 結果卡的物品屬性名稱中文化(content/result-ui.js 的 translateText)。
// 執行:node --test test/result-ui-props.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const SRC = fs.readFileSync(fileURLToPath(new URL('../content/result-ui.js', import.meta.url)), 'utf-8');

// 沒有 document.body → 不掛監聽,只取純函式
function load(pathname) {
  const sandbox = { location: { pathname }, localStorage: { getItem: () => 'zh' }, document: {} };
  vm.runInNewContext(SRC, sandbox, { filename: 'content/result-ui.js' });
  return sandbox.__pmzResultUi.translateText;
}

test('P1 PoE1 史記與地圖的屬性名翻成中文', () => {
  const t = load('/trade/search/Standard');
  assert.equal(t('Area Level'), '區域等級');
  assert.equal(t('Map Tier'), '地圖階級');
  assert.equal(t('Item Quantity'), '物品數量');
  assert.equal(t('Monster Pack Size'), '怪物群大小');
});

test('P2 PoE1 裝備與寶石的屬性名翻成中文', () => {
  const t = load('/trade/search/Standard');
  assert.equal(t('Quality'), '品質');
  assert.equal(t('Evasion Rating'), '閃避值');
  assert.equal(t('Attacks per Second'), '每秒攻擊次數');
  assert.equal(t('Stack Size'), '堆疊數量');
});

test('P3 PoE2 不套用 PoE1 的屬性名', () => {
  const t = load('/trade2/search/poe2/Standard');
  assert.equal(t('Area Level'), null);
  assert.equal(t('Item Level'), '物品等級');
});

test('P4 不是屬性名的文字回 null', () => {
  const t = load('/trade/search/Standard');
  assert.equal(t('Area Level: 83'), null);
  assert.equal(t('Vaal Regalia'), null);
});
