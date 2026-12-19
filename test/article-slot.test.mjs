// 官方模板把「1」寫成冠詞(an additional …),物品印的是 3 additional …s(裂痕碑牌,2026-12-19 回報)。
// 執行:node --test test/article-slot.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const { _test } = await import(new URL('../bg/translation.js', import.meta.url).href);

// 載入出貨的 content/results.js,取出真正的 renderStat
const win = {};
const noop = () => {};
const sandbox = {
  window: win,
  location: { pathname: '/trade2/search/poe2/Standard', hostname: 'www.pathofexile.com' },
  console: { info: noop, warn: noop, log: noop },
  setTimeout: noop,
  clearTimeout: noop,
  MutationObserver: class { observe() {} disconnect() {} },
  NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4 },
  Node: { TEXT_NODE: 3 },
  document: { querySelector: () => null, body: {}, documentElement: { style: { setProperty: noop } } },
  chrome: {
    runtime: { sendMessage: async () => ({}) },
    storage: { local: { get: async () => ({ language: 'zh_tw', uiLang: 'zh' }) }, onChanged: { addListener: noop } },
  },
};
sandbox.globalThis = sandbox;
vm.runInNewContext(fs.readFileSync(new URL('../content/results.js', import.meta.url), 'utf8'), sandbox);
for (let i = 0; i < 20 && !win.__ptmRenderStat; i++) await new Promise((r) => setImmediate(r));
const renderStat = win.__ptmRenderStat;

const EN = 'Unstable Breaches in Map spawn an additional Rare Monster when Stabilised';
const ZH = '地圖內的不穩定裂痕會在穩定後生成一名額外稀有怪物';

test('A1 冠詞模板:數值 3 與原本的 an 都翻得出來', () => {
  assert.equal(renderStat('Unstable Breaches in Map spawn 3 additional Rare Monsters when Stabilised', EN, ZH),
    '地圖內的不穩定裂痕會在穩定後生成3名額外稀有怪物');
  assert.equal(renderStat(EN, EN, ZH), ZH);
});

test('A2 中文用阿拉伯數字 1 的模板', () => {
  assert.equal(renderStat('Attacks Chain 2 additional times', 'Attacks Chain an additional time', '攻擊會額外連鎖1次'),
    '攻擊會額外連鎖2次');
});

test('A3 中文有兩個候選、或句子其他部分不同:保留英文', () => {
  assert.equal(renderStat('Gain 2 additional Orbs', 'Gain an additional Orb', '一次獲得1顆額外寶珠'), null);
  assert.equal(renderStat('Breaches in Map spawn 3 additional Rare Monsters', EN, ZH), null);
});

test('A4 模板裡其他數字維持原樣', () => {
  const en = 'With 40 Dexterity, Barrage fires an additional projectile';
  const zh = '若有 40 點敏捷，彈幕發射 1 個額外投射物';
  assert.equal(renderStat('With 40 Dexterity, Barrage fires 2 additional projectiles', en, zh),
    '若有 40 點敏捷，彈幕發射 2 個額外投射物');
});

test('A5 台服句尾落單的 ] 拿掉,成對括號與其他條目不動,不改傳入資料', () => {
  const tw = { result: [{ id: 'explicit', entries: [{ id: 'a', text: `${ZH}]` }, { id: 'b', text: '甲[乙]' }] }] };
  assert.deepEqual(_test.cleanTwStats(tw).result[0].entries.map((e) => e.text), [ZH, '甲[乙]']);
  assert.equal(tw.result[0].entries[0].text, `${ZH}]`);
  assert.equal(_test.cleanTwStats(undefined), undefined);
});
