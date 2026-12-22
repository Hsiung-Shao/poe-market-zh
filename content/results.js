// document_end(isolated):搜尋結果頁即時翻譯。
// 詞綴翻譯兩條路徑,依序嘗試:
//   1. **官方 stat id**(主要)—— 官網在每條詞綴的 DOM 上帶
//      data-field="stat.<id>",直接取 id 查 statIdMap,再用該條的美服模板
//      建擷取正則抓出實際數值,填進中文模板。
//   2. 英文全句比對(後備)—— 把數值正規化成 # 查 statMap。
// 之所以以 id 為主:英文全句當鍵太脆弱,措辭、正負號、字面數字任一有出入
// 整條就翻不出來(實測命中率 59% vs id 法 95%)。抓不到 data-field 時
// 自動退回路徑 2,行為與加入 id 查表之前完全相同。
// 兩條路徑都查不到就保留原文(寧缺勿錯)。
// 翻譯採直接替換,英文原文放 title 屬性 hover 可查;popup 可開啟
// 「詞綴雙語顯示」(bilingualMods),改為在中文下方常駐英文原文小字
// (僅裝備詞綴;物品名/天賦卡不受此設定影響)。

(() => {
  if (globalThis.PMZ_LOCALE) return; // 官方語言頁只提供書籤與模糊搜尋(bootstrap.js)
  // 開發診斷 log:發佈打包(tools/pack.mjs)會把下行替換為 no-op,勿改動格式
  const dbg = (...a) => console.info(...a);

  // 本頁是哪一款遊戲。bootstrap.js(document_start,同一個 isolated world)已經算好
  // 並掛在 globalThis;**document_end 這個時點跨檔 globalThis 是可靠的**
  // (壞掉的只有 document_start 那一刻,見 bootstrap.js 的警語)。
  // 仍留一條自己算的備援 —— 萬一 bootstrap 因故沒跑起來,這裡不該跟著整支死掉。
  const GAME =
    globalThis.PMZ_GAME ??
    (/^\/trade2(\/|$)/.test(location.pathname) || /(^|\.)pathofexile2\.com$/.test(location.hostname) ? { id: 'poe2', label: 'PoE2' } : { id: 'poe1', label: 'PoE1' });
  if (!globalThis.PMZ_GAME) {
    console.warn('[PTM] bootstrap 沒有掛上 PMZ_GAME,結果列改用自算的遊戲別:', GAME.id);
  }
  const TAG = GAME.label;
  const IS_POE2 = GAME.id === 'poe2';
  // 站別(bootstrap.js 設;備援自算)。台服頁面本身就是中文 → 不翻
  const SITE = globalThis.PMZ_SITE ?? (/(^|\.)pathofexile\.tw$/.test(location.hostname) ? 'tw' : 'intl');
  // storage 鍵:PoE2 一律 `2` 後綴(與 shared/games.js、bootstrap.js 同一組)
  const K = IS_POE2
    ? { statMap: 'statMap2', statIdMap: 'statIdMap2', itemMap: 'itemMap2', uniqueMap: 'uniqueMap2', updated: 'updated2', passiveMap: 'passiveMap2' }
    : { statMap: 'statMap', statIdMap: 'statIdMap', itemMap: 'itemMap', uniqueMap: 'uniqueMap', updated: 'updated', passiveMap: 'passiveMap' };
  // ⚠ 這張表少一個鍵不會有任何人抗議:`K.漏掉的` 是 undefined,
  //   `chrome.storage.local.get([… , undefined])` 在實機直接拋 TypeError,
  //   init 的 catch 只印一行 warn —— **整支結果列翻譯靜默停擺**。
  //   2026-08-30 加 `updated` 時就這樣炸過一次,所以下面立刻自檢。
  for (const [name, key] of Object.entries(K)) {
    if (typeof key !== 'string' || !key) throw new Error(`[PTM] storage 鍵表缺 ${name}`);
  }

  // ── 官網 DOM 耦合點(改版時優先檢查這裡)──
  const SELECTORS = {
    resultsContainer: '.results',
    mod: '.item-mod',
    modText: '.lc.s',
    // 官方 stat id 的載體,是 .item-mod 的後代。實機結構(2026-07-28 實測):
    //   <div class="item-mod item-mod--explicit">
    //     <span data-field="stat.explicit.stat_3610535490" class="s lc">詞綴文字</span>
    //     <span class="lc l"><span class="d">[30]</span></span>   ← roll 範圍
    //     <span class="lc r"><span class="d">(≥53)</span></span>  ← 物品等級
    //   </div>
    // 帶 data-field 的那個 span 同時就是 .lc.s(class 順序無關),因此譯文
    // 寫回的目標與 id 的來源是同一個元素。
    modField: '[data-field^="stat."]',
    // 傭兵契約書(3.29)的技能區塊。與一般詞綴同為 .item-mod,但結構完全不同:
    //   <div class="item-mod item-mod--mercenary">
    //     <div><img class="lci"><span>技能名</span></div>
    //     <div><span>輔助名</span> ( <span>Tier 3</span> ) </div>
    //   </div>
    // 沒有 <br>、沒有 .lc.s、也沒有 data-field。依 <br> 切行的 modText 會把整塊
    // 黏成一串(實測「Elemental WeaknessIncreased Area of Effect (Tier 2)」),
    // 兩條既有路徑都必然落空,因此改走逐個名稱 span 的專用路徑。
    // 傭兵契約書是 PoE1 3.29 的東西;PoE2 沒有這個區塊,選擇器留著也不會命中
    mercenaryBlock: '.item-mod--mercenary',
    // PoE2 珠寶「配置某天賦」時卡片下方的天賦說明區(2026-09-24 活站實測):
    //   <div>(沒有任何 class)<span>天賦名</span><br>效果行<br>效果行</div>,一個天賦一個 div。
    //   對應官方 API 的 notableProperties。選擇器只是候選,真正認定在 passiveBlockName()。
    passiveBlock: IS_POE2 ? '.item-popup__content > div:not([class])' : null,
    // ── 物品名 ──
    // 兩款現在是**同一套**結構(PoE2 自 2026-08-26 實測;PoE1 於 2026-09-21 活站實測
    // 發現官網已換成同一套,舊的 `.itemName` 一個都不剩 —— 使用者回報 PoE1 基底名全英文):
    //   <div class="item-popup item-popup--unique …">
    //     <div class="item-popup__header …">
    //       <div class="item-popup__header-line">傳奇名 / 稀有名</div>
    //       <div class="item-popup__header-line">基底名</div>
    //   一張卡最多兩行,兩行各自查表(官方 items 的傳奇名與基底名本來就是兩個欄位)。
    // PoE1 的舊結構 `<div class="itemName"><span class="lc">名稱</span></div>` 仍留作
    // 後備:官網若分批上線或回滾,兩種都接得住。兩個選擇器不會同時命中同一個節點。
    // ⚠ 修這類問題時**不要**只看詞綴:詞綴走 `.item-mod`(兩版共用、一直沒壞),
    //   所以「詞綴有翻、名字沒翻」是改版的典型症狀,不是字典缺資料。
    itemName: IS_POE2 ? '.item-popup__header-line' : '.item-popup__header-line, .itemName .lc',
    // 天賦卡(星團珠寶/塗油)只有 PoE1 有。⚠ PoE1 改版後活站已找不到 `.notableProperty`
    //   (2026-09-21 以大型星團珠寶實測:天賦內容改成一般的 `.item-mod--enchant` 行,
    //   走詞綴路徑照樣有翻)。選擇器留著:沒命中就不做事,官網回滾時仍接得住。
    notable: IS_POE2 ? null : '.notableProperty',
    notableTitle: '.colourAugmented',
    notableDesc: '.lc',
    // 傳奇卡的根節點。同一個英文可以既是基底/寶石名又是傳奇名
    // (`Briarpatch` = 寶石「荊棘叢」+ 傳奇靴「薔薇眼罩」,台服 trade2 兩者都證實),
    // 一張扁平表分不出來 —— 靠卡片自己的 BEM 修飾字判角色。
    // PoE1 改版後同樣有這個修飾字;PoE1 沒有獨立的傳奇名表(uniqueMap 是空的),
    // 查不到會退回 itemMap,行為與改版前相同。
    uniqueCard: '.item-popup--unique',
    // 價格的通貨名(`1x Orb of Alchemy`)與 PoE2 的賦予技能行(`Grants Skill: Level 2 Bone Blast`,不是 .item-mod)
    priceName: '.price .currency-text',
    skillLine: '.item-popup__content > [data-field^="stat.skill."]',
    // 阿茲瓦特史記的房間行(見 translateRoomLine);其他物品的附加屬性行也會命中,查不到就不動
    roomLine: IS_POE2 ? null : '.item-popup__property--additional > .lc',
  };

  // 與 bg/translation.js 的正規化規則一致(不含正負號)
  const NUM_RE = /\d+(?:\.\d+)?/g;
  // 負數 roll 用(如 Players have -12% to all maximum Resistances):
  // 模板以 #% 表示、值域為負,查詢與回填需把負號一起吸進 #
  const SIGNED_NUM_RE = /-?\d+(?:\.\d+)?/g;
  const DEBOUNCE_MS = 100;
  // 「譯文殘留英文原文」的取樣上限(見 translateModElement 的說明)
  const DIRTY_SCAN_LIMIT = 40;

  const state = {
    statMap: null,
    statIdMap: null, // { [statId]: { en, zh, src } },依官方 stat id 查表
    itemMap: null, // 基底名 / 寶石名
    uniqueMap: null, // 傳奇名(獨立一張,見 SELECTORS.uniqueCard 的說明)
    passives: null, // { clusterJewel, passivesNotable }(PoE1 專屬)
    passiveMap: null, // 天賦名英→繁(PoE2 天賦說明區,ggpk2.json 的 passives)
    bilingualMods: false, // 詞綴雙語顯示(中文下附英文原文小字)
  };

  // 診斷統計(打包後 dbg 為 no-op,只剩極少量計數;可在 console 打
  // __ptmResults() 看目前這批結果的翻譯命中狀況)
  const stat = {
    seen: 0, byId: 0, byText: 0, miss: 0, dirty: 0,
    noField: 0, // 有 .item-mod 但抓不到 data-field(官網改版的警訊)
    reattach: 0, // 結果容器被 SPA 重建後重新掛載監聽的次數
    merc: 0, mercMiss: 0, // 傭兵契約書:譯出的名稱數 / 查無的名稱數
    passive: 0, passiveLineMiss: 0, // 天賦說明區:譯出的天賦數 / 查不到而保留英文的效果行
    mercMissSamples: [],
    missSamples: [], dirtySamples: [],
  };

  function fillTemplate(zhTpl, nums) {
    let i = 0;
    return zhTpl.replace(/#/g, () => nums[i++] ?? '#');
  }

  // ── 依官方 stat id 翻譯 ──
  const STAT_FIELD_PREFIX = 'stat.'; // data-field="stat.explicit.stat_123" → explicit.stat_123
  const REGEX_ESCAPE = /[.*+?^${}()|[\]\\]/g;
  // increased/reduced 與 more/less 是**同一個 stat id 的兩種型態**,官方模板
  // 只會給其中一種。原文與模板不同態時必須兩邊同步互換,否則會把「增加」
  // 譯成「減少」—— 語意完全相反。中文側找不到對應詞就放棄 id 路徑,
  // 交給英文全句比對(它用的是精確原文,不會譯反)。
  // 測試用一律非全域 —— /g 正則的 .test() 會保留 lastIndex,同一個物件重複
  // 呼叫會時真時假。替換才用 /g。
  const SYMMETRY = [
    { want: /\bincreased\b/i, has: /\breduced\b/i, swap: /\breduced\b/gi, to: 'increased', zhHas: '減少', zhTo: '增加' },
    { want: /\breduced\b/i, has: /\bincreased\b/i, swap: /\bincreased\b/gi, to: 'reduced', zhHas: '增加', zhTo: '減少' },
    { want: /\bmore\b/i, has: /\bless\b/i, swap: /\bless\b/gi, to: 'more', zhHas: '更少', zhTo: '更多' },
    { want: /\bless\b/i, has: /\bmore\b/i, swap: /\bmore\b/gi, to: 'less', zhHas: '更多', zhTo: '更少' },
  ];

  function applySymmetry(text, enTpl, zhTpl) {
    for (const s of SYMMETRY) {
      // 原文是 want 態、模板是 has 態(且不含 want)才需要互換
      if (!s.want.test(text) || !s.has.test(enTpl) || s.want.test(enTpl)) continue;
      if (!zhTpl.includes(s.zhHas)) return null; // 中文找不到對應詞,不冒險譯反
      return { en: enTpl.replace(s.swap, s.to), zh: zhTpl.split(s.zhHas).join(s.zhTo) };
    }
    return { en: enTpl, zh: zhTpl };
  }

  // ── 寬鬆比對(2026-09-08):官方 API 的模板與遊戲實際印出來的字有三種固定差異 ──
  //   1. 空白:模板「Adds Ritual Altars to a Map \n# use remaining」換行前多一個空白,
  //      畫面沒有(modText 逐行 trim 過)。模板每行也 trim,空白一律當 \s+。
  //   2. 單複數:模板寫 # 後面的計數名詞單數(# use / # second / # Charge),畫面依數值
  //      印 uses / seconds / Charges。只放寬**緊接在 # 後面那個詞**,其餘一字不差。
  //   3. 括號尾綴:模板「#% increased Gold found in Map (Gold Piles)」的括號是交易站
  //      的消歧義註記,畫面只印前半;中文模板的「（金幣堆）」同樣要拿掉。先試原樣,
  //      原樣比不中才剝尾綴(與 (Local) 同一套處理,見 lookupById)。
  //   這三種都是**同一條模板的形態變化**,不是拿相似句子猜翻譯;數值仍由模板界定。
  const TAIL_PAREN_EN = /\s*\([^()]*\)\s*$/;
  const TAIL_PAREN_ZH = /\s*[(（][^()（）]*[)）]\s*$/;
  const lineTrim = (s) => String(s ?? '').split('\n').map((l) => l.trim()).join('\n');

  // # 後面緊接的那個英文詞:允許 word / words / wordes 三態(模板本身是哪一態都行)
  function pluralAlternatives(word) {
    const forms = new Set([word]);
    if (/s$/i.test(word)) {
      forms.add(word.replace(/s$/i, ''));
      if (/es$/i.test(word)) forms.add(word.replace(/es$/i, ''));
    } else {
      forms.add(`${word}s`);
      forms.add(`${word}es`);
    }
    return [...forms];
  }

  const anyPlural = (word) =>
    `(?:${pluralAlternatives(word).map((w) => w.replace(REGEX_ESCAPE, '\\$&')).join('|')})`;

  // allWords:把**每個**英文詞都放寬單複數,而不是只放寬 `#` 後面那一個。
  // 只有字面數值槽位那條路徑會開(見 literalSlot):數值原本寫死在模板裡,
  // 跟著它變複數的名詞未必緊接在槽位後面 ——「Expeditions contain 1 Vaal Relic」
  // 變的是 Relic,而槽位後面第一個詞是 Vaal。開這個旗標的前提是**模板已由
  // 官方 stat id 指定**,比對對象只有這一條,不是拿相似句子猜翻譯。
  function buildPattern(enTpl, { allWords = false } = {}) {
    // 先切成「# / 其他」兩種片段,對非 # 片段轉義,# 變捕獲群組
    const parts = lineTrim(enTpl).split('#');
    let out = '';
    for (let i = 0; i < parts.length; i++) {
      let seg = parts[i].replace(REGEX_ESCAPE, '\\$&');
      if (allWords) {
        seg = seg.replace(/[A-Za-z]+/g, (word) => anyPlural(word));
      } else if (i > 0) {
        // 緊接在 # 後面的第一個英文詞放寬單複數(只有 i > 0 的片段才在 # 後面)
        seg = seg.replace(/^(\s+)([A-Za-z]+)\b/, (_m, sp, word) => `${sp}${anyPlural(word)}`);
      }
      // 空白一律 \s+;換行兩側允許空白
      seg = seg.replace(/\n/g, '\\s*\\n\\s*').replace(/ +/g, '\\s+');
      out += (i > 0 ? '(\\S+)' : '') + seg;
    }
    return out;
  }

  function renderWith(text, en, zh, opts) {
    let m;
    try {
      m = new RegExp(`^${buildPattern(en, opts)}$`).exec(text);
    } catch (_) {
      return null; // 模板轉不成合法正則就放棄,交給後備路徑
    }
    if (!m) return null;
    let i = 1;
    return zh.replace(/#/g, () => m[i++] ?? '#');
  }

  // ── 字面數值槽位(2026-09-19)──
  // 官方 API 有一整類模板**把數值寫死成字面量**而不是 `#`:
  //   `Expeditions contain 1 Vaal Relic in Map` / 「地圖中的探險含有1個瓦爾遺物」
  // 但這條詞綴實際值域是 1~2,物品印出來的是
  //   `Expeditions contain 2 Vaal Relics in Map`
  // 拿模板原樣組擷取正則永遠比不中(字面 1 對不上 2,Relic/Relics 還差一個 s,
  // 而單複數放寬只套用在 `#` 後面那個詞)。live API 實測兩服**各只有這一個 id**,
  // 沒有 1 / 2 各一條可查,所以不是查表查錯,是模板本身沒有槽位。
  //
  // 作法:英文模板恰有一個數值、中文模板也恰有同一個數值時,把兩邊那一個換成
  // `#`,交給既有的 renderWith 走正常流程(順帶得到 `#` 後那個詞的單複數放寬)。
  //
  // ⚠ 只在原樣比對失敗後才跑 —— 既有命中一律優先,固定值的模板
  //   (`Skills reserve 50% less Spirit` 這種)原樣就會中,走不到這裡。
  // ⚠ 「恰一個」是硬性條件:多個數值時中英語序不保證一致,換了就是位置對位,
  //   會把值填到錯的格子。兩邊本來就帶 `#` 的模板也一律不碰(新增槽位會讓
  //   既有 `#` 的填入順序錯位)。
  // ⚠ 兩代模板不共用(statMap / statMap2、ggpk.json / ggpk2.json、
  //   /api/trade 與 /api/trade2 各自獨立,實測 1,109 個共用 id 裡有 463 個
  //   文字不同)。這裡只換「當前這條詞綴自己的模板」裡的字面值,
  //   不會拿另一代的模板來湊。
  function literalSlot(en, zh) {
    if (en.includes('#') || zh.includes('#')) return null;
    const enNums = en.match(NUM_RE) ?? [];
    if (enNums.length !== 1) return null;
    const n = enNums[0];
    // 中文側以**數值 token** 比對(不是子字串):否則模板裡的 `12` 會被當成
    // 含有 `1`,換出來的槽位落在半個數字上
    const zhNums = zh.match(NUM_RE) ?? [];
    if (zhNums.filter((x) => x === n).length !== 1) return null;
    const swap = (s) => s.replace(NUM_RE, (m) => (m === n ? '#' : m));
    return { en: swap(en), zh: swap(zh) };
  }

  // ── 冠詞當數值(2026-12-19 使用者回報:裂痕碑牌)──
  // 另一類模板把「1」寫成冠詞,官方同樣只給這一個 id:
  //   `… in Map spawn an additional Rare Monster when Stabilised` / 「…生成一名額外稀有怪物」
  // 物品印的卻是 `spawn 3 additional Rare Monsters`。英文恰有一個 `a/an additional`、
  // 中文恰有一個「一+量詞」或單獨的 1 時,把兩邊那一格換成 `#`。
  // 中文有兩個以上候選就放棄(無從判定哪個是數量),保留英文。
  const ARTICLE_EN_RE = /\ban?(?= (?:additional|extra)\b)/gi;
  const COUNTED_EN_RE = /(?:^|\s)\d+ (?:additional|extra)\b/i;
  const ONE_ZH_RE = /(?<![\d.])1(?![\d.]|\s*%)|(?<![其任同每唯])一(?=[個名隻道次波座張群支枚顆秒層件條位團滴具])/g;
  function articleSlot(text, en, zh) {
    if (!COUNTED_EN_RE.test(text) || en.includes('#') || zh.includes('#')) return null;
    if ((en.match(ARTICLE_EN_RE) ?? []).length !== 1) return null;
    if ((zh.match(ONE_ZH_RE) ?? []).length !== 1) return null;
    return { en: en.replace(ARTICLE_EN_RE, '#'), zh: zh.replace(ONE_ZH_RE, '#') };
  }

  // 用美服模板當擷取正則:轉義正則特殊字元後,把 # 換成捕獲群組。
  // 比「數值→#」穩健 —— 正負號與字面數字(如 per 100 maximum Mana 的
  // 100)都由模板自己界定,不會被誤當成待填的數值。
  // 純函式,離線可測(見 tools/verify-statid.mjs)。
  function renderStat(text, enTpl, zhTpl) {
    const sym = applySymmetry(text, enTpl, zhTpl);
    if (!sym) return null;
    // 候選模板依序試,先原樣、再剝括號尾綴,最後才把字面數值當槽位
    const forms = [sym];
    // 括號尾綴:英文模板有、畫面沒有 → 兩邊一起剝掉再比(中文沒有對應括號就不剝)
    if (TAIL_PAREN_EN.test(sym.en) && !TAIL_PAREN_EN.test(text) && TAIL_PAREN_ZH.test(sym.zh)) {
      forms.push({ en: sym.en.replace(TAIL_PAREN_EN, ''), zh: sym.zh.replace(TAIL_PAREN_ZH, '') });
    }
    for (const f of forms) {
      const out = renderWith(text, f.en, f.zh);
      if (out) return out;
    }
    // 最後才試字面數值與冠詞槽位:整段單複數放寬只在這一步開(見 buildPattern 的 allWords)
    for (const f of forms) {
      for (const slotted of [literalSlot(f.en, f.zh), articleSlot(text, f.en, f.zh)]) {
        if (!slotted) continue;
        const out = renderWith(text, slotted.en, slotted.zh, { allWords: true });
        if (out) return out;
      }
    }
    return null;
  }

  function lookupById(mod, text) {
    if (!state.statIdMap) return null;
    let el = null;
    if (mod.matches?.(SELECTORS.modField)) {
      el = mod;
    } else {
      const found = mod.querySelectorAll(SELECTORS.modField);
      // 一個 .item-mod 底下出現多個 stat id 時無從判定這段文字屬於哪一個,
      // 直接放棄 id 路徑交給文字比對,不猜
      if (found.length === 1) el = found[0];
    }
    const field = el?.getAttribute('data-field');
    if (!field) { stat.noField++; return null; }
    const hit = state.statIdMap[field.slice(STAT_FIELD_PREFIX.length)];
    if (!hit) return null;
    if (hit.order) {
      // 中英文數值順序相反(ggpk2.json 的 statById):先照英文順序抓出數值,再依 order 填進中文
      const nums = renderStat(text, hit.en, hit.order.map(() => '#').join('\u0001'))?.split('\u0001');
      return nums ? fillTemplate(hit.zh, hit.order.map((i) => nums[i])) : null;
    }
    const direct = renderStat(text, hit.en, hit.zh);
    if (direct) return direct;
    // ⚠ `(Local)` 是**交易站篩選清單**的消歧義後綴,物品那一行根本不會印它
    //   (「只影響這件裝備本身」的詞綴另發一個 id,文字與全域版一模一樣)。
    //   拿帶後綴的模板去組擷取正則 → `^(\S+) to Accuracy Rating \(Local\)$` ——
    //   對上畫面的「+143 to Accuracy Rating」永遠比不中,整條退回文字路徑,
    //   而文字路徑的鍵同樣帶後綴,也落空 → **完全沒翻**。
    //   受影響的正好是最常見的四個(命中值/護甲值/閃避值/最大能量護盾),
    //   因為它們帶 `+` 號;沒有 `+` 的(增加 #% 攻擊速度)剛好被文字路徑救回來,
    //   所以看起來像「只有幾條沒翻」而不像系統性缺陷(使用者 2026-08-26 回報)。
    //   ⚠ 先試沒剝的再試剝過的:萬一哪天官網真的把後綴印出來,原路徑仍會先命中。
    return renderStat(text, stripLocal(hit.en), stripLocalZh(hit.zh));
  }

  // 台服對應的後綴是「 (部分)」(PoE2 的 US 端 9 個相異 (Local) 模板,台服 8 個是
  // 這個形態、1 個未翻;PoE1 有 20 條)。全形括號一併吃掉,官方兩種都出現過。
  const LOCAL_EN_RE = /\s*\(Local\)\s*$/;
  const LOCAL_ZH_RE = /\s*[(（]部分[)）]\s*$/;
  const stripLocal = (s) => String(s ?? '').replace(LOCAL_EN_RE, '');
  const stripLocalZh = (s) => String(s ?? '').replace(LOCAL_ZH_RE, '');

  // 回傳 { tpl, numRe }:命中的中文模板與應使用的數值抓取規則
  function lookupStat(text, map = state.statMap) {
    const key = text.replace(NUM_RE, '#');
    let tpl = map[key] ?? map[`${key} (Local)`];
    if (tpl) return { tpl, numRe: NUM_RE };
    const signedKey = text.replace(SIGNED_NUM_RE, '#');
    tpl = map[signedKey] ?? map[`${signedKey} (Local)`];
    if (tpl) return { tpl, numRe: SIGNED_NUM_RE };
    // 多行模板的鍵可能帶「換行前空白」(字典側 bg/translation.js 建置時已補 lineTrim 別名,
    // 這裡再從畫面側試一次:畫面文字 trim 過,鍵可能沒有)
    if (key.includes('\n')) {
      const t = lineTrim(key);
      tpl = map[t] ?? map[`${t} (Local)`];
      if (tpl) return { tpl: lineTrim(tpl), numRe: NUM_RE };
    }
    return null;
  }

  // 依 <br> 把元素內容切成「行 → 該行的文字節點」。官網會把詞綴文字拆進
  // 巢狀元素(強調色的數值等),所以必須走訪所有後代文字節點,只看直接子節點
  // 會漏掉包在子元素裡的片段 —— 那正是譯文與殘留英文黏成一行的原因。
  function textLines(el) {
    const lines = [[]];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      if (node.nodeName === 'BR') lines.push([]);
      else if (node.nodeType === Node.TEXT_NODE) lines[lines.length - 1].push(node);
      node = walker.nextNode();
    }
    return lines;
  }

  // 多行詞綴(如征服者壁壘)在字典中是以 \n 分隔的合併模板;
  // textContent 會把 <br> 兩側直接黏在一起,故依行重建
  const linesText = (lines) =>
    lines.map((nodes) => nodes.map((n) => n.textContent).join('').trim()).join('\n').trim();
  const modText = (el) => linesText(textLines(el));

  // ── 官網沿用節點重繪(2026-11-12 使用者回報:History 面板換選物品後「舊中文+新英文」黏成一行)──
  // HistoryPanel 的物品卡沒有 key,換選物品時 Vue **沿用同一批節點**只改內容(官網實測 + 原始碼):
  //   詞綴 → 對內層 <span> 重設 innerHTML(換掉文字節點);物品名 → 重設 textContent。
  // 我們的譯文寫在 Vue fragment 的錨點(空文字節點)上,Vue 永遠不碰它 → 舊中文留著、新英文
  // 接在後面,而 data-ptm-done 還在所以不會重翻。
  // 作法:記下每個寫過的文字節點;已翻元素裡出現「不是我們寫的字」= 官網重繪過 → 撤回重翻。
  const mine = new WeakMap(); // 文字節點 → { orig: 官網原文, wrote: 我們寫入的值 }
  function writeText(node, value) {
    mine.set(node, { orig: node.data, wrote: value });
    if (node.data !== value) node.data = value;
  }
  // 元素底下官網的文字節點(雙語英文小字 .ptm-orig 是我們自己的,不算)
  function hostTexts(el) {
    const out = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentNode.className !== 'ptm-orig') out.push(n);
    }
    return out;
  }
  // 把現有文字記成「看過了」(查無翻譯而保留英文的也要記,否則每次都被當成重繪)
  const seal = (nodes) => nodes.forEach((n) => mine.has(n) || mine.set(n, { orig: n.data, wrote: n.data }));
  const redrawn = (el) => hostTexts(el).some((n) => {
    const rec = mine.get(n);
    return rec ? n.data !== rec.wrote : n.data.trim() !== '';
  });
  // 撤回我們寫過的字:官網沒動到的節點還原成原文(它眼中那一行沒變),動過的已是新原文
  function unwrite(el) {
    el.querySelectorAll('.ptm-orig').forEach((n) => n.remove());
    for (const n of hostTexts(el)) {
      const rec = mine.get(n);
      if (rec && n.data === rec.wrote) n.data = rec.orig;
      mine.delete(n);
    }
  }

  // 翻譯結果寫回:**非破壞性**逐行替換 —— 結果列由官網 Vue 渲染,
  // 清空重建/增刪節點會讓 Vue 的 virtual DOM 與實際 DOM 不符,重繪時
  // diff 中斷,整個結果區卡死(卡 Searching)。只改既有文字節點的內容、
  // 保留 <br> 與節點結構:每行第一個文字節點寫入整行譯文,同行其餘
  // 文字節點清空(節點保留)。
  function setModText(el, zh, lines = textLines(el)) {
    const zhLines = zh.split('\n');
    lines.forEach((nodes, i) => {
      if (!nodes.length) return;
      writeText(nodes[0], zhLines[i] ?? '');
      // 同行其餘節點清空(節點保留,不增刪)—— 未清乾淨就會殘留英文接在譯文後面
      for (let k = 1; k < nodes.length; k++) writeText(nodes[k], '');
    });
  }

  // ── 傭兵契約書(3.29)──
  // 官方交易 API 有 `mercenary.*` 這組條目(兩服各 534 條、依 id 完全對接),
  // 但結果列的 DOM **不帶 data-field**,拿不到 id,只能以英文名反查。
  // API 的條目文字含階級後綴(`Greater More Duration (Tier 3)` /
  // 「高階更多持續時間 (階級 3)」),而畫面上名稱與階級是**分開兩個元素**,
  // 所以建表時把兩邊的後綴都剝掉,只留名稱本體;
  // 「(Tier N)」那段由官網自己查 `__['Tier {tier}']` 翻(見 page/ui-strings.js)。
  const MERC_ID_PREFIX = 'mercenary.';
  const TIER_EN_RE = /\s*\(Tier\s*\d+\)\s*$/;
  const TIER_ZH_RE = /\s*[(（]階級\s*\d+[)）]\s*$/;

  // 純函式,離線可測(tools/verify-mercenary.mjs)
  function buildMercenaryNames(statIdMap) {
    const map = new Map();
    for (const [id, v] of Object.entries(statIdMap ?? {})) {
      if (!id.startsWith(MERC_ID_PREFIX)) continue;
      const en = String(v?.en ?? '').replace(TIER_EN_RE, '').trim();
      const zh = String(v?.zh ?? '').replace(TIER_ZH_RE, '').trim();
      // en === zh 代表官方那筆根本沒翻,收進來只會讓 hover 原文變成中文
      if (!en || !zh || en === zh) continue;
      map.set(en, zh);
    }
    return map;
  }

  let mercNames = null;
  function mercenaryNames() {
    if (!mercNames) mercNames = buildMercenaryNames(state.statIdMap);
    return mercNames;
  }

  // 階級那段官網走的是**新版 Vue3 的 gettext i18n**(`catalog[lang]...`),
  // 而它在英文站是 `lang === defaultLang → 直接回原文`,連查表都不做 ——
  // 也就是說塞進 page/ui-strings.js 的 `__` 字典完全沒有作用,只能在這裡翻。
  // 「階級 N」是官方用詞:台服 trade API 的傭兵條目即為「… (階級 3)」。
  // 純函式,離線可測。
  const TIER_TEXT_RE = /^Tier\s*(\d+)$/;
  function tierText(text) {
    const m = TIER_TEXT_RE.exec(String(text ?? '').trim());
    return m ? `階級 ${m[1]}` : null;
  }

  function translateMercenary(mod) {
    const names = mercenaryNames();
    if (!names.size) return;
    // 逐個 span 比對:技能名與輔助名各自一個 span,階級那個 span 內容是
    // 「Tier 3」不在表內,自然略過,不必特別排除
    mod.querySelectorAll('span').forEach((span) => {
      const text = modText(span);
      if (!text) return;
      // 階級:自己翻,不進名稱表也不算命中/漏譯
      const tier = tierText(text);
      if (tier) { setModText(span, tier); return; }
      const zh = names.get(text);
      if (!zh) {
        if (stat.mercMissSamples.length < 5) {
          stat.mercMiss++;
          stat.mercMissSamples.push(text.slice(0, 50));
        }
        return;
      }
      setModText(span, zh);
      stat.merc++;
      if (state.bilingualMods) {
        // 英文原文要掛在**整行的容器**上,不能 append 進 span:span 是行內元素,
        // 塞 block 進去會把同一行後面的「(階級 N)」擠到下一行(使用者實測回報)
        const line = span.parentElement ?? span;
        const orig = document.createElement('div');
        orig.className = 'ptm-orig';
        orig.style.cssText = 'font-size:var(--pmz-orig-size,11px);color:#7a6f5a;line-height:1.3;';
        orig.textContent = text;
        line.appendChild(orig);
      } else {
        span.title = text;
      }
    });
  }

  // ── 阿茲瓦特史記的房間清單(2026-11-18 使用者回報:卡片上整串房間都是英文)──
  // 實機結構(2026-11-18 活站):每行一個 .item-popup__property--additional,沒有 data-field:
  //   <div class="item-property item-popup__property item-popup__property--additional">
  //     <span class="lc" type="49"><span>Doryani's Institute (Tier 3)</span></span></div>
  //   段落標題(Open Rooms: / Obstructed Rooms:)同形,只是 .lc 沒有 type。
  // 房間名取自遊戲檔 incursionrooms.Name(GGPK 3.30.0,85 個);標題是 clientstrings 的
  //   ItemDescriptionIncursionAccessibleRooms / ItemDescriptionIncursionInaccessibleRooms。
  // ⚠ 不用交易站詞綴「有房間:X」那 86 條:兩服的清單都還停在 3.29,缺 3.30 的新房間
  //   (Cradle of Creation、Royal Forge…)。兩邊都有的 80 個房間裡 78 個譯名相同,
  //   Vault(台服「寶藏庫」)與 Strongbox Chamber(台服「寶箱之殿」)不同,這裡用遊戲內的。
  // shortcut: 房間名寫死在這裡,改版新增的房間會維持英文;房間再變動時改由 data/ggpk.json 出貨。
  const ROOM_HEADERS = { 'Open Rooms:': '開啟房間：', 'Obstructed Rooms:': '受阻的房間：' };
  const ROOMS = {
    'Anomaly Research Lab': '異常研究所', Antechamber: '神殿前院', 'Apex of Ascension': '祭祀之巔', 'Apex of Atzoatl': '阿茲瓦特之巔',
    'Arena of Valour': '傳說對決', "Armourer's Workshop": '裝甲磨坊', Armoury: '軍械庫', 'Atlas of Worlds': '異界輿圖',
    'Automaton Lab': '自運研究所', 'Banquet Hall': '神殿宴會場', Barracks: '軍隊憩所', 'Breach Containment Chamber': '裂痕異域室',
    'Catalyst of Corruption': '腐敗孳生室', Cellar: '神殿地窖', 'Chamber of Iron': '鋼鍛之室', Chasm: '神殿裂口', Cloister: '神殿廟',
    'Conduit of Lightning': '雷霆導管', 'Corruption Chamber': '腐敗之室', 'Court of Sealed Death': '封亡院庭',
    'Cradle of Creation': '創造之搖籃', 'Crucible of Flame': '烈焰熔爐', 'Cultivar Chamber': '培育秘室',
    'Defense Research Lab': '禦防研究所', 'Demolition Lab': '拆除庫', 'Department of Thaumaturgy': '魔法部',
    "Doryani's Institute": '多里亞尼之院', 'Engineering Department': '工程部', Entrance: '入室', 'Explosives Room': '彈藥庫',
    Factory: '瓦爾工廠', 'Flame Workshop': '獄炎磨坊', "Gemcutter's Workshop": '刻石磨坊', 'Glittering Halls': '閃耀聖殿',
    'Grand Reactor': '宏偉反應爐', Guardhouse: '衛兵房', 'Hall of Champions': '冠軍聖殿', 'Hall of Heroes': '英雄之殿',
    'Hall of Legends': '神話之殿', 'Hall of Locks': '千鎖殿堂', 'Hall of Mettle': '勇氣之殿', 'Hall of Offerings': '獻祭殿堂',
    'Hall of War': '戰爭聖殿', Halls: '神殿殿堂', Hatchery: '孵化室', 'House of the Others': '異者居所',
    'Hurricane Engine': '颶風引擎室', 'Hybridisation Chamber': '異種之域', "Jeweller's Workshop": '寶匠磨坊',
    'Jewellery Forge': '珠寶冶煉室', 'Lightning Workshop': '風雷磨坊', 'Locus of Corruption': '腐敗之地',
    'Museum of Artefacts': '文物展館', 'Office of Cartography': '製圖研製室', Passageways: '神殿通道', Pits: '神殿舊窖',
    'Poison Garden': '監獄花園', 'Pools of Restoration': '治癒之泉', 'Royal Forge': '皇家熔爐', 'Sacrificial Chamber': '獻祭之室',
    "Sadist's Den": '虐狂之巢', 'Sanctum of Immortality': '不朽聖殿', 'Sanctum of Unity': '統領聖殿',
    'Sanctum of Vitality': '活力聖殿', 'Shrine of Empowerment': '恩賜神殿', 'Shrine of Unmaking': '毀滅神殿',
    'Sparring Room': '格鬥場', 'Storage Room': '儲物室', 'Storm of Corruption': '腐敗風暴', 'Strongbox Chamber': '保險箱之殿',
    "Surveyor's Study": '研究書房', 'Tempest Generator': '暴雷發電室', 'Temple Defense Workshop': '神殿禦防室',
    'Temple Nexus': '死神靈殿', Tombs: '神殿陵寢', 'Torment Cells': '磨難牢房', 'Torture Cages': '拷刑大牢', 'Toxic Grove': '劇毒果園',
    'Trap Workshop': '陷阱磨坊', Treasury: '祕寶庫', Tunnels: '神殿地道', Vault: '藏寶庫', Warehouses: '倉庫間',
    'Wealth of the Vaal': '瓦爾聚寶庫', Workshop: '工作坊',
  };
  const ROOM_RE = /^(.+?)(?:\s*\(Tier\s*(\d+)\))?$/;
  // 純函式,離線可測(test/incursion-rooms.test.mjs):不是房間行回 null
  function roomText(text) {
    const t = String(text ?? '').trim();
    if (Object.hasOwn(ROOM_HEADERS, t)) return ROOM_HEADERS[t];
    const m = ROOM_RE.exec(t);
    if (!m || !Object.hasOwn(ROOMS, m[1])) return null;
    return m[2] ? `${ROOMS[m[1]]} (階級 ${m[2]})` : ROOMS[m[1]];
  }

  function translateRoomLine(el) {
    if (el.dataset.ptmDone) {
      if (!redrawn(el)) return;
      unwrite(el); // 官網沿用節點換了內容(同 translateModElement)
      el.removeAttribute('title');
    }
    const lines = textLines(el);
    const text = linesText(lines);
    seal(lines.flat());
    el.dataset.ptmDone = '1';
    const zh = roomText(text);
    if (!zh) return;
    setModText(el, zh, lines);
    if (state.bilingualMods) {
      const orig = document.createElement('div');
      orig.className = 'ptm-orig';
      orig.style.cssText = 'font-size:var(--pmz-orig-size,11px);color:#7a6f5a;line-height:1.3;';
      orig.textContent = text;
      el.appendChild(orig);
    } else {
      el.title = text; // 英文原文 hover 可查
    }
  }

  // 已翻的 .item-mod 裡我們實際寫字的那一層(傭兵區塊是整塊)
  const modTextEl = (mod) =>
    (mod.matches?.(SELECTORS.mercenaryBlock) ? mod : mod.querySelector(SELECTORS.modText) ?? mod);

  function translateModElement(mod) {
    const merc = mod.matches?.(SELECTORS.mercenaryBlock);
    const el = modTextEl(mod);
    if (mod.dataset.ptmDone) {
      if (!redrawn(el)) return;
      // 官網沿用這個節點換了內容:撤掉上一件物品的譯文與 hover 原文再重翻
      unwrite(mod);
      (merc ? mod.querySelectorAll('span[title]') : [el]).forEach((t) => t.removeAttribute('title'));
      delete mod.dataset.ptmDone;
    }
    // 傭兵區塊要在既有邏輯之前攔下:它同樣是 .item-mod,但整塊沒有 <br>,
    // 走既有路徑只會把整塊黏成一串然後算成「查無」
    if (merc) {
      translateMercenary(mod);
      seal(hostTexts(mod));
      mod.dataset.ptmDone = '1';
      return;
    }
    const lines = textLines(el);
    const text = linesText(lines);
    if (!text) return;
    seal(lines.flat());
    stat.seen++;
    // 主要路徑:官方 stat id;失敗才退回英文全句比對
    let zh = lookupById(mod, text);
    if (zh) stat.byId++;
    else {
      const hit = state.statMap ? lookupStat(text) : null;
      if (hit) {
        stat.byText++;
        zh = fillTemplate(hit.tpl, text.match(hit.numRe) ?? []);
      }
    }
    if (!zh) {
      stat.miss++;
      if (stat.missSamples.length < 5) stat.missSamples.push(text.slice(0, 70));
    }
    if (zh) {
      setModText(el, zh, lines);
      // 譯文寫回後若元素裡還殘留英文原文,代表官網把文字拆進了我們沒清到的
      // 結構(中英會黏成一行)。這是使用者回報過的症狀,留樣本供比對。
      // ⚠ 這個檢查會**再走一次 TreeWalker**,等於每條詞綴多付 1/3 的走訪成本。
      //   它只是為了留診斷樣本 —— 症狀是結構性的,前幾十條看不到就不會有,
      //   對整批全掃拿不到任何多的資訊。只對前 DIRTY_SCAN_LIMIT 條取樣。
      if (stat.seen <= DIRTY_SCAN_LIMIT) {
        const after = modText(el);
        if (after !== zh) {
          stat.dirty++;
          if (stat.dirtySamples.length < 3) {
            stat.dirtySamples.push({ 期望: zh.slice(0, 50), 實際: after.slice(0, 80), html: el.innerHTML.slice(0, 200) });
          }
        }
      }
      if (state.bilingualMods) {
        // 雙語模式:中文下方常駐英文原文小字(lite 版不掛 css,樣式 inline)
        const orig = document.createElement('div');
        orig.className = 'ptm-orig';
        orig.style.cssText = 'font-size:var(--pmz-orig-size,11px);color:#7a6f5a;line-height:1.3;';
        orig.textContent = text;
        el.appendChild(orig);
      } else {
        el.title = text; // 英文原文 hover 可查
      }
    }
    mod.dataset.ptmDone = zh ? '1' : '0'; // '0' = 查無,新資料到了要再試(見 onTablesUpdated)
  }

  // ── PoE2 天賦說明區(2026-09-24 使用者回報:「妄想症」鑽石底下整塊英文)──
  // 珠寶/詞綴「配置 X」時,卡片下方會列出那個天賦的名字與效果:
  //   <div><span>Zarokh's Gift</span><br>Sinister Jewel Socket</div>
  // 天賦名查 passiveMap(GGPK passiveskills.Name),效果行走與詞綴相同的 statMap 模板。
  //
  // 純函式,離線可測(verify-poe2 G 段):給英文天賦名與各效果行,回傳要寫回的中文;
  // 天賦名查不到回 null(整塊不動 —— 不是天賦說明區,或是撞名不收的天賦)。
  // 效果行查不到的那一行是 null(保留英文,不湊半中半英)。
  // ⚠ GGPK 有跨兩行的模板(`…if you've\nDeflected no Hits Recently`),畫面上是兩行 —— 單行查不到
  //   就試「這行 + 下一行」,中文模板同樣以 \n 分兩行寫回。
  function planPassiveBlock(nameEn, lines, passiveMap = state.passiveMap, statMap = state.statMap) {
    const name = passiveMap?.[nameEn];
    if (!name) return null;
    const out = lines.map(() => null);
    const render = (text) => {
      // 整句原樣就是鍵(沒有待填數值、數字都是寫死的,例:`Remove a Curse after Channelling for 2 seconds`)
      if (typeof statMap?.[text] === 'string' && !statMap[text].includes('#')) return statMap[text];
      const hit = statMap ? lookupStat(text, statMap) : null;
      if (hit) return fillTemplate(hit.tpl, text.match(hit.numRe) ?? []);
      return statMap ? renderKeepingLiterals(text, statMap) : null;
    };
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i]) continue;
      const one = render(lines[i]);
      // 畫面上一行、模板是兩行(官網把 \n 印在同一行裡):中文兩行接成一行寫回
      if (one) { out[i] = one.replace(/\s*\n\s*/g, ''); continue; }
      if (i + 1 < lines.length && lines[i + 1]) {
        const two = render(`${lines[i]}\n${lines[i + 1]}`)?.split('\n');
        if (two?.length === 2) { out[i] = two[0]; out[i + 1] = two[1]; i++; }
      }
    }
    return { name, lines: out };
  }

  // 模板裡**寫死的數字**(`…in the past 2 seconds`)會被 lookupStat 一起換成 `#`,
  // 而那種鍵在字典裡被刻意排除了(字面數與佔位符在中英語序不同,照順序填會錯位)。
  // 字典另外收了保留字面數的原樣模板(`…in the past 2 seconds` → `過去2秒內…增加#%`),
  // 所以這裡逐一試「保留其中幾個數字」的鍵:命中的鍵只有真正的佔位符是 `#`,照順序填不會錯。
  // 數字最多 4 個(2^4 種組合),超過就不試。
  function renderKeepingLiterals(text, map) {
    const nums = [...text.matchAll(NUM_RE)];
    if (nums.length < 2 || nums.length > 4) return null;
    const full = (1 << nums.length) - 1;
    for (let mask = full - 1; mask > 0; mask--) { // mask 的位元 = 這個數字換成 #;全換的已在 lookupStat 試過
      let key = '';
      let last = 0;
      const fill = [];
      nums.forEach((m, i) => {
        key += text.slice(last, m.index) + ((mask >> i) & 1 ? '#' : m[0]);
        if ((mask >> i) & 1) fill.push(m[0]);
        last = m.index + m[0].length;
      });
      key += text.slice(last);
      const tpl = map[key];
      if (tpl && (tpl.match(/#/g) ?? []).length === fill.length) return fillTemplate(tpl, fill);
    }
    return null;
  }

  // 認得出是天賦說明區才回英文天賦名:第一個子元素是 <span>、緊接 <br>、且名字查得到
  function passiveBlockName(div) {
    const first = div.firstElementChild;
    if (first?.tagName !== 'SPAN' || first.nextElementSibling?.tagName !== 'BR') return null;
    const name = first.textContent.trim();
    return state.passiveMap?.[name] ? name : null;
  }

  function translatePassiveBlock(div) {
    if (div.dataset.ptmPassive) {
      if (!redrawn(div)) return;
      unwrite(div); // 官網沿用節點換了內容(同 translateModElement)
      div.removeAttribute('title');
      delete div.dataset.ptmPassive;
    }
    const nameEn = passiveBlockName(div);
    if (!nameEn) return;
    div.dataset.ptmPassive = '1';
    const lineNodes = textLines(div); // 第 0 行 = 天賦名(span 裡),其後每個 <br> 一行
    seal(lineNodes.flat());
    const texts = lineNodes.map((nodes) => nodes.map((n) => n.textContent).join('').trim());
    const plan = planPassiveBlock(nameEn, texts.slice(1));
    if (!plan) return;
    const original = texts.filter(Boolean).join('\n');
    // 與 setModText 同一原則:只改既有文字節點,不增刪(Vue 管的節點)
    const write = (nodes, zh) => {
      if (!nodes.length || zh == null) return;
      writeText(nodes[0], zh);
      for (let k = 1; k < nodes.length; k++) writeText(nodes[k], '');
    };
    write(lineNodes[0], plan.name);
    plan.lines.forEach((zh, i) => {
      if (zh == null && texts[i + 1]) stat.passiveLineMiss++;
      write(lineNodes[i + 1], zh);
    });
    stat.passive++;
    if (state.bilingualMods) {
      const orig = document.createElement('div');
      orig.className = 'ptm-orig';
      orig.style.cssText = 'font-size:var(--pmz-orig-size,11px);color:#7a6f5a;line-height:1.3;white-space:pre-line;';
      orig.textContent = original;
      div.appendChild(orig);
    } else {
      div.title = original; // 英文原文 hover 可查
    }
  }

  // 這一行是不是「傳奇卡的第一行(= 傳奇名)」。PoE2 的傳奇卡兩行都是
  // .item-popup__header-line:第一行傳奇名、第二行基底名。
  function isUniqueNameLine(el) {
    if (!state.uniqueMap || !SELECTORS.uniqueCard) return false;
    if (!el.closest?.(SELECTORS.uniqueCard)) return false;
    return el.parentElement?.querySelector(SELECTORS.itemName) === el;
  }

  // 整個文字節點剛好是物品 / 技能名才換;換過的是中文,再跑一次不會命中
  function translateNamesIn(el, re) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const m = re.exec(n.nodeValue);
      const zh = m && state.itemMap?.[m[2]];
      if (!zh) continue;
      const suffix = ` (${m[2]})`;
      n.nodeValue = (m[1] ? `等級 ${m[1]} ` : '') + (zh.endsWith(suffix) ? zh.slice(0, -suffix.length) : zh);
      el.title ||= m[0].trim();
    }
  }

  function translateNameElement(el) {
    if (el.dataset.ptmDone) {
      if (!redrawn(el)) return;
      el.removeAttribute('title'); // 官網換了字(History 面板換選物品):舊的 hover 原文作廢
    }
    const text = el.textContent.trim();
    // 傳奇名優先查 uniqueMap;其餘(含傳奇卡第二行的基底名)走 itemMap
    const zh = (isUniqueNameLine(el) ? state.uniqueMap[text] : null) ?? state.itemMap[text];
    if (zh) {
      // 字典值多為「中文 (English)」;結果列採直接替換,strip 為純中文,
      // 英文原文放 hover title
      const suffix = ` (${text})`;
      el.textContent = zh.endsWith(suffix) ? zh.slice(0, -suffix.length) : zh;
      el.title = text;
    }
    seal(hostTexts(el));
    el.dataset.ptmDone = zh ? '1' : '0';
  }

  // 天賦卡翻譯:標題查 clusterJewel → passivesNotable;
  // 描述區 .lc 內容為以 <br> 分隔的文字行,第一行保留、其後逐行替換
  // (以節點操作實作,不使用 innerHTML)
  function translateNotable(elm) {
    if (elm.dataset.ptmNotable) return;
    elm.dataset.ptmNotable = '1';
    const titleEl = elm.querySelector(SELECTORS.notableTitle);
    if (!titleEl) return;
    const name = titleEl.textContent.trim();
    const data =
      state.passives.clusterJewel?.[name]?.zh_tw ?? state.passives.passivesNotable?.[name]?.zh_tw;
    if (!data?.name) return;
    titleEl.textContent = data.name;
    titleEl.title = name;
    const lc = elm.querySelector(SELECTORS.notableDesc);
    if (!lc || !Array.isArray(data.desc)) return;
    // 依 <br> 切行,與翻譯資料的行序對位
    const lines = [[]];
    for (const node of [...lc.childNodes]) {
      if (node.nodeName === 'BR') lines.push([]);
      else lines[lines.length - 1].push(node);
    }
    lines.forEach((nodes, idx) => {
      if (idx === 0 || !nodes.length) return; // 第一行為標題/空行,保留
      const zh = data.desc[idx - 1];
      if (!zh) return;
      nodes[0].replaceWith(document.createTextNode(zh));
      nodes.slice(1).forEach((n) => n.remove());
    });
  }

  let statTimer = null;
  function reportStats() {
    if (statTimer) return;
    statTimer = setTimeout(() => {
      statTimer = null;
      if (!stat.seen && !stat.merc) return;
      if (stat.seen) {
        dbg(`[PTM/${TAG}] 結果列:詞綴 ${stat.seen} 條 → id 命中 ${stat.byId}、文字命中 ${stat.byText}、` +
          `查無 ${stat.miss};譯文殘留原文 ${stat.dirty} 條(僅前 ${DIRTY_SCAN_LIMIT} 條取樣)`);
      }
      if (stat.merc || stat.mercMiss) {
        dbg(`[PTM/${TAG}] 結果列:傭兵技能/輔助 譯出 ${stat.merc} 條、查無 ${stat.mercMiss} 條`);
        if (stat.mercMiss) dbg('[PTM] 傭兵查無樣本:', stat.mercMissSamples);
      }
      // id 路徑完全沒命中代表 data-field 抓不到(官網改版),此時全靠後備的
      // 英文全句比對,命中率會明顯掉下來 —— 值得在主控台明說
      if (state.statIdMap && stat.seen && !stat.byId) {
        console.warn(`[PTM] 未從 data-field 取得任何官方詞綴 id(${stat.noField} 條無此屬性),` +
          '已全部退回英文全句比對。官網可能改版,請回報。');
      }
      if (stat.miss) dbg('[PTM] 查無翻譯樣本:', stat.missSamples);
      if (stat.dirty) console.warn('[PTM] 譯文殘留英文原文(中英會黏成一行),樣本:', stat.dirtySamples);
    }, 500);
  }

  // ── 大表延後載入 ──
  // 每張表只會真的 get 一次;重複呼叫拿到的是同一個 promise。
  const loading = {};
  function loadTable(name, key, assign) {
    if (loading[name]) return loading[name];
    loading[name] = chrome.storage.local
      .get(key)
      .then((got) => { assign(got[key] ?? null); })
      .catch((err) => { console.warn(`[PTM] ${name} 載入失敗:`, err); });
    return loading[name];
  }

  // 詞綴的兩張表。statMap 是 statIdMap 落空時的後備,兩條路徑都可能用到,
  // 所以一起載 —— 分開載只是把同一批成本拆成兩次跨程序往返。
  const ensureStatTables = () =>
    Promise.all([
      loadTable('statIdMap', K.statIdMap, (v) => { state.statIdMap = v; }),
      loadTable('statMap', K.statMap, (v) => { state.statMap = v; }),
    ]);

  // 天賦卡(星團珠寶/塗油)只有 PoE1 有,而且只在搜那類東西時才會出現在結果列 ——
  // 不預載,真的看到 .notableProperty 才付這 0.20 MB。
  const ensurePassives = () =>
    SELECTORS.notable
      ? loadTable('passives', 'passives', (v) => { state.passives = v; })
      : Promise.resolve();

  // 背景建好新資料(第一次建置完成、逾時重建)→ 換上新表,把剛才查無的再翻一次,不必重新整理。
  // 以前表只在開頁時讀一次:第一次開站時讀到空的就整頁不翻,開著的分頁也拿不到新賽季的詞綴。
  // 已經翻好的不動(避免畫面閃一次);大表還沒用到的分頁不收,等真的要用時 loadTable 自己去拿。
  function onTablesUpdated(changes) {
    let touched = false;
    for (const name of ['itemMap', 'uniqueMap', 'statIdMap', 'statMap', 'passiveMap']) {
      const v = changes[K[name]]?.newValue;
      if (!v) continue;
      const small = name === 'itemMap' || name === 'uniqueMap';
      if (!small && !loading[name]) continue;
      state[name] = v;
      // 舊的讀取若還在路上,讓它完成後再以新值為準
      if (!small) loading[name] = loading[name].then(() => { state[name] = v; });
      touched = true;
    }
    if (!touched || !container) return;
    container.querySelectorAll('[data-ptm-done="0"]').forEach((el) => { delete el.dataset.ptmDone; });
    run(container);
  }

  // 搜尋結果從送出到回來要好幾秒(2026-08-30 活站實測第一筆 7.8 s),閒置時
  // 預載綽綽有餘;真的比預載更早到,processContainer 會 await 一次。
  function preloadBigTables() {
    const go = () => { ensureStatTables(); };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 3000 });
    else setTimeout(go, 1500);
  }

  async function processContainer(root) {
    // 不翻譯(English 介面 / 關閉翻譯 / 台服站):只掛 ± 篩選按鈕,一個字都不改
    if (!state.translate) {
      globalThis.__pmzModRow?.(root, { translate: false });
      globalThis.__pmzTierBadge?.(root); // 詞綴階級徽章(content/tier-badge.js)與語言無關,照掛
      globalThis.__pmzResultLinks?.(root); // 結果列 poedb / wiki 快捷鈕(content/result-links.js)同理
      return;
    }
    // root 自己也算:官網單獨補一條 .item-mod、或重繪後重翻某個已翻元素時,root 就是目標本身
    const within = (sel) => [...(root.matches?.(sel) ? [root] : []), ...root.querySelectorAll(sel)];
    // 詞綴需要 statIdMap 或 statMap(皆為官方 API 產物,任一有就能翻);
    // 物品名/天賦卡只需內建字典,各自獨立降級
    const mods = within(SELECTORS.mod);
    if (mods.length) {
      await ensureStatTables();
      if (state.statIdMap || state.statMap) mods.forEach(translateModElement);
    }
    if (state.itemMap) {
      within(SELECTORS.itemName).forEach(translateNameElement);
      within(SELECTORS.priceName).forEach((el) => translateNamesIn(el, /^\s*()(\S.*?)\s*$/));
      within(SELECTORS.skillLine).forEach((el) => translateNamesIn(el, /^\s*Level (\d+) (\S.*?)\s*$/));
    }
    // 史記房間清單:名稱表寫在程式裡,不依賴任何字典;PoE2 沒有這種卡
    if (SELECTORS.roomLine) within(SELECTORS.roomLine).forEach(translateRoomLine);
    // PoE2 天賦說明區:候選 div 很常見(沒有 class 的 div),先看有沒有 span+br 開頭的再載字典
    if (SELECTORS.passiveBlock) {
      const blocks = within(SELECTORS.passiveBlock)
        .filter((d) => d.firstElementChild?.tagName === 'SPAN' && d.firstElementChild.nextElementSibling?.tagName === 'BR');
      if (blocks.length) {
        await Promise.all([ensureStatTables(), loadTable('passiveMap', K.passiveMap, (v) => { state.passiveMap = v; })]);
        if (state.passiveMap) blocks.forEach(translatePassiveBlock);
      }
    }
    // 天賦卡只有 PoE1 有(PoE2 結果列沒有 .notableProperty),選擇器為 null 就整段跳過
    if (SELECTORS.notable) {
      const notables = [...root.querySelectorAll(SELECTORS.notable)];
      if (root.matches?.(SELECTORS.notable)) notables.push(root);
      if (notables.length) {
        await ensurePassives();
        if (state.passives) notables.forEach(translateNotable);
      }
    }
    // 詞綴群組名中文化 + 加入篩選按鈕(content/mod-row.js,同一個 isolated world)。
    // 掛在這裡而不是另開一套 MutationObserver —— 結果列串流時每一列都會經過
    // 這裡,多一套監聽只是多付一份成本。沒載入就自然跳過。
    globalThis.__pmzModRow?.(root);
    // 詞綴階級徽章(content/tier-badge.js):同一時機、同一個理由不另開監聽
    globalThis.__pmzTierBadge?.(root);
    // 結果列 poedb / wiki 快捷鈕(content/result-links.js):同一時機、同一個理由不另開監聽
    globalThis.__pmzResultLinks?.(root);
    reportStats();
  }

  // ── 兩階段監聽:等結果容器出現 → 監聽新增列 ──
  let debounceTimer = null;
  const pending = new Set();

  function schedule(node) {
    pending.add(node);
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      // 串流時官網一列一列塞進來,同一批常常同時收到父節點與它底下的子節點。
      // 子節點會被父節點那次 querySelectorAll 完整涵蓋,再跑一次純粹是白工 ——
      // 只留批次中最上層的那些。走祖先鏈(DOM 深度個位數)比兩兩 contains 便宜。
      const roots = [...pending].filter((n) => {
        for (let p = n.parentElement; p; p = p.parentElement) if (pending.has(p)) return false;
        return true;
      });
      pending.clear();
      roots.forEach(run);
    }, DEBOUNCE_MS);
  }
  const run = (n) => { processContainer(n).catch((err) => console.warn('[PTM] 結果列處理失敗:', err)); };

  // 官網在**已翻元素**的文字層改了字或換了子元素(沿用節點重繪)→ 回傳那個已翻元素。
  // 我們自己寫的字、自己加的元素(雙語小字 / pmz- 尾巴)不算。
  const DONE_SEL = '[data-ptm-done], [data-ptm-passive]';
  const OUR_EL = '.ptm-orig, [class*="pmz-"]';
  function redrawnHost(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (mine.get(node)?.wrote === node.data) return null;
    } else if (!(node instanceof HTMLElement) || node.matches(OUR_EL)) return null;
    const host = node.parentElement?.closest(DONE_SEL);
    if (!host) return null;
    return (host.matches(SELECTORS.mod) ? modTextEl(host) : host).contains(node) ? host : null;
  }

  // 官網是 SPA,切到 History 分頁(/trade/history)會把整個搜尋畫面連同
  // .results 容器銷毀,切回搜尋分頁時建立的是**全新節點**。
  // 2026-07-29 於官網實測:切走後舊節點 isConnected=false、全頁 .results
  // 歸零;切回後的節點與原節點不同一。(切「大宗通貨交易」則不會重建。)
  // 舊寫法找到容器一次就把 body observer disconnect,此後永遠監聽那個已
  // 脫離文件的節點 —— 使用者回報的「History 來回後結果完全沒翻譯」即此,
  // 而且完全無聲。因此 body observer 改為常駐,容器被換掉就重新掛上去。
  let container = null;
  let containerObserver = null;

  // 判定某個新增節點是否代表「結果容器被重建」。純函式,離線可測
  // (tools/verify-results-watch.mjs)。以有無 matches 方法辨識元素節點,
  // 文字節點自然被濾掉,不依賴 instanceof 以便在測試沙箱中執行。
  function newContainerIn(node, current) {
    if (!node || typeof node.matches !== 'function') return null;
    // 結果列串流時每一列都會進到這裡,而列是掛在現用容器底下的,先擋掉
    // 才不會每列都跑一次 querySelector
    if (current && current.contains?.(node)) return null;
    const found = node.matches(SELECTORS.resultsContainer)
      ? node
      : node.querySelector(SELECTORS.resultsContainer);
    return found && found !== current ? found : null;
  }

  function attachContainer(el) {
    if (containerObserver) containerObserver.disconnect();
    container = el;
    containerObserver = new MutationObserver((mutations) => {
      const hosts = new Set(); // 被官網重繪的已翻元素:不等 debounce,繪製前就重翻(否則會閃一下舊中文+新英文)
      for (const m of mutations) {
        const nodes = m.type === 'characterData' ? [m.target] : m.addedNodes;
        for (const node of nodes) {
          if (node instanceof HTMLElement) schedule(node);
          const host = redrawnHost(node);
          if (host) hosts.add(host);
        }
      }
      hosts.forEach(run);
    });
    containerObserver.observe(el, { childList: true, subtree: true, characterData: true });
    run(el);
  }

  function waitForResults() {
    const existing = document.querySelector(SELECTORS.resultsContainer);
    if (existing) attachContainer(existing);
    new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          const found = newContainerIn(node, container);
          if (!found) continue;
          stat.reattach++;
          dbg(`[PTM/${TAG}] 結果容器已重建(第 ${stat.reattach} 次),重新掛上監聽`);
          attachContainer(found);
          return;
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }

  async function init() {
    // ── 只載小表 ──
    // 詞綴表很大(2026-08-30 實測:statIdMap 2.45 MB + statMap 1.01 MB,
    // 五張表一次 get 共 3.90 MB),而 `chrome.storage.local.get` 是跨程序搬運 ——
    // 每開一個交易站分頁都在開頁的關鍵路徑上付這個代價,偏偏交易站首頁
    // (還沒搜尋)一條詞綴都沒有。大表改成閒置時預載,見下方 preloadBigTables。
    // 台服站、English 介面、關閉翻譯:三者都不翻,但 ± 篩選按鈕照掛(它與語言無關)。
    // ⚠ 台服這條先判、而且**不讀任何翻譯表**(使用者 2026-09-21 裁定:台服不載任何詞綴)。
    const pre = await chrome.storage.local.get(['language', 'uiLang']);
    // 沒有 uiLang:有 language = 舊使用者(中文);連 language 都沒有 = 新安裝還沒選 → 不翻
    // (字串表沒載入也不能讓整支結果列翻譯停擺 → 退回同一條內嵌規則)
    const ui = globalThis.PMZ_I18N?.effectiveUiLang(pre.uiLang, pre.language)
      ?? (/^(zh|en|pt|ru|th|de|fr|es|ja)$/.test(pre.uiLang) ? pre.uiLang : pre.language !== undefined ? 'zh' : undefined);
    globalThis.PMZ_I18N?.setLang(ui);
    state.translate = SITE !== 'tw' && ui === 'zh' && pre.language === 'zh_tw';
    if (!state.translate) {
      window.__ptmInternals = { SELECTORS, newContainerIn };
      waitForResults();
      return;
    }
    const got = await chrome.storage.local.get([
      K.itemMap, // 0.24 MB,物品名一進頁面就可能要用
      K.uniqueMap,
      'bilingualMods',
      'bilingualFontSize',
    ]);
    state.itemMap = got[K.itemMap] ?? null; // 內建字典即可提供
    state.uniqueMap = got[K.uniqueMap] ?? null;
    state.bilingualMods = got.bilingualMods === true;
    applyOrigSize(got.bilingualFontSize);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.bilingualFontSize) applyOrigSize(changes.bilingualFontSize.newValue);
      onTablesUpdated(changes);
    });
    // 還沒有資料也照樣監聽:第一次開站時背景正在建,建好由 onTablesUpdated 補翻
    dbg(`[PTM/${TAG}] 結果列:物品表 ${Object.keys(state.itemMap ?? {}).length} 條、` +
      `傳奇名表 ${Object.keys(state.uniqueMap ?? {}).length} 條、` +
      `雙語顯示 ${state.bilingualMods ? '開' : '關'};詞綴表待閒置時載入`);
    // 雙語英文小字的字級(使用者設定,與網站中文化共用;shared/bi-style.js):
    // 各列 inline 寫 var(--pmz-orig-size),變數設在 <html> 上 → 改設定時已顯示的列即時跟著變
    // ⚠ 共用檔沒載到時退回預設 11px,不能讓這裡丟例外把整支結果列翻譯拖垮
    function applyOrigSize(v) {
      const px = globalThis.PMZ_BISTYLE?.normSize(v) ?? 11;
      document.documentElement.style.setProperty('--pmz-orig-size', `${px}px`);
    }
    // 手動診斷:在 console 打 __ptmResults() 看目前這批結果的命中狀況
    // 打包版 dbg 為 no-op,但在 console 直接呼叫仍看得到回傳值
    window.__ptmResults = () => { dbg('[PTM] 結果列診斷', stat); return stat; };
    // 供離線驗證腳本呼叫真正的實作與常數(不另外複製一份,避免測試與實機分歧)
    window.__ptmRenderStat = renderStat;
    window.__ptmInternals = {
      SELECTORS,
      statIdOf: (field) => field.slice(STAT_FIELD_PREFIX.length),
      newContainerIn,
      buildMercenaryNames,
      tierText,
      roomText,
      planPassiveBlock,
      loadTable,
    };
    waitForResults();
    preloadBigTables();
  }

  init().catch((err) => console.warn('[PTM] results 初始化失敗:', err));
})();
