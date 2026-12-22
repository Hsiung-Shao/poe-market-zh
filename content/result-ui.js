// isolated world / document_end:結果列的固定英文介面字串中文化。
//
// 官網結果列是另一套 Vue 3 前端(2026-10-08 起),用官網自己的多語系類別取字串,
// 語言是英文時直接回原文、不查 page/ui-strings.js 的 `__` 字典,所以「Exact Price:」
// 「Direct Whisper」這些字只能在畫面上換。
// 只換「整段完全相符」的固定標籤與幾個帶數字的樣式:物品名、詞綴、玩家名都對不上而不動;
// 我們自己畫的元素與保留的英文原文另外排除。官網重繪改字(例:按下密語後變「Sent!」)時,
// 監聽到文字變動再換一次。只在交易站中文化開著(ptm-ui-mode = 'zh')時動作。
(() => {
  if (globalThis.PMZ_LOCALE) return; // 官方語言頁只提供書籤與模糊搜尋(bootstrap.js)
  const EXACT = {
    Verified: '已驗證',
    'Exact Price:': '定價:',
    'Asking Price:': '要價:',
    'Negotiable Price:': '可議價:',
    'IGN:': '角色名稱:',
    'Direct Whisper': '直接密語',
    'Sent!': '已送出!',
    'Ignore Player': '忽略玩家',
    AFK: '暫離',
    Online: '線上',
    Offline: '離線',
    'Load More': '載入更多',
    // 物品卡的等級與需求行,實機是拆開的節點:<span>Item Level</span>: <span>84</span>、Requires <span>Level</span> 67
    'Item Level': '物品等級',
    Requires: '需求',
    'Requires:': '需求:',
    Level: '等級',
    // 物品卡底部的狀態行(clientstrings ItemPopup*,用字同 content/site-zh.js)
    Corrupted: '已汙染',
    Unidentified: '未鑑定',
    Mirrored: '已複製',
  };
  // 物品卡的屬性名稱(2026-11-24):實機同樣是拆開的節點 <span>Area Level</span>: <span>83</span>。
  // 譯名取自遊戲檔 clientstrings 的 ItemDisplay*(GGPK 3.30.0);只收 PoE1 —— PoE2 的用字沒有對過。
  // ⚠ Area Level 在遊戲檔有兩種譯法(史記 / 海圖「區域等級」、劫盜契約「地區等級」),畫面上分不出來,一律用前者。
  const POE1_PROPS = {
    'Area Level': '區域等級', 'Map Tier': '地圖階級', 'Item Quantity': '物品數量', 'Item Rarity': '物品稀有度',
    'Monster Pack Size': '怪物群大小', Quality: '品質', 'Stack Size': '堆疊數量',
    Armour: '護甲', 'Evasion Rating': '閃避值', 'Energy Shield': '能量護盾', Ward: '保護', 'Chance to Block': '格擋率',
    'Physical Damage': '物理傷害', 'Elemental Damage': '元素傷害', 'Chaos Damage': '混沌傷害',
    'Critical Strike Chance': '暴擊率', 'Attacks per Second': '每秒攻擊次數',
    'Cast Time': '施放時間', 'Cooldown Time': '冷卻時間', Cost: '消耗', Reservation: '保留',
  };
  // 珠寶的限制與範圍(clientstrings JewelItemLimit / JewelRadius* / *JewelLimit)
  Object.assign(POE1_PROPS, { 'Limited to': '僅限', Radius: '範圍', '1 Historic': '1 威宏史觀', '1 Survival': '1 存活' });
  // 大小值是一般英文單字,只在「範圍」那一行裡換
  const RADIUS = { Small: '小', Medium: '中', Large: '大', 'Very Large': '非常大', Massive: '巨大', Variable: '可變的',
    'Very Small': '非常小', 'Medium-Small': '中至小', 'Medium-Large': '中至大' };
  const IS_POE1 = !/^\/trade2(\/|$)/.test(globalThis.location?.pathname ?? '')
    && !/(^|\.)pathofexile2\.com$/.test(globalThis.location?.hostname ?? '');
  if (IS_POE1) Object.assign(EXACT, POE1_PROPS);
  // PoE2(2026-12-12):譯名優先取台服 trade2 篩選面板,沒有的取遊戲檔 1.0.0.2 clientstrings ItemDisplay*。
  // 裝備類別取台服「道具分類」選單;卡片上的寫法是 Two Hand Mace(選單是 Two-Handed Mace)。
  // DPS 兩條用遊戲檔的「…傷害輸出」:台服寫「物理傷害」,跟同一張卡上的「物理傷害: 10-20」分不出來。
  const POE2_PROPS = {
    'Physical Damage': '物理傷害', 'Elemental Damage': '元素傷害', 'Fire Damage': '火焰傷害', 'Cold Damage': '冰冷傷害',
    'Lightning Damage': '閃電傷害', 'Chaos Damage': '混沌傷害', 'Critical Hit Chance': '暴擊率', 'Attacks per Second': '每秒攻擊次數',
    'Reload Time': '裝填時間', 'Block chance': '格擋機率', 'Block Chance': '格擋機率', Armour: '護甲', 'Evasion Rating': '閃避值', Evasion: '閃避值',
    'Energy Shield': '能量護盾', 'Runic Ward': '符文保護', Ward: '符文保護', Spirit: '精魂', Quality: '品質', 'Stack Size': '堆疊數量',
    'Weapon Range': '武器範圍', Radius: '範圍', 'Limited to': '僅限', 'Charm Slots': '護符欄位', 'Base Percentile': '基底百分位',
    DPS: '每秒傷害', 'Physical DPS': '物理傷害輸出', 'Elemental DPS': '元素傷害輸出',
    'Waystone Tier': '換界石階級', 'Item Rarity': '物品稀有度', 'Pack Size': '怪群大小', 'Monster Effectiveness': '怪物效用',
    'Monster Rarity': '怪物稀有度', 'Waystone Drop Chance': '換界石掉落機率', 'Area Level': '區域等級',
    'Cast Time': '施放時間', 'Cooldown Time': '冷卻時間', Cost: '消耗', Reservation: '保留', 'Grants Skill': '賦予技能',
    Str: '力量', Dex: '敏捷', Int: '智慧', Strength: '力量', Dexterity: '敏捷', Intelligence: '智慧',
    'Fee:': '手續費:', 'Travel to Hideout': '前往藏身處',
  };
  // 單字的類別名(Bow、Ring…)只在物品卡的屬性行裡換,不碰頁面其他地方
  const POE2_CLASSES = {
    Claw: '爪', Dagger: '匕首', Wand: '法杖', Sceptre: '權杖', Staff: '長杖', Quarterstaff: '細杖', Bow: '弓', Crossbow: '十字弓',
    Spear: '長鋒', Flail: '鏈錘', Talisman: '魔符', Trap: '陷阱', 'Fishing Rod': '釣竿',
    'One Hand Sword': '單手劍', 'One Hand Axe': '單手斧', 'One Hand Mace': '單手錘',
    'Two Hand Sword': '雙手劍', 'Two Hand Axe': '雙手斧', 'Two Hand Mace': '雙手錘',
    Helmet: '頭盔', 'Body Armour': '胸甲', Gloves: '手套', Boots: '鞋子', Quiver: '箭袋', Shield: '盾', Buckler: '輕盾', Focus: '法器',
    Amulet: '項鍊', Belt: '腰帶', Ring: '戒指', Jewel: '珠寶', Charm: '護符', 'Life Flask': '生命藥劑', 'Mana Flask': '魔力藥劑',
    'Skill Gem': '技能寶石', 'Support Gem': '輔助寶石', 'Meta Gem': '主要寶石', Waystone: '換界石', 'Map Fragment': '地圖碎片',
    Tablet: '碑牌', Omen: '預兆', Rune: '符文', 'Soul Core': '靈魂核心', Idol: '魔偶', Relic: '聖物', Breachstone: '裂痕石',
  };
  if (!IS_POE1) Object.assign(EXACT, POE2_PROPS);
  const UNITS = { second: '秒', minute: '分鐘', hour: '小時', day: '天', week: '週', month: '個月', year: '年' };
  const PHRASES = { yesterday: '昨天', 'last week': '上週', 'last month': '上個月', 'last year': '去年', 'just now': '剛剛' };
  const PATTERNS = [
    // 全部載完(不超過 100 筆)時沒有括號那一段
    [/^Showing ([\d,]+) results?$/, (m, shown) => `顯示 ${shown} 筆結果`],
    [/^Showing ([\d,]+) results? \(([\d,]+\+?) matched\)$/, (m, shown, total) => `顯示 ${shown} 筆結果(共 ${total} 筆符合)`],
    [/^Item Level: (\d+)$/, (m, n) => `物品等級: ${n}`],
    [/^Requires Level (\d+)(.*)$/, (m, n, rest) => `需求等級 ${n}${rest}`],
    [/^listed (\d+|an?) (second|minute|hour|day|week|month|year)s? ago$/,
      (m, n, unit) => `${/^an?$/.test(n) ? 1 : n} ${UNITS[unit]}前上架`],
    [/^listed (yesterday|last week|last month|last year|just now)$/, (m, p) => `${PHRASES[p]}上架`],
  ];
  // 詞綴、物品名、我們保留的英文原文、我們自己畫的元素
  const SKIP = '.item-mod, .itemName, .typeLine, .ptm-orig, [class*="pmz-"]';
  // ⚠ <body> 也會帶我們的 class(偽屬性醒目的 pmz-hl-pseudo),命中 body / html 不算「我們畫的元素」,
  //   否則整頁都被排除、一個字都不換(2026-10-26 實機)
  const skipped = (node) => {
    const hit = node.parentElement?.closest?.(SKIP);
    return !!hit && hit.tagName !== 'BODY' && hit.tagName !== 'HTML';
  };

  function translateText(text) {
    if (typeof text !== 'string' || !text) return null;
    if (Object.hasOwn(EXACT, text)) return EXACT[text];
    for (const [re, fn] of PATTERNS) {
      const m = re.exec(text);
      if (m) return fn(...m);
    }
    return null;
  }

  // 每次才讀:切換語言重新整理後即生效,離線驗證也靠這點逐段切換
  const zhMode = () => {
    try {
      return localStorage.getItem('ptm-ui-mode') === 'zh';
    } catch (_) {
      return false;
    }
  };

  function fixNode(node) {
    const raw = node.nodeValue;
    const text = raw?.trim();
    if (!text) return;
    let zh = translateText(text); // 先比對(便宜),對上了才查祖先
    if (zh == null && Object.hasOwn(RADIUS, text)
      && /^\s*(Radius|範圍)\s*:/.test(node.parentElement?.closest?.('.item-property')?.textContent ?? '')) zh = RADIUS[text];
    if (zh == null || skipped(node)) return;
    const at = raw.indexOf(text);
    node.nodeValue = raw.slice(0, at) + zh + raw.slice(at + text.length);
  }

  // PoE2 的屬性名常被關鍵字標籤切成兩段:<span><span class="keyword">Critical Hit</span> Chance</span>,
  // 逐個文字節點比對不到。整段對得上才換:譯文寫進第一個文字節點、其餘清空(不增刪 Vue 管的節點)。
  const LABEL = '.item-property .keyword, .itemPopupAdditional .keyword, .item-property .lc > span';
  function fixLabel(el) {
    for (const host of [el.parentElement, el]) {
      const text = host?.textContent.replace(/\s+/g, ' ').trim();
      const zh = Object.hasOwn(EXACT, text) ? EXACT[text] : Object.hasOwn(POE2_CLASSES, text) ? POE2_CLASSES[text] : null;
      if (zh == null || host.closest('.item-mod, .ptm-orig, [class*="pmz-"]:not(body):not(html)')) continue;
      const nodes = [];
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
      nodes.forEach((n, i) => { n.nodeValue = i ? '' : zh; });
      return;
    }
  }

  // PoE2 新官網是整站單頁應用,腳本掛在整個網域:首頁、商店等非交易頁一個字都不動
  const onTradePage = () => !/(^|\.)pathofexile2\.com$/.test(globalThis.location?.hostname ?? '')
    || /^\/trade(\/|$)/.test(globalThis.location?.pathname ?? '');

  function applyTo(root) {
    if (!root || !zhMode() || !onTradePage()) return;
    if (root.nodeType === 3) {
      fixNode(root);
      return;
    }
    if (!IS_POE1) {
      if (root.matches?.(LABEL)) fixLabel(root);
      for (const el of root.querySelectorAll?.(LABEL) ?? []) fixLabel(el);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) fixNode(n);
  }

  globalThis.__pmzResultUi = { translateText, applyTo };

  // 結果列串流、按「載入更多」、官網改字都會進來;合併成一批再處理
  function watch() {
    const pending = new Set();
    let timer = null;
    const flush = () => {
      timer = null;
      for (const n of pending) if (n.isConnected !== false) applyTo(n);
      pending.clear();
    };
    const queue = (n) => {
      if (!n) return;
      pending.add(n);
      if (!timer) timer = setTimeout(flush, 50);
    };
    new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'characterData') queue(m.target);
        else for (const n of m.addedNodes) queue(n);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    applyTo(document.body);
  }
  let watching = false;
  const start = () => {
    if (watching || !zhMode() || !document.body) return;
    watching = true;
    watch();
  };
  start();
  // 這個網域第一次開(或剛從 English 切回中文)時,語言旗標由 content/bootstrap.js 晚一步才寫好:
  // 等它送 tradeData 再啟動,否則第一頁的結果列標籤整頁維持英文(2026-12-12,tools/e2e-poe2-site.mjs C2)
  globalThis.addEventListener?.('message', (e) => {
    if (e.source === globalThis.window && e.data?.__pmz === 'tradeData') start();
  });
})();
