// content/bulk-model.js 的小計、門檻、合併密語、賣家件數單元測試。
// 執行:node --test test/bulk-model.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const B = require('../content/bulk-model.js');

// 尚未匯出時回 undefined,讓失敗以斷言呈現而非 TypeError
const call = (name, ...a) => (typeof B[name] === 'function' ? B[name](...a) : undefined);
const group = (entries, min) => call('groupBySeller', entries, min);

// 造一筆資料:seller 賣家、title 物品名、price 可省略、whisper 可省略(即時買斷)
function entry(id, seller, title, price, whisper, char = 'Abc') {
  const listing = { account: { name: seller, lastCharacterName: char, online: {} } };
  if (whisper) listing.whisper = whisper;
  if (price) listing.price = price;
  return { id, item: { name: '', typeLine: title }, listing };
}
const chaos = (amount) => ({ amount, currency: 'chaos' });
const W = '@Abc Hi, ...';

test('B1 同通貨的標價加總', () => {
  const g = group([
    entry('a1', 'SellerA', 'Alpha Ring', chaos(5)),
    entry('a2', 'SellerA', 'Beta Amulet', chaos(7)),
    entry('a3', 'SellerA', 'Gamma Belt', { amount: 2, currency: 'divine' }),
  ], 2);
  const totals = g?.[0]?.totals ?? [];
  // 若只取最後一筆或不分通貨加總,這裡會失敗
  assert.strictEqual(totals.find((t) => t.currency === 'chaos')?.amount, 12);
  assert.strictEqual(totals.find((t) => t.currency === 'divine')?.amount, 2);
  assert.strictEqual(totals.length, 2);
});

test('B2 沒標價的不計入小計', () => {
  const g = group([
    entry('a1', 'SellerA', 'Alpha Ring', chaos(5)),
    entry('a2', 'SellerA', 'Beta Amulet', null),
  ], 2);
  const totals = g?.[0]?.totals ?? [];
  // 若把沒標價的算成 0 或 undefined 通貨,項數會多出來
  assert.strictEqual(totals.length, 1);
  assert.strictEqual(totals[0]?.currency, 'chaos');
  assert.strictEqual(totals[0]?.amount, 5);
});

test('B3 小數標價加總不出現浮點尾數', () => {
  const g = group([
    entry('a1', 'SellerA', 'Alpha Ring', chaos(0.1)),
    entry('a2', 'SellerA', 'Beta Amulet', chaos(0.2)),
  ], 2);
  // 直接相加會得到 0.30000000000000004
  assert.strictEqual(g?.[0]?.totals?.find((t) => t.currency === 'chaos')?.amount, 0.3);
});

test('B4 最少 3 筆時 2 筆的賣家不列', () => {
  const g = group([
    entry('a1', 'SellerA', 'Alpha Ring', chaos(1)),
    entry('a2', 'SellerA', 'Beta Amulet', chaos(1)),
    entry('a3', 'SellerA', 'Gamma Belt', chaos(1)),
    entry('b1', 'SellerB', 'Delta Ring', chaos(1)),
    entry('b2', 'SellerB', 'Epsilon Ring', chaos(1)),
  ], 3);
  // 若忽略 min 參數,乙也會成組
  assert.strictEqual(g?.length, 1);
  assert.strictEqual(g?.[0]?.seller, 'SellerA');
});

test('B5 門檻值不合法時當 2', () => {
  const entries = [
    entry('a1', 'SellerA', 'Alpha Ring', chaos(1)),
    entry('a2', 'SellerA', 'Beta Amulet', chaos(1)),
    entry('b1', 'SellerB', 'Delta Ring', chaos(1)),
  ];
  for (const min of [undefined, 0, 'x', -1]) {
    // 若不合法值直接比較(例如 >= 0 或 NaN),賣家乙或全部會被誤判
    const g = group(entries, min);
    assert.strictEqual(g?.length, 1, `min=${String(min)}`);
    assert.strictEqual(g?.[0]?.seller, 'SellerA', `min=${String(min)}`);
  }
  assert.strictEqual(call('normMin', 3), 3);
  assert.strictEqual(call('normMin', 5), 5);
  assert.strictEqual(call('normMin', 4), 2);
  assert.strictEqual(call('normMin', 'x'), 2);
});

test('B6 多件可密語的物品合成一則', () => {
  const g = group([
    // name 與 typeLine 都有且不同時要合併成「name typeLine」
    { id: 'a1', item: { name: 'Alpha', typeLine: 'Ring' },
      listing: { whisper: W, account: { name: 'SellerA', lastCharacterName: 'Abc', online: {} }, price: chaos(5) } },
    entry('a2', 'SellerA', 'Beta Amulet', { amount: 2, currency: 'divine' }, W),
  ], 2);
  // 格式、逗號、物品名組合任一錯都會失敗
  assert.strictEqual(
    call('mergedWhisper', g?.[0], 'Mirage'),
    '@Abc Hi, I would like to buy your Alpha Ring listed for 5 chaos, Beta Amulet listed for 2 divine in Mirage',
  );
});

test('B7 即時買斷的物品不放進密語', () => {
  const g = group([
    entry('a1', 'SellerA', 'Alpha Ring', chaos(1), W),
    entry('a2', 'SellerA', 'Beta Amulet', chaos(1)), // 無 whisper
    entry('a3', 'SellerA', 'Gamma Belt', chaos(1), W),
  ], 2);
  const msg = call('mergedWhisper', g?.[0], 'Mirage');
  // 若把所有物品都放進去,Beta Amulet 會出現;沒回字串則前兩個斷言失敗
  assert.strictEqual(typeof msg, 'string');
  assert.ok(msg?.includes('Alpha Ring') && msg?.includes('Gamma Belt'), '應含可密語的兩件');
  assert.ok(!msg?.includes('Beta Amulet'), '不應含即時買斷的那件');
});

test('B8 可密語的不足 2 筆時不產生密語', () => {
  // 只有 1 筆可密語
  const g1 = group([
    entry('a1', 'SellerA', 'Alpha Ring', chaos(1), W),
    entry('a2', 'SellerA', 'Beta Amulet', chaos(1)),
  ], 2);
  assert.strictEqual(call('mergedWhisper', g1?.[0], 'Mirage'), null);

  // 2 筆可密語但沒有角色名,無法組出 @角色名
  const g2 = group([
    entry('a1', 'SellerA', 'Alpha Ring', chaos(1), W, ''),
    entry('a2', 'SellerA', 'Beta Amulet', chaos(1), W, ''),
  ], 2);
  assert.strictEqual(call('mergedWhisper', g2?.[0], 'Mirage'), null);
});

test('B9 小標件數對應到每一筆', () => {
  const g = group([
    entry('a1', 'SellerA', 'Alpha Ring', chaos(1)),
    entry('a2', 'SellerA', 'Beta Amulet', chaos(1)),
    entry('a3', 'SellerA', 'Gamma Belt', chaos(1)),
    entry('b1', 'SellerB', 'Delta Ring', chaos(1)),
  ], 2);
  const m = call('sellerCounts', g);
  // 若件數算成組數(1)或把單件賣家也放進去,下列任一斷言會失敗
  for (const id of ['a1', 'a2', 'a3']) assert.strictEqual(m?.get(id), 3, id);
  assert.strictEqual(m?.has('b1'), false);
  assert.strictEqual(m?.size, 3);
});
