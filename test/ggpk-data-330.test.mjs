// data/ggpk.json(GGPK 離線翻譯資料)3.30 版內容驗證。
// 執行:node --test test/ggpk-data-330.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const D = JSON.parse(fs.readFileSync(new URL('../data/ggpk.json', import.meta.url), 'utf8'));

// 逐鍵比對,失敗訊息帶出是哪個鍵
const checkAll = (table, pairs) => {
  for (const [k, v] of Object.entries(pairs)) {
    assert.strictEqual(table?.[k], v, k);
  }
};

test('G1 資料版本是 3.30', () => {
  const v = D.meta?.game_version;
  assert.equal(typeof v, 'string', `game_version 型別:${typeof v}`);
  assert.ok(v.startsWith('3.30'), `game_version=${v}`);
});

test('G2 回報的傳奇有中文名', () => {
  assert.strictEqual(D.items['Hide of the Vendigo'], '范迪戈之革');
});

test('G3 其他 3.30 新傳奇有中文名', () => {
  checkAll(D.items, {
    'Mantle of Dreams': '夢縈之袍',
    'Veil of Flesh': '血肉帷幕',
    'Corpse Rose': '屍綻血玫',
    'The Sword of Ages': '萬世之劍',
    'Putrid Seed': '腐敗之種',
  });
});

test('G4 3.30 新通貨與基底有中文名', () => {
  checkAll(D.items, {
    'Feral Astrolabe': '野性星盤',
    'Frayed Thread': '磨損綢帶',
    'Threaded Delirium Orb': '綢帶之譫妄玉',
    'Vendigo Claws': '溫迪戈之爪',
  });
});

test('G5 回報物品的三條詞綴有離線模板', () => {
  checkAll(D.statMap, {
    'Can Attack as though using a Claw while main hand is empty': '可以在主手為空時視同使用爪攻擊',
    '# to # Added Cold Damage with Unarmed Attacks': '空手攻擊附加#至#冰冷傷害',
    "#% increased Attack Speed if you've used an Attack Movement Skill Recently":
      '若你近期使用過一個攻擊快行技能，增加#%攻擊速度',
  });
});

test('G6 既有常用名稱沒被洗掉', () => {
  checkAll(D.items, {
    'Chaos Orb': '混沌石',
    Headhunter: '獵首',
    Mageblood: '魔血',
    'Exquisite Leather': '精製皮甲',
  });
  checkAll(D.statMap, {
    '+# to maximum Life': '+# 最大生命',
    '#% increased Evasion Rating': '增加 #% 閃避值',
  });
});

test('G7 資料量沒有大幅縮水', () => {
  const floor95 = (n) => Math.floor(n * 0.95);
  const cases = [['items', 6449], ['statMap', 33277], ['modNames', 5004]];
  for (const [name, base] of cases) {
    const n = Object.keys(D[name] ?? {}).length;
    assert.ok(n >= floor95(base), `${name} 鍵數 ${n} < ${floor95(base)}`);
  }
});

test('G8 詞綴模板沒有方括號標記', () => {
  const re = /\[[^\[\]]+\]/;
  const hits = [];
  for (const [k, v] of Object.entries(D.statMap)) {
    if (re.test(k) || re.test(v)) hits.push(k);
  }
  assert.strictEqual(hits.length, 0, `命中 ${hits.length} 筆,第一筆鍵:${hits[0]}`);
});

test('G9 加了標記的常用詞綴仍查得到', () => {
  for (const k of ['#% chance to Blind Enemies on Hit', '#% chance to Blind Enemies on Hit with Melee Weapons']) {
    const v = D.statMap[k];
    assert.equal(typeof v, 'string', `${k} 型別:${typeof v}`);
    assert.ok(v.includes('致盲'), `${k} 值:${v}`);
  }
});

test('G10 回報的變異寶石有中文名', () => {
  assert.strictEqual(D.items['Fireball of Radiation'], '火球．輻射');
});

test('G11 每條詞綴模板英中的 # 數相同', () => {
  const count = (s) => (s.match(/#/g) || []).length;
  const bad = Object.entries(D.statMap).filter(([k, v]) => count(k) !== count(v)).map(([k]) => k);
  assert.strictEqual(bad.length, 0, `不一致 ${bad.length} 筆,第一筆鍵:${bad[0]}`);
});

test('G12 觸發類詞綴的鍵與數字位置正確', () => {
  checkAll(D.statMap, {
    '#% chance to Trigger Level # Blood Rage when you Kill an Enemy': '當你擊殺敵人時，有 #% 機率觸發等級 # 的鮮血狂怒',
    'Trigger Level # Lightning Bolt on Melee Hit with this Weapon, with a # second cooldown':
      '當以此武器近戰擊中時，觸發等級#的雷彈，有 # 秒冷卻時間',
    'Trigger Level # Summon Phantasm Skill when you Consume a corpse': '當你消耗 1 個屍體時觸發等級 # 的召喚幻影技能',
    'Consumes a Void Charge to Trigger Level # Void Shot when you fire Arrows with a Non-Triggered Skill':
      '當你發射非觸發型技能的箭矢，消耗 1 顆虛空能量球，觸發等級 # 的虛無疾射',
  });
});

// 3.30 把瓦爾征服者 Ahuana 改名 Mazcotl,交易站詞綴清單還是舊名 → 只能靠內建字典以文字對上
test('G13 輝煌的虛榮新征服者 Mazcotl 有整句譯文', () => {
  checkAll(D.statMap, {
    'Bathed in the blood of # sacrificed in the name of Mazcotl\nPassives in radius are Conquered by the Vaal':
      '浸泡在以瑪茲科特爾之名獻祭的 # 條生命中\n範圍內的天賦臣服於瓦爾',
  });
});

test('G14 3.30.0d 的新譯文與改名詞綴查得到', () => {
  assert.strictEqual(D.meta.game_version, '3.30.0.4');
  checkAll(D.statMap, {
    'Socketed Gems deal #% more damage per Socketed Skill Gem': '每鑲嵌一顆技能寶石，插槽中的寶石即造成#%更多傷害',
    "Kurgal's Gasp": '柯戈之攫',
  });
  assert.strictEqual(D.modNames["Kurgal's Gasp"], '柯戈之攫');
});
