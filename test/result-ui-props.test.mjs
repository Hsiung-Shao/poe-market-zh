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

test('P3 PoE2 用自己的屬性表,不套用 PoE1 專有的', () => {
  const t = load('/trade2/search/poe2/Standard');
  assert.equal(t('Map Tier'), null);
  assert.equal(t('Waystone Tier'), '換界石階級');
  assert.equal(t('Item Level'), '物品等級');
});

test('P4 不是屬性名的文字回 null', () => {
  const t = load('/trade/search/Standard');
  assert.equal(t('Area Level: 83'), null);
  assert.equal(t('Vaal Regalia'), null);
});

// 以實機的拆開節點模擬:<div class="item-property"><span>Radius</span>: <span>Large</span></div>
function swap(pathname, text, propText) {
  const sandbox = { location: { pathname }, localStorage: { getItem: () => 'zh' }, document: {} };
  vm.runInNewContext(SRC, sandbox, { filename: 'content/result-ui.js' });
  const parentElement = { closest: (sel) => (sel === '.item-property' && propText ? { textContent: propText } : null) };
  const node = { nodeType: 3, nodeValue: text, parentElement };
  sandbox.__pmzResultUi.applyTo(node);
  return node.nodeValue;
}

test('P5 珠寶的限制與範圍標籤翻成中文', () => {
  const t = load('/trade/search/Standard');
  assert.equal(t('Limited to'), '僅限');
  assert.equal(t('Radius'), '範圍');
  assert.equal(t('1 Historic'), '1 威宏史觀');
});

test('P6 範圍屬性的大小值翻成中文', () => {
  for (const [en, zh] of [['Small', '小'], ['Medium', '中'], ['Large', '大'], ['Very Large', '非常大'], ['Massive', '巨大'], ['Variable', '可變的']]) {
    assert.equal(swap('/trade/search/Standard', en, `範圍: ${en}`), zh);
    assert.equal(swap('/trade/search/Standard', en, `Radius: ${en}`), zh);
  }
});

test('P7 範圍屬性以外的同字不動,PoE2 珠寶的範圍也翻', () => {
  assert.equal(swap('/trade/search/Standard', 'Large', null), 'Large');
  assert.equal(swap('/trade/search/Standard', 'Medium', '品質: Medium'), 'Medium');
  assert.equal(swap('/trade2/search/poe2/Standard', 'Large', null), 'Large');
  assert.equal(swap('/trade2/search/poe2/Standard', 'Large', 'Radius: Large'), '大');
  assert.equal(swap('/trade2/search/poe2/Standard', 'Medium-Small', '範圍: Medium-Small'), '中至小');
  assert.equal(load('/trade2/search/poe2/Standard')('Limited to'), '僅限');
});
