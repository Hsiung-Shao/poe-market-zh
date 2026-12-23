// 擴充**自己的介面**語言(側邊欄、popup、對話框、提示)。與「交易站要不要翻成中文」
// 是兩件事:那個由 `language`(zh_tw / us)管,這裡由 `uiLang`(zh / en / 其他語言)管。
// `uiLang` 不是 zh 時一律不翻交易站、不載任何中文資料(見 bg/translation.js 的守門)。
//
// 純 script、不用 import:content script(isolated world, document_end)、popup 的
// <script>、Service Worker 的 side-effect import 三邊共用同一份。
// 字串表由各模組以 `PMZ_I18N.register({ zh:{…}, en:{…} })` 登記,其餘語言在 shared/i18n-locales.js,
// tools/verify-i18n.mjs 鎖住兩邊鍵完全對等、en 表零 CJK。
(() => {
  const g = globalThis;
  if (g.PMZ_I18N) return;

  // 可選的介面語言。**要加語言只改這裡 + 各字串表補一段**:popup 與側邊欄的下拉選單
  // 都從這份清單長出來(使用者 2026-09-21 要求改下拉以保留擴充性)。
  //   name:語言自己的寫法(endonym),不隨介面語言翻 —— 看不懂目前語言的人才找得到
  //   translatesSite:選這個語言時要不要把交易站翻成中文、下載中文翻譯資料
  //   ⚠ 目前只有 zh 會翻交易站;加新語言時先想清楚它要不要(以及資料從哪來)
  const LANGS = [
    { id: 'zh', name: '中文', html: 'zh-Hant', translatesSite: true },
    { id: 'en', name: 'English', html: 'en', translatesSite: false },
    // 2026-12-22 使用者要求:側邊欄支援官方市集的各語言。字串在 shared/i18n-locales.js
    { id: 'pt', name: 'Português', html: 'pt-BR', translatesSite: false },
    { id: 'ru', name: 'Русский', html: 'ru', translatesSite: false },
    { id: 'th', name: 'ไทย', html: 'th', translatesSite: false },
    { id: 'de', name: 'Deutsch', html: 'de', translatesSite: false },
    { id: 'fr', name: 'Français', html: 'fr', translatesSite: false },
    { id: 'es', name: 'Español', html: 'es', translatesSite: false },
    { id: 'ja', name: '日本語', html: 'ja', translatesSite: false },
  ];
  const LANG_IDS = LANGS.map((l) => l.id);
  // 中文、English 由各模組 register;其餘語言整包放 i18n-locales.js,**用到那個語言才展開**
  // (多數使用者只用一種,不必每頁都建七份字串表)。缺字補英文。
  const tables = { zh: {}, en: {} };
  const locales = {};
  const built = {};
  for (const id of LANG_IDS) {
    if (tables[id]) continue;
    Object.defineProperty(tables, id, {
      enumerable: true,
      get: () => (built[id] ??= { ...tables.en, ...locales[id]?.() }),
    });
  }
  let lang = 'zh';
  // 換語言時要更新「已經畫在頁面上的字」的地方(結果列按鈕的提示等)在這裡登記;
  // 自己會整個重畫的(側邊欄、徽章)不必
  const listeners = new Set();
  const notify = () => { for (const fn of listeners) fn(lang); };
  function addLocale(id, load) {
    locales[id] = load;
    delete built[id];
    if (id === lang) notify(); // 字串檔比結果列晚載入:補上剛才先用英文後援的字
  }
  function setLang(v) {
    const next = normalize(v);
    if (next === lang) return;
    lang = next;
    notify();
  }

  // 不認得的值(含還沒選)一律當中文顯示
  const normalize = (v) => (LANG_IDS.includes(v) ? v : 'zh');

  function register(t) {
    for (const l of ['zh', 'en']) Object.assign(tables[l], t?.[l] ?? {});
    for (const id of Object.keys(built)) delete built[id]; // 英文後援變了,重新展開
  }

  // 缺字時回鍵名而不是退回中文:英文使用者看到一串中文比看到鍵名更糟,
  // 而鍵名缺漏由 verify-i18n 在離線就擋下來。
  function t(key, vars) {
    let s = tables[lang][key] ?? key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    return s;
  }

  // ⚠ 刻意沒有「依瀏覽器語言自動判斷」:使用者 2026-09-21 裁定語言由使用者自己選。
  //   還沒選(uiLang 沒有值)時介面先用中文顯示,但不建任何中文資料(見 background.js)。
  const isChosen = (v) => LANG_IDS.includes(v);
  // 實際生效的介面語言。⚠ 舊使用者(329.5.9 以前)沒有 uiLang,但一定有 language 鍵
  //   (舊版 onInstalled 每次都會寫它;新安裝的 onInstalled 刻意不寫)→ 視同中文。
  //   不能只靠 background 在更新時補值:擴充一更新,交易站頁面可能搶在補值之前載入,
  //   那一頁就會被當成「沒選語言」而變英文、側邊欄跳出選擇列(使用者 2026-09-23 要求升級不得影響現有使用)。
  //   ⚠ 同一條規則在 content/bootstrap.js 與 bg/translation.js 各內嵌一份(那兩支讀不到這裡),verify-intl 鎖住三份一致。
  const effectiveUiLang = (uiLang, language) =>
    (isChosen(uiLang) ? uiLang : language !== undefined ? 'zh' : undefined);

  g.PMZ_I18N = {
    register,
    addLocale,
    t,
    setLang,
    onLang: (fn) => { listeners.add(fn); },
    getLang: () => lang,
    normalize,
    isChosen,
    effectiveUiLang,
    langs: () => LANGS.map((l) => ({ ...l })),
    langInfo: (v) => ({ ...LANGS.find((l) => l.id === normalize(v)) }),
    tables,
  };

  // 跨模組共用的字串(開/關、確定/取消等)
  register({
    zh: {
      'common.on': '開',
      'common.off': '關',
      'common.ok': '確定',
      'common.cancel': '取消',
      'common.continue': '繼續',
      'common.close': '關閉',
    },
    en: {
      'common.on': 'On',
      'common.off': 'Off',
      'common.ok': 'OK',
      'common.cancel': 'Cancel',
      'common.continue': 'Continue',
      'common.close': 'Close',
    },
  });

  // content/mod-row.js(結果列 ± 篩選按鈕)的提示文字
  register({
    zh: {
      'modrow.addPlain': '加入篩選(不帶數值)',
      'modrow.exclude': '加入排除條件',
      'copy.done': '已複製物品文字(可貼進 Path of Building)',
      'copy.failed': '複製失敗',
      // content/result-links.js(結果列 poedb / wiki 快捷鈕)
      'links.wiki': '在 PoE Wiki 開啟',
      'links.poedb': '在 poedb 開啟',
    },
    en: {
      'modrow.addPlain': 'Add to filters (no value)',
      'modrow.exclude': 'Add as "not" filter',
      'copy.done': 'Item text copied (paste into Path of Building)',
      'copy.failed': 'Copy failed',
      'links.wiki': 'Open on PoE Wiki',
      'links.poedb': 'Open on poedb',
    },
  });

  // content/tier-badge.js(結果列詞綴階級徽章)。徽章本體只用 tier.q.*,其餘是滑鼠提示
  register({
    zh: {
      'tier.q.high': '高',
      'tier.q.mid': '中',
      'tier.q.low': '低',
      'tier.prefix': '前綴',
      'tier.suffix': '後綴',
      'tier.tip.tier': '階級 T{n}({kind},官方標記 {raw})',
      'tier.tip.tierRaw': '階級 T{n}(官方標記 {raw})',
      'tier.tip.multi': '這一行是 {count} 條詞綴的合計',
      'tier.tip.range': '此階級範圍:{range}',
      'tier.tip.roll': '數值 {value},位於範圍的 {pct}%',
      'tier.tip.fixed': '此階級數值固定,沒有高低之分',
      'tier.tip.noRoll': '數值不在此範圍內(可能疊加了其他效果),只標示階級',
      'tier.tip.meets': '已達目標階級 T{target}',
      'tier.tip.below': '未達目標階級 T{target}',
      'tier.tip.order': '數字越小階級越高(T1 最好)',
    },
    en: {
      'tier.q.high': 'HIGH',
      'tier.q.mid': 'MID',
      'tier.q.low': 'LOW',
      'tier.prefix': 'prefix',
      'tier.suffix': 'suffix',
      'tier.tip.tier': 'Tier T{n} ({kind}, official {raw})',
      'tier.tip.tierRaw': 'Tier T{n} (official {raw})',
      'tier.tip.multi': 'This line is the sum of {count} mods',
      'tier.tip.range': 'Tier range: {range}',
      'tier.tip.roll': 'Roll {value}, at {pct}% of the range',
      'tier.tip.fixed': 'Fixed value for this tier (no roll)',
      'tier.tip.noRoll': 'Value is outside this range (other effects may add to it); tier only',
      'tier.tip.meets': 'Meets target tier T{target}',
      'tier.tip.below': 'Below target tier T{target}',
      'tier.tip.order': 'Lower number = better tier (T1 is best)',
    },
  });

  // content/tier-picker.js(篩選列詞綴階級選單)。選項文字同時是下拉清單的內容,要短
  register({
    zh: {
      'tierpick.label': '≈T',
      'tierpick.none': '— 不指定階級',
      'tierpick.panel.title': '詞綴階級',
      'tierpick.panel.close': '關閉',
      'tierpick.panel.hintMin': '點一階,把該階的最低值填進 MIN(不會自動搜尋)',
      'tierpick.panel.hintMax': '點一階,把該階的上限填進 MAX(這條越小越好;不會自動搜尋)',
      'tierpick.col.tier': '階級',
      'tierpick.col.name': '詞綴名',
      'tierpick.col.lvl': '等級',
      'tierpick.col.range': '數值範圍',
      'tierpick.opt.min': 'T{n} ≥ {value}  [{range}] 等級 {lvl}',
      'tierpick.opt.max': 'T{n} ≤ {value}  [{range}] 等級 {lvl}',
      'tierpick.prefix': '前綴',
      'tierpick.suffix': '後綴',
      'tierpick.attr.str': '力量',
      'tierpick.attr.dex': '敏捷',
      'tierpick.attr.int': '智慧',
      'tierpick.var.other': '其他基底',
      // PoE2 職業詞綴家族(符文「可以骰出射手詞綴」等;台服交易站 rune stat 與 GGPK 兩來源相符)
      'tierpick.infl.marksman': '射手詞綴',
      'tierpick.infl.berserking': '狂戰詞綴',
      'tierpick.infl.destruction': '毀滅詞綴',
      'tierpick.infl.decay': '衰敗詞綴',
      'tierpick.infl.chronomancy': '時空術師詞綴',
      'tierpick.infl.soul': '靈魂詞綴',
      // PoE2 詞綴來源家族(poe2db 池 breach_*;戒指/腰帶/項鍊,創生之樹只有戒指/腰帶)
      'tierpick.infl.otherworldly': '異界的(畸變的鎖骨 / 創生之樹)',
      'tierpick.infl.genesis_minion': '創生之樹 召喚物',
      'tierpick.infl.genesis_caster': '創生之樹 法術',
      'tierpick.sep': '、',
      'tierpick.more': '{list} 等 {count} 類',
      'tierpick.tip.title': '詞綴階級選單:選一個階級自動填入數值',
      'tierpick.tip.fillMin': '把該階級的下限填入最小值,不會自動搜尋',
      'tierpick.tip.fillMax': '這條詞綴越小越好:把該階級的上限填入最大值,不會自動搜尋',
      'tierpick.tip.families': '依類別或前 / 後綴有 {count} 組階級,在清單裡分組列出(第一組是預設)',
      'tierpick.tip.partial': '此類別只有部分基底會出現這條詞綴',
      'tierpick.tip.target': '目前目標:T{n}(結果列的階級標記會顯示 ✓ / ▼)',
      'tierpick.tip.failed': '填值失敗(篩選列可能剛變動),請再選一次',
    },
    en: {
      'tierpick.label': '≈T',
      'tierpick.none': '— No tier',
      'tierpick.panel.title': 'Modifier tiers',
      'tierpick.panel.close': 'Close',
      'tierpick.panel.hintMin': 'Pick a tier to put its minimum into MIN (no search is sent)',
      'tierpick.panel.hintMax': 'Pick a tier to put its maximum into MAX (lower is better here; no search is sent)',
      'tierpick.col.tier': 'Tier',
      'tierpick.col.name': 'Name',
      'tierpick.col.lvl': 'Level',
      'tierpick.col.range': 'Range',
      'tierpick.opt.min': 'T{n} ≥ {value}  [{range}] lvl {lvl}',
      'tierpick.opt.max': 'T{n} ≤ {value}  [{range}] lvl {lvl}',
      'tierpick.prefix': 'Prefix',
      'tierpick.suffix': 'Suffix',
      'tierpick.attr.str': 'STR',
      'tierpick.attr.dex': 'DEX',
      'tierpick.attr.int': 'INT',
      'tierpick.var.other': 'Other bases',
      'tierpick.infl.marksman': 'Marksman',
      'tierpick.infl.berserking': 'Berserking',
      'tierpick.infl.destruction': 'Destruction',
      'tierpick.infl.decay': 'Decay',
      'tierpick.infl.chronomancy': 'Chronomancy',
      'tierpick.infl.soul': 'Soul',
      'tierpick.infl.otherworldly': 'Otherworldly (Altered Collarbone / The Genesis Tree)',
      'tierpick.infl.genesis_minion': 'The Genesis Tree Minion',
      'tierpick.infl.genesis_caster': 'The Genesis Tree Caster',
      'tierpick.sep': ', ',
      'tierpick.more': '{list} +{count} more',
      'tierpick.tip.title': 'Mod tier picker: pick a tier to fill in the value',
      'tierpick.tip.fillMin': 'Fills MIN with the tier minimum; does not start a search',
      'tierpick.tip.fillMax': 'Lower is better for this mod: fills MAX with the tier maximum; does not start a search',
      'tierpick.tip.families': '{count} tier ladders (by category or prefix/suffix), grouped in the list (first is the default)',
      'tierpick.tip.partial': 'Only some bases in this category can roll this mod',
      'tierpick.tip.target': 'Target: T{n} (result tier badges show ✓ / ▼)',
      'tierpick.tip.failed': 'Could not set the value (the filter may have just changed); please pick again',
    },
  });

  // content/bookmarks-model.js:預設名稱(會存進資料)與匯入錯誤訊息。
  // ⚠ zh 值必須與模型裡 tr() 的中文原文逐字相同(verify-i18n 有鎖)
  register({
    zh: {
      'bm.customSearch': '自訂搜尋',
      'bm.searchQuery': '搜尋條件',
      'bm.untitled': '未命名',
      'bm.myBookmarks': '我的書籤',
      'bm.copyName': '{name}(複製)',
      'bm.noName': '(無名稱)',
      'bm.archived': '{name}(封存)',
      'bm.err.selfParent': '不能把資料夾放進自己底下',
      'bm.err.twoLevels': '「{name}」底下還有資料夾,不能再變成子資料夾(最多兩層)',
      'bm.err.empty': '沒有內容',
      'bm.err.notBase64': '這段文字不是匯出碼(不是 base64)',
      'bm.err.noBase64': '環境不支援 base64 解碼',
      'bm.err.codeNotJson': '這段文字不是匯出碼(內容不是 JSON)',
      'bm.err.codeNoBookmarks': '這份匯出碼裡沒有書籤資料',
      'bm.err.fileNotJson': '檔案內容不是 JSON',
      'bm.err.fileNoBookmarks': '這個檔案裡沒有書籤資料',
      'bm.err.btNotJson': '不是 Better PathOfExile Trading 的資料夾匯出碼(內容不是 JSON)',
      'bm.err.btNoTrs': '不是 Better PathOfExile Trading 的資料夾匯出碼(沒有 trs)',
      'bm.err.btBad': '這段文字不是 Better PathOfExile Trading 的匯出({error})',
      'bm.err.exportNoBookmarks': '這份匯出裡沒有書籤資料',
    },
    en: {
      'bm.customSearch': 'Custom search',
      'bm.searchQuery': 'Search query',
      'bm.untitled': 'Untitled',
      'bm.myBookmarks': 'My bookmarks',
      'bm.copyName': '{name} (copy)',
      'bm.noName': '(no name)',
      'bm.archived': '{name} (archived)',
      'bm.err.selfParent': "A folder can't be moved into itself",
      'bm.err.twoLevels': '"{name}" has subfolders, so it can\'t become a subfolder (2 levels max)',
      'bm.err.empty': 'Nothing to import',
      'bm.err.notBase64': 'This is not an export code (not base64)',
      'bm.err.noBase64': 'Base64 decoding is not available here',
      'bm.err.codeNotJson': 'This is not an export code (content is not JSON)',
      'bm.err.codeNoBookmarks': 'This export code contains no bookmarks',
      'bm.err.fileNotJson': 'The file is not JSON',
      'bm.err.fileNoBookmarks': 'This file contains no bookmarks',
      'bm.err.btNotJson': 'Not a Better PathOfExile Trading folder export (content is not JSON)',
      'bm.err.btNoTrs': 'Not a Better PathOfExile Trading folder export (no trs)',
      'bm.err.btBad': 'This is not a Better PathOfExile Trading export ({error})',
      'bm.err.exportNoBookmarks': 'This export contains no bookmarks',
    },
  });

  // content/pob-import.js:分類與部位名(會變成資料夾/書籤名)、解碼錯誤。
  // ⚠ zh 值必須與 pob-import.js 的 CATEGORY_ZH / SLOT_ZH / tr() 中文原文逐字相同
  const slots = {
    'Weapon 1': ['主手', 'Main Hand'], 'Weapon 2': ['副手', 'Off Hand'],
    'Weapon 1 Swap': ['換手主手', 'Main Hand (Swap)'], 'Weapon 2 Swap': ['換手副手', 'Off Hand (Swap)'],
    Helmet: ['頭盔', 'Helmet'], 'Body Armour': ['胸甲', 'Body Armour'], Gloves: ['手套', 'Gloves'],
    Boots: ['鞋子', 'Boots'], Amulet: ['項鍊', 'Amulet'],
    'Ring 1': ['戒指 1', 'Ring 1'], 'Ring 2': ['戒指 2', 'Ring 2'], 'Ring 3': ['戒指 3', 'Ring 3'],
    Belt: ['腰帶', 'Belt'],
    'Flask 1': ['藥水 1', 'Flask 1'], 'Flask 2': ['藥水 2', 'Flask 2'], 'Flask 3': ['藥水 3', 'Flask 3'],
    'Flask 4': ['藥水 4', 'Flask 4'], 'Flask 5': ['藥水 5', 'Flask 5'],
    Trinket: ['飾品', 'Trinket'], Charm: ['護符', 'Charm'],
  };
  const pob = {
    zh: {
      'pob.cat.weapon': '武器', 'pob.cat.armour': '防具', 'pob.cat.accessory': '飾品',
      'pob.cat.jewel': '珠寶', 'pob.cat.flask': '藥水', 'pob.cat.other': '其他',
      'pob.defaultBuild': 'PoB 匯入',
      'pob.pair': '{a}:{b}',
      'pob.err.empty': '沒有內容',
      'pob.err.notBase64': '這段文字不是 PoB code(不是 base64)',
      'pob.err.badBase64': '這段文字不是 PoB code(base64 解不開)',
      'pob.err.notZlib': '這段文字不是 PoB code(不是 zlib 壓縮)',
      'pob.err.inflate': 'PoB code 解壓失敗:{error}',
      'pob.err.notPob': '解出來的不是 Path of Building 存檔',
    },
    en: {
      'pob.cat.weapon': 'Weapons', 'pob.cat.armour': 'Armour', 'pob.cat.accessory': 'Accessories',
      'pob.cat.jewel': 'Jewels', 'pob.cat.flask': 'Flasks', 'pob.cat.other': 'Other',
      'pob.defaultBuild': 'PoB import',
      'pob.pair': '{a}: {b}',
      'pob.err.empty': 'Nothing to import',
      'pob.err.notBase64': 'This is not a PoB code (not base64)',
      'pob.err.badBase64': 'This is not a PoB code (base64 could not be decoded)',
      'pob.err.notZlib': 'This is not a PoB code (not zlib-compressed)',
      'pob.err.inflate': 'Could not decompress the PoB code: {error}',
      'pob.err.notPob': 'The decoded data is not a Path of Building save',
    },
  };
  for (const [slot, [zh, en]] of Object.entries(slots)) {
    pob.zh[`pob.slot.${slot}`] = zh;
    pob.en[`pob.slot.${slot}`] = en;
  }
  register(pob);
})();
