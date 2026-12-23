// MAIN world / document_start:官網前端會讀取全域 `__` 字典作為介面字串
// 的替換來源(站方自身的 i18n 掛勾點)。此字典為本專案自行撰寫的翻譯,
// 依 localStorage['ptm-ui-mode'] 決定 中文(zh)/ 純英(en)。
// PoE2 交易站載入的是**同一套 legacy bundle**,`plugins.js` 的 `__` 掛勾仍在
// (2026-08-26 實測),所以這個機制在 PoE2 一樣有效;遞補字典鍵改用 ptm-ui-extra2。
// UI 字串一律直接替換為單一語言(純中文),不做雙語對照 ——
// 下拉選單的中英對照屬 lscache 資料層(bg/translation.js),與此無關。

// ⚠ 不用 `const __` 宣告(2026-09-29 改):別的翻譯擴充(或同時開著兩份本擴充,例如商店版 + 開發版)
//   也用同一個掛勾時,後宣告的那支會報「Identifier '__' has already been declared」整支不執行,
//   交易站介面字全部變回英文(使用者實際遇到:頁面上的 __ 是另一份的空字典)。
//   改成:已經有人放了 `__` 就把我們的字補進去;沒有才掛成全域屬性(官網讀的是裸識別字 `__`,屬性也讀得到)。
(() => {
  const dict = {
    // ── 頂欄與通用 ──
    'Search Items': '搜尋物品',
    'Bulk Item Exchange': '大宗通貨交易',
    'Search': '搜尋',
    'Clear': '清除',
    'Settings': '設定',
    'History': '搜尋紀錄',
    'List is empty.': '目前沒有紀錄。',
    'Sign In': '登入',
    'Sign Out': '登出',
    'League': '聯盟',
    'Status': '狀態',
    'Any': '不限',
    'Yes': '是',
    'No': '否',
    'Online Only': '僅限線上',
    'Online': '線上',
    'Offline': '離線',
    'Min': '最小',
    'Max': '最大',
    'Show Filters': '顯示篩選',
    'Hide Filters': '隱藏篩選',
    'Load More': '載入更多',
    'About the new Trade site': '關於交易網站',
    'Feedback and Bug Reports': '意見回饋與問題回報',

    // ── 篩選群組 ──
    'Type Filters': '類型篩選',
    'Weapon Filters': '武器篩選',
    'Armour Filters': '防具篩選',
    'Socket Filters': '插槽篩選',
    'Requirements': '需求條件',
    'Map Filters': '地圖篩選',
    'Heist Filters': '劫盜篩選',
    'Sanctum Filters': '聖所篩選',
    'Ultimatum Filters': '終極試煉篩選',
    'Miscellaneous': '雜項',
    'Trade Filters': '交易篩選',
    'Stat Filters': '詞綴篩選',

    // ── 類型篩選 ──
    'Item Category': '物品分類',
    'Item Rarity': '物品稀有度',
    'Normal': '普通',
    'Magic': '魔法',
    'Rare': '稀有',
    'Unique': '傳奇',
    'Unique (Foil)': '傳奇(閃箔)',
    'Any Non-Unique': '非傳奇',

    // ── 武器/防具屬性 ──
    'Damage': '傷害',
    'Attacks per Second': '每秒攻擊次數',
    'Critical Chance': '暴擊率',
    'Damage per Second': '每秒傷害 (DPS)',
    'Physical DPS': '物理 DPS',
    'Elemental DPS': '元素 DPS',
    'Armour': '護甲',
    'Evasion Rating': '閃避值',
    'Energy Shield': '能量護盾',
    'Ward': '結界',
    'Block': '格擋',
    'Base Percentile': '基底百分位',

    // ── 插槽 ──
    'Sockets': '插槽',
    'Links': '連結',
    'Socket Colours': '插槽顏色',

    // ── 需求 ──
    'Level': '等級',
    'Strength': '力量',
    'Dexterity': '敏捷',
    'Intelligence': '智慧',
    'Character Class': '角色職業',

    // ── 地圖 ──
    'Map Tier': '地圖階級',
    'Map Packsize': '怪物群大小',
    'Map IIQ': '物品數量加成',
    'Map IIR': '物品稀有度加成',
    'Blighted Map': '凋落地圖',
    'Blight-Ravaged Map': '凋落肆虐地圖',
    'Area Level': '區域等級',
    'Map Series': '地圖系列',

    // ── 雜項 ──
    'Quality': '品質',
    'Item Level': '物品等級',
    'Gem Level': '寶石等級',
    'Gem Experience %': '寶石經驗 %',
    'Shaper Influence': '塑者之影',
    'Elder Influence': '尊師之影',
    'Crusader Influence': '聖戰軍王之影',
    'Redeemer Influence': '救贖者之影',
    'Hunter Influence': '狩獵者之影',
    'Warlord Influence': '總督軍之影',
    'Fractured Item': '破裂物品',
    'Synthesised Item': '追憶物品',
    'Alternate Art': '特殊外觀',
    'Identified': '已鑑定',
    'Corrupted': '已汙染',
    'Mirrored': '已複製',
    'Split': '已分裂',
    'Crafted': '已工藝加工',
    'Veiled': '隱匿',
    'Enchanted': '已附魔',
    'Talisman Tier': '塔莉斯曼階級',
    'Stored Experience': '儲存經驗值',
    'Stack Size': '堆疊數量',
    'Alternate Quality': '替代品質',
    'Foil Variation': '閃箔樣式',
    'Scourge Tier': '禍變階級',
    'Searing Exarch Item': '灼熱總督物品',
    'Eater of Worlds Item': '噬世者物品',

    // ── 交易篩選 ──
    'Sale Type': '販售型態',
    'Priced': '已標價',
    'Buyout or Fixed Price': '買斷或固定價格',
    'No Listed Price': '未標價',
    'Listed Currency': '標價通貨',
    'Listed': '上架時間',
    'Any Time': '不限時間',
    'Up to a Day Ago': '一天內',
    'Up to 3 Days Ago': '三天內',
    'Up to a Week Ago': '一週內',
    'Up to 2 Weeks Ago': '兩週內',
    'Up to 1 Month Ago': '一個月內',
    'Up to 2 Months Ago': '兩個月內',
    'Buyout Price': '買斷價格',
    'Price': '價格',
    'Seller Account': '賣家帳號',
    'Account': '帳號',
    'Instant Buyout Only': '僅限即時買斷',
    'Identified Only': '僅限已鑑定',

    // ── 詞綴篩選器 ──
    'Add Stat Filter': '新增詞綴篩選',
    'Search for a stat...': '搜尋詞綴…',
    'And': '符合全部',
    'Not': '排除',
    'If': '若存在',
    'Count': '符合數量',
    'Weighted Sum': '加權總和',
    'Weighted Sum v2': '加權總和 v2',
    'Delete Group': '刪除群組',
    'Filter Group Type': '群組類型',
    'Pseudo': '擬真',
    'Explicit': '隨機',
    'Implicit': '固有',
    'Fractured': '破裂',
    'Enchant': '附魔',
    'Scourge': '禍變',
    'Crucible': '熔爐',
    'Veiled Mods': '隱匿詞綴',
    'Monster': '怪物',
    'Delve': '掘獄',
    'Ultimatum': '終極試煉',

    // ── 結果列 ──
    'Exact Price': '定價',
    'Asking Price': '要價',
    'Negotiable Price': '可議價',
    'Whisper': '密語',
    'Direct Whisper': '直接密語',
    'Copy Whisper': '複製密語',
    'Contact Seller': '聯絡賣家',
    'Ignore Seller': '忽略賣家',
    'Report Seller': '檢舉賣家',
    'Physical Damage': '物理傷害',
    'Elemental Damage': '元素傷害',
    'Chaos Damage': '混沌傷害',
    'Critical Strike Chance': '暴擊率',
    'Requires': '需求',
    'Sockets:': '插槽:',
    'corrupted': '已汙染',
    'unidentified': '未鑑定',
    'mirrored': '已複製',

    // ── 即時搜尋 ──
    'Live Search': '即時搜尋',
    'Activate Live Search': '啟動即時搜尋',
    // PoE2 新官網(2026-12)的新字
    'Search Items...': '搜尋物品…',
    'About': '關於',
    'Add Stat Group': '新增詞綴群組',
    'Deactivate Live Search': '停止即時搜尋',
    'Manage Live Searches': '管理即時搜尋',

    // ── 大宗交易 ──
    'I Want': '我想要',
    'I Have': '我擁有',
    'Minimum Stock': '最低庫存',
    'Fill in your side of the trade': '填入你要交換的通貨',
    'Market Ratios': '市場匯率',
    'Collapse Listings by Account': '依帳號合併列表',

    // ⚠ 官網有**兩套** i18n,這份字典只餵得到舊的那套。
    //   舊(legacy `plugins.js`):`translate(s)` → `typeof __ != "undefined" && __[s]`
    //     → 篩選面板、按鈕等,加在這裡有效。
    //   新(Vue3 app):gettext 式 `catalog[lang].translations[context][msgid]`,
    //     而且開頭就是 `if (this.lang.value === this.defaultLang) return 原文`
    //     → 英文站永遠不查表,**加在這裡完全沒有作用**。
    //   結果列的物品卡(含傭兵契約書的「Tier N」「Mercenary Level」「Build」)
    //   屬於新的那套,只能在 content/results.js 以 DOM 層處理。

    // ── 其他 ──
    'Search Listed Items': '搜尋已上架物品',
    'Recent Searches': '最近的搜尋',
    'Saved Searches': '已儲存的搜尋',
    'Save Search': '儲存搜尋',
    'Rename': '重新命名',
    'Delete': '刪除',
    'Copy': '複製',
    'Cancel': '取消',
    'Confirm': '確認',
    'Close': '關閉',
    'Open': '開啟',
    'Loading...': '載入中…',
    'Error': '錯誤',
    'Not Found': '找不到結果',
    'No Results': '沒有結果',
  };

  // ── PoE2 專屬覆寫 ──
  // 上面那份自寫字典兩款共用(頂欄、按鈕、狀態這些字 PoE1 與 PoE2 一樣)。
  // 這裡只收**確定有出入**的字。
  // ⚠ 目前是空的,而且刻意保持空的:PoE2 與 PoE1 用語不同的 UI 字串必須先有官方
  //   依據(台服 trade2 站的實際用字)才能寫進來 —— 憑印象填會製造「看起來對但
  //   不是官方用語」的譯文,那比留英文更難發現。發現一條加一條,附上出處。
  const poe2Overrides = {};

  // 開關還沒有值 = 第一次開這個網域:可能是全新安裝、還沒選語言,也可能是其他語言的介面,先當「不翻」;
  // 中文使用者會在 bootstrap 說 building / ready 時補上(2026-12-23 前預設 zh,還沒選語言的頁面會變成半中半英)。
  let mode = 'en';
  let merged = dict;
  let extraRaw = null;
  // PoE2 新官網(pathofexile2.com)整站是一個單頁應用,腳本掛全站;只在交易頁換字,其他頁不動
  const ON_POE2_SITE = /(^|\.)pathofexile2\.com$/.test(location.hostname ?? '');
  const onTradePage = () => !ON_POE2_SITE || /^\/trade(\/|$)/.test(location.pathname);
  const isPoe2Page = /^\/trade2(\/|$)/.test(location.pathname)
    || /^\/trade\/[^/]+\/poe2(\/|$)/.test(location.pathname)
    || ON_POE2_SITE;
  const EXTRA_KEY = isPoe2Page ? 'ptm-ui-extra2' : 'ptm-ui-extra';
  try {
    mode = localStorage.getItem('ptm-ui-mode') === 'zh' ? 'zh' : 'en';
    // ⚠ **本檔不得依賴其他 content script 先跑過**(見 content/bootstrap.js 的警語):
    //   isolated world 的 document_start 讀不到別的檔設的 globalThis。這裡只需要
    //   「哪一款遊戲 + 該用哪個鍵」,所以自己判就好。
    const base = isPoe2Page ? { ...dict, ...poe2Overrides } : dict;
    // 主字典(background 建置時整合的內建繁中字典,
    // 由 bootstrap.js 同步到 localStorage);實站驗證過的主字典優先,
    // 上方自寫字典僅填其缺口
    extraRaw = localStorage.getItem(EXTRA_KEY);
    const extra = JSON.parse(extraRaw ?? '{}');
    merged = { ...base, ...extra };
  } catch (_) { /* localStorage 不可用或字典資料損毀時,退回自寫字典 */ }

  // 上面讀的是「上一次開頁」留下的開關與字典,可能已經過時,以 content/bootstrap.js 說的為準(2026-12-12 / 12-23):
  //   building / ready → 這一頁是中文:還沒開就現在開,字典有新的就補上,不必重新整理
  //   en               → 這一頁不翻(剛從中文切到其他語言、還沒選語言):已經換掉的字還原
  //   none             → 沒有結論,照上一次的開關
  let layer = null; // 畫面層替換;null = 沒開
  let uninstallDict = null;
  function turnOn() {
    mode = 'zh';
    layer = startDomLayer(merged);
    uninstallDict = installDict(merged);
  }
  function turnOff() {
    mode = 'en';
    layer?.stop();
    uninstallDict?.();
    layer = uninstallDict = null;
  }
  globalThis.addEventListener?.('message', (e) => {
    if (e.source !== globalThis.window || e.data?.__pmz !== 'tradeData') return;
    const { state } = e.data;
    if (state === 'en') {
      if (mode === 'zh') turnOff();
      return;
    }
    if (state !== 'ready' && state !== 'building') return;
    let fresh = false;
    try {
      const raw = localStorage.getItem(EXTRA_KEY);
      if (raw !== extraRaw) {
        extraRaw = raw;
        Object.assign(merged, JSON.parse(raw ?? '{}')); // 就地補:畫面層與 `__` 拿的是同一個物件
        fresh = true;
      }
    } catch (_) { /* 字典壞掉就用手上這份 */ }
    if (mode === 'en') turnOn();
    else if (fresh && document.body) layer?.apply(document.body);
    layer?.confirm();
  });

  // 不翻的語言不提供任何字典(官網 translate() 查不到就用原文);別人放的 `__` 也不動
  if (mode === 'zh') turnOn();

  // 掛上官網讀的 `__`,回傳「拿掉」的函式
  function installDict(words) {
    let existing = null;
    try {
      existing = __; // 裸識別字:別的腳本的全域 const / 屬性都讀得到
    } catch (_) { /* 沒有人宣告過 */ }
    if (existing && typeof existing === 'object') {
      try {
        const before = { ...existing };
        Object.assign(existing, words);
        return () => {
          for (const k of Object.keys(words)) {
            if (k in before) existing[k] = before[k];
            else delete existing[k];
          }
        };
      } catch (_) { /* 對方的物件被凍結:退回自己掛(對方若是 const,官網仍讀對方的) */ }
    }
    // 新官網的語言頁(/jp/trade/…)與英文頁同一個網域、切語言不重新載入:在語言頁上字典要「不存在」,
    // 否則官網查 `__` 會把中文混進日文頁。官網自己寫入時照常蓋過去。
    if (ON_POE2_SITE) {
      const get = () => (/^\/(?!en\/|en$)[a-z]{2}(\/|$)/.test(location.pathname) ? undefined : words);
      Object.defineProperty(globalThis, '__', {
        configurable: true,
        enumerable: true,
        get,
        set: (value) => Object.defineProperty(globalThis, '__', { configurable: true, enumerable: true, writable: true, value }),
      });
      return () => { if (Object.getOwnPropertyDescriptor(globalThis, '__')?.get === get) delete globalThis.__; };
    }
    globalThis.__ = words;
    return () => { if (globalThis.__ === words) delete globalThis.__; };
  }

  // ── 畫面層替換(2026-12-07)──
  // 官網 2026-12 換掉 legacy bundle 後,搜尋面板、頂欄、按鈕也改由新前端自己的 i18n 取字,
  // 英文站不查 `__`,上面的字典對它們完全沒作用(活站:字典 1821 條都在,Search / Clear /
  // Hide Filters / Stat Filters 仍是英文)。這裡用**同一份字典**在畫面上換字:
  //   - 只換「整段文字完全等於字典鍵」的文字節點與 placeholder;「+ Add Stat Filter」這種
  //     官網加了「+ 」前綴的,去掉前綴查到才換。對不上的一律不動。
  //   - 結果列(.resultset)與物品卡交給 content/result-ui.js(它有自己的用字表,兩邊同時換
  //     會因先後順序出現不同譯法);詞綴、物品名、玩家名、我們自己畫的元素都排除。
  //   - 官網重繪把字改回英文時(Vue patch 改 nodeValue),監聽 characterData 再換一次。
  //   - 開頁時是照「上一次的開關」先換的,bootstrap 確認(confirm)之前換過的字都記著原文,
  //     結果說不翻(stop)就還原。
  function startDomLayer(dict) {
    const SKIP = '.resultset, .item-popup, .itemPopupContainer, .item-mod, .itemName, .typeLine, .ptm-orig, '
      + '.profile-link, .character-name, script, style, textarea, [contenteditable="true"], [class*="pmz-"]';
    const own = (k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(dict, k) && typeof dict[k] === 'string' && dict[k] !== k;
    let observer = null;
    let stopped = false;
    let undo = []; // 確認前換過的字:{ 節點, 換之前, 換之後 };確認後設成 null,不再記
    function lookup(text) {
      if (own(text)) return dict[text];
      const m = /^\+\s*(.+)$/.exec(text);
      if (m && own(m[1])) return `+ ${dict[m[1]]}`;
      return null;
    }
    // ⚠ <body> 會帶我們的 class(pmz-hl-pseudo),命中 body / html 不算排除(同 result-ui.js)
    function skipped(el) {
      const hit = el?.closest?.(SKIP);
      return !!hit && hit.tagName !== 'BODY' && hit.tagName !== 'HTML';
    }
    function fixText(node) {
      const raw = node.nodeValue;
      const text = raw?.trim();
      if (!text || !/[A-Za-z]/.test(text)) return;
      const zh = lookup(text);
      if (zh == null || skipped(node.parentElement)) return;
      const at = raw.indexOf(text);
      const next = raw.slice(0, at) + zh + raw.slice(at + text.length);
      node.nodeValue = next;
      undo?.push({ node, raw, next });
    }
    function fixPlaceholder(el) {
      const ph = el.getAttribute('placeholder');
      if (!ph) return;
      const zh = lookup(ph.trim());
      if (zh == null || skipped(el)) return;
      el.setAttribute('placeholder', zh);
      undo?.push({ el, raw: ph, next: zh });
    }
    function apply(root) {
      if (stopped || !root || !onTradePage()) return;
      if (root.nodeType === 3) { fixText(root); return; }
      if (root.nodeType !== 1) return;
      if (root.hasAttribute?.('placeholder')) fixPlaceholder(root);
      for (const el of root.querySelectorAll?.('[placeholder]') ?? []) fixPlaceholder(el);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) fixText(n);
    }
    globalThis.__pmzUiDom = { lookup, apply };
    const handle = {
      apply,
      confirm() { undo = null; },
      stop() {
        stopped = true;
        observer?.disconnect();
        // 倒著還原:同一個節點換過兩次時要回到最早的原文。官網已經改掉的不動
        for (const u of (undo ?? []).reverse()) {
          if (u.node) { if (u.node.nodeValue === u.next) u.node.nodeValue = u.raw; }
          else if (u.el.getAttribute('placeholder') === u.next) u.el.setAttribute('placeholder', u.raw);
        }
        undo = null;
        delete globalThis.__pmzUiDom;
      },
    };
    function watch() {
      if (stopped) return;
      const pending = new Set();
      let timer = null;
      const flush = () => {
        timer = null;
        for (const n of pending) if (n.isConnected !== false) apply(n);
        pending.clear();
      };
      const queue = (n) => {
        if (!n) return;
        pending.add(n);
        if (!timer) timer = setTimeout(flush, 30);
      };
      observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'characterData') queue(m.target);
          else if (m.type === 'attributes') queue(m.target);
          else for (const n of m.addedNodes) queue(n);
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['placeholder'] });
      apply(document.body);
    }
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return handle;
    if (document.body) watch();
    else document.addEventListener('DOMContentLoaded', watch, { once: true });
    return handle;
  }
})();
