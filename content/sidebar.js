// document_end(isolated):右側側邊欄 —— 書籤(兩層資料夾)/ 物價 / 設定。
// 同時負責 SPA 網址變化偵測與設定同步。資料格式與匯入解析全在 bookmarks-model.js
// (純邏輯、可離線測試),這支只負責畫面與互動。
//
// ⚠ 這支不碰翻譯層:bootstrap.js / results.js / ui-strings.js / stat-search.js
//   一行都不依賴,側邊欄壞掉也不影響中文化。

(() => {
  // 開發診斷 log:發佈打包(tools/pack.mjs)會把下行替換為 no-op,勿改動格式
  // ⚠ 必須放在 IIFE 裡面:同一個 isolated world 的 content script **共享頂層
  //   lexical scope**(即使分屬不同的 content_scripts 條目)。bootstrap.js 也有
  //   頂層 const dbg,放外面會得到 "Identifier 'dbg' has already been declared",
  //   整支側邊欄一行都不會執行(2026-08-14 實測)。results.js 也是放 IIFE 內。
  const dbg = (...a) => console.info(...a);
  // 介面字串一律走 shared/i18n-sidebar.js 的表;語言由 init() 讀完 storage 後設定,
  // 所以**不可在載入時就取字串**(模組層常數只放鍵,render 時才 tr)。
  const tr = (k, v) => globalThis.PMZ_I18N.t(k, v);
  // 資料帶來的字(圖示分區名等):表裡有這個鍵就翻,沒有就照資料原樣顯示
  const trOr = (k, fallback) => {
    const I18N = globalThis.PMZ_I18N;
    return I18N.tables[I18N.getLang()]?.[k] ?? fallback;
  };
  // 圖示名稱多是「中文 (English)」:不翻交易站的介面語言只取括號裡的英文;純英文名照原樣
  const iconTitle = (name) => {
    const s = String(name ?? '');
    if (globalThis.PMZ_I18N.langInfo(globalThis.PMZ_I18N.getLang()).translatesSite) return s;
    const m = /[㐀-鿿][^(]*\((.+)\)\s*$/.exec(s);
    return m ? m[1] : s;
  };
  const M = globalThis.pmzBookmarks;
  if (!M) {
    console.warn('[PTM] 書籤資料模型未載入,側邊欄停用');
    return;
  }

  // 符號只留資料夾(使用者 2026-11-19 裁定);其餘改用 data/icons.json 的「裝備」圖像。舊書籤存的 emoji 照樣顯示。
  const FOLDER_ICONS = ['📁'];
  // 側邊 rail 上的兩個外部連結(贊助 / Discord)。以前住在設定分頁底部,2026-09-08 搬上 rail。
  const RAIL_LINKS = {
    coffee: 'https://buymeacoffee.com/hsiung',
    discord: 'https://discord.gg/6VamPQb8nC',
  };
  // 關於區的連結(設定首頁底部;使用者 2026-12-06 要求)
  const ABOUT_LINKS = [
    ['github', 'sb.about.github', 'https://github.com/Hsiung-Shao/poe-market-zh'],
    ['alert', 'sb.about.issues', 'https://github.com/Hsiung-Shao/poe-market-zh/issues'],
    ['message', 'sb.about.discord', RAIL_LINKS.discord],
    ['home', 'sb.about.site', 'https://hsiung-shao.github.io'],
    ['cup', 'sb.about.sponsor', RAIL_LINKS.coffee],
    ['file', 'sb.about.changelog', 'https://github.com/Hsiung-Shao/poe-market-zh/blob/main/CHANGELOG.md'],
  ];
  // ── 官網 DOM 耦合點:書籤預設名稱來源(改版時優先檢查)──
  // ⚠ 只認物品搜尋框(.search-select)。2026-08-14 實測:PoE Trade Mate 原本用的
  //   `.search-bar .multiselect__single` 在現行版面抓到的是 **realm 選單**,
  //   每個書籤都會被命名成「PoE 1 PC」。抓不到就回 null,由呼叫端改用 search id。
  const NAME_SOURCES = [
    ['.search-select .multiselect__single', 'text'],
    ['.search-select input.multiselect__input', 'value'],
    ['.search-left .multiselect__single', 'text'],
  ];
  // 過濾各語言模式下的輸入框 placeholder(中文化開/關都要擋)。
  // 「search 」帶空白,避免誤殺物品 Searching Eye Jewel。
  const NAME_PLACEHOLDER_RE = /^(search |add stat|搜尋|加入詞綴|新增詞綴)/i;
  // ⚠ 前綴一定要是 pmz-:PoE Trade Mate 用的是 ptm-settings,兩個擴充可能同時
  //   裝在同一個瀏覽器,共用鍵會互相覆寫設定。
  const SETTINGS_KEY = 'pmz-settings';
  // 本頁是哪一款遊戲。bootstrap.js(document_start)已經算好掛在 globalThis;
  // 這裡是 document_end,跨檔讀 globalThis 是可靠的(壞掉的只有 document_start
  // 那一刻,見 bootstrap.js 的警語)。仍留一條自己算的備援。
  const GAME = globalThis.PMZ_GAME
    ?? (/^\/trade2(\/|$)/.test(location.pathname) || /(^|\.)pathofexile2\.com$/.test(location.hostname) ? { id: 'poe2', label: 'PoE2' } : { id: 'poe1', label: 'PoE1' });
  const IS_POE2 = GAME.id === 'poe2';
  // PoE2 新官網(pathofexile2.com,2026-12)整站是單頁應用:腳本掛全站,只在交易頁顯示側邊欄
  const ON_POE2_SITE = /(^|\.)pathofexile2\.com$/.test(location.hostname);
  const onTradePage = () => !ON_POE2_SITE || /^(\/[a-z]{2})?\/trade(\/|$)/.test(location.pathname);
  // 官方語言頁(jp.pathofexile.com、pathofexile2.com/jp/trade):只有書籤、歷史、設定;空字串 = 英文主站 / 台服
  const LOCALE = globalThis.PMZ_LOCALE ?? M.langOf(location.href);
  const POE_VER = IS_POE2 ? 'Poe2' : 'Poe1'; // 書籤/歷史的 poeVersion 欄位用的字面值
  // 站別(2026-09-21):國際服 / 台服。台服拔掉翻譯、雙語、poe.ninja 物價三項;
  // 書籤與歷史兩服共用,但聯盟名各服各自(台服是中文),所以聯盟設定分站存。
  const SITE = (globalThis.PMZ_SITE
    ?? (/(^|\.)pathofexile\.tw$/.test(location.hostname) ? 'tw' : 'intl')) === 'tw' ? 'tw' : 'intl';
  const IS_TW = SITE === 'tw';
  // 聯盟設定鍵:`league` / `lastLeague`(PoE1 國際服,舊鍵不動)+ `2`(PoE2)+ `Tw`(台服)
  const leagueKey = (poeVersion, kind) => `${kind}${poeVersion === 'Poe2' ? '2' : ''}${IS_TW ? 'Tw' : ''}`;
  // 這一頁有沒有物價分頁:poe.ninja 只有 PoE1 國際服的資料(台服拔掉,使用者裁定)
  const HAS_PRICES = !IS_POE2 && !IS_TW && !LOCALE;

  const DEFAULT_SETTINGS = {
    autoInstantBuyout: false, // 開頁自動把狀態設為「即刻購買」
    highlightPseudo: true, // 結果列的偽屬性(合計)詞綴高亮
    modFilterButtons: true, // 結果列每條詞綴右側的 ＋/− 篩選按鈕(content/mod-row.js 讀同一個鍵)
    tierBadges: true, // 結果列每條詞綴的階級徽章「T2 高」(content/tier-badge.js 讀同一個鍵)
    tierPicker: true, // 篩選列每條詞綴 MIN 左側的階級選單「≈T▾」(content/tier-picker.js、bg/tiers.js 讀同一個鍵)
    // ⚠ 舊的 tierPickerMode(inclusive / strict)2026-10-09 使用者裁定移除:階級選單一律填階級下限。
    //   舊使用者 storage 裡留著無害,讀取端不再看它。
    // 「大量賣家」分頁(預設關,使用者 2026-10-05 裁定):同一賣家有 ≥2 筆上架時分組列出;關掉時 rail 鈕與分頁都藏起來
    bulkSellers: false,
    // 大量賣家每組預設展開(true)或收合(false);在分頁上直接切換(使用者 2026-10-06 要求),預設維持原本的展開
    bulkExpand: true,
    // 大量賣家分頁開著時自動載入到前幾筆:0 = 關、50、100(使用者 2026-10-07 要求;讀取一律過 pmzBulk.normLoad)
    bulkLoad: 50,
    bulkMin: 2, // 大量賣家:一個賣家至少幾筆才列出(2 / 3 / 5)
    // 結果列 poedb / wiki 快捷鈕(預設關;只掛傳奇與寶石、只掛國際服;content/result-links.js 讀同一個鍵)
    resultLinks: false,
    // ⚠ 兩款的聯盟名不同(PoE1「Allflame」/ PoE2「Runes of Aldur」),**一定要分開存**
    //   —— 共用一個欄位會讓 PoE2 書籤套上 PoE1 的聯盟,開出空搜尋而且完全無聲。
    //   `league` / `lastLeague` **維持是 PoE1 的**(不做 migration,現有設定原封不動),
    //   PoE2 另立 `league2` / `lastLeague2`。
    league: '', // PoE1 聯盟:物價與書籤共用;空字串 = 自動(poe.ninja 最新 / 目前頁面)
    league2: '', // PoE2 聯盟
    sidebarSide: 'right',
    sidebarWidth: 420, // 面板寬度(px,拖內側邊緣調整;顯示時一律過 M.sidebarWidth)
    sidebarTop: 45, // 開關鈕垂直位置(vh 百分比,可拖曳調整)
    keepPanelOpen: true, // 常駐維持展開:換頁後照上次的開/關與分頁還原(狀態本身存在 sidebarUi)
    dragHintDismissed: false, // 書籤分頁頂部「怎麼拖曳」提示條按過「知道了」
    lastLeague: '', // PoE1 最後看到的聯盟,設定為「自動」時當退路
    lastLeague2: '', // PoE2 同上
    // 台服各一份(聯盟名是中文,與國際服不通用;空字串 = 自動)
    leagueTw: '',
    league2Tw: '',
    lastLeagueTw: '',
    lastLeague2Tw: '',
  };

  const state = {
    data: { version: M.VERSION, folders: [] },
    settings: { ...DEFAULT_SETTINGS },
    iconList: [], // 遊戲圖像清單(內建 data/icons.json)
    iconLegacy: {}, // 已移除的舊圖示路徑 → 現行圖示(data/icons-legacy.json)
    iconIndex: null, // 英文名 → 圖檔位址(匯入時對照 Extension 的 icon 列舉)
    itemMap: null, // 物價分頁的中文名對照(懶載入)
    prices: { league: null, list: [], at: 0, filter: '', openCats: new Set(['Currency']) },
    ninjaLeagues: null, // poe.ninja 聯盟清單 {leagues, latest}(懶載入)
    ninjaPerm: null, // poe.ninja 選用權限:null = 還沒查
    // 與 popup 共用的兩個 storage 鍵。⚠ 一定要進 state:render 是「清空再重畫」,
    // 在 render 裡非同步讀 storage 再 append,兩次 render 交錯就會畫出兩份
    // (2026-08-16 使用者截圖回報:切一次中文化,下半部整組重複)。
    language: 'zh_tw',
    bilingualMods: false,
    biSize: null, // 雙語小字字級(storage bilingualFontSize;shared/bi-style.js 驗證)
    biColor: null, // pobb.in / poe.ninja 雙語小字顏色(storage bilingualColor)
    siteZh: false, // pobb.in 中文化(storage siteZh;2026-11-04 起開關只在這裡,不在 popup)
    localesPerm: null, // 官方語言子網域選用權限:null = 還沒查
    poe2Perm: null, // PoE2 新官網(pathofexile2.com)選用權限:null = 還沒查
    pobbPerm: null, // pobb.in 選用權限:null = 還沒查
    transStatus: null, // translation:status 的回應(翻譯資料區展開時才抓)
    settingsOpen: null, // 設定分頁目前展開哪一個摺疊區(一次一區;null = 全收)。記在 sidebarUi
    uiLang: 'zh', // 擴充介面語言(與 popup 共用 uiLang 鍵)
    uiLangChosen: false, // 使用者選過語言沒有(沒選 = 全新安裝,顯示選擇列)
    history: [], // 最近開過的搜尋(只記有名字的)
    historyPickId: null, // 歷史列展開「加入書籤」的那一筆
    tab: 'bookmarks',
    open: false,
    addFormOpen: false,
    editingFolderId: null, // 正在改名(同時顯示圖示選擇器)的資料夾
    copyPick: null, // 多選複製模式:null = 沒在選;Set(資料夾 id) = 正在勾選要複製的資料夾
    dataMsg: null, // 匯出/匯入結果訊息 { ok, text, detail? }
    codeBoxOpen: null, // 匯入輸入框:null | 'ext'(Extension 匯出碼)| 'pob'(PoB code)
    // 書籤/歷史頂部的遊戲分頁:'Poe1' | 'Poe2'。
    // 預設跟著目前頁面的遊戲,換頁(SPA 導航)時自動切過去;使用者手動點過之後
    // 維持到下一次換頁。這是「現在在看哪一款」,不是偏好,所以不進 settings。
    gameTab: POE_VER,
    // 匯入時先解析檔案再問要匯入什麼(檔案裡有什麼,開之前根本不知道)
    pendingImport: null, // { folders, report, isBackup, settings, history, exportedAt, counts, name }
    // 大量賣家:目前頁面已載入結果的 id → { item, listing }(page/fetch-tap.js 送來,只放記憶體)
    bulk: new Map(),
    bulkFlipped: new Set(), // 手動點過、與預設(settings.bulkExpand)相反的賣家(只放記憶體,換搜尋或切預設就清)
    bulkMsg: null, // { seller, text }:「購買」找不到官網那顆鈕時,在那一組底下顯示一行
    // 大量賣家自動載入的執行狀態(只放記憶體;目標筆數是另一回事,存 settings.bulkLoad)。
    //   phase:idle / loading / first / busy / waiting / done / full / cap / stopped / noRate / policy / live / none / unavailable
    //   (各自的意思見 pumpBulkLoad 一節與 pmzBulk.planStep)
    bulkAuto: { phase: 'idle', epoch: null, loaded: 0, total: 0, steps: 0, retries: 0, rpcFails: 0, stopped: false, until: 0, rate: null, rateSeq: 0, lastFireAt: 0, lastRespAt: 0 },
  };

  // 介面語言:改 PMZ_I18N 的語言 + 重填外殼文字(rail / 標頭 / 分頁列)。
  // 物價分頁的中文名對照依語言決定讀不讀,換語言就作廢重讀。
  // ⚠ 語言**由使用者自己選**,不依瀏覽器判斷(使用者 2026-09-21 裁定)。
  //   還沒選(全新安裝)→ 介面先用中文顯示、每個分頁頂端出現選擇列,選好之前不讀任何中文資料。
  function setUiLang(v) {
    state.uiLangChosen = globalThis.PMZ_I18N.isChosen(v);
    state.uiLang = globalThis.PMZ_I18N.normalize(v);
    globalThis.PMZ_I18N.setLang(state.uiLang);
    document.documentElement.classList.toggle('pmz-lang-ja', state.uiLang === 'ja'); // 日文字型(sidebar.css)
    state.itemMap = null;
    if (panel) applyShellText();
  }

  // 使用者選了語言(設定分頁或頂端選擇列)。與 popup 同一個 uiLang 鍵:
  // 選 English 時交易站一併還原英文,背景會把已下載的中文資料清掉(background.js);
  // 選中文則套用中文化並建置。
  function chooseUiLang(val) {
    if (!globalThis.PMZ_I18N.isChosen(val) || (state.uiLangChosen && val === state.uiLang)) return;
    // 會翻交易站的語言(目前只有中文)才開翻譯、建資料;其他語言交易站一律官方英文
    const { translatesSite } = globalThis.PMZ_I18N.langInfo(val);
    const language = translatesSite ? 'zh_tw' : 'us';
    chrome.storage.local.set({ uiLang: val, language });
    setUiLang(val);
    state.language = language;
    if (translatesSite && !IS_TW && !LOCALE) chrome.runtime.sendMessage({ t: 'translation:build', game: GAME.id }).catch(() => {});
    render();
  }

  // 顯示中文物品名的條件:選了中文介面 + 國際服 + 交易站翻譯開著。
  // ⚠ English 介面「不載入任何中文資料」(使用者 2026-09-21 裁定)—— 不只不顯示,連讀都不讀。
  function showZhNames() {
    return state.uiLangChosen && state.uiLang === 'zh' && !IS_TW && !LOCALE && state.language === 'zh_tw';
  }

  // 還沒選語言時,每個分頁頂端的選擇列。文字中英並列(看不懂中文的人也要看得懂)。
  function renderLangChooser(body) {
    if (state.uiLangChosen) return;
    const box = el('div', 'pmz-lang-choose');
    box.appendChild(el('div', 'pmz-lang-choose-title', '選擇介面語言 / Choose your language'));
    box.appendChild(langSelect());
    body.appendChild(box);
  }

  // 介面語言下拉:選項一律由 shared/i18n.js 的語言清單長出來(加語言不必動這裡;
  // 使用者 2026-09-21 要求改下拉以保留擴充性)。語言名是 endonym,不隨介面語言翻。
  // 還沒選時多一個「請選擇」佔位項。
  function langSelect(inline = false) {
    const sel = el('select', `pmz-select pmz-lang-select${inline ? ' pmz-select-inline' : ''}`);
    if (!state.uiLangChosen) {
      const ph = el('option', null, '— Choose —');
      ph.value = '';
      ph.disabled = true;
      sel.appendChild(ph);
    }
    for (const l of globalThis.PMZ_I18N.langs()) {
      const opt = el('option', null, l.name);
      opt.value = l.id;
      sel.appendChild(opt);
    }
    sel.value = state.uiLangChosen ? state.uiLang : '';
    sel.addEventListener('change', () => { if (sel.value) chooseUiLang(sel.value); });
    return sel;
  }

  // ── URL 解析與 SPA 導航偵測 ──
  function currentSearch() {
    return M.parseSearchUrl(location.href);
  }

  // 聯盟設定是 per-game 的,而且要看**書籤自己的**遊戲,不是目前頁面的 ——
  // 在 PoE1 頁面點一個 PoE2 書籤,套 PoE1 的聯盟就會開出空搜尋。
  // 站也要看:台服的聯盟設定另存一份,書籤自己存的聯盟只在同一服才採用(見 resolveLeague)。
  function leagueOptsFor(poeVersion) {
    return {
      settingLeague: state.settings[leagueKey(poeVersion, 'league')],
      lastLeague: state.settings[leagueKey(poeVersion, 'lastLeague')],
      site: SITE,
    };
  }

  function leagueFor(bm) {
    // ⚠ resolveLeague 的第三順位是「目前頁面的聯盟」。書籤與本頁不同款時那個值是
    //   **另一款的聯盟**,不能用 —— 傳 null 讓它跳過這一順位。
    const sameGame = (bm?.poeVersion ?? 'Poe1') === POE_VER;
    return M.resolveLeague(bm, sameGame ? location.href : null, leagueOptsFor(bm?.poeVersion));
  }

  function urlFor(bm) {
    return M.buildTradeUrl(location.origin, bm, leagueFor(bm));
  }

  // 書籤/歷史是否屬於**目前選中的分頁**(不是目前頁面 —— 使用者可以手動切過去看)
  // ⚠ 依網域只顯示這一站的(使用者 2026-09-23 要求):國際服建的書籤/歷史只在國際服出現、
  //   台服建的只在台服出現。資料仍存在同一份 storage(備份一次帶走兩站),只是畫面過濾;
  //   舊資料沒有 site = 國際服。被濾掉的數量要講出來(見 otherSiteNote)。
  function onThisSite(entry) {
    return (entry?.site ?? 'intl') === SITE;
  }
  function inCurrentGame(entry) {
    return onThisSite(entry) && (entry?.poeVersion ?? 'Poe1') === state.gameTab;
  }
  // 目前頁面所屬的空間(國際服/台服 × PoE1/PoE2)。新資料夾記下它,空資料夾只在建立的站+代顯示。
  const SCOPE = { site: SITE, poeVersion: POE_VER };
  // 資料夾自己的空間(對照的是分頁選中的那一代):新建的有記;沒記的(匯入、329.5.10 以前建的)只算國際服,兩代都可見
  function folderInScope(folder) {
    if (folder?.site || folder?.poeVersion) return folder.site === SITE && folder.poeVersion === state.gameTab;
    return SITE === 'intl';
  }
  // 其他空間有幾筆:畫面上看不到的東西要講出來,不能默默少
  function otherScopeNote(body, n, key) {
    if (n) body.appendChild(el('div', 'pmz-hint', tr(key, { n })));
  }

  // ── 資料夾也依分頁過濾(使用者 2026-09-08 回報:PoE2 分頁看得到整排 PoE1 資料夾)──
  // 規則:有這一款的書籤才出現;**完全空的資料夾照樣出現**(剛按「新資料夾」建的,
  // 不出現會像是建失敗);子資料夾留下時父也要留。計數只算這一款。
  // ⚠ 回傳的是 state.data.folders 裡的**同一批物件**(不是複本)——改名、拖曳、刪除
  //   都直接改這些物件,給複本會讓操作寫到空氣裡。
  // game 預設是書籤分頁目前選的那款;「加入書籤」的資料夾下拉要用**書籤本身**那款
  // (目前頁面 POE_VER、歷史紀錄的 poeVersion),與分頁無關。
  function gameCountOf(folder, game = state.gameTab) {
    return (folder?.bookmarks ?? []).filter((b) => onThisSite(b) && (b?.poeVersion ?? 'Poe1') === game).length;
  }
  function folderGameTotal(folder, game = state.gameTab) {
    let n = gameCountOf(folder, game);
    if (!folder?.parentId) for (const c of M.childFolders(state.data.folders, folder.id)) n += gameCountOf(c, game);
    return n;
  }
  function visibleFolders(game = state.gameTab) {
    const all = state.data.folders;
    const keep = new Set();
    for (const f of all) {
      // 有這個空間的書籤 → 顯示;完全空的 → 只在它建立的那個空間顯示
      if (gameCountOf(f, game) > 0 || (M.folderTotal(all, f) === 0 && folderInScope(f))) keep.add(f.id);
    }
    for (const f of all) if (f.parentId && keep.has(f.id)) keep.add(f.parentId);
    return all.filter((f) => keep.has(f.id));
  }

  // ── 帶條件的書籤:開過一次就把官方搜尋編號記起來 ──
  // 這種書籤存的是查詢條件,每次開都要讓官網重新建立一次搜尋(所以「點下去很慢」)。
  // 開啟前先把「我正在開哪一個書籤」寫進 sessionStorage(點下去會整頁重載,記憶體留不住),
  // 頁面回來後看到網址已經變成 /search/<聯盟>/<編號> 就寫回書籤,下次直接開那個編號。
  const PENDING_KEY = 'pmz-pending-open';

  function openBookmark(bm) {
    const league = leagueFor(bm);
    // 兩種情況要記下「我正在開哪一個書籤」:
    //   ① 帶條件的書籤 —— 官網會把 `?q=` 換成正式編號,記下來下次直接開
    //   ② 舊短編號的書籤 —— 官網載完會 replaceState 成新格式,那一刻就是
    //     把查詢內容搬回使用者手上的機會(見 bookmarks-model 的 isLegacySearchId)
    if ((!bm.searchId && bm.query) || M.isLegacySearchId(bm.searchId)) {
      try {
        sessionStorage.setItem(PENDING_KEY, JSON.stringify({ id: bm.id, league, at: Date.now() }));
      } catch (_) { /* 無痕或配額問題:頂多下次還是慢一點 */ }
    }
    location.href = M.buildTradeUrl(location.origin, bm, league);
  }

  // 在新分頁開啟(中鍵 / Ctrl + 點)。
  // shortcut: 不記 PENDING_KEY(sessionStorage 不跨分頁),帶條件的書籤在新分頁不會寫回正式編號;有人嫌慢再改用 storage 傳遞。
  function openBookmarkNewTab(bm) {
    const url = M.buildTradeUrl(location.origin, bm, leagueFor(bm));
    window.open(url, '_blank', 'noopener');
  }

  function adoptSearchId() {
    let pending = null;
    try {
      pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null');
    } catch (_) { /* 壞掉就當沒有 */ }
    if (!pending?.id) return;
    if (Date.now() - (pending.at ?? 0) > 60_000) {
      try { sessionStorage.removeItem(PENDING_KEY); } catch (_) {}
      return;
    }
    const cur = M.parseSearchUrl(location.href);
    if (!cur?.searchId) return; // 官網還在把 ?q= 換成編號,等下一次網址變化
    for (const folder of state.data.folders) {
      const bm = folder.bookmarks.find((b) => b.id === pending.id);
      if (!bm) continue;
      if ((bm.lang ?? '') !== (cur.lang ?? '')) break; // 編號裡是另一個語言的物品名,不能寫回這筆書籤
      // ⚠ 判斷一律走 planSearchIdAdoption(純函式、有離線鎖)——
      //   這裡只負責把結果寫回去。不要把判斷搬回這一層。
      const plan = M.planSearchIdAdoption(bm, cur.searchId, pending.league, SITE);
      // 官網還沒把網址換成新格式:**保留 pending**,等下一次網址變化。
      // 這一行不能拿掉 —— init() 那一次常常就跑在 replaceState 之前。
      if (plan?.kind === 'wait') return;
      if (plan?.kind === 'cache') {
        bm.cachedSearchId = plan.searchId;
        bm.cachedLeague = plan.league;
        bm.cachedSite = plan.site; // 編號是這一服建的,另一服開時要重建
        persist();
        dbg(`[PTM] 書籤「${bm.name}」記下搜尋編號 ${plan.searchId}(${plan.league}),下次直接開`);
      } else if (plan?.kind === 'upgrade') {
        const legacy = bm.searchId;
        bm.searchId = plan.searchId;
        bm.name = plan.name;
        persist();
        dbg(`[PTM] 書籤「${bm.name}」的舊編號 ${legacy} 已升級成新格式網址`);
      }
      break;
    }
    try { sessionStorage.removeItem(PENDING_KEY); } catch (_) {}
  }

  function guessSearchName() {
    for (const [sel, kind] of NAME_SOURCES) {
      const node = document.querySelector(sel);
      const raw = kind === 'value' ? node?.value : node?.textContent;
      const text = raw?.trim().replace(/^~/, '');
      const hint = node?.closest?.('.multiselect')?.querySelector('input')?.placeholder?.trim(); // 任何語言的提示字都不是名稱
      if (text && text !== hint && !NAME_PLACEHOLDER_RE.test(text)) return text.slice(0, 60);
    }
    return null;
  }

  // 記住最後看到的聯盟:書籤存的是與聯盟無關的 search id,不在搜尋頁時要有退路
  function rememberLeague() {
    const league = M.leagueFromHref(location.href);
    const key = leagueKey(POE_VER, 'lastLeague');
    if (league && league !== state.settings[key]) {
      state.settings[key] = league;
      persistSettings();
    }
  }

  // 網址換到另一款時(官網 SPA 內導航),書籤/歷史的分頁自動跟著切過去。
  // ⚠ 只有**真的換款**才動:同一款內換聯盟/換搜尋不該把使用者手動切過去的分頁拉回來。
  function syncGameTab() {
    const now = /^\/trade2(\/|$)/.test(location.pathname)
      || /^\/trade\/[^/]+\/poe2(\/|$)/.test(location.pathname) || ON_POE2_SITE ? 'Poe2' : 'Poe1';
    if (state.gameTab === now) return false;
    state.gameTab = now;
    return true;
  }

  let lastHref = location.href;
  function onUrlMaybeChanged() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    // 新官網切語言不重新載入,但翻譯、結果列等腳本是載入時決定要不要啟用的 → 到了交易頁就重載一次
    if (ON_POE2_SITE && onTradePage() && M.langOf(location.href) !== LOCALE) { location.reload(); return; }
    applyPageSqueeze(); // 新官網在交易頁與其他頁之間切換不會重新載入
    syncGameTab();
    rememberLeague();
    adoptSearchId(); // ?q= 換成正式編號的那一刻,把編號寫回書籤
    scheduleHistory();
    resetBulk();
    if (state.open && (state.tab === 'bookmarks' || state.tab === 'history' || state.tab === 'bulk')) render();
  }
  // navigation API 有就用它,沒有才退回輪詢。
  // ⚠ 以前是兩條無條件並行 —— 現代 Chrome 兩條都在跑,每秒醒來一次純粹是白費。
  //   輪詢那條不能刪:Firefox 147 才有 navigation API,而 Firefox 版最低支援 140。
  if (globalThis.navigation?.addEventListener) {
    globalThis.navigation.addEventListener('navigatesuccess', onUrlMaybeChanged);
  } else {
    setInterval(onUrlMaybeChanged, 1000);
  }

  // ── 功能導覽的示範資料(使用者 2026-12-06:導覽要「實際展示」,全新安裝時書籤 / 歷史 / 物價都是空的)──
  // content/tour.js 經 __pmzSidebarApi.setDemo(true) 打開:把真資料收進 demoSaved、換上示範資料;
  // setDemo(false)(導覽結束 / 略過 / 離開頁面)原封不動換回來。
  // ⚠ 示範期間**一律不寫 storage**:persist 直接跳過;換頁記歷史、別的分頁改書籤、物價載入回來,
  //   都寫進 demoSaved 那份真資料。面板頂端掛「示範資料」橫條,不讓人誤會。
  let demoSaved = null;
  const isDemo = () => demoSaved !== null;
  const DEMO_LEAGUE = 'Standard';
  function demoBookmark(i, name, extra = {}) {
    return { id: `bm-pmzdemo${i}`, name, searchId: `pmzDemo${i}`, league: DEMO_LEAGUE, type: 'search', poeVersion: POE_VER, site: SITE, pinned: false, isDone: false, createdAt: 0, ...extra };
  }
  function demoData() {
    const top = { ...M.newFolder(tr('sb.demo.folder1'), '💰', null, SCOPE), id: 'fd-pmzdemo1' };
    top.bookmarks = [
      demoBookmark(1, tr('sb.demo.bm1'), { pinned: true }),
      demoBookmark(2, tr('sb.demo.bm2'), { type: 'exchange' }),
    ];
    const child = { ...M.newFolder(tr('sb.demo.folder2'), '🗺️', top.id, SCOPE), id: 'fd-pmzdemo2' };
    child.bookmarks = [demoBookmark(3, tr('sb.demo.bm3'))];
    const other = { ...M.newFolder(tr('sb.demo.folder3'), '⚔️', null, SCOPE), id: 'fd-pmzdemo3' };
    other.bookmarks = [demoBookmark(4, tr('sb.demo.bm4')), demoBookmark(5, tr('sb.demo.bm5'))];
    return { version: M.VERSION, folders: [top, child, other] };
  }
  function demoHistory() {
    const now = Date.now();
    return [
      [tr('sb.demo.h1'), 4], [tr('sb.demo.h2'), 25], [tr('sb.demo.h3'), 90], [tr('sb.demo.h4'), 60 * 26],
    ].map(([name, min], i) => ({ searchId: `pmzDemoH${i}`, league: DEMO_LEAGUE, type: 'search', poeVersion: POE_VER, site: SITE, name, at: now - min * 60000 }));
  }
  // 物價:數字只是示範,不是行情(橫條上寫清楚)。名稱用英文原名,中文名沿用真的 itemMap(翻譯資料),不寫死
  const DEMO_PRICES = [
    ['Mirror of Kalandra', 'Currency', 98000, 520],
    ['Divine Orb', 'Currency', 188, 400],
    ['Exalted Orb', 'Currency', 14, 300],
    ['Chaos Orb', 'Currency', 1, 900],
    ['Orb of Annulment', 'Currency', 4.5, 8],
    ['Awakened Sextant', 'Currency', 2.2, 200],
  ];
  function setDemo(on) {
    if (on && !demoSaved) {
      demoSaved = { data: state.data, history: state.history, prices: state.prices, gameTab: state.gameTab };
      state.data = demoData();
      state.history = demoHistory();
      state.gameTab = POE_VER;
      state.prices = { league: DEMO_LEAGUE, list: DEMO_PRICES.map(([name, category, value, count]) => ({ name, category, value, count, ...(name === 'Mirror of Kalandra' ? { div: value / 188 } : {}) })), at: Date.now(), filter: '', openCats: new Set(['Currency']) };
      // 中文名對照不換:真的 itemMap 就有這些通貨;還沒載過就照 loadPrices 的規則補載(English 介面不載)
      if (!state.itemMap) {
        state.itemMap = {};
        if (showZhNames()) chrome.storage.local.get('itemMap').then(({ itemMap }) => {
          state.itemMap = itemMap ?? {};
          if (state.open && state.tab === 'prices') render();
        });
      }
    } else if (!on && demoSaved) {
      Object.assign(state, { data: demoSaved.data, history: demoSaved.history, prices: demoSaved.prices, gameTab: demoSaved.gameTab });
      demoSaved = null;
    } else {
      return;
    }
    state.addFormOpen = false;
    state.editingFolderId = null;
    state.historyPickId = null;
    if (state.open) render();
  }

  // ── 儲存 ──
  // 每個分頁一個實例 id,寫入時蓋章;onChanged 據此辨識「自己寫的」,
  // 避免自我寫入把 state.data 換成反序列化副本。
  const INSTANCE_ID = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let saveTimer = null;
  function persist() {
    if (isDemo()) return; // 導覽示範中:畫面上是示範資料,絕不寫回
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      state.data._writer = INSTANCE_ID;
      chrome.storage.local.set({ bookmarkData: state.data });
    }, 300);
  }

  function persistSettings() {
    chrome.storage.local.set({ settings: state.settings });
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch (_) { /* MAIN world 下次重整讀到 */ }
  }

  // ── UI 基礎 ──
  // rail = 面板同側邊緣的直立圖示欄(書籤 / 設定 / 贊助 / Discord),取代原本單顆 ☰ 開關鈕。
  // railBtns 只放「會隨面板狀態高亮」的兩顆(書籤、設定),外部連結不需要。
  let panel, rail;
  const railBtns = {};

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function applySide() {
    const left = state.settings.sidebarSide === 'left';
    rail.classList.toggle('pmz-left', left);
    panel.classList.toggle('pmz-left', left);
    applyWidth();
  }

  // 面板寬度可拖曳調整(settings.sidebarWidth)。視窗窄時只縮顯示寬度,不改存的值。
  const shownWidth = () => M.sidebarWidth(state.settings.sidebarWidth, window.innerWidth);
  function applyWidth() {
    panel.style.setProperty('--pmz-panel-w', `${shownWidth()}px`);
    applyPageSqueeze();
  }

  // 拖面板內側邊緣改寬度,雙擊還原。lostpointercapture 也算結束(被系統或別的視窗搶走時不會卡在拖曳中)。
  function enableResize(handle) {
    let drag = null;
    const end = () => {
      if (drag && state.settings.sidebarWidth !== drag.saved) persistSettings();
      drag = null;
    };
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); // 拖曳時不選到官網的字
      drag = { startX: e.clientX, startW: shownWidth(), saved: state.settings.sidebarWidth };
      try { handle.setPointerCapture(e.pointerId); } catch (_) { /* 合成事件沒有可 capture 的 pointer:照樣能拖 */ }
    });
    handle.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.startX;
      // 沒真的拖(手抖 < 3px)不改存的值(視窗窄時存的值可能比顯示的寬);拖過之後拖回原點也要照算
      if (!drag.moved && Math.abs(dx) < 3) return;
      drag.moved = true;
      state.settings.sidebarWidth = M.sidebarWidth(drag.startW + (state.settings.sidebarSide === 'left' ? dx : -dx), window.innerWidth);
      applyWidth(); // 瀏覽器已把 pointermove 併成一幀一次,不必再節流
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(type, end);
    handle.addEventListener('dblclick', () => {
      state.settings.sidebarWidth = M.SIDEBAR_WIDTH.DEFAULT;
      applyWidth();
      persistSettings();
    });
    window.addEventListener('resize', applyWidth);
  }

  // 面板開啟時把官網內容縮窄讓開,而不是蓋在頁面上(PoE Trade Extension 的做法:
  // 對 `.container-fluid .content` 設 float + width,收合時把兩個 inline 屬性拿掉)。
  // 面板本身仍是 position:fixed,這裡只動官網那一格。
  // ⚠ 讓開的寬度 = 面板顯示寬度 + 全高 rail 44(M.SIDEBAR_WIDTH.RAIL,與 sidebar.css 的 .pmz-open 偏移同步)。
  // 找不到 .content(官網改版或還沒渲染)就靜靜略過,不可拋 —— 側邊欄其他功能不該因此掛掉。
  function applyPageSqueeze() {
    if (ON_POE2_SITE) {
      // 新官網:單頁應用換頁會把內容整個換掉 → 變數掛在 <html> 上,由 CSS 讓整個 #app 讓開(sidebar.css)
      const root = document.documentElement;
      const on = onTradePage();
      root.classList.toggle('pmz-off-trade', !on);
      const gap = on && state.open ? `${shownWidth() + M.SIDEBAR_WIDTH.RAIL}px` : '0px';
      const left = state.settings.sidebarSide === 'left';
      root.style.setProperty('--pmz-squeeze-left', left ? gap : '0px');
      root.style.setProperty('--pmz-squeeze-right', left ? '0px' : gap);
      return;
    }
    const content = document.querySelector('.container-fluid .content');
    if (!content) return;
    if (state.open) {
      content.style.float = state.settings.sidebarSide === 'left' ? 'right' : 'left';
      content.style.width = `calc(100% - ${shownWidth() + M.SIDEBAR_WIDTH.RAIL}px)`;
    } else {
      content.style.removeProperty('float');
      content.style.removeProperty('width');
    }
  }

  // rail 常駐不隱藏。兩種型態(PoE Trade Extension 的擺法):
  //   收合:小塊、停在 sidebarTop、可拖曳;只有 書籤/設定/贊助/Discord。
  //   開啟:貼螢幕邊的全高直立欄(.pmz-rail-full),面板停靠在它內側不重疊;
  //         多出 收合✕/歷史/物價,分頁鈕依 state.tab 高亮,不可拖曳。
  // 按鈕一次建好,這裡只切 class 與 hidden(⚠ .pmz-rail-btn 是 display:flex,
  // CSS 要有 [hidden]{display:none} 才真的藏得住)。
  const RAIL_OPEN_ONLY = ['close', 'history', 'prices', 'bulk'];
  function updateRail() {
    const open = !!state.open;
    rail.classList.toggle('pmz-rail-full', open);
    rail.title = open ? '' : tr('sb.rail.dragHint');
    for (const k of RAIL_OPEN_ONLY) if (railBtns[k]) railBtns[k].hidden = !open || !tabEnabled(k);
    for (const tab of ['bookmarks', 'history', 'prices', 'bulk', 'settings']) {
      railBtns[tab]?.classList.toggle('pmz-rail-active', open && state.tab === tab);
    }
    applyTop();
  }

  // ── 面板開/關與所在分頁:跨頁面保留 ──
  // 點書籤、換搜尋都是整頁重載,以前每換一頁面板就收起來(2026-09-14 使用者要求維持)。
  // ⚠ 不放進 settings:settings 會進備份檔,而且 mod-row.js 監聽 settings 的每一次變動;
  //   開關面板是很頻繁的動作,另立一個鍵。其他分頁改了**不即時同步**,下次載入才套用
  //   —— 同時開兩個交易站分頁時,一邊收合不該把另一邊也收起來。
  const UI_KEY = 'sidebarUi';
  // 第二欄是字串表的鍵(不是字),render 時才取字 —— 語言在載入後才設定
  const PANEL_TABS = !HAS_PRICES
    ? [['bookmarks', 'sb.tab.bookmarks'], ['history', 'sb.tab.history'], ['bulk', 'sb.tab.bulk'], ['settings', 'sb.tab.settingsIcon']]
    : [['bookmarks', 'sb.tab.bookmarks'], ['history', 'sb.tab.history'], ['prices', 'sb.tab.prices'], ['bulk', 'sb.tab.bulk'], ['settings', 'sb.tab.settingsIcon']];
  // 由設定開關決定顯示與否的分頁(關掉 = rail 鈕與分頁都藏起來,停在上面的退回書籤)
  const tabEnabled = (tab) => tab !== 'bulk' || (state.settings.bulkSellers === true && !LOCALE);

  function persistUi() {
    chrome.storage.local.set({ [UI_KEY]: { open: !!state.open, tab: state.tab, settingsOpen: state.settingsOpen } });
  }

  // 存下來的狀態可能來自另一款遊戲的頁面(PoE1 的「物價」在 PoE2 沒有)或舊資料,不合法就退回書籤
  function restoredTab(saved) {
    const tab = PANEL_TABS.some(([id]) => id === saved?.tab) ? saved.tab : 'bookmarks';
    return tabEnabled(tab) ? tab : 'bookmarks';
  }

  function setOpen(open, { save = true } = {}) {
    state.open = open;
    panel.classList.toggle('pmz-open', open);
    updateRail();
    applyPageSqueeze();
    if (save) persistUi();
    if (open) render();
  }

  function applyTop() {
    if (state.open) { rail.style.top = ''; return; } // 開啟時 rail 全高(top/bottom 由 CSS 定),不吃 sidebarTop
    const pct = Math.min(88, Math.max(3, Number(state.settings.sidebarTop) || 45));
    rail.style.top = `${pct}%`; // 面板為全高固定,只有 rail 跟著拖曳
  }

  // 整條 rail 可垂直拖曳(位移超過門檻視為拖曳,放開後不觸發子按鈕的 click)。
  // 只在收合狀態有效:開啟時 rail 是全高欄,沒有「位置」可拖。
  // ⚠ pointer capture 要設在 e.target(被按到的那顆按鈕)而不是 rail 本身:
  //   Chrome 會把 click 派給「持有 capture 的元素」,設在 rail 上子按鈕就永遠收不到 click。
  //   設在按鈕上,pointermove/up 仍會冒泡到 rail,這裡的監聽照常收得到。
  function enableDrag() {
    let drag = null;
    let suppressClick = false;
    rail.addEventListener('pointerdown', (e) => {
      if (state.open) return;
      drag = { startY: e.clientY, startPct: Number(state.settings.sidebarTop) || 45, moved: false };
      try { e.target.setPointerCapture(e.pointerId); } catch (_) { /* 非 Element 目標:不 capture 也能拖 */ }
    });
    rail.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dy = e.clientY - drag.startY;
      if (Math.abs(dy) > 5) drag.moved = true;
      if (!drag.moved) return;
      state.settings.sidebarTop = drag.startPct + (dy / window.innerHeight) * 100;
      applyTop();
    });
    rail.addEventListener('pointerup', () => {
      if (drag?.moved) {
        suppressClick = true;
        persistSettings();
      }
      drag = null;
    });
    // capture 階段掛在 rail:子按鈕的 click 監聽是 target 階段,這裡先攔就能整顆吞掉
    rail.addEventListener('click', (e) => {
      if (suppressClick) {
        suppressClick = false;
        e.stopImmediatePropagation();
      }
    }, true);
  }

  // ── rail 圖示:全部自繪(24×24 viewBox,線條風格,顏色跟 currentColor)──
  // 不用 emoji(跨系統長相不一)、不抄任何第三方擴充的圖;每個圖示是一組 path d。
  const RAIL_ICON_PATHS = {
    // 收合 ✕:兩條斜線
    close: ['M6 6l12 12M18 6L6 18'],
    // 歷史:時鐘(圓 + 指針)
    history: ['M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z', 'M12 7v5l3 2'],
    // 物價:三枚疊起的錢幣
    prices: [
      'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z',
      'M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6',
      'M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
    ],
    // 書籤旗標
    bookmark: ['M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z'],
    // 大量賣家:三層疊起的紙(菱形頂層 + 兩道底層邊)
    layers: ['M12 3l9 4.5-9 4.5-9-4.5z', 'M3 12l9 4.5 9-4.5', 'M3 16.5l9 4.5 9-4.5'],
    // 八齒齒輪 + 中心圓
    gear: [
      'M19.45 10.49L21.92 10.7L21.92 13.3L19.45 13.51L18.33 16.2L19.93 18.09L18.09 19.93L16.2 18.33L13.51 19.45L13.3 21.92L10.7 21.92L10.49 19.45L7.8 18.33L5.91 19.93L4.07 18.09L5.67 16.2L4.55 13.51L2.08 13.3L2.08 10.7L4.55 10.49L5.67 7.8L4.07 5.91L5.91 4.07L7.8 5.67L10.49 4.55L10.7 2.08L13.3 2.08L13.51 4.55L16.2 5.67L18.09 4.07L19.93 5.91L18.33 7.8z',
      'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    ],
    // 問號圈:功能導覽(重新播放)
    help: [
      'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
      'M9.6 9.3a2.5 2.5 0 0 1 4.9.7c0 1.7-2.5 2.2-2.5 3.8',
      'M12 17h.01',
    ],
    // 咖啡杯:杯身、把手、兩縷蒸氣、杯墊
    coffee: [
      'M4 9h12v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z',
      'M16 11h1.5a2.5 2.5 0 0 1 0 5H16',
      'M7.5 3.5c0 1.2 1 1.3 1 2.5s-1 1-1 2.5M10.5 3.5c0 1.2 1 1.3 1 2.5s-1 1-1 2.5',
      'M3 21h14',
    ],
    // Discord:對話泡狀的手把 + 兩顆眼睛
    discord: [
      'M8 5.5A16 16 0 0 1 12 5a16 16 0 0 1 4 .5l1 2.5a12 12 0 0 1 3 8l-3.5 2.5-1-2a10 10 0 0 1-7 0l-1 2L4 16a12 12 0 0 1 3-8z',
      'M9.5 12.5h.01M14.5 12.5h.01',
    ],
  };

  function railIcon(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'pmz-rail-svg');
    for (const d of RAIL_ICON_PATHS[name] ?? []) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    return svg;
  }

  function railBtn(icon, titleKey, onClick) {
    const btn = el('button', 'pmz-rail-btn');
    btn.type = 'button';
    btn.dataset.pmzTitle = titleKey; // 字由 applyShellText() 依目前語言填
    btn.appendChild(railIcon(icon));
    btn.addEventListener('click', onClick);
    return btn;
  }

  // 面板開/關與分頁切換的共用入口(rail 的書籤/設定鈕都走這裡)
  // save: false = 不寫回 sidebarUi(功能導覽切分頁用:導覽結束會還原,中途關分頁也不該留下導覽切過去的分頁)
  function showTab(tab, { save = true } = {}) {
    state.tab = tab;
    state.dataMsg = null; // 匯出/匯入結果訊息只顯示到離開分頁為止
    state.copyPick = null; // 離開書籤分頁就結束多選複製
    state.historyPickId = null;
    if (state.open) {
      if (save) persistUi();
      render();
    } else {
      setOpen(true, { save });
    }
  }

  function buildRail() {
    rail = el('div', 'pmz-rail');
    rail.title = tr('sb.rail.dragHint');
    // 收合 ✕(只在開啟時顯示;對應標頭那顆 ✕,開啟時標頭的會被 CSS 藏起來)
    railBtns.close = railBtn('close', 'sb.rail.collapse', () => setOpen(false));
    // 書籤:關著 → 開到書籤;開著且在書籤 → 收合;開著在別頁 → 切到書籤
    railBtns.bookmarks = railBtn('bookmark', 'sb.tab.bookmarks', () => {
      if (state.open && state.tab === 'bookmarks') setOpen(false);
      else showTab('bookmarks');
    });
    railBtns.history = railBtn('history', 'sb.tab.history', () => showTab('history'));
    // ⚠ 物價只有 PoE1(bg/ninja.js 打的是 poe.ninja/poe1),與面板內的分頁列同一條判斷
    if (HAS_PRICES) railBtns.prices = railBtn('prices', 'sb.tab.prices', () => showTab('prices'));
    // 大量賣家:設定關掉時由 updateRail 藏起來(tabEnabled)
    railBtns.bulk = railBtn('layers', 'sb.tab.bulk', () => showTab('bulk'));
    // 設定:開到設定;已在設定 → 收合
    railBtns.settings = railBtn('gear', 'sb.tab.settings', () => {
      if (state.open && state.tab === 'settings') setOpen(false);
      else showTab('settings');
    });
    rail.append(railBtns.close, railBtns.bookmarks, railBtns.history);
    if (railBtns.prices) rail.appendChild(railBtns.prices);
    rail.appendChild(railBtns.bulk);
    // 分隔線只在收合時看得到;開啟(全高)時改由 spacer 把贊助/Discord 推到底部
    // 功能導覽重播(content/tour.js):2026-12-06 使用者要「擺到更明顯的地方」,從設定 → 進階 搬到直立欄,
    // 收合時也看得到。不需要 tourPending:按了就跑,結束後面板還原
    railBtns.tour = railBtn('help', 'sb.set.tourReplay', () => globalThis.__pmzTour?.start({ replay: true }));
    railBtns.tour.classList.add('pmz-tour-replay');
    if (LOCALE) railBtns.tour.hidden = true; // 導覽介紹的多是翻譯功能
    rail.append(railBtns.settings, railBtns.tour, el('div', 'pmz-rail-sep'), el('div', 'pmz-rail-spacer'));
    for (const [icon, titleKey, href] of [
      ['coffee', 'sb.rail.coffee', RAIL_LINKS.coffee],
      ['discord', 'sb.rail.discord', RAIL_LINKS.discord],
    ]) {
      // 開新分頁一律帶 noopener,不讓對方拿到 window.opener
      rail.appendChild(railBtn(icon, titleKey, () => window.open(href, '_blank', 'noopener')));
    }
    return rail;
  }

  function buildShell() {
    buildRail();

    panel = el('div', 'pmz-panel');
    const header = el('div', 'pmz-header');
    const headText = el('div', 'pmz-header-text');
    headText.appendChild(el('div', 'pmz-header-title', 'Poe Market Zh'));
    const headSub = el('div', 'pmz-header-sub');
    headSub.dataset.pmzText = 'sb.header.sub';
    headText.appendChild(headSub);
    header.appendChild(headText);
    // 版本資訊:只在設定分頁顯示(使用者 2026-09-14 指定「設定頁右上角」),由 render() 切換。
    // 一律讀 manifest,不寫死 —— 版號只有 manifest.json 一個真值(popup 也是這樣讀)。
    const versionTag = el('span', 'pmz-header-version', `v${chrome.runtime.getManifest().version}`);
    versionTag.dataset.pmzTitle = 'sb.header.version';
    versionTag.hidden = true;
    header.appendChild(versionTag);
    const closeBtn = el('button', 'pmz-header-close', '✕');
    closeBtn.dataset.pmzTitle = 'sb.rail.collapse';
    closeBtn.addEventListener('click', () => setOpen(false));
    header.appendChild(closeBtn);
    panel.appendChild(header);
    const tabs = el('div', 'pmz-tabs');
    // ⚠ 物價只有 PoE1(PANEL_TABS):bg/ninja.js 打的是 `poe.ninja/poe1/api/...`。
    //   在 PoE2 頁面顯示一個永遠載不出東西的分頁,比沒有這個分頁更糟。
    for (const [id, labelKey] of PANEL_TABS) {
      const tab = el('button', 'pmz-tab');
      tab.dataset.tab = id;
      tab.dataset.pmzText = labelKey;
      tab.dataset.pmzTitle = id === 'settings' ? 'sb.tab.settings' : labelKey;
      tab.addEventListener('click', () => showTab(id)); // 分頁列只在面板開著時看得到
      tabs.appendChild(tab);
    }
    panel.appendChild(tabs);
    panel.appendChild(el('div', 'pmz-body'));
    const resizer = el('div', 'pmz-resize');
    resizer.dataset.pmzTitle = 'sb.resize.hint';
    panel.appendChild(resizer);
    enableResize(resizer);
    document.body.append(rail, panel);
    applySide();
    applyTop();
    enableDrag();
    applyShellText();
    updateRail();
    exposeTourApi();
  }

  // ── 給功能導覽(content/tour.js)的極小 API ──
  // tour.js 在同一個 isolated world、排在這支後面(manifest 同一條目),讀得到 globalThis。
  // 只開放「看狀態 / 切分頁 / 開關 / 還原」與兩個節點,**一律不寫 sidebarUi**(save: false):
  // 導覽結束時把面板還原成導覽前的樣子,使用者的開合/分頁偏好不被導覽改掉。
  function exposeTourApi() {
    const hasTab = (tab) => PANEL_TABS.some(([id]) => id === tab) && tabEnabled(tab);
    globalThis.__pmzSidebarApi = {
      getState: () => ({ open: !!state.open, tab: state.tab, settingsOpen: state.settingsOpen, side: state.settings.sidebarSide === 'left' ? 'left' : 'right' }),
      hasTab,
      showTab: (tab) => {
        if (!hasTab(tab)) return false;
        showTab(tab, { save: false });
        return true;
      },
      setOpen: (open) => setOpen(!!open, { save: false }),
      // 導覽要框摺疊區裡的列,先展開那一區(基礎區永遠展開,傳進來只是不動);null = 全部收起
      openSettingsSection: (key) => {
        if (key !== null && !SETTINGS_SECTIONS.includes(key)) return false;
        if (!BASIC_SECTIONS.has(key)) state.settingsOpen = key;
        if (state.tab === 'settings') render();
        return true;
      },
      restore: (saved) => {
        state.tab = restoredTab(saved);
        // 導覽為了框設定列展開過別區,還原成導覽前展開的那區
        if (saved && 'settingsOpen' in saved) state.settingsOpen = saved.settingsOpen;
        state.dataMsg = null;
        state.historyPickId = null;
        setOpen(saved?.open === true, { save: false });
      },
      nodes: () => ({ rail, panel, railBtn: (tab) => railBtns[tab] ?? null }),
      // 導覽的「試試看」開關(2026-12-06):只收 DEFAULT_SETTINGS 裡同型別的鍵,經這裡寫才不會被 state.settings 蓋回去
      setSetting: (key, val) => {
        if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key) || typeof val !== typeof DEFAULT_SETTINGS[key]) return false;
        state.settings[key] = val;
        persistSettings();
        if (key === 'highlightPseudo') applyPseudoHighlight();
        render();
        return true;
      },
      // 導覽示範資料(見 setDemo):導覽開始時打開、結束時一定關掉
      setDemo: (on) => setDemo(on === true),
      // 導覽裡改了 poe.ninja 授權:重查,物價分頁與設定才跟得上
      recheckPerms: () => {
        checkNinjaPermission().then(() => render()).catch(() => {});
      },
    };
  }

  // 外殼(rail / 標頭 / 分頁列)只建一次,字卻要跟著介面語言走:建的時候只記鍵,
  // 這裡依目前語言填字。buildShell 與每次 render 都會叫。
  function applyShellText() {
    for (const root of [rail, panel]) {
      root.querySelectorAll('[data-pmz-title]').forEach((n) => { n.title = tr(n.dataset.pmzTitle); });
      root.querySelectorAll('[data-pmz-text]').forEach((n) => { n.textContent = tr(n.dataset.pmzText); });
    }
  }

  // ── 確認對話框 ──
  // 不用瀏覽器原生 confirm:它會凍住整個官網分頁,樣式也跟側邊欄格格不入。
  // 蓋在 panel 上而不是整頁,才不會擋住使用者正在看的搜尋結果。
  function confirmDialog({ title, message, okLabel = tr('common.continue'), onOk }) {
    const mask = el('div', 'pmz-modal-mask');
    const box = el('div', 'pmz-modal');
    box.appendChild(el('div', 'pmz-modal-title', title));
    box.appendChild(el('div', 'pmz-modal-q', tr('sb.confirm.question')));
    box.appendChild(el('div', 'pmz-modal-msg', message));
    const btns = el('div', 'pmz-modal-btns');
    const close = () => mask.remove();
    const cancel = el('button', 'pmz-modal-cancel', tr('common.cancel'));
    cancel.addEventListener('click', close);
    const ok = el('button', 'pmz-modal-ok', okLabel);
    ok.addEventListener('click', () => {
      close();
      onOk();
    });
    btns.append(cancel, ok);
    box.appendChild(btns);
    mask.appendChild(box);
    // 點遮罩或按 Esc 都當取消
    mask.addEventListener('click', (e) => {
      if (e.target === mask) close();
    });
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
      document.removeEventListener('keydown', onKey, true);
    };
    document.addEventListener('keydown', onKey, true);
    panel.appendChild(mask);
    ok.focus();
  }

  // ── 線條圖示(Lucide 風格,與 PoE Trade Extension 同一路數)──
  // 用 emoji 當按鈕在不同系統會長得完全不一樣(而且 📍/📌 特別醜),改成內嵌 SVG:
  // 尺寸、粗細、顏色都跟著 CSS 走,hover 才變亮。
  const ICON_PATHS = {
    pin: 'M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
    pencil: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
    trash: 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6',
    // 複製:兩張疊起的紙
    copy: 'M10 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
    plus: 'M5 12h14M12 5v14',
    check: 'M20 6 9 17l-5-5',
    // replace:兩個方向相反的箭頭,對應「把這個書籤換成目前的搜尋」
    replace: 'M14 4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2M8 6H5a2 2 0 0 0-2 2v3M4 14a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2zM16 18h3a2 2 0 0 0 2-2v-3M7 3 4 6l3 3M17 21l3-3-3-3',
    star: 'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z',
    x: 'M18 6 6 18M6 6l12 12',
    // 重新整理:一道開口的圓弧 + 箭頭
    refresh: 'M20 12a8 8 0 1 1-2.34-5.66L20 8.5M20 3.5v5h-5',
    // 定位:準星(圓 + 四道刻度)
    locate: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 2v4M12 18v4M2 12h4M18 12h4',
    // 購買:購物袋
    bag: 'M6 7h12l1 14H5zM9 7V5a3 3 0 0 1 6 0v2',
    // 拖曳把手:兩排三點(點的粗細由 .pmz-grip 的 stroke-width 決定)
    grip: 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',
    // 全部收合:上下兩個箭頭朝中間;全部展開:朝外
    foldAll: 'M7 4l5 5 5-5M7 20l5-5 5 5',
    unfoldAll: 'M7 9l5-5 5 5M7 15l5 5 5-5',
    // ── 2026-12-06 外觀 / 設定首頁 / 關於 ──
    bookmark: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z', // 書籤列前的標記(與資料夾區分)
    chevronL: 'm15 18-6-6 6-6',
    chevronR: 'm9 18 6-6-6-6',
    globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20',
    panel: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM15 3v18',
    filter: 'M3 6h18M7 12h10M10 18h4',
    coins: 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
    database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    archive: 'M21 8v13H3V8M1 3h22v5H1zM10 12h4',
    // 鍵盤:外框 + 兩排鍵 + 空白鍵
    keyboard: 'M3 6h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8',
    github: 'M9 19c-5 1.5-5-2.5-7-3m14 6v-3.9a3.4 3.4 0 0 0-.9-2.6c3.1-.4 6.4-1.5 6.4-7A5.4 5.4 0 0 0 20 4.8 5 5 0 0 0 19.9 1S18.7.6 16 2.5a13.4 13.4 0 0 0-7 0C6.3.6 5.1 1 5.1 1A5 5 0 0 0 5 4.8a5.4 5.4 0 0 0-1.5 3.7c0 5.5 3.3 6.6 6.4 7a3.4 3.4 0 0 0-.9 2.6V22',
    alert: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 8v4M12 16h.01',
    message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    home: 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10',
    cup: 'M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2',
    file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5',
  };

  function svgIcon(name, extraClass) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', `pmz-svg${extraClass ? ` ${extraClass}` : ''}`);
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICON_PATHS[name] ?? ICON_PATHS.x);
    svg.appendChild(path);
    return svg;
  }

  // 圖示按鈕:平時是低調的灰線條,滑過去才亮起來(ghost button)
  function iconBtn(name, title, onClick, extraClass) {
    const btn = el('button', `pmz-iconact${extraClass ? ` ${extraClass}` : ''}`);
    btn.type = 'button';
    btn.title = title;
    btn.appendChild(svgIcon(name));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  // 拖曳把手:讓人一眼看出「這一列可以拖」。整列本來就能拖,把手是看得見的入口;
  // 觸控從把手按下去不必長按(見 makeDraggable 的 fromHandle),點把手也不會觸發整列的點擊。
  // ⚠ 不可加進 INTERACTIVE:那份清單裡的元素連 pointerdown 都會被略過,把手就拖不動了。
  function gripHandle(title) {
    const grip = el('span', 'pmz-grip');
    grip.title = title;
    grip.appendChild(svgIcon('grip'));
    return grip;
  }

  function actionBtn(label, title, onClick) {
    const btn = el('button', 'pmz-act', label);
    btn.title = title;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  // 圖示可以是 emoji、遊戲圖像 URL(poecdn / poewiki)或擴充包內的相對路徑
  // (`icons/folder/poe2-xxx.png`,經 web_accessible_resources 出貨)。
  // ⚠ 書籤資料裡存的仍是相對路徑:未封裝與商店版的擴充 id 不同,
  //   把 chrome-extension://<id>/ 寫進 storage 會在換版後全部失效。轉成可載入的
  //   位址只在塞進 img.src 那一刻做(iconSrc)。
  const RELATIVE_ICON_RE = /^(?!https?:\/\/)(?!data:)[^\s]*\/[^\s]*\.(?:png|webp|svg)$/i;
  function isImageIcon(icon) {
    return typeof icon === 'string' && (/^https?:\/\//.test(icon) || icon.startsWith('data:') || RELATIVE_ICON_RE.test(icon));
  }
  function iconSrc(icon) {
    if (typeof icon !== 'string') return '';
    if (/^https?:\/\//.test(icon) || icon.startsWith('data:')) return icon;
    // 舊書籤可能存著已移除的圖(330.5.5 的 PoE2 裝備圖):換成同類保留的那張,不破圖、也不改使用者的資料
    if (RELATIVE_ICON_RE.test(icon)) return chrome.runtime.getURL(state.iconLegacy[icon] ?? icon);
    return icon;
  }
  function renderIcon(icon, className) {
    if (isImageIcon(icon) && M.iconFrames(icon) === 3) {
      // 三格橫拼的藥劑圖:用背景只露出第一格
      const s = el('span', `${className} pmz-sprite3`);
      s.style.backgroundImage = `url("${iconSrc(icon)}")`;
      return s;
    }
    if (isImageIcon(icon)) {
      const img = el('img', className);
      img.loading = 'lazy'; // 選擇器有上百張圖,捲到才載
      img.src = iconSrc(icon);
      img.alt = '';
      return img;
    }
    return el('span', className, icon || M.DEFAULT_ICON);
  }

  // 圖示分區依目前頁面的遊戲過濾(使用者 2026-09-08 裁定):PoE2 頁只給 PoE2 分區
  // (「PoE2」通貨與昇華 + 「PoE2-頭盔」等裝備區),PoE1 頁只給其餘分區。
  // 分區 id 是語言無關鍵,不看 label。
  function isPoe2Section(s) {
    return typeof s?.id === 'string' && (s.id === 'PoE2' || s.id.startsWith('PoE2-'));
  }
  function iconSectionsForGame() {
    return (state.iconList ?? []).filter((s) => isPoe2Section(s) === IS_POE2);
  }

  // 圖示選擇器:遊戲圖像分區(通貨/碎片/精髓…)+ emoji 備援列
  function iconPicker(selected, onPick) {
    const box = el('div', 'pmz-icon-picker');
    const search = el('input', 'pmz-input pmz-icon-search');
    search.type = 'search';
    search.placeholder = tr('sb.icon.search');
    search.addEventListener('click', (e) => e.stopPropagation());
    search.addEventListener('keydown', (e) => e.stopPropagation()); // 別讓官網或側邊欄快捷鍵吃掉輸入
    box.appendChild(search);
    const wrap = el('div', 'pmz-icon-pop');
    box.appendChild(wrap);
    const noMatch = el('div', 'pmz-empty', tr('sb.icon.noMatch'));
    noMatch.hidden = true;
    box.appendChild(noMatch);
    const groups = []; // [標題, 列]
    search.addEventListener('input', () => {
      const q = search.value;
      let any = false;
      for (const [head, row] of groups) {
        let n = 0;
        for (const b of row.children) {
          b.hidden = !M.iconMatchesQuery(b.dataset.q, q);
          if (!b.hidden) n++;
        }
        head.hidden = row.hidden = n === 0;
        any ||= n > 0;
      }
      noMatch.hidden = any;
    });
    const markActive = (btn) => {
      wrap.querySelectorAll('.pmz-icon-btn').forEach((b) => b.classList.remove('pmz-icon-active'));
      btn.classList.add('pmz-icon-active');
    };
    const addBtn = (row, icon, title, query) => {
      const btn = el('button', 'pmz-icon-btn');
      btn.type = 'button';
      btn.title = title ?? '';
      btn.dataset.q = query ?? '';
      // 改名中按圖示不能讓輸入框失焦(失焦=結束改名,選擇器就跟著消失)
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.appendChild(renderIcon(icon, 'pmz-icon-glyph'));
      if (icon === selected) btn.classList.add('pmz-icon-active');
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        markActive(btn);
        onPick(icon);
      });
      row.appendChild(btn);
    };
    const addGroup = (label) => {
      const head = el('div', 'pmz-icon-section', label);
      const row = el('div', 'pmz-icon-row');
      wrap.appendChild(head);
      wrap.appendChild(row);
      groups.push([head, row]);
      return row;
    };
    for (const section of iconSectionsForGame()) {
      const label = trOr(`sb.iconSec.${section.id}`, section.label);
      const row = addGroup(label);
      // 分區名也能搜(打「頭盔」列出整區)
      for (const { name, url } of section.icons) addBtn(row, url, iconTitle(name), `${name} ${label} ${section.id}`);
    }
    const emojiRow = addGroup(tr('sb.icon.symbols'));
    for (const icon of FOLDER_ICONS) addBtn(emojiRow, icon, icon, tr('sb.icon.symbols'));
    return box;
  }

  // 內聯改名:把標題文字就地換成輸入框,Enter/失焦儲存、Esc 取消
  function startInlineEdit(nameEl, initial, onSave) {
    // 編輯期間停用所在列的拖曳,避免選取文字時誤觸(結束後 render() 重建即還原)
    const dragHost = nameEl.closest('[draggable="true"]');
    if (dragHost) dragHost.draggable = false;
    const input = el('input', 'pmz-inline-input');
    input.value = initial;
    nameEl.replaceWith(input);
    input.focus();
    input.select();
    let finished = false;
    const done = (save) => {
      if (finished) return;
      finished = true;
      const v = input.value.trim();
      if (save && v && v !== initial) onSave(v);
      render();
    };
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') done(true);
      if (e.key === 'Escape') done(false);
    });
    input.addEventListener('blur', () => done(true));
  }

  // ── 拖放:規則在 bookmarks-model,互動在下面的 makeDraggable(長按才拖)──

  function findFolderById(id) {
    return state.data.folders.find((f) => f.id === id);
  }

  // before / after 擇一(都沒有 = 移到末端)。after 是給「排在某一群最後面」用的:
  // 下一列是另一群(釘選/未釘選)時不能插在它前面,見 bookmarkDragPreview 的 slotTarget
  function moveBookmark(ctx, targetFolderId, beforeBookmarkId, afterBookmarkId = null) {
    const src = findFolderById(ctx.folderId);
    const dst = findFolderById(targetFolderId);
    if (!src || !dst) return;
    const from = src.bookmarks.findIndex((b) => b.id === ctx.bookmarkId);
    if (from < 0) return;
    const [bm] = src.bookmarks.splice(from, 1);
    let at = -1;
    if (afterBookmarkId) {
      at = dst.bookmarks.findIndex((b) => b.id === afterBookmarkId);
      if (at >= 0) at += 1;
    } else if (beforeBookmarkId) {
      at = dst.bookmarks.findIndex((b) => b.id === beforeBookmarkId);
    }
    if (at < 0) at = dst.bookmarks.length; // 丟到資料夾標題 → 移到末端
    dst.bookmarks.splice(at, 0, bm);
    dst.collapsed = false;
    persist();
    render();
  }

  // 資料夾拖放:規則與套用都在 bookmarks-model(純函式、可離線測),這裡只接結果
  function dropFolderOn(ctx, targetId, position) {
    const plan = M.planFolderDrop(state.data.folders, ctx.folderId, targetId, position);
    if (plan.error !== undefined) {
      if (plan.error) {
        state.dataMsg = { ok: false, text: plan.error };
        render();
      }
      return;
    }
    state.data.folders = M.applyFolderDrop(state.data.folders, ctx.folderId, plan);
    persist();
    render();
    // 放開後書籤又展開回來,剛放下的資料夾可能被推到畫面外
    panel.querySelector(`.pmz-folder-head[data-pmz-id="${ctx.folderId}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  // ── 資料夾拖曳:讓位預覽 ──
  // 2026-09-14 使用者回報:第一層資料夾拖到另一個資料夾上,分不清是「排到它前後」還是「放進去」
  // (以前只靠標題上下緣一條細線與中間的虛線框區分)。改成使用者選定的做法:
  //   ① 拖曳期間所有資料夾的書籤暫時收起,清單只剩資料夾標題
  //   ② 被拖的資料夾(連同子資料夾)從清單拿掉,在「放開後會出現的位置」插一格空位
  //   ③ 只有停在放得進去的資料夾標題中間,空位才縮排到它底下、標題加金框、文字改成「放進「B」成為子資料夾」
  // 排序語意是「插入」不是「互換」(使用者裁定)。判定走 M.folderDropZone、套用走 M.planFolderDrop。
  // ⚠ 判定用的是**當下畫面上**的位置(空位插進去後其他標題會移動)。游標蓋在空位上時維持上一個結果
  //   (KEEP_HIT),位置一移動就不會在兩種結果之間來回跳 —— 測試頁有逐 2px 掃描的鎖。
  // ⚠ 「放進去」也用同一格空位表示(只是縮排、換字),**不要**改回在標題下方另插提示條:
  //   第一版就是那樣,提示條與空位高度不同,切換時下一個資料夾會跳到游標底下,
  //   稍微快一點拖就跳過「排在它前面」直接變成「放進它」(測試頁 G5 實際抓到)。
  //   現在「放進 B」「排在 B 後面」「排在下一個前面」是同一個 DOM 位置,切換時清單完全不動。
  const KEEP_HIT = Symbol('keep-hit');

  function folderDragPreview(movedId) {
    let slot = null;
    let markedHead = null;
    let spacer = null;
    let spacerAtTop = false;
    const bodyEl = () => panel.querySelector('.pmz-body');
    const nameOf = (id) => findFolderById(id)?.name ?? '';

    function clear() {
      slot?.remove();
      markedHead?.classList.remove('pmz-drop-into', 'pmz-drop-invalid');
      slot = markedHead = null;
    }
    function makeSlot(childLevel, variant = '', text = tr('sb.drag.slotHere', { name: nameOf(movedId) })) {
      const node = el('div', `pmz-drop-slot${childLevel ? ' pmz-drop-slot-child' : ''}${variant ? ` pmz-drop-slot-${variant}` : ''}`, text);
      node.title = text; // 名稱太長時空位只顯示一行(高度固定才不會影響判定),完整文字放 title
      return node;
    }
    // 第一層資料夾的子資料夾 wrap 緊跟在它後面(renderFolder 的走訪序);「排到它後面」要排在整組後面
    function lastWrapOfBlock(wrap) {
      let last = wrap;
      for (let n = wrap.nextElementSibling; n?.dataset.pmzParent === wrap.dataset.pmzWrap; n = n.nextElementSibling) {
        if (!n.hidden) last = n;
      }
      return last;
    }

    return {
      begin() {
        const wrap = panel.querySelector(`.pmz-folder[data-pmz-wrap="${movedId}"]`);
        const headTop = wrap?.querySelector('.pmz-folder-head')?.getBoundingClientRect().top;
        panel.classList.add('pmz-folder-dragging');
        for (const w of panel.querySelectorAll(`.pmz-folder[data-pmz-wrap="${movedId}"], .pmz-folder[data-pmz-parent="${movedId}"]`)) {
          w.hidden = true;
        }
        if (!wrap) return;
        // 原位先放一格空位:沒拖到別處就放開 = 不動
        slot = makeSlot(!!findFolderById(movedId)?.parentId);
        wrap.before(slot);
        // 書籤收起來清單會縮短,空位要回到游標底下 —— 不然一按下去整個清單就跳走,
        // 游標落在清單下方的空白,預覽直接變成「移到最後」(測試頁 F1 實際抓到)。
        // 先用捲動補;捲到底/頂還補不完就墊一段空白:
        //   清單本來就在最上面 → 空位跑到游標上方 → 第一個資料夾前面墊高
        //   清單原本捲到最下面 → 內容變短、捲動位置被瀏覽器夾回去,空位反而在游標下方
        //   → 清單尾巴墊高再往下捲(測試頁 F10 實際抓到)
        const body = bodyEl();
        const shift = slot.getBoundingClientRect().top - headTop;
        const scrollBefore = body.scrollTop;
        body.scrollTop += shift;
        const unabsorbed = shift - (body.scrollTop - scrollBefore);
        if (Math.abs(unabsorbed) > 1) {
          spacer = el('div', 'pmz-drag-spacer');
          spacer.style.height = `${Math.abs(unabsorbed)}px`;
          spacerAtTop = unabsorbed < 0;
          if (spacerAtTop) {
            body.querySelector('.pmz-folder, .pmz-drop-slot')?.before(spacer);
          } else {
            body.appendChild(spacer);
            body.scrollTop += unabsorbed;
          }
        }
      },
      hitAt(x, y) {
        const body = bodyEl();
        let under = document.elementFromPoint(x, y);
        // 游標往上走進墊高的空白 = 想去清單最上面:把空白縮到清單第一格剛好迎到游標,
        // 不然那段空白是死區,使用者得在一片空白裡找不到東西放
        if (spacer && spacerAtTop && under === spacer) {
          let first = spacer.nextElementSibling;
          while (first?.hidden) first = first.nextElementSibling;
          const gap = first ? first.getBoundingClientRect().top - y : spacer.offsetHeight;
          const rest = spacer.offsetHeight - gap - 4;
          if (rest > 0) {
            spacer.style.height = `${rest}px`;
          } else {
            spacer.remove();
            spacer = null;
          }
          under = document.elementFromPoint(x, y);
        }
        if (!under || !body.contains(under)) return null; // 離開清單:放開不動
        if (under.closest('.pmz-drop-slot')) return KEEP_HIT;
        const head = under.closest('.pmz-folder-head');
        const movedHasKids = M.childFolders(state.data.folders, movedId).length > 0;
        if (!head) {
          // 最後一個資料夾下面的空白 = 移到最後(排在最後一個第一層資料夾那整組後面)
          const wraps = [...body.querySelectorAll('.pmz-folder')].filter((w) => !w.hidden);
          const lastTop = wraps.filter((w) => !w.dataset.pmzParent).pop();
          if (lastTop && y > wraps[wraps.length - 1].getBoundingClientRect().bottom) {
            return { kind: 'after', position: 'after', targetId: lastTop.dataset.pmzWrap, node: lastTop.querySelector('.pmz-folder-head') };
          }
          return KEEP_HIT;
        }
        const target = findFolderById(head.dataset.pmzId);
        if (!target || target.id === movedId) return KEEP_HIT;
        const rect = head.getBoundingClientRect();
        const zone = M.folderDropZone(y - rect.top, rect.height, {
          targetIsChild: !!target.parentId,
          movedHasKids,
          targetHasVisibleKids: !target.parentId && !!panel.querySelector(`.pmz-folder[data-pmz-parent="${target.id}"]:not([hidden])`),
        });
        if (zone === 'invalid') {
          // 上半/下半一樣分前後,空位畫在「本來會去的位置」只是變紅,切換時清單才不會跳
          const r = (y - rect.top) / (rect.height || 1);
          return { kind: 'invalid', side: r < 0.5 ? 'before' : 'after', targetId: target.id, node: head };
        }
        return { kind: zone, position: zone, targetId: target.id, node: head };
      },
      show(hit) {
        clear();
        if (!hit) return;
        const target = findFolderById(hit.targetId);
        const wrap = hit.node.closest('.pmz-folder');
        const side = hit.kind === 'invalid' ? hit.side : hit.kind;
        if (hit.kind === 'inside') {
          slot = makeSlot(true, 'into', tr('sb.drag.slotInto', { name: nameOf(hit.targetId) }));
        } else if (hit.kind === 'invalid') {
          slot = makeSlot(true, 'invalid', tr('sb.drag.slotInvalid', { name: nameOf(movedId) }));
        } else {
          slot = makeSlot(!!target?.parentId);
        }
        slot.dataset.pmzTarget = hit.targetId;
        if (hit.kind === 'inside' || hit.kind === 'invalid') {
          markedHead = hit.node;
          markedHead.classList.add(hit.kind === 'inside' ? 'pmz-drop-into' : 'pmz-drop-invalid');
        }
        // 前面 = 目標那一格之前;其餘(後面/放進去)= 子資料夾接在自己後面、第一層接在整組後面
        if (side === 'before') wrap.before(slot);
        else (target?.parentId ? wrap : lastWrapOfBlock(wrap)).after(slot);
      },
      end() {
        clear();
        spacer?.remove();
        spacer = null;
        panel.classList.remove('pmz-folder-dragging');
        for (const w of panel.querySelectorAll('.pmz-folder[hidden]')) w.hidden = false;
      },
    };
  }

  // ── 書籤拖曳:即時讓位 ──
  // 2026-09-24 使用者給了示意影片(PoE Trade Extension 那種):被拖的書籤跟著游標走,
  // 其他書籤**即時上下滑開**讓出位置,放開就落在那格空位。以前只在目標書籤上亮一圈虛線,
  // 放開才知道結果。
  //   · 被拖的那一列藏起來、原地換成一格**同高**的空位(沒拖到別處就放開 = 不動)
  //   · 游標在某列上半 → 空位排到它前面、下半 → 後面;可以跨資料夾
  //   · 停在資料夾標題上 = 放進那個資料夾最後面(收合的、空的資料夾只能靠這個):
  //     標題金框、空位原地變淡但**不移走**(移走的話下面整片往上跳,游標底下換成別的東西)
  //   · 離開清單:空位回到原位,放開不動
  // ⚠ 空位高度 = 被拖那一列的高度:空位從 X 前面換到 X 後面時 X 剛好往上一整格,
  //   游標會落在空位上(KEEP_HIT),不會在兩個位置之間來回跳。
  // ⚠ 釘選的永遠浮在最上面(renderFolder 的排序),所以空位只在**同一群**裡移動 ——
  //   預覽的位置就是放開後真正出現的位置。
  const REDUCE_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SLIDE_MS = 120;

  function bookmarkDragPreview(source, pinned) {
    let slot = null;
    let markedHead = null;
    let origin = null; // [父節點, 下一個節點]:離開清單時放回去
    const bodyEl = () => panel.querySelector('.pmz-body');
    const itemsIn = (list) => [...list.children].filter((n) => n.classList.contains('pmz-item') && n !== source);
    const rows = () => [...bodyEl().querySelectorAll('.pmz-item, .pmz-folder-head, .pmz-folder-save, .pmz-empty, .pmz-bm-slot')]
      .filter((n) => n !== source);

    // 動一下 DOM,再讓位置有變的列從舊位置滑過去(FLIP)。中途被下一次移動打斷也對:
    // 舊位置量的是含 transform 的畫面位置,新位置先清掉 transform 再量
    function slide(mutate) {
      const before = new Map(rows().map((n) => [n, n.getBoundingClientRect().top]));
      mutate();
      if (REDUCE_MOTION) return;
      for (const [n, top] of before) {
        n.style.transition = 'none';
        n.style.transform = '';
        const dy = top - n.getBoundingClientRect().top;
        if (Math.abs(dy) < 1) continue;
        n.style.transform = `translateY(${dy}px)`;
        void n.offsetHeight;
        n.style.transition = `transform ${SLIDE_MS}ms ease`;
        n.style.transform = '';
      }
    }
    function unmark() {
      markedHead?.classList.remove('pmz-drop-into');
      markedHead = null;
      slot?.classList.remove('pmz-bm-slot-idle');
    }
    // 空位移到 list 的第 index 列前面,先夾進自己那一群;位置沒變就不動(免得動畫一直重播)
    function place(list, index) {
      const items = itemsIn(list);
      const pinnedCount = items.filter((n) => n.dataset.pmzPinned).length;
      const i = pinned ? Math.min(index, pinnedCount) : Math.max(index, pinnedCount);
      const ref = items[i] ?? list.querySelector(':scope > .pmz-folder-save');
      let next = slot.nextElementSibling;
      if (next === source) next = next.nextElementSibling;
      if (slot.parentElement === list && next === ref) return;
      slide(() => list.insertBefore(slot, ref));
    }
    // 放開時要交給 moveBookmark 的東西(endDrag 會先還原清單再呼叫 onDrop,所以在 show 裡先算好)
    function slotTarget() {
      const folderId = slot.parentElement?.closest('.pmz-folder')?.dataset.pmzWrap;
      const sib = (dir) => {
        let n = slot[dir];
        while (n && (n === source || !n.classList.contains('pmz-item'))) n = n[dir];
        return n;
      };
      const next = sib('nextElementSibling');
      const prev = sib('previousElementSibling');
      const noop = slot.nextElementSibling === source || slot.previousElementSibling === source;
      if (next && !!next.dataset.pmzPinned === pinned) return { folderId, beforeId: next.dataset.pmzId, noop };
      // 下一列是另一群(或沒有下一列):排在上一列後面,插在另一群前面的話釘選排序會把它搬走
      if (prev) return { folderId, afterId: prev.dataset.pmzId, noop };
      return { folderId, beforeId: next?.dataset.pmzId ?? null, noop };
    }

    return {
      begin() {
        slot = el('div', 'pmz-bm-slot');
        slot.style.height = `${source.offsetHeight}px`;
        origin = [source.parentElement, source];
        source.before(slot);
        source.classList.add('pmz-bm-source');
      },
      hitAt(x, y) {
        const under = document.elementFromPoint(x, y);
        if (!under || !bodyEl()?.contains(under)) return null;
        // 空位上:平常維持原判定;標題亮著時回到空位 = 改回「放在這格」
        if (under.closest('.pmz-bm-slot')) return markedHead ? { kind: 'here' } : KEEP_HIT;
        const row = under.closest('.pmz-item');
        const list = under.closest('.pmz-folder-body');
        if (row && list && row.parentElement === list) {
          const r = row.getBoundingClientRect();
          return { kind: 'slot', list, index: itemsIn(list).indexOf(row) + (y > r.top + r.height / 2 ? 1 : 0) };
        }
        const head = under.closest('.pmz-folder-head');
        if (head?.dataset.pmzId) return { kind: 'into', node: head, folderId: head.dataset.pmzId };
        // 清單最後面(「儲存目前搜尋」鈕、空資料夾的提示)= 排到這個資料夾最後
        if (list && under.closest('.pmz-folder-save, .pmz-empty')) return { kind: 'slot', list, index: Infinity };
        return KEEP_HIT;
      },
      show(hit) {
        unmark();
        if (!hit) {
          const [parent, ref] = origin;
          if (slot.nextElementSibling !== ref) slide(() => parent.insertBefore(slot, ref));
          return;
        }
        if (hit.kind === 'into') {
          markedHead = hit.node;
          markedHead.classList.add('pmz-drop-into');
          slot.classList.add('pmz-bm-slot-idle');
          return;
        }
        if (hit.kind === 'slot') place(hit.list, hit.index);
        hit.node = slot.parentElement;
        Object.assign(hit, slotTarget());
      },
      end() {
        unmark();
        slot?.remove();
        slot = null;
        source.classList.remove('pmz-bm-source');
        if (!bodyEl()) return;
        for (const n of rows()) {
          n.style.transition = '';
          n.style.transform = '';
        }
      },
    };
  }

  // ── 拖曳 ──
  // 用 pointer 事件自己做,不用 HTML5 的 draggable:draggable 一開就是「按住就拖」,
  // 整塊沒辦法同時當按鈕用。什麼時候算開始拖,依輸入裝置分開:
  //   滑鼠/觸控筆:按住後移動超過 DRAG_START_PX 就開始拖,不必長按。滑鼠按著移動不會
  //     捲動頁面,沒有要讓給誰。⚠ 以前滑鼠也要長按 350ms,直接按住拖會被當成取消,
  //     看起來就是「資料夾拖不動」(2026-09-14 使用者回報)。按住不動 350ms 照樣進入。
  //   觸控:維持長按 350ms,在那之前移動超過 MOVE_CANCEL_PX 就當成捲動,取消長按。
  // 沒移動就放開都算單純點擊 —— 書籤整塊照樣能點開搜尋。
  const LONG_PRESS_MS = 350;
  const MOVE_CANCEL_PX = 8;
  const DRAG_START_PX = 5;
  // 這些子元素自己有動作,不該吃掉點擊或觸發拖曳
  const INTERACTIVE = '.pmz-iconact, .pmz-act, button, input, select, textarea, a';
  let drag = null; // { ctx, ghost, source }
  // ⚠ 不要用「一次性旗標」擋拖曳後的那一下點擊:拖到別的元素上時瀏覽器**根本不會**
  //   發 click,旗標就永遠留著,把下一次真正的點擊吃掉(2026-08-16 實測踩到)。
  //   改記時間點,過了就自動失效。
  let dragEndedAt = 0;
  const CLICK_GUARD_MS = 300;

  function endDrag(apply) {
    if (!drag) return;
    const { ghost, source, hit, preview } = drag;
    clearInterval(drag.scrollTimer);
    ghost?.remove();
    source?.classList.remove('pmz-dragging');
    preview.end(); // 先把清單還原,onDrop 沒有 render 的路徑(放回原位)才不會留著空位
    document.body.style.userSelect = '';
    const finished = drag;
    drag = null;
    if (apply && hit && hit.kind !== 'invalid') finished.onDrop(finished.ctx, hit.node, hit.position, hit);
  }

  // 落點一律由 preview 算(ghost 有 pointer-events:none,不會擋住它裡面的 elementFromPoint)
  function updateHit(x, y) {
    const hit = drag.preview.hitAt(x, y);
    if (hit === KEEP_HIT) return;
    drag.hit = hit;
    drag.preview.show(hit);
  }

  // 拖到清單上下緣自動捲動:書籤一多,放的位置常常不在同一個畫面裡。
  // ⚠ 用 setInterval 不用 requestAnimationFrame:沒在合成畫面的分頁不跑 rAF(見面板還原那段)
  const AUTOSCROLL_EDGE_PX = 40;
  const AUTOSCROLL_STEP_PX = 14;
  function updateAutoScroll(y) {
    const body = panel.querySelector('.pmz-body');
    const rect = body.getBoundingClientRect();
    const dir = y < rect.top + AUTOSCROLL_EDGE_PX ? -1 : y > rect.bottom - AUTOSCROLL_EDGE_PX ? 1 : 0;
    // 從貼著上下緣的那一列開始拖時,游標一開始就在邊緣區 —— 要先離開一次再進去才捲,
    // 否則一按下去清單就自己跑(測試頁 F10 實際抓到)
    if (!drag.scrollArmed) {
      if (dir === 0) drag.scrollArmed = true;
      return;
    }
    if (dir === drag.scrollDir) return;
    clearInterval(drag.scrollTimer);
    drag.scrollDir = dir;
    drag.scrollTimer = dir ? setInterval(() => {
      if (!drag) return;
      body.scrollTop += dir * AUTOSCROLL_STEP_PX;
      updateHit(drag.lastX, drag.lastY); // 清單在游標底下動了,落點要跟著重算
    }, 16) : null;
  }

  // preview:落點判定與讓位預覽(folderDragPreview / bookmarkDragPreview),{ begin, hitAt, show, end }
  function makeDraggable(node, ctx, onDrop, kind, preview) {
    node.dataset.pmzDrop = kind;
    // 瀏覽器原生的拖曳(資料夾圖示是 <img>、或按在已選取的文字上)一啟動就會發
    // pointercancel,把我們的拖曳整個取消掉 —— 一律擋掉,拖曳只走下面這套。
    node.addEventListener('dragstart', (e) => e.preventDefault());
    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest(INTERACTIVE)) return;
      const startX = e.clientX;
      const startY = e.clientY;
      // 從把手按下去就是明確要拖(把手是 touch-action:none,不會變成捲動),觸控也不必長按
      const fromHandle = !!e.target.closest('.pmz-grip');
      const byTouch = e.pointerType === 'touch' && !fromHandle;
      const beginDrag = () => {
        timer = null;
        // 按下去那一刻若有輸入框失焦,render() 會把這一列換掉;舊節點不在畫面上就不拖
        if (!node.isConnected) {
          cleanup();
          return;
        }
        // 進入拖曳:做一個半透明複本跟著游標走
        const rect = node.getBoundingClientRect();
        const ghost = node.cloneNode(true);
        ghost.className = `${node.className} pmz-drag-ghost`;
        ghost.style.width = `${rect.width}px`;
        ghost.style.left = `${rect.left}px`;
        ghost.style.top = `${rect.top}px`;
        document.body.appendChild(ghost);
        node.classList.add('pmz-dragging');
        document.body.style.userSelect = 'none';
        window.getSelection()?.removeAllRanges(); // 滑鼠按著移動的那幾 px 可能已經選到字
        drag = {
          ctx, ghost, source: node, onDrop, preview,
          offsetX: startX - rect.left, offsetY: startY - rect.top, hit: null,
          lastX: startX, lastY: startY, scrollDir: 0, scrollTimer: null, scrollArmed: false,
        };
        drag.preview.begin();
      };
      let timer = setTimeout(beginDrag, LONG_PRESS_MS);

      const onMove = (ev) => {
        if (timer) {
          const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
          if (byTouch) {
            // 觸控還沒長按到:移動超過門檻就當使用者要捲動,取消長按
            if (dist > MOVE_CANCEL_PX) {
              clearTimeout(timer);
              timer = null;
              cleanup();
            }
            return;
          }
          // 滑鼠:移動超過門檻就直接開始拖,接著照常更新位置與落點
          if (dist <= DRAG_START_PX) return;
          clearTimeout(timer);
          beginDrag();
        }
        if (!drag) return;
        drag.lastX = ev.clientX;
        drag.lastY = ev.clientY;
        drag.ghost.style.left = `${ev.clientX - drag.offsetX}px`;
        drag.ghost.style.top = `${ev.clientY - drag.offsetY}px`;
        updateHit(ev.clientX, ev.clientY);
        updateAutoScroll(ev.clientY);
      };
      const onUp = () => {
        if (timer) clearTimeout(timer);
        if (drag) {
          dragEndedAt = Date.now(); // 拖完那一下不要又觸發「開啟書籤」
          endDrag(true);
        }
        cleanup();
      };
      const onCancel = () => {
        if (timer) clearTimeout(timer);
        endDrag(false);
        cleanup();
      };
      function cleanup() {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
      }
      // ⚠ 掛 document 不掛 node:拖曳時游標一定會離開這一列,掛在 node 上就收不到
      //   後續的 move/up 了(setPointerCapture 也可以,但合成事件與某些觸控裝置上
      //   會丟 NotFoundError,不值得為它多一層 try/catch)。
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
    });
  }

  // 整塊可點:點在自己有動作的子元素上不算,剛拖完的那一下也不算;
  // 點把手也不算(想拖卻沒拖動就放開,不該打開書籤或收合資料夾)
  function onActivate(node, handler) {
    node.addEventListener('click', (e) => {
      if (Date.now() - dragEndedAt < CLICK_GUARD_MS) return;
      if (e.target.closest(INTERACTIVE) || e.target.closest('.pmz-grip')) return;
      handler(e);
    });
  }
  // 中鍵:不發 click,發 auxclick;mousedown 要擋,否則瀏覽器先進入「自動捲動」。排除規則與 onActivate 相同
  function onMiddleClick(node, handler) {
    const skip = (e) => e.button !== 1 || Date.now() - dragEndedAt < CLICK_GUARD_MS
      || e.target.closest(INTERACTIVE) || e.target.closest('.pmz-grip');
    node.addEventListener('mousedown', (e) => {
      if (!skip(e)) e.preventDefault();
    });
    node.addEventListener('auxclick', (e) => {
      if (skip(e)) return;
      e.preventDefault();
      handler(e);
    });
  }

  // ── 書籤分頁 ──
  function addFolder(parentId) {
    const folder = M.newFolder(parentId ? tr('sb.folder.newSub') : tr('sb.folder.new'), M.DEFAULT_ICON, parentId ?? null, SCOPE);
    if (parentId) {
      // 插在父的最後一個子資料夾之後,走訪序才會緊跟著父
      const kids = M.childFolders(state.data.folders, parentId);
      const anchor = kids.length ? kids[kids.length - 1].id : parentId;
      const at = state.data.folders.findIndex((f) => f.id === anchor);
      state.data.folders.splice(at + 1, 0, folder);
      const parent = findFolderById(parentId);
      if (parent) parent.collapsed = false;
    } else {
      state.data.folders.push(folder);
    }
    state.editingFolderId = folder.id; // 新資料夾直接進改名 + 選圖示
    persist();
    render();
  }

  function deleteFolder(folder) {
    const kids = M.childFolders(state.data.folders, folder.id);
    const total = folder.bookmarks.length + kids.reduce((n, f) => n + f.bookmarks.length, 0);
    const what = kids.length
      ? tr('sb.folder.deleteWithKids', { name: folder.name, kids: kids.length, total })
      : total
        ? tr('sb.folder.deleteWithBookmarks', { name: folder.name, total })
        : tr('sb.common.deleteNamed', { name: folder.name });
    // 一律確認:✕ 就在標題列上,和收合/改名擠在一起,誤觸的代價是刪掉整個資料夾
    confirmDialog({
      title: tr('sb.folder.delete'),
      message: `${what}\n${tr('sb.common.permanentDelete')}`,
      onOk: () => {
        const doomed = new Set([folder.id, ...kids.map((f) => f.id)]);
        state.data.folders = state.data.folders.filter((f) => !doomed.has(f.id));
        persist();
        render();
      },
    });
  }

  // 複製資料夾:單一(標題列 ⧉)與多選(頂列 ⧉ 進入勾選模式)共用。
  // 全部內容都複製(子資料夾、兩款遊戲的書籤都算),見 bookmarks-model duplicateFolders。
  function copyFolders(ids) {
    const { folders, created, bookmarks } = M.duplicateFolders(state.data.folders, ids);
    if (!created.length) return;
    state.data.folders = folders;
    state.copyPick = null;
    state.dataMsg = { ok: true, text: tr('sb.folder.copied', { folders: created.length, bookmarks }) };
    persist();
    render();
  }

  function renderCopyBar(body, shown) {
    const pick = state.copyPick;
    // 只算畫面上看得到的(切了遊戲分頁,另一款的勾選不該被偷偷複製)
    const visibleIds = new Set(shown.map((f) => f.id));
    for (const id of [...pick]) if (!visibleIds.has(id)) pick.delete(id);
    const bar = el('div', 'pmz-copybar');
    bar.appendChild(el('span', 'pmz-copybar-text', tr('sb.folder.copyPick', { n: pick.size })));
    const all = actionBtn(tr('sb.folder.selectAll'), tr('sb.folder.selectAll'), () => {
      const every = shown.every((f) => pick.has(f.id));
      for (const f of shown) every ? pick.delete(f.id) : pick.add(f.id);
      render();
    });
    bar.appendChild(all);
    const go = actionBtn(tr('sb.folder.copyDo', { n: pick.size }), tr('sb.folder.copy'), () => copyFolders([...pick]));
    go.classList.add('pmz-copy-go');
    go.disabled = !pick.size;
    bar.appendChild(go);
    bar.appendChild(actionBtn(tr('sb.folder.cancel'), tr('sb.folder.cancel'), () => {
      state.copyPick = null;
      render();
    }));
    body.appendChild(bar);
  }

  function saveCurrentSearch(folder, cur, name) {
    // 預設存成「自動」(league = null):search id 與聯盟無關,換季後照樣搜得到。
    // 想釘在某一季就按書籤上的「自動/固定」鈕。
    const bm = M.sanitizeBookmark({
      name: name || guessSearchName() || cur.searchId,
      searchId: cur.searchId,
      league: null,
      type: cur.type,
      poeVersion: cur.poeVersion,
      site: SITE,
      lang: cur.lang,
    });
    if (!bm) {
      state.dataMsg = { ok: false, text: tr('sb.bm.noSearchId') };
      render();
      return;
    }
    folder.bookmarks.unshift(bm);
    folder.collapsed = false;
    persist();
    render();
  }

  function buildAddForm(cur) {
    const form = el('div', 'pmz-form');
    const nameInput = el('input', 'pmz-input');
    nameInput.placeholder = tr('sb.bm.namePlaceholder');
    nameInput.value = guessSearchName() ?? cur.searchId;
    form.appendChild(nameInput);

    // 下拉只列這一款(目前頁面那款)的資料夾與空資料夾 —— 使用者 2026-09-08 回報
    // PoE2 頁面的下拉整排是 PoE1 資料夾
    const folderChoices = visibleFolders(POE_VER);
    const folderSelect = el('select', 'pmz-select');
    for (const { folder, depth } of M.orderedFolders(folderChoices)) {
      const opt = el('option', null, `${depth ? tr('sb.folder.childIndent') : ''}${isImageIcon(folder.icon) ? '📁' : folder.icon} ${folder.name}`);
      opt.value = folder.id;
      folderSelect.appendChild(opt);
    }
    const optNew = el('option', null, tr('sb.folder.newOption'));
    optNew.value = '__new__';
    folderSelect.appendChild(optNew);
    form.appendChild(folderSelect);

    const newFolderArea = el('div', 'pmz-form-sub');
    newFolderArea.hidden = folderChoices.length > 0;
    if (folderChoices.length === 0) folderSelect.value = '__new__';
    const folderNameInput = el('input', 'pmz-input');
    folderNameInput.placeholder = tr('sb.folder.namePlaceholder');
    let pickedIcon = iconSectionsForGame()[0]?.icons[0]?.url ?? FOLDER_ICONS[0];
    newFolderArea.appendChild(folderNameInput);
    newFolderArea.appendChild(iconPicker(pickedIcon, (i) => { pickedIcon = i; }));
    form.appendChild(newFolderArea);

    folderSelect.addEventListener('change', () => {
      newFolderArea.hidden = folderSelect.value !== '__new__';
    });

    const btnRow = el('div', 'pmz-form-btns');
    const okBtn = el('button', 'pmz-primary', tr('sb.bm.save'));
    okBtn.addEventListener('click', () => {
      let folder;
      if (folderSelect.value === '__new__') {
        folder = M.newFolder(folderNameInput.value.trim() || tr('sb.folder.new'), pickedIcon, null, SCOPE);
        state.data.folders.push(folder);
      } else {
        folder = findFolderById(folderSelect.value);
      }
      if (!folder) return;
      state.addFormOpen = false;
      saveCurrentSearch(folder, cur, nameInput.value.trim());
    });
    const cancelBtn = el('button', 'pmz-act', tr('common.cancel'));
    cancelBtn.addEventListener('click', () => {
      state.addFormOpen = false;
      render();
    });
    btnRow.append(okBtn, cancelBtn);
    form.appendChild(btnRow);
    return form;
  }

  function renderBookmarkItem(folder, bm) {
    // pmz-bm:書籤的固定樣式(藍色左邊條 + 書籤圖示),與資料夾的金色標題列一眼分得出來(使用者 2026-12-06)
    const item = el('div', 'pmz-item pmz-bm');
    item.dataset.pmzId = bm.id;
    item.dataset.pmzFolder = folder.id;
    if (bm.pinned) item.dataset.pmzPinned = '1'; // 讓位預覽靠它把空位留在同一群(釘選/未釘選)
    // 拖曳:其他書籤即時讓位,放開落在空位(見 bookmarkDragPreview);
    // 放到資料夾標題 = 移到該資料夾末端(空的、收合的資料夾沒有書籤可以對準,只能靠標題)
    makeDraggable(item, { type: 'bookmark', folderId: folder.id, bookmarkId: bm.id }, (ctx, node, pos, hit) => {
      if (hit.kind === 'into') {
        moveBookmark(ctx, hit.folderId, null);
        return;
      }
      if (hit.noop || !hit.folderId) return;
      moveBookmark(ctx, hit.folderId, hit.beforeId ?? null, hit.afterId ?? null);
    }, 'bookmark', bookmarkDragPreview(item, !!bm.pinned));
    // 整塊都能點開搜尋(按鈕自己會擋掉冒泡,剛拖完的那一下也不算)
    // Ctrl / ⌘ + 點、中鍵 → 新分頁(使用者 2026-11-25)
    onActivate(item, (e) => (M.isNewTabClick(e) ? openBookmarkNewTab(bm) : openBookmark(bm)));
    onMiddleClick(item, () => openBookmarkNewTab(bm));
    item.title = tr('sb.bm.openTip');
    // 兩行:上面整行給名稱(側邊欄窄,名稱不該和按鈕搶寬度),下面一行放操作鈕
    const nameRow = el('div', 'pmz-item-top');
    nameRow.appendChild(gripHandle(tr('sb.bm.dragGrip')));
    nameRow.appendChild(svgIcon('bookmark', 'pmz-bm-mark'));
    if (bm.pinned) nameRow.appendChild(svgIcon('pin', 'pmz-pinned-mark'));
    const name = el('span', 'pmz-item-name', (bm.type === 'exchange' ? '⇄ ' : '') + bm.name);
    name.title = `${bm.searchId ? bm.searchId : tr('sb.bm.customQuery')} / ${bm.poeVersion === 'Poe2' ? 'PoE2' : 'PoE1'}`;
    nameRow.appendChild(name);
    const tag = langTag(bm);
    if (tag) nameRow.appendChild(tag);
    item.appendChild(nameRow);

    const acts = el('div', 'pmz-item-acts');
    acts.appendChild(iconBtn('pin', bm.pinned ? tr('sb.bm.unpin') : tr('sb.bm.pin'), () => {
      bm.pinned = !bm.pinned;
      persist();
      render();
    }, bm.pinned ? 'pmz-on' : ''));
    acts.appendChild(iconBtn('pencil', tr('sb.bm.rename'), () => {
      startInlineEdit(name, bm.name, (v) => {
        bm.name = v;
        persist();
      });
    }));
    // ── 以目前的搜尋取代這個書籤 ──
    // 條件調過之後想蓋回同一個書籤(刪掉重存會失去名稱、釘選與在資料夾裡的位置)。
    // ⚠ 只在「目前頁面真的有一個搜尋」而且**與書籤同一款遊戲**時才可按 ——
    //   在 PoE1 頁面把 PoE2 書籤蓋成 PoE1 的搜尋,那個書籤就再也開不出東西。
    {
      const cur = currentSearch();
      const sameGame = cur && (cur.poeVersion ?? 'Poe1') === (bm.poeVersion ?? 'Poe1');
      const canReplace = !!cur && sameGame && cur.searchId !== bm.searchId;
      const why = !cur
        ? tr('sb.bm.replace.needSearch')
        : !sameGame
          ? tr('sb.bm.replace.otherGame', { cur: cur.poeVersion === 'Poe2' ? 'PoE2' : 'PoE1', bm: bm.poeVersion === 'Poe2' ? 'PoE2' : 'PoE1' })
          : cur.searchId === bm.searchId
            ? tr('sb.bm.replace.same')
            : tr('sb.bm.replace.hint');
      const repBtn = iconBtn('replace', why, () => {
        if (!canReplace) return;
        confirmDialog({
          title: tr('sb.bm.replace.title'),
          message: tr('sb.bm.replace.msg', { name: bm.name, from: bm.searchId || tr('sb.bm.customQuery'), to: cur.searchId }),
          okLabel: tr('sb.bm.replace.ok'),
          onOk: () => {
            const next = M.replaceBookmarkSearch(bm, cur);
            if (!next) {
              state.dataMsg = { ok: false, text: tr('sb.bm.replace.noSearchId') };
              render();
              return;
            }
            const i = folder.bookmarks.findIndex((b) => b.id === bm.id);
            if (i < 0) return;
            folder.bookmarks[i] = next;
            persist();
            state.dataMsg = { ok: true, text: tr('sb.bm.replace.done', { name: next.name }) };
            render();
          },
        });
      });
      repBtn.disabled = !canReplace;
      acts.appendChild(repBtn);
    }
    acts.appendChild(iconBtn('trash', tr('sb.bm.delete'), () => {
      confirmDialog({
        title: tr('sb.bm.deleteTitle'),
        message: `${tr('sb.common.deleteNamed', { name: bm.name })}\n${tr('sb.common.permanentDelete')}`,
        onOk: () => {
          folder.bookmarks = folder.bookmarks.filter((b) => b.id !== bm.id);
          persist();
          render();
        },
      });
    }, 'pmz-danger'));
    item.appendChild(acts);
    return item;
  }

  function renderFolder(entry, cur, body) {
    const { folder, depth, childCount } = entry;
    const wrap = el('div', depth ? 'pmz-folder pmz-folder-child' : 'pmz-folder');
    // 讓位預覽靠這兩個屬性找「這個資料夾那一整組」(自己 + 緊跟在後的子資料夾)
    wrap.dataset.pmzWrap = folder.id;
    if (folder.parentId) wrap.dataset.pmzParent = folder.parentId;
    const head = el('div', 'pmz-folder-head');
    head.dataset.pmzId = folder.id;
    // ⚠ onDrop 是**被拖的那一個**的回呼(見 endDrag),落點由 folderDragPreview 算(hit 帶 targetId)。
    //   書籤拖到資料夾標題的處理在 bookmarkDragPreview / renderBookmarkItem。
    makeDraggable(head, { type: 'folder', folderId: folder.id }, (ctx, node, pos, hit) => {
      if (hit?.targetId) dropFolderOn(ctx, hit.targetId, pos);
    }, 'folder', folderDragPreview(folder.id));
    head.appendChild(gripHandle(tr('sb.folder.dragGrip')));
    const picking = state.copyPick instanceof Set;
    if (picking) {
      // 自繪勾選框(原生 checkbox 在深色主題下很突兀,使用者 2026-12-08):整列可點,框只是顯示
      const picked = state.copyPick.has(folder.id);
      const box = el('span', picked ? 'pmz-copy-check pmz-checked' : 'pmz-copy-check');
      box.setAttribute('role', 'checkbox');
      box.setAttribute('aria-checked', String(picked));
      if (picked) box.appendChild(svgIcon('check'));
      head.appendChild(box);
      if (picked) head.classList.add('pmz-picked');
    }
    head.appendChild(el('span', 'pmz-caret', folder.collapsed ? '▸' : '▾'));
    // 圖示平時只是圖示:點下去跟點標題一樣是展開/收合。要換圖示請按 ✎(見下方)
    const iconWrap = el('span', 'pmz-folder-iconbtn');
    iconWrap.appendChild(renderIcon(folder.icon, 'pmz-folder-icon'));
    head.appendChild(iconWrap);
    const editing = state.editingFolderId === folder.id;
    const fname = el('span', 'pmz-folder-name', folder.name);
    let finishEdit = null;
    let nameInput = null;
    if (editing) {
      // 改名中:名稱換成輸入框,同一時間下方會出現圖示選擇器
      const input = el('input', 'pmz-inline-input');
      nameInput = input;
      input.value = folder.name;
      let finished = false;
      const done = (save) => {
        if (finished) return;
        finished = true;
        const v = input.value.trim();
        if (save && v && v !== folder.name) {
          folder.name = v;
          persist();
        }
        state.editingFolderId = null;
        render();
      };
      input.addEventListener('click', (e) => e.stopPropagation());
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') done(true);
        if (e.key === 'Escape') done(false);
      });
      // 焦點移到下方選擇器的搜尋框不算結束改名;離開搜尋框到別處才算(見下方 pop 的 focusout)
      input.addEventListener('blur', (e) => {
        // 只認這個資料夾自己的選擇器(上方加入書籤表單也有一個)
        if (!(wrap.contains(e.relatedTarget) && e.relatedTarget.closest('.pmz-icon-picker'))) done(true);
      });
      finishEdit = done;
      head.appendChild(input);
      setTimeout(() => {
        input.focus();
        input.select();
      }, 0);
    } else {
      head.appendChild(fname);
    }
    head.appendChild(el('span', 'pmz-folder-count', String(folderGameTotal(folder)))); // 只算目前分頁那一款
    if (picking) {
      // 勾選模式:點整列 = 勾/取消,不收合;其他操作鈕先藏起來免得誤按
      onActivate(head, () => {
        if (state.copyPick.has(folder.id)) state.copyPick.delete(folder.id);
        else state.copyPick.add(folder.id);
        render();
      });
      wrap.appendChild(head);
      body.appendChild(wrap);
      return;
    }
    if (!depth) {
      head.appendChild(iconBtn('plus', tr('sb.folder.addSub'), () => addFolder(folder.id)));
    }
    head.appendChild(iconBtn(editing ? 'check' : 'pencil', editing ? tr('sb.folder.done') : tr('sb.folder.editHint'), () => {
      state.editingFolderId = editing ? null : folder.id;
      render();
    }, editing ? 'pmz-on' : ''));
    head.appendChild(iconBtn('copy', tr('sb.folder.copy'), () => copyFolders([folder.id])));
    head.appendChild(iconBtn('trash', tr('sb.folder.delete'), () => deleteFolder(folder), 'pmz-danger'));
    onActivate(head, () => {
      if (state.editingFolderId === folder.id) return; // 改名中不要順手把資料夾收起來
      folder.collapsed = !folder.collapsed;
      persist();
      render();
    });
    wrap.appendChild(head);

    if (editing) {
      const pop = el('div', 'pmz-form');
      pop.appendChild(el('div', 'pmz-icon-title', tr('sb.folder.changeIcon')));
      // 選了圖示只換圖示,不重畫整個側邊欄 —— 重畫會把還沒按 Enter 的名稱吃掉
      pop.appendChild(iconPicker(folder.icon, (icon) => {
        folder.icon = icon;
        persist();
        const fresh = renderIcon(icon, 'pmz-folder-icon');
        iconWrap.textContent = '';
        iconWrap.appendChild(fresh);
      }));
      pop.addEventListener('focusout', (e) => {
        if (e.relatedTarget !== nameInput && !pop.contains(e.relatedTarget)) finishEdit?.(true);
      });
      wrap.appendChild(pop);
    }

    if (!folder.collapsed) {
      const list = el('div', 'pmz-folder-body');
      // 依頂部選中的遊戲分頁過濾。數量已經標在分頁標籤上,這裡不必再補說明。
      const visible = folder.bookmarks.filter(inCurrentGame);
      // 手動拖曳順序為主,釘選的穩定浮到最上面(組內維持手動順序)
      const sorted = [...visible].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
      if (!sorted.length && !childCount) list.appendChild(el('div', 'pmz-empty', tr('sb.folder.empty')));
      for (const bm of sorted) list.appendChild(renderBookmarkItem(folder, bm));
      const saveBtn = el('button', 'pmz-folder-save', tr('sb.folder.saveCurrent'));
      saveBtn.disabled = !cur;
      saveBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (cur) saveCurrentSearch(folder, cur, null);
      });
      list.appendChild(saveBtn);
      wrap.appendChild(list);
    }
    body.appendChild(wrap);
  }

  // 書籤/歷史頂部的 PoE1/PoE2 分頁(使用者 2026-09-23 裁定):
  //   · **站與站互不相見** —— 國際服只看國際服的、台服只看台服的,不能切到另一站;
  //   · **站內兩代可以切** —— 預設跟著目前頁面那一代,分頁上的數量只算這一站。
  // 另一站的數量用 otherScopeNote 講出來。
  function renderGameTabs(body, counts) {
    const seg = el('div', 'pmz-seg pmz-gametabs');
    for (const [val, label] of [['Poe1', 'PoE1'], ['Poe2', 'PoE2']]) {
      const btn = el('button', 'pmz-seg-btn', `${label} (${counts[val] ?? 0})`);
      if (state.gameTab === val) btn.classList.add('pmz-seg-active');
      btn.addEventListener('click', () => {
        state.gameTab = val;
        state.historyPickId = null;
        render();
      });
      seg.appendChild(btn);
    }
    body.appendChild(seg);
  }
  const countSiteByGame = (list) => {
    const out = { Poe1: 0, Poe2: 0 };
    for (const x of list) if (onThisSite(x)) out[x?.poeVersion === 'Poe2' ? 'Poe2' : 'Poe1']++;
    return out;
  };

  function renderBookmarks(body) {
    const all = state.data.folders.flatMap((f) => f.bookmarks ?? []);
    // 頂部一列(使用者 2026-11-25:原本三列太佔位置):遊戲分頁 + 加書籤 + 新資料夾 + 全部收合
    const top = el('div', 'pmz-bm-top');
    renderGameTabs(top, countSiteByGame(all));
    const cur = currentSearch();
    const addBtn = actionBtn(tr('sb.bm.addShort'), cur ? tr('sb.bm.addTip') : tr('sb.bm.addDisabled'), () => {
      state.addFormOpen = !state.addFormOpen;
      render();
    });
    addBtn.disabled = !cur;
    top.appendChild(addBtn);
    top.appendChild(actionBtn(tr('sb.folder.newShort'), tr('sb.folder.newButton'), () => addFolder(null)));
    const shown = visibleFolders();
    const expanded = M.anyShownExpanded(shown);
    const foldBtn = iconBtn(expanded ? 'foldAll' : 'unfoldAll', tr(expanded ? 'sb.folder.collapseAll' : 'sb.folder.expandAll'), () => {
      M.setAllCollapsed(shown, expanded);
      persist();
      render();
    });
    foldBtn.disabled = !shown.length;
    foldBtn.dataset.pmzTool = 'fold'; // 導覽 bmTools 那步的錨點
    top.appendChild(foldBtn);
    const picking = state.copyPick instanceof Set;
    const copyBtn = iconBtn('copy', tr('sb.folder.copyMode'), () => {
      state.copyPick = picking ? null : new Set();
      state.dataMsg = null;
      render();
    }, picking ? 'pmz-on' : '');
    copyBtn.disabled = !shown.length;
    copyBtn.dataset.pmzTool = 'copy';
    top.appendChild(copyBtn);
    body.appendChild(top);
    if (picking && shown.length) renderCopyBar(body, shown);
    otherScopeNote(body, all.filter((b) => !onThisSite(b)).length, 'sb.bm.otherScope');
    if (state.addFormOpen && cur) body.appendChild(buildAddForm(cur));

    if (state.dataMsg) {
      body.appendChild(el('div', state.dataMsg.ok ? 'pmz-ok' : 'pmz-error', state.dataMsg.text));
    }

    if (!state.data.folders.length) {
      body.appendChild(el('div', 'pmz-empty', tr('sb.bm.emptyAll')));
      return;
    }

    // 走訪序:第一層照順序,子資料夾緊跟在父後面(父收合時整包收起);只列目前分頁那一款
    if (!shown.length) {
      body.appendChild(el('div', 'pmz-empty', tr('sb.bm.noneForGame', { game: state.gameTab === 'Poe2' ? 'PoE2' : 'PoE1' })));
      return;
    }
    if (state.settings.dragHintDismissed !== true) body.appendChild(buildDragHint());
    for (const entry of M.orderedFolders(shown, { skipCollapsed: true })) {
      renderFolder(entry, cur, body);
    }
  }

  // 書籤樹頂部的操作提示(2026-09-14 使用者要求「UI 上要有明顯的地方讓使用者知道怎麼調整」)。
  // 按「知道了」之後不再出現;每一列左側的把手與它的 title 常駐,關掉提示也還看得出能拖。
  // 只在有資料夾可拖時出現(空狀態有自己的說明)。
  function buildDragHint() {
    const tip = el('div', 'pmz-tip');
    tip.appendChild(svgIcon('grip', 'pmz-tip-icon'));
    const text = el('div', 'pmz-tip-text');
    text.appendChild(el('div', 'pmz-tip-title', tr('sb.tip.title')));
    text.appendChild(el('div', null, tr('sb.tip.body')));
    tip.appendChild(text);
    const ok = el('button', 'pmz-act', tr('sb.tip.gotIt'));
    ok.type = 'button';
    ok.addEventListener('click', () => {
      state.settings.dragHintDismissed = true;
      persistSettings();
      render();
    });
    tip.appendChild(ok);
    return tip;
  }

  // ── 歷史分頁 ──
  // 只記「有名字的」搜尋(使用者裁定):交易站每按一次搜尋就產生一個新編號,
  // 空搜尋與微調條件的連續搜尋若全記下來,清單會被幾乎一樣的紀錄塞滿。
  // 名稱要等官網把搜尋條件渲染出來才抓得到,所以延遲一下再抓。
  // ⚠ 改這個數字時 bookmarks-model.js 的 sanitizeHistory 預設值要一起改
  //   (verify-sidebar 有兩處一致的鎖)。
  const HISTORY_MAX = 20;
  const HISTORY_DELAY = 1500;
  let historyTimer = null;

  function scheduleHistory() {
    const cur = currentSearch();
    if (!cur?.searchId) return;
    clearTimeout(historyTimer);
    historyTimer = setTimeout(() => {
      const now = M.parseSearchUrl(location.href);
      if (!now || now.searchId !== cur.searchId) return; // 已經換去別的搜尋了
      const name = guessSearchName();
      if (!name) return; // 沒名字就不記
      recordHistory({ ...now, name });
    }, HISTORY_DELAY);
  }

  function recordHistory(entry) {
    const own = demoSaved ?? state; // 導覽示範中:記進真資料那份,不碰畫面上的示範歷史
    const list = own.history.filter((h) => h.searchId !== entry.searchId);
    list.unshift({
      searchId: entry.searchId,
      league: entry.league,
      type: entry.type,
      poeVersion: entry.poeVersion,
      site: entry.site ?? SITE,
      ...(entry.lang ? { lang: entry.lang } : {}),
      name: entry.name,
      at: Date.now(),
    });
    own.history = list.slice(0, HISTORY_MAX);
    chrome.storage.local.set({ searchHistory: own.history });
    if (state.open && state.tab === 'history' && !isDemo()) render();
  }

  function timeLabel(ts) {
    const d = new Date(ts);
    const diff = Date.now() - ts;
    if (diff < 60_000) return tr('sb.time.justNow');
    if (diff < 3_600_000) return tr('sb.time.minutesAgo', { n: Math.floor(diff / 60_000) });
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (new Date().toDateString() === d.toDateString()) return tr('sb.time.today', { time: hhmm });
    return `${d.getMonth() + 1}/${d.getDate()} ${hhmm}`;
  }

  // ── 大量賣家 ──
  // 目前搜尋結果裡同一賣家有 ≥2 筆上架的分組(content/bulk-model.js)。只看頁面已載入的結果:
  // 物品 JSON 由 page/fetch-tap.js 旁路送來。
  // 2026-10-05 原裁定「不翻後續頁」;2026-10-07 使用者改為:分頁開著時自動載入到前 50 / 100 筆
  // (settings.bulkLoad,0 = 關)。做法是請 page/mod-filter.js 按官網自己的「載入下一批」——
  // 請求由官網發、列由官網畫,這裡不打任何 API,只依官方限流標頭決定什麼時候按(見「自動載入」一節)。
  // ── 官網 DOM 耦合點 ──
  const BULK_SEL = {
    row: '.resultset .row[data-id]',
    buy: 'button.direct-btn', // 結果列「直接購買 / 傳送到藏身處」那顆官方鈕
    // 價格那格的通貨圖示(2026-10-05 實站:`[data-field=price] > .currency-text.currency-image > img[alt=<通貨 id>]`
    // + 同層 span 是通貨名稱)。大量賣家只列畫面上還在的列,所以每一筆都取得到;取不到就退回文字。
    currencyImg: '[data-field="price"] .currency-text img',
  };
  const BULK_MAX = 600; // 載入很多頁時的上限:超過就只留畫面上還在的列

  const bulkDomIds = () => new Set([...document.querySelectorAll(BULK_SEL.row)].map((r) => r.dataset.id));
  // 只留畫面上還在的列(換搜尋、超量時用)
  function pruneBulk() {
    const ids = bulkDomIds();
    for (const id of [...state.bulk.keys()]) if (!ids.has(id)) state.bulk.delete(id);
  }
  // 換搜尋:清掉摺疊狀態,資料只留畫面上已經是新結果的列。
  // ⚠ 不直接 clear():官網換網址與送出新一批結果的先後不保證,先到的新結果不能被清掉;
  //   舊結果的列此時多半已從畫面移除,留下的也會在 render 時被 DOM 過濾掉。
  function resetBulk() {
    state.bulkFlipped.clear();
    state.bulkMsg = null;
    // 自動載入:步數、重試、429 停手都跟著這次搜尋重來(額度不重來 —— rate 是官方回報的,與搜尋無關)
    Object.assign(state.bulkAuto, { phase: 'idle', epoch: null, steps: 0, retries: 0, rpcFails: 0, stopped: false });
    pruneBulk();
  }

  function onBulkItems(e) {
    // 只收自己這個視窗、自己這個來源的訊息(頁面上的 iframe / 第三方腳本都能 postMessage)
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.__pmz !== 'items' || !Array.isArray(d.items)) return;
    for (const r of d.items) {
      if (!r?.id || !r.item) continue;
      state.bulk.delete(r.id); // 重新插到最後(與 fetch-tap 同一個「最近看過留最久」)
      state.bulk.set(r.id, { item: r.item, listing: r.listing ?? null });
    }
    if (state.bulk.size > BULK_MAX) pruneBulk();
    // ⚠ 資料到了才 render(同步),render 裡不可再非同步 append(CLAUDE.md「render 是清空再重畫」)
    // 2026-11-25 使用者要求載入中即時更新:拿掉 10-07「滑鼠在面板上先不重排」——
    //   按「前 50 筆」時滑鼠必在面板上,整段載入名單都不動,看起來像沒同步。
    if (state.open && state.tab === 'bulk') render();
    schedulePump(0); // 新的一批到了:看看要不要再載下一批
    paintSellerBadges();
    // JSON 剛到時官網可能還沒把列畫出來(名單只收畫面上的列),稍後補畫一次;最後一批沒有「下一批」可以順帶補上
    setTimeout(() => {
      if (state.open && state.tab === 'bulk') render();
      else paintSellerBadges(); // render 結尾會畫小標
    }, 500);
  }

  // 依 id 找結果列(id 是官方的 64 位十六進位,仍走 CSS.escape 以防萬一)
  function bulkRow(id) {
    try {
      const esc = globalThis.CSS?.escape ? CSS.escape(id) : String(id).replace(/["\\]/g, '\\$&');
      return document.querySelector(`.resultset .row[data-id="${esc}"]`);
    } catch (_) {
      return null;
    }
  }

  const HIGHLIGHT_CLASS = 'pmz-row-highlight';
  const highlightTimers = new WeakMap();
  function locateRow(id) {
    const row = bulkRow(id);
    if (!row) return false;
    try { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { /* 舊瀏覽器 */ }
    clearTimeout(highlightTimers.get(row));
    row.classList.remove(HIGHLIGHT_CLASS);
    void row.offsetWidth; // 連按兩次也要重播漸隱
    row.classList.add(HIGHLIGHT_CLASS);
    highlightTimers.set(row, setTimeout(() => row.classList.remove(HIGHLIGHT_CLASS), 2000));
    return true;
  }

  function buyRow(id, seller) {
    const btn = bulkRow(id)?.querySelector(BULK_SEL.buy);
    if (btn && !btn.disabled) {
      state.bulkMsg = null;
      btn.click(); // 與使用者自己按那顆鈕完全相同(後續由官網處理);不捲動畫面(使用者 2026-10-05 要求)
    } else {
      state.bulkMsg = { seller, text: tr('sb.bulk.noBtn') };
    }
    render();
  }

  const fmtPrice = (p) => (p ? `${p.amount} × ${p.currency}` : '—');

  // 價格:數量 × 通貨圖示(圖從該結果列官方價格格複製網址,不另外請求資料);取不到圖退回文字
  // 小計也用它:傳 { id: 該通貨第一筆的 id(借那一列的圖), price: 合計 }
  function bulkPrice(x) {
    const box = el('span', 'pmz-bulk-price');
    const src = x.price && bulkRow(x.id)?.querySelector(BULK_SEL.currencyImg)?.src; // .src = 已解析的絕對網址
    if (!src) {
      box.textContent = fmtPrice(x.price);
      return box;
    }
    box.appendChild(document.createTextNode(`${x.price.amount} ×`));
    const img = document.createElement('img');
    img.className = 'pmz-bulk-cur';
    img.src = iconSrc(src);
    img.alt = x.price.currency;
    img.title = x.price.currency;
    box.appendChild(img);
    return box;
  }

  // 合併密語寫進剪貼簿,結果顯示在那一組底下(放在 renderBulk 外:render 本身必須同步)
  function copyWhisper(seller, text, n) {
    const say = (ok) => {
      state.bulkMsg = { seller, text: tr(ok ? 'sb.bulk.whisperDone' : 'sb.bulk.whisperFail', { n }) };
      render();
    };
    navigator.clipboard.writeText(text).then(() => say(true), () => say(false));
  }

  // ── 結果列小標「同賣家 N 件」(2026-11-25)──
  // 不必開側邊欄就看得出哪個賣家有多件;按一下 → 大量賣家分頁展開並捲到那一組。
  // 掛在 .left(與 content/result-links.js 的 W / Db 同一個耦合點);每次都重算全部列 —— 官網重用列節點時不留舊數字。
  const BADGE_CLASS = 'pmz-seller-badge';
  const sellerOfRow = (id) => state.bulk.get(id)?.listing?.account?.name ?? '';
  function showSeller(seller) {
    if (!seller) return;
    // 讓那一組是展開的(見 renderBulk 的 collapsed 算法)
    if (state.settings.bulkExpand !== false) state.bulkFlipped.delete(seller);
    else state.bulkFlipped.add(seller);
    showTab('bulk');
    const sec = [...panel.querySelectorAll('.pmz-bulk-group')].find((n) => n.dataset.pmzSeller === seller);
    try { sec?.scrollIntoView({ block: 'start' }); } catch (_) { /* 舊瀏覽器 */ }
  }
  function paintSellerBadges() {
    const rows = [...document.querySelectorAll(BULK_SEL.row)];
    let counts = new Map();
    if (state.settings.bulkSellers === true && !LOCALE && globalThis.pmzBulk) {
      const entries = [];
      for (const r of rows) {
        const v = state.bulk.get(r.dataset.id);
        if (v) entries.push({ id: r.dataset.id, item: v.item, listing: v.listing });
      }
      counts = pmzBulk.sellerCounts(pmzBulk.groupBySeller(entries, state.settings.bulkMin));
    }
    for (const row of rows) {
      const n = counts.get(row.dataset.id);
      let badge = row.querySelector(`.${BADGE_CLASS}`);
      if (!n) {
        badge?.remove();
        continue;
      }
      if (!badge) {
        const cell = row.querySelector('.left');
        if (!cell) continue;
        badge = el('button', BADGE_CLASS);
        badge.type = 'button';
        badge.addEventListener('click', (e) => {
          // 不讓官網把這一下當成點到結果列
          e.preventDefault();
          e.stopPropagation();
          showSeller(sellerOfRow(row.dataset.id));
        });
        cell.appendChild(badge);
      }
      const text = tr('sb.bulk.badge', { n });
      if (badge.textContent !== text) { // 沒變就不寫,免得白白觸發別支腳本的觀察器
        badge.textContent = text;
        badge.title = tr('sb.bulk.badgeTip', { n });
      }
    }
  }

  // ── 大量賣家:自動載入(2026-10-07)──
  // 分頁開著時,替使用者把目前搜尋往下載入到前 settings.bulkLoad 筆。每一步 = 請 page/mod-filter.js
  // 按一次官網的「載入下一批」(10 筆、1 次 fetch);要不要按由官方限流標頭決定(pmzBulk.loadWait)。
  //   · 觸發點:畫這個分頁(renderBulk)、新物品 / 新額度到達、換網址、分頁回到前景、計時器。
  //     每次 pump 都重新檢查全部條件,所以覆蓋掉先前排的計時器是安全的;同一時間只有一個詢問在飛。
  //   · 只在「分頁開著、功能開著、目標 > 0、瀏覽器分頁在前景、不在功能導覽中」才動 ——
  //     背景分頁也各自載入的話,一次開五個搜尋就把額度吃光。
  //   · 快到上限 → 暫停到額度回復自動接續(使用者 2026-10-07 選擇)。
  //     真的收到 429 → 這次搜尋停手,等使用者按「繼續」:收到 429 代表估計已失準,自動接續可能連吃懲罰。
  //   · phase 只變狀態列(paintBulkStatus 就地改字),不整頁重畫。
  //   · 節奏常數與「回覆之後怎麼走」都在 pmzBulk(TIMING / afterStep),verify-bulk 用限流模擬器整套跑過。
  let bulkTimer = null;
  let bulkReq = null; // 在飛的詢問 { id, fire, wait, gap, timer }
  let bulkAgain = false; // 詢問在飛時又有觸發 → 回覆後再跑一次
  let bulkReqSeq = 0;
  let bulkStatusEl = null; // renderBulk 畫的狀態列節點

  function bulkTarget() {
    return globalThis.pmzBulk ? globalThis.pmzBulk.normLoad(state.settings.bulkLoad) : 0;
  }

  function bulkActive() {
    return state.open && state.tab === 'bulk' && state.settings.bulkSellers === true && bulkTarget() > 0
      && document.visibilityState === 'visible' && !globalThis.__pmzTour?.isActive?.();
  }

  function schedulePump(ms) {
    clearTimeout(bulkTimer);
    bulkTimer = setTimeout(() => {
      bulkTimer = null;
      pumpBulkLoad();
    }, Math.max(0, ms));
  }

  function pumpBulkLoad() {
    if (!bulkActive()) {
      clearTimeout(bulkTimer);
      bulkTimer = null;
      return;
    }
    if (bulkReq) {
      bulkAgain = true;
      return;
    }
    const L = state.bulkAuto;
    const { loadWait, TIMING } = globalThis.pmzBulk;
    const now = Date.now();
    const wait = L.rate ? loadWait(L.rate, now) : Infinity;
    const gap = Math.max(L.lastFireAt + TIMING.gap, L.lastRespAt + TIMING.afterResp) - now;
    const fire = !L.stopped && wait === 0 && gap <= 0;
    const id = ++bulkReqSeq;
    bulkReq = { id, fire, wait, gap, timer: setTimeout(() => onBulkStepTimeout(id), TIMING.rpcTimeout) };
    try {
      window.postMessage({ t: 'pmz:resultsStep', reqId: id, target: bulkTarget(), fire, epoch: L.epoch }, location.origin);
    } catch (_) { /* 送不出去就交給逾時處理 */ }
  }

  function onBulkStepTimeout(id) {
    if (!bulkReq || bulkReq.id !== id) return;
    bulkReq = null;
    bulkAgain = false;
    const L = state.bulkAuto;
    const { TIMING } = globalThis.pmzBulk;
    L.rpcFails++;
    // 結果列一次多一百筆、翻譯跑長任務時偶爾會逾時:退避重試,連續幾次才算找不到官網那一端
    if (L.rpcFails >= TIMING.rpcMaxFails) {
      L.phase = 'unavailable';
      paintBulkStatus();
      return;
    }
    schedulePump(TIMING.rpcBackoff * L.rpcFails);
  }

  // page/mod-filter.js 的回覆 → 決定下一步
  function onBulkStepDone(r) {
    if (!bulkReq || r.reqId !== bulkReq.id) return; // 逾時之後才到的舊回覆
    const { fire, wait, gap } = bulkReq;
    clearTimeout(bulkReq.timer);
    bulkReq = null;
    const L = state.bulkAuto;
    L.rpcFails = 0;
    const newSearch = r.ok === true && r.epoch !== L.epoch;
    if (newSearch) Object.assign(L, { epoch: r.epoch, steps: 0, retries: 0, stopped: false });
    if (r.ok === true) Object.assign(L, { loaded: r.loaded, total: r.total });
    const d = globalThis.pmzBulk.afterStep({
      reply: r, target: bulkTarget(), fire, wait, gap, stopped: L.stopped, hasRate: !!L.rate, newSearch, steps: L.steps, retries: L.retries,
    });
    Object.assign(L, { phase: d.phase, steps: d.steps, retries: d.retries });
    if (r.fired === true) L.lastFireAt = Date.now();
    if (d.phase === 'waiting') L.until = Date.now() + wait; // 狀態列顯示「約幾點繼續」
    let next = d.next; // 下次 pump 的延遲;-1 = 不排,等事件
    if (bulkAgain) {
      bulkAgain = false;
      next = 0;
    }
    if (next >= 0) schedulePump(next);
    paintBulkStatus();
  }

  // fetch-tap 送來的官方額度(每個 /fetch/ 回應一份;含使用者自己捲動、其他功能觸發的)
  function onBulkRate(d) {
    const L = state.bulkAuto;
    if (!(d.seq > L.rateSeq)) return; // 重送的同一份或更舊的
    const rate = globalThis.pmzBulk?.parseRate(d);
    if (!rate) return; // 讀不懂就不覆蓋 —— 保留上一份已知額度
    L.rateSeq = d.seq;
    L.rate = rate;
    L.lastRespAt = rate.at;
    if (rate.status === 429) L.stopped = true;
    schedulePump(0);
  }

  function onBulkLoadMsg(e) {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (d?.__pmz === 'rate') onBulkRate(d);
    else if (d?.t === 'pmz:resultsStepDone') onBulkStepDone(d);
  }

  // init 時掛一次:訊息、分頁前景 / 背景、離開頁面
  function watchBulkLoad() {
    window.addEventListener('message', onBulkLoadMsg);
    try { window.postMessage({ __pmz: 'rateReplay' }, location.origin); } catch (_) { /* 忽略 */ }
    document.addEventListener('visibilitychange', () => schedulePump(0));
    window.addEventListener('pagehide', () => {
      clearTimeout(bulkTimer);
      bulkTimer = null;
    });
  }

  const hms = (ts) => {
    const d = new Date(ts);
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  };
  const periodText = (s) => (s < 120 ? tr('sb.bulk.load.sec', { n: s })
    : s < 7200 ? tr('sb.bulk.load.min', { n: Math.round(s / 60) }) : tr('sb.bulk.load.hour', { n: Math.round(s / 3600) }));

  // 狀態列滑過的說明:最近一次回應的各視窗用量(也方便看登入後有沒有多一條帳號規則)
  function bulkQuotaTitle() {
    const rate = state.bulkAuto.rate;
    if (!rate) return tr('sb.bulk.loadTip');
    // 規則名照官方原文(Ip / Account / Client)大寫顯示,不翻:回報問題時對得上官方標頭
    const lines = rate.windows.map((w) => tr('sb.bulk.load.quota', { rule: w.rule.toUpperCase(), period: periodText(w.period), hits: w.hits, max: w.max }));
    return [tr('sb.bulk.loadTip'), tr('sb.bulk.load.quotaTitle', { time: hms(rate.at) }), ...lines].join('\n');
  }

  const BULK_PHASE_TEXT = {
    idle: 'loading', loading: 'loading', first: 'loading', busy: 'loading', waiting: 'waiting',
    done: 'done', full: 'full', cap: 'cap', stopped: 'stopped', noRate: 'noRate', policy: 'policy',
    live: 'live', unavailable: 'unavailable',
  };
  // 就地改狀態列的字(節點已被 render 換掉就不動)。同步、只依 state 畫。
  function paintBulkStatus() {
    const box = bulkStatusEl;
    if (!box?.isConnected) return;
    const L = state.bulkAuto;
    const target = bulkTarget();
    const key = BULK_PHASE_TEXT[L.phase];
    box.textContent = '';
    box.dataset.phase = L.phase;
    box.hidden = target === 0 || !key; // 關掉、或頁面上沒有一般搜尋結果(none)
    if (box.hidden) return;
    const n = L.epoch != null ? L.loaded : bulkDomIds().size;
    box.appendChild(el('span', 'pmz-bulk-load-text', tr(`sb.bulk.load.${key}`, { n, target, time: hms(L.until) })));
    if (L.phase === 'stopped') {
      const btn = el('button', 'pmz-seg-btn pmz-bulk-load-resume', tr('sb.bulk.load.resume'));
      btn.type = 'button';
      btn.addEventListener('click', () => {
        Object.assign(L, { stopped: false, retries: 0, phase: 'loading' });
        paintBulkStatus();
        schedulePump(0);
      });
      box.appendChild(btn);
    }
    box.title = bulkQuotaTitle();
  }

  function renderBulk(body) {
    const ids = bulkDomIds();
    const entries = [];
    for (const [id, v] of state.bulk) if (ids.has(id)) entries.push({ id, item: v.item, listing: v.listing });
    const groups = globalThis.pmzBulk?.groupBySeller(entries, state.settings.bulkMin) ?? [];

    const bar = el('div', 'pmz-bulk-bar');
    bar.appendChild(el('span', 'pmz-bulk-summary', tr('sb.bulk.summary', { n: groups.length, total: entries.length })));
    bar.appendChild(iconBtn('refresh', tr('sb.bulk.refresh'), () => {
      pruneBulk();
      state.bulkMsg = null;
      // 自動載入放棄過(找不到官網那一端、重試用完)的話,重新整理就再試一次
      Object.assign(state.bulkAuto, { retries: 0, rpcFails: 0 });
      if (state.bulkAuto.phase === 'unavailable') state.bulkAuto.phase = 'idle';
      render();
    }));
    body.appendChild(bar);

    // 自動載入:目標筆數三段鈕 + 狀態列。畫在「沒有分組」的早退之前 —— 正在載入時最需要看到進度
    const target = bulkTarget();
    const loadPref = el('div', 'pmz-bulk-pref');
    loadPref.title = tr('sb.bulk.loadTip');
    loadPref.appendChild(el('span', 'pmz-bulk-pref-label', tr('sb.bulk.loadLabel')));
    const loadSeg = el('div', 'pmz-seg');
    for (const [val, key] of [[0, 'sb.bulk.loadOff'], [50, 'sb.bulk.load50'], [100, 'sb.bulk.load100']]) {
      const btn = el('button', 'pmz-seg-btn', tr(key));
      btn.type = 'button';
      if (target === val) btn.classList.add('pmz-seg-active');
      btn.addEventListener('click', () => {
        state.settings.bulkLoad = val;
        persistSettings();
        state.bulkAuto.retries = 0;
        render();
      });
      loadSeg.appendChild(btn);
    }
    loadPref.appendChild(loadSeg);
    body.appendChild(loadPref);
    // 至少幾筆才列出(畫在早退之前:門檻調高到沒有分組時還要調得回來)
    const minNow = globalThis.pmzBulk ? globalThis.pmzBulk.normMin(state.settings.bulkMin) : 2;
    const minPref = el('div', 'pmz-bulk-pref');
    minPref.appendChild(el('span', 'pmz-bulk-pref-label', tr('sb.bulk.minLabel')));
    const minSeg = el('div', 'pmz-seg');
    for (const val of [2, 3, 5]) {
      const btn = el('button', 'pmz-seg-btn', tr('sb.bulk.min', { n: val }));
      btn.type = 'button';
      if (minNow === val) btn.classList.add('pmz-seg-active');
      btn.addEventListener('click', () => {
        state.settings.bulkMin = val;
        persistSettings();
        render();
      });
      minSeg.appendChild(btn);
    }
    minPref.appendChild(minSeg);
    body.appendChild(minPref);
    bulkStatusEl = el('div', 'pmz-bulk-load');
    body.appendChild(bulkStatusEl);
    paintBulkStatus();
    schedulePump(0); // 只排計時器,不在 render 裡做任何非同步 append

    if (!groups.length) {
      body.appendChild(el('div', 'pmz-empty', tr('sb.bulk.emptyTitle')));
      body.appendChild(el('div', 'pmz-hint', tr('sb.bulk.empty')));
      return;
    }

    // 預設展開 / 收合(存 settings):切換時清掉手動點過的組,全部跟著新預設
    const expandByDefault = state.settings.bulkExpand !== false;
    const pref = el('div', 'pmz-bulk-pref');
    pref.appendChild(el('span', 'pmz-bulk-pref-label', tr('sb.bulk.defaultLabel')));
    const seg = el('div', 'pmz-seg');
    for (const [val, key] of [[true, 'sb.bulk.expand'], [false, 'sb.bulk.collapse']]) {
      const btn = el('button', 'pmz-seg-btn', tr(key));
      btn.type = 'button';
      if (expandByDefault === val) btn.classList.add('pmz-seg-active');
      btn.addEventListener('click', () => {
        state.settings.bulkExpand = val;
        persistSettings();
        state.bulkFlipped.clear();
        render();
      });
      seg.appendChild(btn);
    }
    pref.appendChild(seg);
    body.appendChild(pref);

    for (const g of groups) {
      // 預設展開時:點過的收合;預設收合時:點過的展開
      const collapsed = expandByDefault === state.bulkFlipped.has(g.seller);
      const sec = el('section', 'pmz-bulk-group');
      sec.dataset.pmzSeller = g.seller; // showSeller 靠它找這一組
      const head = el('button', 'pmz-bulk-head');
      head.type = 'button';
      head.setAttribute('aria-expanded', String(!collapsed));
      head.appendChild(el('span', 'pmz-caret', collapsed ? '▸' : '▾'));
      const name = el('span', 'pmz-bulk-seller', g.seller);
      if (g.online) name.classList.add('pmz-bulk-online');
      head.appendChild(name);
      head.appendChild(el('span', 'pmz-bulk-count', tr('sb.bulk.count', { n: g.items.length })));
      // 同通貨小計(不換匯);圖示借該通貨第一筆的那一列
      if (g.totals.length) {
        const totals = el('span', 'pmz-bulk-totals');
        totals.title = tr('sb.bulk.totalTip');
        for (const t of g.totals) totals.appendChild(bulkPrice({ id: g.items.find((x) => x.price?.currency === t.currency)?.id, price: t }));
        head.appendChild(totals);
      }
      head.addEventListener('click', () => {
        if (state.bulkFlipped.has(g.seller)) state.bulkFlipped.delete(g.seller);
        else state.bulkFlipped.add(g.seller);
        render();
      });
      sec.appendChild(head);

      if (!collapsed) {
        const list = el('div', 'pmz-bulk-list');
        for (const x of g.items) {
          const item = el('div', 'pmz-item pmz-bulk-item');
          const top = el('div', 'pmz-item-top');
          // 物品名照官方英文原名(傳奇 / 稀有:名字 + 基底)
          const label = x.name && x.typeLine && x.name !== x.typeLine ? `${x.name} ${x.typeLine}` : (x.name || x.typeLine);
          const nm = el('span', 'pmz-item-name', label);
          nm.title = label;
          top.appendChild(nm);
          const main = el('div', 'pmz-bulk-main');
          main.appendChild(top);
          const acts = el('div', 'pmz-item-acts');
          acts.appendChild(iconBtn('locate', tr('sb.bulk.find'), () => { locateRow(x.id); }));
          acts.appendChild(bulkPrice(x));
          main.appendChild(acts);
          item.appendChild(main);
          // 購買用文字鈕(使用者 2026-10-05:只有袋子圖示看不出是購買),定位維持圖示;
          // 2026-11-28 使用者嫌太小:移到右側放大
          const buy = actionBtn(tr('sb.bulk.buyLabel'), tr('sb.bulk.buy'), () => buyRow(x.id, g.seller));
          buy.classList.add('pmz-bulk-buy');
          item.appendChild(buy);
          list.appendChild(item);
        }
        // 合併密語:只在有 2 件以上可密語時出現(即時買斷的沒有密語)
        // 台服的官方密語是中文,這裡的英文模板不適用 → 台服不提供
        const league = IS_TW ? null : M.leagueFromHref(location.href);
        const whisper = league ? globalThis.pmzBulk.mergedWhisper(g, league) : null;
        if (whisper) {
          const n = g.items.filter((x) => x.whisper).length;
          const copy = actionBtn(tr('sb.bulk.whisper'), tr('sb.bulk.whisperTip', { n }), () => copyWhisper(g.seller, whisper, n));
          copy.classList.add('pmz-bulk-whisper');
          list.appendChild(copy);
        }
        sec.appendChild(list);
      }
      if (state.bulkMsg?.seller === g.seller) sec.appendChild(el('div', 'pmz-bulk-msg', state.bulkMsg.text));
      body.appendChild(sec);
    }
  }

  function renderHistory(body) {
    renderGameTabs(body, countSiteByGame(state.history));
    otherScopeNote(body, state.history.filter((h) => !onThisSite(h)).length, 'sb.hist.otherScope');
    // 與書籤同一條規則:依頂部選中的分頁過濾
    const shown = state.history.filter(inCurrentGame);
    if (!state.history.length) {
      body.appendChild(el('div', 'pmz-hint', tr('sb.hist.hint')));
      body.appendChild(el('div', 'pmz-empty', tr('sb.hist.empty')));
      return;
    }
    const bar = el('div', 'pmz-btnrow');
    const clear = el('button', 'pmz-secondary', tr('sb.hist.clearAll', { n: state.history.length }));
    clear.addEventListener('click', () => {
      confirmDialog({
        title: tr('sb.hist.clearTitle'),
        message: `${tr('sb.hist.clearMsg', { n: state.history.length })}\n${tr('sb.common.permanentDelete')}`,
        onOk: () => {
          state.history = [];
          if (!isDemo()) chrome.storage.local.set({ searchHistory: [] });
          render();
        },
      });
    });
    bar.appendChild(clear);
    body.appendChild(bar);
    if (!shown.length) body.appendChild(el('div', 'pmz-empty', tr('sb.hist.emptyForGame')));

    for (const h of shown) {
      const item = el('div', 'pmz-item');
      const top = el('div', 'pmz-item-top');
      const name = el('span', 'pmz-item-name', (h.type === 'exchange' ? '⇄ ' : '') + h.name);
      name.title = `${h.league} / ${h.searchId}`;
      top.appendChild(name);
      const tag = langTag(h);
      if (tag) top.appendChild(tag);
      item.appendChild(top);
      onActivate(item, () => {
        location.href = M.buildTradeUrl(location.origin, { ...h, searchId: h.searchId }, h.league);
      });

      const acts = el('div', 'pmz-item-acts');
      acts.appendChild(el('span', 'pmz-history-time', timeLabel(h.at)));
      acts.appendChild(iconBtn('star', tr('sb.hist.addBookmark'), () => {
        state.historyPickId = state.historyPickId === h.searchId ? null : h.searchId;
        render();
      }));
      acts.appendChild(iconBtn('trash', tr('sb.hist.remove'), () => {
        state.history = state.history.filter((x) => x.searchId !== h.searchId);
        if (!isDemo()) chrome.storage.local.set({ searchHistory: state.history });
        render();
      }, 'pmz-danger'));
      item.appendChild(acts);

      // 加入書籤:就地展開資料夾選單,不用切回書籤分頁
      if (state.historyPickId === h.searchId) {
        const form = el('div', 'pmz-form');
        const sel = el('select', 'pmz-select');
        // 只列這筆紀錄那一款的資料夾(與加入書籤的下拉同一條規則)
        for (const { folder, depth } of M.orderedFolders(visibleFolders(h.poeVersion ?? 'Poe1'))) {
          const opt = el('option', null, `${depth ? tr('sb.folder.childIndent') : ''}${folder.name}`);
          opt.value = folder.id;
          sel.appendChild(opt);
        }
        const optNew = el('option', null, tr('sb.folder.newOption'));
        optNew.value = '__new__';
        sel.appendChild(optNew);
        form.appendChild(sel);
        const btns = el('div', 'pmz-form-btns');
        const ok = el('button', 'pmz-primary', tr('sb.hist.add'));
        ok.addEventListener('click', () => {
          let folder;
          if (sel.value === '__new__') {
            folder = M.newFolder(tr('sb.folder.new'), M.DEFAULT_ICON, null, SCOPE);
            state.data.folders.push(folder);
          } else {
            folder = findFolderById(sel.value);
          }
          if (!folder) return;
          const bm = M.sanitizeBookmark({
            name: h.name,
            searchId: h.searchId,
            league: null,
            type: h.type,
            poeVersion: h.poeVersion,
            site: h.site,
            lang: h.lang,
          });
          if (bm) folder.bookmarks.unshift(bm);
          folder.collapsed = false;
          state.historyPickId = null;
          state.dataMsg = { ok: true, text: tr('sb.hist.added', { name: h.name, folder: folder.name }) };
          persist();
          render();
        });
        const cancel = el('button', 'pmz-act', tr('common.cancel'));
        cancel.addEventListener('click', () => {
          state.historyPickId = null;
          render();
        });
        btns.append(ok, cancel);
        form.appendChild(btns);
        item.appendChild(form);
      }
      body.appendChild(item);
    }
    if (state.dataMsg) {
      body.appendChild(el('div', state.dataMsg.ok ? 'pmz-ok' : 'pmz-error', state.dataMsg.text));
    }
  }

  // ── 物價分頁(poe.ninja 經濟 API 快查)──
  // key 為 exchange API 回傳的 item.category;顯示名在字串表 sb.price.cat.<category>,
  // 不在清單裡的分類照 API 原名顯示
  const PRICE_CATEGORIES = new Set([
    'Currency', 'Fragments', 'Oils', 'Essences', 'Delve', 'DeliriumOrbs',
    'Catalysts', 'Ancestor', 'Keepers', 'Runegrafts', 'SkillGem', 'ImbuedGem',
  ]);
  const priceCategoryLabel = (cat) => (PRICE_CATEGORIES.has(cat) ? tr(`sb.price.cat.${cat}`) : cat);

  function formatChaos(v) {
    if (v >= 100) return String(Math.round(v));
    if (v >= 1) return v.toFixed(1);
    return v.toFixed(2);
  }

  // 顯示規則:滿 1 divine 以 divine 計,不足以 chaos 計
  function formatPrice(value, divRate) {
    if (divRate && value >= divRate) {
      const d = value / divRate;
      return `${d >= 10 ? d.toFixed(1) : d.toFixed(2)} div`;
    }
    return `${formatChaos(value)} c`;
  }

  // 寶石帶站方 divineValue 就直接顯示(與 poe.ninja 一致);其餘走 chaos/匯率規則
  function priceText(item, divRate) {
    if (typeof item.div === 'number' && item.div >= 1) {
      return `${item.div >= 10 ? item.div.toFixed(1) : item.div.toFixed(2)} div`;
    }
    return formatPrice(item.value, divRate);
  }

  // poe.ninja 聯盟清單(bg 有 6 小時快取);失敗回 null,下次再試
  async function loadNinjaLeagues() {
    if (state.ninjaLeagues) return state.ninjaLeagues;
    try {
      const res = await chrome.runtime.sendMessage({ t: 'ninja:leagues' });
      if (res?.ok) state.ninjaLeagues = { leagues: res.leagues, latest: res.latest };
    } catch (_) { /* bg 未就緒等,下次再試 */ }
    return state.ninjaLeagues;
  }

  async function loadPrices(force = false) {
    // 設定手動指定 > poe.ninja 最新賽季 > Standard 保底
    const ninja = await loadNinjaLeagues();
    const league = state.settings.league || ninja?.latest || 'Standard';
    try {
      if (!state.itemMap) {
        // 中文物品名只在「中文介面 + 交易站翻譯開著」時讀 —— English 介面不載任何中文資料
        state.itemMap = showZhNames()
          ? ((await chrome.storage.local.get('itemMap')).itemMap ?? {})
          : {};
      }
      const res = await chrome.runtime.sendMessage({ t: 'ninja:rates', league, force });
      const own = demoSaved ?? state; // 導覽示範中回來的結果收進真資料那份
      if (res?.ok && Array.isArray(res.list)) {
        own.prices = { ...own.prices, league, list: res.list, at: Date.now(), error: null };
      } else {
        own.prices = { ...own.prices, league, error: res?.error ?? tr('sb.price.fetchFailed') };
      }
    } catch (err) {
      const own = demoSaved ?? state;
      own.prices = { ...own.prices, league, error: String(err?.message ?? err) };
    }
    if (state.tab === 'prices' && !isDemo()) render();
  }

  function priceRow(item, divRate) {
    const zh = state.itemMap?.[item.name] ?? '';
    const row = el('div', 'pmz-item');
    row.style.cursor = 'default';
    if (item.image) {
      const img = el('img', 'pmz-price-icon');
      img.src = iconSrc(item.image);
      img.alt = '';
      row.appendChild(img);
    }
    const name = el('span', 'pmz-item-name', zh || item.name);
    name.title = item.variant ? `${item.name} · ${item.variant}${item.corrupted ? ` ${tr('sb.price.corrupted')}` : ''}` : item.name;
    row.appendChild(name);
    // 寶石等變體項目:名稱後附灰色小字標示(等級/品質/腐化或灌注名)
    // 腐化是 bg/ninja.js 帶的語言無關旗標,標籤依介面語言在這裡附上
    const variant = [item.variant, item.corrupted ? tr('sb.price.corrupted') : ''].filter(Boolean).join(' ');
    if (variant) row.appendChild(el('span', 'pmz-price-variant', variant));
    // 中信心(樣本 5-9)標警示;低信心(<5)已在 bg 過濾
    if (typeof item.count === 'number' && item.count < 10) {
      const warn = el('span', 'pmz-conf', '⚠');
      warn.title = tr('sb.price.lowSample', { n: item.count });
      row.appendChild(warn);
    }
    const val = el('span', 'pmz-price-val', priceText(item, divRate));
    val.title = `${formatChaos(item.value)} chaos`;
    row.appendChild(val);
    return row;
  }

  // 分類抽屜:預設展開通貨;搜尋時全部強制展開
  function renderPriceList(wrap) {
    wrap.textContent = '';
    const kw = state.prices.filter.trim().toLowerCase();
    const divRate = state.prices.list.find((i) => i.name === 'Divine Orb')?.value;
    const byCat = new Map();
    for (const item of state.prices.list) {
      const zh = state.itemMap?.[item.name] ?? '';
      if (kw && !item.name.toLowerCase().includes(kw) && !zh.toLowerCase().includes(kw)) continue;
      const cat = item.category ?? 'Other';
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(item);
    }
    if (!byCat.size) {
      wrap.appendChild(el('div', 'pmz-empty', tr('sb.price.noMatch')));
      return;
    }
    for (const [cat, items] of byCat) {
      const open = !!kw || state.prices.openCats.has(cat);
      const drawer = el('div', 'pmz-drawer');
      const head = el('div', 'pmz-drawer-head');
      head.appendChild(el('span', 'pmz-caret', open ? '▾' : '▸'));
      head.appendChild(el('span', 'pmz-drawer-name', priceCategoryLabel(cat)));
      head.appendChild(el('span', 'pmz-folder-count', String(items.length)));
      head.addEventListener('click', () => {
        if (state.prices.openCats.has(cat)) state.prices.openCats.delete(cat);
        else state.prices.openCats.add(cat);
        renderPriceList(wrap);
      });
      drawer.appendChild(head);
      if (open) {
        const body = el('div', 'pmz-drawer-body');
        items.slice(0, 60).forEach((item) => body.appendChild(priceRow(item, divRate)));
        drawer.appendChild(body);
      }
      wrap.appendChild(drawer);
    }
  }

  // poe.ninja 是選用權限(理由見 background.js);content script 不能自己查,
  // 也不能自己要求授權 —— 授權按鈕只能放在 popup(需要使用者手勢)。
  async function checkNinjaPermission() {
    try {
      const res = await chrome.runtime.sendMessage({ t: 'perm:ninja' });
      state.ninjaPerm = res?.granted === true;
    } catch (_) {
      state.ninjaPerm = false;
    }
    return state.ninjaPerm;
  }

  function renderNinjaPermissionNotice(body) {
    body.appendChild(el('div', 'pmz-hint', tr('sb.price.permHint')));
    const ask = el('button', 'pmz-primary', tr('sb.price.permAsk'));
    ask.addEventListener('click', async () => {
      // ⚠ sendMessage 必須是點擊後的第一個非同步動作:background 靠這個手勢直接跳權限對話框
      const res = await chrome.runtime.sendMessage({ t: 'perm:ninja-ask' }).catch(() => null);
      applyNinjaAskResult(res);
      render();
    });
    body.appendChild(ask);
    const retry = el('button', 'pmz-secondary', tr('sb.price.permRecheck'));
    retry.addEventListener('click', () => {
      state.ninjaPerm = null;
      render();
    });
    body.appendChild(retry);
    if (state.dataMsg) body.appendChild(el('div', state.dataMsg.ok ? 'pmz-ok' : 'pmz-error', state.dataMsg.text));
  }

  // perm:ninja-ask 的回應:direct=true 代表 Chrome 已當場跳出對話框(granted 就是結果);
  // direct=false 代表手勢沒帶到,background 改開授權頁。
  function applyNinjaAskResult(res) {
    if (res?.direct) {
      state.ninjaPerm = res.granted === true;
      state.dataMsg = res.granted
        ? { ok: true, text: tr('sb.price.permGranted') }
        : { ok: false, text: tr('sb.price.permDenied') };
      if (res.granted) state.prices = { ...state.prices, list: [], at: 0, error: null };
    } else {
      state.dataMsg = { ok: true, text: tr('sb.price.permPageOpened') };
    }
  }

  function renderPrices(body) {
    if (isDemo()) {
      // 導覽示範:不看授權,直接畫示範物價(數字是假的,頂端橫條寫清楚)
      const listWrap = el('div');
      body.appendChild(listWrap);
      renderPriceList(listWrap);
      return;
    }
    if (state.ninjaPerm === null) {
      body.appendChild(el('div', 'pmz-empty', tr('sb.price.checking')));
      checkNinjaPermission().then(() => {
        if (state.tab === 'prices') render();
      });
      return;
    }
    if (!state.ninjaPerm) {
      renderNinjaPermissionNotice(body);
      return;
    }
    const { league, list, filter, error } = state.prices;
    const bar = el('div', 'pmz-form-btns');
    const search = el('input', 'pmz-input');
    search.placeholder = tr('sb.price.searchPlaceholder');
    search.value = filter;
    search.addEventListener('input', () => {
      state.prices.filter = search.value;
      renderPriceList(listWrap);
    });
    const refresh = el('button', 'pmz-act', '↻');
    refresh.title = tr('sb.price.refresh');
    refresh.addEventListener('click', () => loadPrices(true));
    bar.append(search, refresh);
    body.appendChild(bar);
    body.appendChild(el('div', 'pmz-hint', tr('sb.price.info', { league: league ?? '—', mode: state.settings.league ? tr('sb.price.leagueManual') : tr('sb.price.leagueLatest') })));
    if (error) body.appendChild(el('div', 'pmz-empty', tr('sb.price.loadFailed', { error })));
    const listWrap = el('div');
    body.appendChild(listWrap);
    if (!list.length && !error) {
      body.appendChild(el('div', 'pmz-empty', tr('sb.price.loading')));
      loadPrices();
      return;
    }
    renderPriceList(listWrap);
  }

  // ── 匯出/匯入(設定分頁使用)──
  // 匯出的是**完整備份**:設定 + 所有書籤 + 歷史紀錄,換一台電腦一個檔就還原得回來。
  // scope='all' → 完整備份(設定 + 全部書籤 + 歷史),匯入時是「取代」。
  // scope='Poe1'/'Poe2' → 只有那一款的書籤,**不含設定與歷史**,匯入時是「附加」。
  // ⚠ 分款檔刻意標成 kind:'bookmarks' 而不是 'backup' —— 標成 backup 的話,拿一個
  //   只有 PoE2 的檔去還原會把 PoE1 的書籤整批刪光(取代語意),而且完全無聲。
  function exportBackup(scope) {
    const version = chrome.runtime.getManifest().version;
    const all = scope === 'all';
    const payload = all
      ? M.makeBackup({
        settings: state.settings,
        folders: state.data.folders,
        history: state.history,
        appVersion: version,
      })
      : M.makeBookmarkExport({ folders: state.data.folders, game: scope, appVersion: version });
    // 剔除 _ 開頭的內部欄位(如寫入者蓋章 _writer)
    const json = JSON.stringify(payload, (k, v) => (k.startsWith('_') ? undefined : v), 2);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    const day = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = all ? `pmz-backup-${day}.json` : `pmz-bookmarks-${scope.toLowerCase()}-${day}.json`;
    a.click();
    URL.revokeObjectURL(url);
    const n = M.countBookmarks(payload.folders);
    state.dataMsg = {
      ok: true,
      text: all
        ? tr('sb.data.exportedFull', { n, history: state.history.length })
        : tr('sb.data.exportedGame', { game: scope === 'Poe2' ? 'PoE2' : 'PoE1', n }),
    };
    if (!all && !n) {
      state.dataMsg = { ok: false, text: tr('sb.data.exportNone', { game: scope === 'Poe2' ? 'PoE2' : 'PoE1' }) };
    }
    render();
  }

  // 匯入一律是「附加」:既有書籤不動,新的接在後面。
  // (取代式匯入太容易一鍵清空,而且 id 已在模型層重新產生,不會撞。)
  function applyImport(result, source) {
    if (!result.folders.length) {
      state.dataMsg = { ok: false, text: tr('sb.data.importNoBookmarks', { source }) };
      render();
      return;
    }
    state.data.folders = state.data.folders.concat(result.folders);
    const r = result.report;
    const notes = [];
    if (r.droppedBookmarks.length) notes.push(tr('sb.data.note.dropped', { n: r.droppedBookmarks.length }));
    if (r.orphanFolders) notes.push(tr('sb.data.note.orphan', { n: r.orphanFolders }));
    if (r.flattened) notes.push(tr('sb.data.note.flattened', { n: r.flattened }));
    if (r.unknownIcons.length) notes.push(tr('sb.data.note.unknownIcons', { n: r.unknownIcons.length, list: r.unknownIcons.slice(0, 4).join(tr('sb.data.listSep')) }));
    state.dataMsg = {
      ok: true,
      text: `${tr('sb.data.imported', { source, folders: r.folders, bookmarks: r.bookmarks })}${notes.length ? `\n${notes.join(';')}` : ''}`,
    };
    if (r.droppedBookmarks.length) {
      dbg('[PTM] 匯入時略過的書籤:', r.droppedBookmarks);
    }
    persist();
    render();
  }

  // 只加入某一款(一律附加)。
  // ⚠ 不能走「完整備份 = 取代」那條路:取代會把檔案裡沒有的另一款整批刪光,
  //   而且完全無聲(對話框只說「會取代目前內容」,沒人會想到少了另一款)。
  function importOneGame(result, game) {
    const label = game === 'Poe2' ? 'PoE2' : 'PoE1';
    const picked = M.filterFoldersByGame(result.folders, game);
    const n = M.countBookmarks(picked);
    state.pendingImport = null;
    if (!n) {
      state.dataMsg = { ok: false, text: tr('sb.data.fileNoGame', { game: label }) };
      render();
      return;
    }
    applyImport(
      { folders: picked, report: { ...result.report, folders: picked.length, bookmarks: n } },
      tr('sb.data.sourceFilePart', { game: label })
    );
  }

  // 完整備份的「還原」:取代目前內容(含設定與歷史)
  function restoreBackup(result) {
    const inFile = M.countByGame(result.folders);
    const when = result.exportedAt ? tr('sb.data.exportedOn', { date: result.exportedAt.slice(0, 10) }) : '';
    confirmDialog({
      title: tr('sb.data.restoreTitle'),
      message: `${tr('sb.data.restoreMsg', {
        when,
        folders: result.report.folders,
        bookmarks: result.report.bookmarks,
        poe1: inFile.Poe1,
        poe2: inFile.Poe2,
        history: result.history.length,
        curFolders: state.data.folders.length,
        curBookmarks: M.countBookmarks(state.data.folders),
      })}\n${tr('sb.common.permanentDelete')}`,
      okLabel: tr('sb.data.restoreOk'),
      onOk: () => {
        state.data = { version: M.VERSION, folders: result.folders };
        state.settings = { ...DEFAULT_SETTINGS, ...result.settings };
        state.history = result.history;
        state.pendingImport = null;
        chrome.storage.local.set({ searchHistory: state.history });
        persist();
        persistSettings();
        applySide();
        applyTop();
        applyPseudoHighlight();
        state.dataMsg = {
          ok: true,
          text: tr('sb.data.restored', { folders: result.report.folders, bookmarks: result.report.bookmarks, history: result.history.length }),
        };
        render();
      },
    });
  }

  // 匯入的第一步:**先解析,把檔案裡有什麼攤開來**,再讓使用者按對應的鈕。
  // ⚠ 舊做法是「匯入前先選範圍」,那不直觀 —— 開檔之前根本不知道檔案裡有什麼,
  //   只能瞎猜。現在是看著「PoE1 12 個、PoE2 5 個」再決定。
  async function importBackupFile(file) {
    const text = await file.text();
    // Better PathOfExile Trading 的備份是純文字(每行一個資料夾),不是 JSON:
    // 認得出來就走它的解析,一樣進「先攤開再選要加入哪一款」的流程(附加,不取代)
    if (M.looksLikeBetterTrading(text)) {
      try {
        const bt = M.parseBetterTradingBackup(text, { iconIndex: state.iconIndex });
        state.pendingImport = {
          folders: bt.folders,
          report: bt.report,
          isBackup: false,
          exportedAt: '',
          history: [],
          settings: {},
          counts: M.countByGame(bt.folders),
          name: `${file.name}(Better PathOfExile Trading)`,
        };
        state.dataMsg = null;
      } catch (err) {
        state.dataMsg = { ok: false, text: tr('sb.data.importFailed', { error: String(err?.message ?? err) }) };
      }
      render();
      return;
    }
    try {
      const result = M.parseBackupFile(text, {
        iconIndex: state.iconIndex,
        settingsTemplate: DEFAULT_SETTINGS,
        historyMax: HISTORY_MAX,
      });
      if (!result.folders.length) {
        state.dataMsg = { ok: false, text: tr('sb.data.fileNoBookmarks') };
        render();
        return;
      }
      state.pendingImport = {
        ...result,
        counts: M.countByGame(result.folders),
        name: file.name,
      };
      state.dataMsg = null;
      render();
    } catch (err) {
      // 行內錯誤訊息,不用 alert 阻斷官網頁面
      state.dataMsg = { ok: false, text: tr('sb.data.importFailed', { error: String(err?.message ?? err) }) };
      render();
    }
  }

  // ── 從 PoB code 匯入 ──
  // 一份流派 → 一個資料夾,底下依部位分五個子資料夾(使用者裁定的結構)。
  // 詞綴要對到官方詞綴代碼:用**純英文**的 stat 索引(bg/translation.js 的 enStatIndex,
  // 只抓國際服 stats),English 介面與台服站都能用。拿不到才退回中文建置的 statIdMap。
  async function importPobCode(text) {
    const PB = globalThis.pmzPobImport;
    if (!PB) {
      state.dataMsg = { ok: false, text: tr('sb.pob.notLoaded') };
      render();
      return;
    }
    try {
      const idx = await chrome.runtime.sendMessage({ t: 'translation:enStatIndex', game: 'poe1' }).catch(() => null);
      let statIdMap = idx?.ok ? (await chrome.storage.local.get(idx.key))[idx.key]?.map : null;
      if (!statIdMap || !Object.keys(statIdMap).length) {
        statIdMap = showZhNames() ? (await chrome.storage.local.get('statIdMap')).statIdMap : null;
      }
      if (!statIdMap || !Object.keys(statIdMap).length) {
        state.dataMsg = { ok: false, text: tr('sb.pob.noStatMap') };
        render();
        return;
      }
      const xml = await PB.decodePobCode(text);
      const build = PB.parsePobBuild(xml);
      const plan = PB.buildBookmarkPlan(build, PB.buildStatIndex(statIdMap));
      if (!plan.groups.length) throw new Error(tr('sb.pob.noItems'));

      const parent = M.newFolder(plan.buildName, state.iconIndex?.get('Chaos Orb') ?? M.DEFAULT_ICON, null, SCOPE);
      const added = [parent];
      for (const group of plan.groups) {
        const child = M.newFolder(group.label ?? group.category, M.DEFAULT_ICON, parent.id, SCOPE);
        for (const item of group.items) {
          const bm = M.sanitizeBookmark({ name: item.name, query: item.query, league: null, type: 'search', site: SITE });
          if (bm) child.bookmarks.push(bm);
        }
        if (child.bookmarks.length) added.push(child);
      }
      state.data.folders = state.data.folders.concat(added);

      const r = plan.report;
      const notes = [];
      if (r.unmatchedMods.length) notes.push(tr('sb.pob.note.unmatched', { n: r.unmatchedMods.length }));
      if (r.noBase.length) notes.push(tr('sb.pob.note.noBase', { n: r.noBase.length }));
      state.dataMsg = {
        ok: true,
        text: `${tr('sb.pob.imported', { name: plan.buildName, categories: added.length - 1, items: M.countBookmarks(added) })}${notes.length ? `\n${notes.join(';')}` : ''}`,
      };
      state.codeBoxOpen = null;
      dbg('[PTM] PoB 匯入:', plan.buildName, r);
      persist();
      render();
    } catch (err) {
      state.dataMsg = { ok: false, text: tr('sb.data.importFailed', { error: String(err?.message ?? err) }) };
      render();
    }
  }

  function importExtensionCode(text) {
    // 貼錯框也沒關係:Better PathOfExile Trading 的碼一眼可辨(每行 3:/2: 前綴 + base64),
    // 認得出來就直接改走它的解析
    if (M.looksLikeBetterTrading(text)) return importBetterTradingCode(text);
    try {
      applyImport(M.parseExtensionCode(text, { iconIndex: state.iconIndex }), 'PoE Trade Extension');
      state.codeBoxOpen = false;
    } catch (err) {
      state.dataMsg = { ok: false, text: tr('sb.data.importFailed', { error: String(err?.message ?? err) }) };
      render();
    }
  }

  // ── 從 Better PathOfExile Trading 匯入 ──
  // 沒有獨立入口(使用者 2026-09-08 裁定:多餘):它的備份走「選擇備份 / 書籤檔」選 .txt,
  // 或貼進 PoE Trade Extension 那個框由 importExtensionCode 自動辨認後轉進來。
  // 格式與對應規則全在 bookmarks-model.js 的 parseBetterTradingBackup。它的書籤沒有聯盟
  // (開啟時用當前聯盟),封存段的資料夾會加「(封存)」並收合。
  function importBetterTradingCode(text) {
    try {
      const result = M.parseBetterTradingBackup(text, { iconIndex: state.iconIndex });
      applyImport(result, 'Better PathOfExile Trading');
      const extra = [];
      if (result.report.archivedFolders) extra.push(tr('sb.bt.note.archived', { n: result.report.archivedFolders }));
      if (result.report.badLines.length) extra.push(tr('sb.bt.note.badLines', { n: result.report.badLines.length }));
      if (extra.length && state.dataMsg?.ok) state.dataMsg.text += `\n${extra.join(';')}`;
      state.codeBoxOpen = false;
      render();
    } catch (err) {
      state.dataMsg = { ok: false, text: tr('sb.data.importFailed', { error: String(err?.message ?? err) }) };
      render();
    }
  }

  // ── 還是舊短編號的書籤 ──
  // 開過一次就會自己升級(見 adoptSearchId);這裡只把「還有幾個沒開過」
  // 數出來,在設定分頁講一聲。
  //
  // ⚠⚠ **不要改成用 fetch 抓 HTML 來批次轉換。** 2026-09-05 實測:
  //   Cloudflare 對 `Sec-Fetch-Dest: empty` 的 HTML 文件請求一律回
  //   `cf-mitigated: challenge`(403 + 6 KB 的 challenge 頁,裡面沒有 state)——
  //   `fetch` 與 `sandbox="allow-same-origin"` 的 iframe **兩種都被擋**
  //   (sandbox 不執行 JS,過不了 challenge),而且被標記之後不會馬上恢復。
  //   最危險的是它**看起來像「這個編號失效了」** —— 拿 challenge 頁去判定
  //   就會把還好好的舊書籤蓋掉,而舊編號一蓋掉就回不去了。
  //   API 那條路也不通:`GET /api/trade/search/<league>/<id>` 對舊短碼與
  //   新編碼一律 404(端點已移除),沒有任何 API 可以從編號反查查詢。
  //   要批次轉換只剩「真正的頂層導覽」一條路。
  function legacyBookmarks() {
    const out = [];
    for (const folder of state.data.folders) {
      for (const bm of folder.bookmarks) if (M.isLegacySearchId(bm.searchId)) out.push(bm);
    }
    return out;
  }

  // 只清書籤樹:搜尋紀錄與設定刻意不動(使用者裁定)。想連設定一起歸零的人
  // 走「還原備份」,那條路本來就是取代式的。
  function clearAllBookmarks() {
    const folders = state.data.folders.length;
    const marks = M.countBookmarks(state.data.folders);
    confirmDialog({
      title: tr('sb.data.clearTitle'),
      message: `${tr('sb.data.clearMsg', { folders, bookmarks: marks })}\n${tr('sb.common.permanentDelete')}`,
      okLabel: tr('sb.data.clearOk'),
      onOk: () => {
        state.data = { version: M.VERSION, folders: [] };
        // 這三個都指著剛剛被刪掉的東西,不清會留著不存在的 id
        state.editingFolderId = null;
        state.addFormOpen = false;
        state.historyPickId = null;
        try { sessionStorage.removeItem(PENDING_KEY); } catch (_) { /* 無痕或配額問題:留著也只是個過期的 id */ }
        persist();
        state.dataMsg = { ok: true, text: tr('sb.data.cleared', { folders, bookmarks: marks }) };
        render();
      },
    });
  }

  // ── 偽屬性(合計)詞綴高亮 ──
  // 官網把 pseudo 詞綴渲染成 .item-mod--pseudo,樣式全在 sidebar.css;
  // 這裡只切 body class,不碰 results.js(翻譯層)。
  function applyPseudoHighlight() {
    document.body.classList.toggle('pmz-hl-pseudo', state.settings.highlightPseudo !== false);
  }

  // ── 設定分頁 ──
  // 五組(側邊欄 / 顯示 / 資料來源 / 備份與匯入 / 進階),每一列都是「標籤 + 兩段鈕」同款,
  // 不再混用 checkbox(2026-09-08 使用者核准的版面)。
  // 一列兩段鈕:isActive(val) 決定哪一段亮,onPick(val) 負責寫回與副作用。
  // 回傳 seg 容器,讓呼叫端可以在後面再塞按鈕(poe.ninja 的「重新檢查」)。
  function segRow(body, label, options, isActive, onPick) {
    const row = el('div', 'pmz-setting-row');
    row.appendChild(el('span', null, label));
    const seg = el('div', 'pmz-seg');
    for (const [val, text] of options) {
      const btn = el('button', 'pmz-seg-btn', text);
      if (isActive(val)) btn.classList.add('pmz-seg-active');
      btn.addEventListener('click', () => onPick(val));
      seg.appendChild(btn);
    }
    row.appendChild(seg);
    body.appendChild(row);
    return seg;
  }
  // 開/關兩段鈕:render 時才取字(語言在載入後才設定)
  const onOff = () => [[true, tr('common.on')], [false, tr('common.off')]];

  // ── 設定分頁(2026-11-04 E 摺疊版面,使用者裁定)──
  // (2026-11-04 原為六區摺疊;2026-12-06 改成首頁清單 + 子頁,見下方 SETTINGS_SECTIONS)
  // 開關一律是單一切換鈕;長說明收進 ⓘ(滑過看 title)。popup 的設定畫面同時拿掉,設定只在這裡。
  // ⚠ 各區保留 data-pmz-section、各列保留 data-pmz-setting:功能導覽(content/tour.js)靠它們框位置,
  //   框之前會先呼叫 __pmzSidebarApi.openSettingsSection 展開該區。
  // ⚠ 2026-12-06 使用者裁定的版面:**基礎設定直接攤在外面**(語言與中文化、聯盟與物價),
  //   其餘收成原地展開的摺疊區(一次一區,展開哪區記在 sidebarUi.settingsOpen),不做「點了切換進子頁」。
  //   兩種區塊都掛 data-pmz-section(功能導覽靠它框位置);摺疊區的標題列另掛 data-pmz-row。
  const SETTINGS_SECTIONS = ['zh', 'market', 'sidebar', 'results', 'data', 'backup'];
  const BASIC_SECTIONS = new Set(['zh', 'market']);
  const SECTION_ICONS = { zh: 'globe', sidebar: 'panel', results: 'filter', market: 'coins', data: 'database', keys: 'keyboard', backup: 'archive' };

  function infoMark(row, info) {
    if (!info) return;
    const i = el('span', 'pmz-info', 'i');
    i.title = info;
    i.setAttribute('aria-label', info);
    row.appendChild(i);
  }

  // 一列:標籤 + ⓘ + 切換鈕;onChange(next) 負責寫回與副作用
  function switchRow(body, label, isOn, onChange, info) {
    const row = el('div', 'pmz-setting-row');
    row.appendChild(el('span', null, label));
    infoMark(row, info);
    const sw = el('button', `pmz-switch${isOn ? ' pmz-switch-on' : ''}`);
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(!!isOn));
    sw.setAttribute('aria-label', label);
    sw.appendChild(el('span', 'pmz-switch-knob'));
    sw.addEventListener('click', () => onChange(!isOn));
    row.appendChild(sw);
    body.appendChild(row);
    return row;
  }

  // 雙語小字的外觀(2026-11-04 使用者要求):字級交易市集與 pobb.in / poe.ninja 共用,顏色只管 pobb.in / poe.ninja。
  // ⚠ 兩列都不呼叫 render():拖動中 / 色盤開著時整頁重畫會打斷操作。拖動只更新數字與本頁預覽,放開才寫 storage
  function renderBilingualStyle(box) {
    const BI = globalThis.PMZ_BISTYLE;
    const sizeRow = el('div', 'pmz-setting-row');
    sizeRow.dataset.pmzSetting = 'bilingualFontSize';
    sizeRow.appendChild(el('span', null, tr('sb.set.biSize')));
    infoMark(sizeRow, tr('sb.set.biSize.info'));
    const range = el('input', 'pmz-range');
    range.type = 'range';
    range.min = String(BI.MIN);
    range.max = String(BI.MAX);
    range.step = '1';
    range.value = String(BI.normSize(state.biSize));
    range.setAttribute('aria-label', tr('sb.set.biSize'));
    const sizeVal = el('span', 'pmz-range-val', `${range.value}px`);
    range.addEventListener('input', () => {
      sizeVal.textContent = `${range.value}px`;
      document.documentElement.style.setProperty('--pmz-orig-size', `${BI.normSize(Number(range.value))}px`);
    });
    range.addEventListener('change', () => {
      state.biSize = BI.normSize(Number(range.value));
      chrome.storage.local.set({ bilingualFontSize: state.biSize });
    });
    sizeRow.append(range, sizeVal);
    box.appendChild(sizeRow);

    const colorRow = el('div', 'pmz-setting-row');
    colorRow.dataset.pmzSetting = 'bilingualColor';
    colorRow.appendChild(el('span', null, tr('sb.set.biColor')));
    infoMark(colorRow, tr('sb.set.biColor.info'));
    const pick = el('input', 'pmz-color');
    pick.type = 'color';
    pick.value = BI.normColor(state.biColor);
    pick.setAttribute('aria-label', tr('sb.set.biColor'));
    const saveColor = (v) => {
      state.biColor = BI.normColor(v);
      pick.value = state.biColor;
      chrome.storage.local.set({ bilingualColor: state.biColor });
    };
    pick.addEventListener('change', () => saveColor(pick.value));
    const reset = el('button', 'pmz-act', tr('sb.set.biColor.reset'));
    reset.type = 'button';
    reset.addEventListener('click', () => saveColor(BI.DEFAULT_COLOR));
    colorRow.append(pick, reset);
    box.appendChild(colorRow);
  }

  // settings 裡的布林鍵:state.settings 已與 DEFAULT_SETTINGS 合併,必有值;
  // 寫回同一個鍵、同樣 persist,after 是即時生效的副作用(可省)。
  // 每一列掛 data-pmz-setting="<鍵>":功能導覽(content/tour.js)據此框「在設定調整」的那幾列,不靠文字 / 順序
  function settingToggle(body, key, label, after, info) {
    switchRow(body, label, state.settings[key] !== false, (val) => {
      state.settings[key] = val;
      persistSettings();
      after?.();
      render();
    }, info).dataset.pmzSetting = key;
  }

  // 一區:基礎區 = 永遠展開的卡片(標題 + 內容,不顯示摘要);
  // 其他 = 摺疊區(標題列:圖示 + 標題 + 一行目前狀態的摘要 + ▾,點了原地展開 / 收起)
  function accSection(body, key, title, summary, fill) {
    if (BASIC_SECTIONS.has(key)) {
      const card = el('div', 'pmz-card pmz-basic');
      card.dataset.pmzSection = key;
      const head = el('div', 'pmz-basic-head');
      const ic = el('span', 'pmz-acc-icon');
      ic.appendChild(svgIcon(SECTION_ICONS[key] ?? 'gear'));
      head.append(ic, el('span', 'pmz-basic-title', title));
      card.appendChild(head);
      const inner = el('div', 'pmz-basic-body');
      fill(inner);
      card.appendChild(inner);
      body.appendChild(card);
      return;
    }
    if (!body.querySelector(':scope > .pmz-more-title')) body.appendChild(el('div', 'pmz-more-title', tr('sb.set.more')));
    const open = state.settingsOpen === key;
    const box = el('div', `pmz-acc${open ? ' pmz-acc-open' : ''}`);
    const head = el('button', 'pmz-acc-head');
    head.type = 'button';
    head.dataset.pmzRow = key;
    head.setAttribute('aria-expanded', String(open));
    const ic = el('span', 'pmz-acc-icon');
    ic.appendChild(svgIcon(SECTION_ICONS[key] ?? 'gear'));
    const text = el('span', 'pmz-acc-text');
    text.append(el('span', 'pmz-acc-title', title), el('span', 'pmz-acc-sum', summary));
    head.append(ic, text, svgIcon('chevronR', 'pmz-acc-chev'));
    head.title = summary;
    head.addEventListener('click', () => {
      state.settingsOpen = open ? null : key;
      persistUi();
      render();
    });
    box.appendChild(head);
    if (open) {
      const inner = el('div', 'pmz-acc-body');
      inner.dataset.pmzSection = key;
      fill(inner);
      box.appendChild(inner);
    }
    body.appendChild(box);
  }

  // 設定首頁底部的「關於」:名稱、版本(一律讀 manifest)、外部連結
  function renderAbout(body) {
    const card = el('div', 'pmz-card pmz-about');
    card.dataset.pmzAbout = '1';
    const head = el('div', 'pmz-about-head');
    const logo = el('img', 'pmz-about-logo');
    logo.src = chrome.runtime.getURL('icons/48.png');
    logo.alt = '';
    const text = el('div', 'pmz-about-text');
    text.append(el('div', 'pmz-about-name', 'Poe Market Zh'), el('div', 'pmz-about-tag', tr('sb.about.tagline')));
    const ver = el('span', 'pmz-about-ver', `v${chrome.runtime.getManifest().version}`);
    ver.title = tr('sb.header.version');
    head.append(logo, text, ver);
    card.appendChild(head);
    const grid = el('div', 'pmz-about-links');
    for (const [icon, key, href] of ABOUT_LINKS) {
      const a = el('a', 'pmz-about-link');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer'; // 不讓對方拿到 window.opener
      a.append(svgIcon(icon), el('span', null, tr(key)));
      grid.appendChild(a);
    }
    card.appendChild(grid);
    card.appendChild(el('div', 'pmz-credit', tr('sb.set.credit')));
    body.appendChild(card);
  }

  const onText = (v) => tr(v ? 'common.on' : 'common.off');
  const sumJoin = (parts) => parts.filter(Boolean).join(' · ');

  // pobb.in 權限:同 poe.ninja 由背景代查(content script 沒有權限 API,見 bg/perms.js)
  async function checkPobbPermission() {
    try {
      const res = await chrome.runtime.sendMessage({ t: 'perm:pobbin' });
      state.pobbPerm = res?.granted === true;
    } catch (_) {
      state.pobbPerm = false;
    }
    return state.pobbPerm;
  }

  // 官方語言子網域(jp.pathofexile.com 等)的選用權限:允許一次,七個一起
  function renderLocalesRow(box) {
    if (state.localesPerm === null) checkLocalesPermission().then(() => state.tab === 'settings' && render());
    const row = el('div', 'pmz-setting-row');
    row.appendChild(el('span', null, tr('sb.set.locales')));
    infoMark(row, tr('sb.set.locales.info'));
    if (state.localesPerm) row.appendChild(el('span', 'pmz-granted', tr('sb.set.granted')));
    else {
      const ask = actionBtn(tr('sb.set.allow'), tr('sb.set.allow'), async () => {
        // ⚠ 必須是點擊後第一個非同步動作(見 bg/perms.js)
        const res = await chrome.runtime.sendMessage({ t: 'perm:locales-ask' }).catch(() => null);
        if (res?.direct) state.localesPerm = res.granted === true;
        else if (res?.ok) state.dataMsg = { ok: true, text: tr('sb.set.locales.askTab') };
        render();
      });
      row.appendChild(ask);
    }
    box.appendChild(row);
  }
  async function checkLocalesPermission() {
    const res = await chrome.runtime.sendMessage({ t: 'perm:locales' }).catch(() => null);
    state.localesPerm = res?.granted === true;
    return state.localesPerm;
  }
  // 不是這一頁語言的書籤 / 紀錄:名稱旁標語言代碼(點下去會開回那個語言)
  function langTag(entry) {
    if (IS_TW || (entry?.lang ?? '') === LOCALE) return null;
    const tag = el('span', 'pmz-lang-tag', (entry?.lang || 'en').toUpperCase());
    tag.title = tr('sb.bm.otherLang');
    return tag;
  }

  // 新官網是必要網站,一般不會出現。只有瀏覽器沒給權限時(Firefox 更新後、使用者自己關掉網站存取)才在舊的 trade2 頁提醒
  function renderPoe2SiteBanner(body) {
    if (!IS_POE2 || IS_TW || ON_POE2_SITE || isDemo() || state.settings.poe2BannerOff) return;
    if (state.poe2Perm === null) {
      checkPoe2Permission().then((ok) => !ok && state.open && render());
      return;
    }
    if (state.poe2Perm) return;
    const box = el('div', 'pmz-demo-banner pmz-poe2-banner');
    box.appendChild(el('div', null, tr('sb.poe2Banner')));
    const btns = el('div', 'pmz-form-btns');
    const ask = el('button', 'pmz-primary', tr('sb.set.allow'));
    ask.type = 'button';
    ask.addEventListener('click', async () => {
      // ⚠ 必須是點擊後第一個非同步動作(見 bg/perms.js)
      const res = await chrome.runtime.sendMessage({ t: 'perm:poe2-ask' }).catch(() => null);
      if (res?.direct) state.poe2Perm = res.granted === true;
      render();
    });
    btns.appendChild(ask);
    btns.appendChild(actionBtn(tr('sb.poe2Banner.off'), tr('sb.poe2Banner.off'), () => {
      state.settings.poe2BannerOff = true;
      persistSettings();
      render();
    }));
    box.appendChild(btns);
    body.appendChild(box);
  }

  async function checkPoe2Permission() {
    const res = await chrome.runtime.sendMessage({ t: 'perm:poe2' }).catch(() => null);
    state.poe2Perm = res?.granted === true;
    return state.poe2Perm;
  }

  // 請求中又收到狀態變動:回來後再抓一次,不讓舊回應蓋掉新狀態
  let transLoading = false;
  let transStale = false;
  let transFails = 0; // 連續失敗次數;成功或放棄後歸零
  let transRetryTimer = 0;
  async function loadTransStatus() {
    if (transRetryTimer) return; // 等重試中:畫面重畫不搶先重送,免得一口氣把重試次數用完
    if (transLoading) {
      transStale = true;
      return;
    }
    transLoading = true;
    try {
      state.transStatus = await chrome.runtime.sendMessage({ t: 'translation:status' }) ?? {};
      transFails = 0;
    } catch (err) {
      // 連不到背景程式(剛被叫醒、更新中):console 留線索、隔一下自動重試,試完才顯示錯誤
      const wait = M.transRetryDelay(++transFails);
      console.warn(`[PTM] 無法取得翻譯資料狀態(第 ${transFails} 次,${wait ? `${wait / 1000} 秒後重試` : '不再重試'}):`, err);
      if (wait) {
        state.transStatus = null;
        transRetryTimer = setTimeout(() => {
          transRetryTimer = 0;
          loadTransStatus();
        }, wait);
      } else {
        state.transStatus = { error: String(err?.message ?? err) };
        transFails = 0;
      }
    }
    transLoading = false;
    if (transStale) {
      transStale = false;
      loadTransStatus();
      return;
    }
    showTransStatus();
  }
  // 「翻譯資料」區展開才整頁重畫;收起時只改那一區的摘要 ——
  // 背景建置一次會寫好幾筆狀態,整頁重畫會把別區正在輸入的東西(貼到一半的匯入碼)和焦點清掉
  function showTransStatus() {
    if (state.tab !== 'settings') return;
    if (state.settingsOpen === 'data') {
      render();
      return;
    }
    const sum = panel?.querySelector('[data-pmz-row="data"] .pmz-acc-sum');
    if (sum) sum.textContent = transSummary();
  }

  // 翻譯資料的建置狀態:只列已經建過的那幾款(沒開過 PoE2 的人不該看到「PoE2 尚未建置」)
  function transLines() {
    const st = state.transStatus;
    if (!st) return [{ text: tr('sb.set.trans.loading') }];
    if (st.error) return [{ text: tr('sb.set.trans.fetchErr', { error: st.error }), bad: true }];
    const out = [];
    for (const info of Object.values(st.games ?? {})) {
      const b = info?.buildStatus;
      if (!b) continue;
      const time = new Date(b.at).toLocaleString();
      if (b.state === 'building') out.push({ text: tr('sb.set.trans.building', { label: info.label, time }) });
      else if (b.state === 'done') out.push({ text: `✓ ${b.msg}`, ok: true }, { text: tr('sb.set.trans.updated', { time }) });
      else out.push({ text: tr('sb.set.trans.error', { label: info.label, msg: b.msg }), bad: true });
      const ls = info?.lscacheError;
      if (ls?.failed?.length) out.push({ text: tr('sb.set.trans.lscache', { label: info.label, list: ls.failed.join('、') }), bad: true });
    }
    out.push(...dictLines(st.dictStatus));
    return out.length ? out : [{ text: tr('sb.set.trans.none') }];
  }
  // 字典來源摘要(原 popup 的 renderDictInfo)。有三層降級的東西一定要看得見自己吃的是哪一層 ——
  // 降級越優雅,資料缺口對使用者越安靜。indexVersion / remoteError / gameVersion 源自遠端內容,只走 textContent。
  function dictLines(ds) {
    if (!ds) return [];
    const shown = ['remote', 'cache', 'bundled'].filter((k) => ds.counts?.[k]).map((k) => `${tr(`sb.set.trans.src.${k}`)} ${ds.counts[k]}`);
    const out = [{ text: tr('sb.set.trans.head') + (shown.length ? shown.join(' · ') : tr('sb.set.trans.notLoaded')) }];
    if (ds.indexVersion != null) out.push({ text: tr('sb.set.trans.remote', { v: ds.indexVersion }) });
    else if (ds.remoteError) out.push({ text: tr('sb.set.trans.remoteErr', { error: ds.remoteError }) });
    const dayOf = (at) => {
      const day = String(at ?? '').slice(0, 10);
      return day ? tr('sb.set.trans.day', { day }) : '';
    };
    if (ds.gameVersion) out.push({ text: tr('sb.set.trans.game1', { ver: ds.gameVersion, day: dayOf(ds.gameDataGeneratedAt) }) });
    if (ds.gameVersion2) out.push({ text: tr('sb.set.trans.game2', { ver: ds.gameVersion2, day: dayOf(ds.gameDataGeneratedAt2) }) });
    if (ds.failed?.length) out.push({ text: tr('sb.set.trans.failed', { list: ds.failed.join(tr('sb.set.trans.sep')) }), bad: true });
    return out;
  }
  function transSummary() {
    const lines = transLines();
    const bad = lines.find((l) => l.bad);
    if (bad) return bad.text;
    const building = (state.transStatus?.games && Object.values(state.transStatus.games).some((g) => g?.buildStatus?.state === 'building'));
    if (building) return tr('sb.set.trans.sumBuilding');
    const done = Object.values(state.transStatus?.games ?? {}).map((g) => g?.buildStatus).filter((b) => b?.state === 'done');
    if (!done.length) return state.transStatus ? tr('sb.set.trans.none') : tr('sb.set.trans.loading');
    const at = Math.max(...done.map((b) => b.at));
    return tr('sb.set.trans.sumDone', { time: new Date(at).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) });
  }

  // 「在交易站顯示」關掉:寫回 storage 後當場把側邊欄藏起來;要再打開只能點工具列的擴充圖示(背景會寫回 true)
  function setSidebarVisible(on) {
    if (!rail || !panel) return;
    if (!on) setOpen(false, { save: false });
    rail.style.display = on ? '' : 'none';
    panel.style.display = on ? '' : 'none';
    applyPageSqueeze();
  }

  function renderSettings(body) {
    const zhUi = state.uiLangChosen && state.uiLang === 'zh';

    // ── 1. 中文化與網站 ──
    // 交易站中文化 / 雙語:台服頁面本身就是中文(拔掉,使用者裁定);English 與還沒選語言時也不翻。
    // pobb.in / poe.ninja 只在中文介面有意義(English = 不載任何中文資料)
    const showTrade = !IS_TW && !LOCALE && zhUi;
    if (zhUi && state.pobbPerm === null) checkPobbPermission().then(() => state.tab === 'settings' && render());
    if (zhUi && state.ninjaPerm === null) checkNinjaPermission().then(() => state.tab === 'settings' && render());
    const langName = globalThis.PMZ_I18N.langInfo(state.uiLang)?.name ?? state.uiLang;
    accSection(body, 'zh', tr('sb.set.sec.zh'), sumJoin([
      langName,
      showTrade ? tr('sb.set.sum.translate', { v: onText(state.language === 'zh_tw') }) : null,
      zhUi ? tr('sb.set.sum.bilingual', { v: onText(state.bilingualMods) }) : null,
      zhUi ? tr('sb.set.sum.pobbin', { v: onText(state.siteZh === true && state.pobbPerm === true) }) : null,
      zhUi ? tr('sb.set.sum.ninja', { v: tr(state.ninjaPerm ? 'sb.set.granted' : 'sb.set.notGranted') }) : null,
    ]), (box) => {
      // 介面語言(與 popup 同一個 uiLang 鍵)。English = 交易站不翻、不載任何中文資料
      // 語言名一律用該語言自己的寫法(endonym),不隨介面語言翻 —— 看不懂目前語言的人才找得到
      const langRow = el('div', 'pmz-setting-row');
      langRow.appendChild(el('span', null, tr('sb.set.uiLang')));
      infoMark(langRow, tr('sb.set.uiLang.info'));
      langRow.appendChild(langSelect(true));
      box.appendChild(langRow);
      if (!IS_TW) renderLocalesRow(box);
      if (showTrade) {
        switchRow(box, tr('sb.set.translate'), state.language === 'zh_tw', (on) => {
          const val = on ? 'zh_tw' : 'us';
          state.language = val;
          chrome.storage.local.set({ language: val });
          // ⚠ 要帶 game:沒帶的舊訊息會被當成 PoE1,PoE2 頁面按了等於沒建
          if (val === 'zh_tw') {
            chrome.runtime.sendMessage({ t: 'translation:build', game: GAME.id }).catch(() => {});
            state.transStatus = null; // 「翻譯資料」區重抓建置狀態
          }
          render();
        });
      }
      // 雙語對照台服也要有:poe.ninja / pobb.in 的雙語也看這個鍵(舊 popup 中文介面就有,不分站)
      if (zhUi) {
        switchRow(box, tr('sb.set.bilingual'), state.bilingualMods, (on) => {
          state.bilingualMods = on;
          chrome.storage.local.set({ bilingualMods: on });
          render();
        }, tr('sb.set.bilingual.info'));
        renderBilingualStyle(box);
      }
      if (zhUi) {
        switchRow(box, tr('sb.set.pobbin'), state.siteZh === true && state.pobbPerm === true, async (on) => {
          if (on && state.pobbPerm !== true) {
            // ⚠ 必須是點擊後第一個非同步動作(見 bg/perms.js):手勢才帶得進背景
            const res = await chrome.runtime.sendMessage({ t: 'perm:pobbin-ask' }).catch(() => null);
            if (res?.direct) state.pobbPerm = res.granted === true;
            if (state.pobbPerm !== true) {
              state.dataMsg = { ok: false, text: tr(res?.direct === false ? 'sb.set.pobbin.askTab' : 'sb.set.pobbin.denied') };
              render();
              return;
            }
          }
          state.siteZh = on;
          chrome.storage.local.set({ siteZh: on });
          render();
        }, tr('sb.set.pobbin.info'));
        const ninjaRow = el('div', 'pmz-setting-row');
        ninjaRow.appendChild(el('span', null, tr('sb.set.ninjaBi')));
        infoMark(ninjaRow, tr('sb.set.ninjaBi.info'));
        if (state.ninjaPerm) {
          ninjaRow.appendChild(el('span', 'pmz-granted', tr('sb.set.granted')));
        } else {
          const ask = el('button', 'pmz-act', tr('sb.set.allow'));
          ask.type = 'button';
          ask.addEventListener('click', async () => {
            // ⚠ 必須是點擊後第一個非同步動作(見 bg/perms.js)
            const res = await chrome.runtime.sendMessage({ t: 'perm:ninja-ask' }).catch(() => null);
            applyNinjaAskResult(res);
            render();
          });
          ninjaRow.appendChild(ask);
        }
        box.appendChild(ninjaRow);
      }
    });

    const s = state.settings;

    // ── 2. 聯盟與物價(基礎,攤在外面)──
    // 聯盟:物價與書籤共用。空字串 = 自動(物價用 poe.ninja 最新、書籤用目前頁面)
    // ⚠ **每款一份**:兩款的聯盟名不同,共用一個欄位會讓另一款開出空搜尋。
    //   這個下拉改的是**目前頁面那一款**的設定,標題也寫清楚是哪一款。
    // ⚠ 台服另一份(聯盟名是中文,見 leagueKey)
    const LKEY = leagueKey(POE_VER, 'league');
    const LLAST = leagueKey(POE_VER, 'lastLeague');
    const autoLeague = (HAS_PRICES ? state.ninjaLeagues?.latest : null) ?? (s[LLAST] || '…');
    accSection(body, 'market', tr(HAS_PRICES ? 'sb.set.sec.market' : 'sb.set.sec.league'), sumJoin([
      s[LKEY] || tr('sb.set.sum.leagueAuto', { league: autoLeague }),
      HAS_PRICES ? tr('sb.set.sum.prices', { v: onText(state.ninjaPerm === true) }) : null,
    ]), (box) => {
      const leagueRow = el('div', 'pmz-setting-row');
      leagueRow.appendChild(el('span', null, tr('sb.set.league', { game: GAME.label })));
      const leagueSel = el('select', 'pmz-select pmz-select-inline');
      const autoOpt = el('option', null, tr('sb.set.leagueAuto', { league: autoLeague }));
      autoOpt.value = '';
      leagueSel.appendChild(autoOpt);
      const manual = s[LKEY];
      // 沒授權 poe.ninja 時清單抓不到,至少把目前頁面的聯盟放進去可選。
      // ⚠ poe.ninja 的聯盟清單是 PoE1 的,不要餵給 PoE2 的下拉。
      const known = new Set([
        ...(manual ? [manual] : []),
        ...(HAS_PRICES ? (state.ninjaLeagues?.leagues ?? []) : []),
        ...(s[LLAST] ? [s[LLAST]] : []),
      ]);
      for (const name of known) {
        const opt = el('option', null, name);
        opt.value = name;
        leagueSel.appendChild(opt);
      }
      leagueSel.value = manual || '';
      leagueSel.addEventListener('change', () => {
        s[LKEY] = leagueSel.value;
        persistSettings();
        // 清掉已載入的物價,下次開物價分頁以新聯盟重新載入
        state.prices = { ...state.prices, list: [], at: 0, league: null, error: null };
        render();
      });
      // 沒授權 poe.ninja 就不要白打請求(清單抓不到,下拉維持「自動」)。PoE2 頁面根本不用它的清單,更不必打。
      if (HAS_PRICES && !state.ninjaLeagues && state.ninjaPerm === true) {
        loadNinjaLeagues().then((leagues) => {
          if (leagues && state.tab === 'settings') render(); // 清單到位後補全選項
        });
      }
      leagueRow.appendChild(leagueSel);
      box.appendChild(leagueRow);

      // 物價查詢(poe.ninja 選用權限):開 = 已授權。授權必須在點擊當下帶手勢(見 bg/perms.js);關則由背景直接收回。
      // ⚠ 只有 PoE1 國際服:bg/ninja.js 打的是 `poe.ninja/poe1/api/...`,PoE2 頁面連物價分頁都沒有;台服拔掉物價(2026-09-21 裁定)。
      if (HAS_PRICES) {
        const row = switchRow(box, tr('sb.set.ninja'), state.ninjaPerm === true, async (on) => {
          if (on) {
            // ⚠ 必須是點擊後第一個非同步動作
            const res = await chrome.runtime.sendMessage({ t: 'perm:ninja-ask' }).catch(() => null);
            applyNinjaAskResult(res);
          } else {
            const res = await chrome.runtime.sendMessage({ t: 'perm:ninja-remove' }).catch(() => null);
            state.ninjaPerm = res?.granted === true;
            state.prices = { ...state.prices, list: [], at: 0, error: null };
          }
          render();
        }, tr('sb.set.ninja.info'));
        const recheck = el('button', 'pmz-act', tr('sb.set.recheck'));
        recheck.type = 'button';
        recheck.addEventListener('click', async () => {
          await checkNinjaPermission();
          render();
        });
        row.insertBefore(recheck, row.lastElementChild);
        if (state.ninjaPerm === null) checkNinjaPermission().then(() => state.tab === 'settings' && render());
      }
    });

    // ── 以下收成摺疊區 ──
    // ── 3. 側邊欄 ──
    accSection(body, 'sidebar', tr('sb.set.section.sidebar'), sumJoin([
      tr(s.sidebarSide === 'left' ? 'sb.set.sum.left' : 'sb.set.sum.right'),
      tr('sb.set.sum.keepOpen', { v: onText(s.keepPanelOpen !== false) }),
      LOCALE ? null : tr('sb.set.sum.bulk', { v: onText(s.bulkSellers === true) }),
    ]), (box) => {
      segRow(box, tr('sb.set.position'), [['left', tr('sb.set.left')], ['right', tr('sb.set.right')]],
        (val) => s.sidebarSide === val,
        (val) => {
          s.sidebarSide = val;
          persistSettings();
          applySide();
          render();
        });
      switchRow(box, tr('sb.set.showSidebar'), true, () => {
        chrome.storage.local.set({ sidebarEnabled: false });
        setSidebarVisible(false);
      }, tr('sb.set.showSidebar.info'));
      // 關掉 = 回到舊行為:每次開頁面板都是收合的。開關本身存 settings(偏好),
      // 「上次是開是關」存 sidebarUi(狀態)—— 兩者分開,關掉再打開也不會遺失上次的狀態。
      settingToggle(box, 'keepPanelOpen', tr('sb.set.keepPanelOpen'), null, tr('sb.set.keepPanelOpen.info'));
      if (!LOCALE) settingToggle(box, 'autoInstantBuyout', tr('sb.set.autoInstantBuyout'), null, tr('sb.set.autoInstantBuyout.info'));
      // 大量賣家分頁:關掉時 rail 鈕與分頁即時藏起來(render → updateRail 依 tabEnabled)
      if (!LOCALE) settingToggle(box, 'bulkSellers', tr('sb.set.bulkSellers'), null, tr('sb.set.bulkSellers.info'));
    });

    // ── 4. 結果列與篩選 ──
    const RESULT_KEYS = [
      ['highlightPseudo', 'sb.set.highlightPseudo', applyPseudoHighlight], // 即時生效,不必重整
      // 詞綴 ＋/− 按鈕、階級徽章、快捷鈕、階級選單:各自的 content script 監聽 storage 的 settings 即時切換,這裡只負責存
      ['modFilterButtons', 'sb.set.modFilterButtons'],
      ['tierBadges', 'sb.set.tierBadges'],
      ['resultLinks', 'sb.set.resultLinks'],
      ['tierPicker', 'sb.set.tierPicker'],
    ];
    const enabledShort = RESULT_KEYS.filter(([k]) => (k === 'resultLinks' ? s[k] === true : s[k] !== false)).map(([k]) => tr(`sb.set.short.${k}`));
    if (!LOCALE) accSection(body, 'results', tr('sb.set.sec.results'),
      enabledShort.length ? enabledShort.join(' · ') : tr('sb.set.sum.allOff'),
      (box) => {
        for (const [key, label, after] of RESULT_KEYS) settingToggle(box, key, tr(label), after, tr(`${label}.info`));
      });

    // ── 5. 翻譯資料(原 popup 的建置狀態與清除快取;English 沒有中文資料可言)──
    if (zhUi && !IS_TW && !LOCALE) {
      if (!state.transStatus) loadTransStatus();
      accSection(body, 'data', tr('sb.set.sec.data'), transSummary(), (box) => {
        const card = el('div', 'pmz-trans-card');
        for (const line of transLines()) {
          card.appendChild(el('div', line.ok ? 'pmz-trans-ok' : line.bad ? 'pmz-trans-bad' : null, line.text));
        }
        box.appendChild(card);
        const clearRow = el('div', 'pmz-setting-row');
        clearRow.appendChild(el('span', null, tr('sb.set.clearCache.label')));
        infoMark(clearRow, tr('sb.set.clearCache.info'));
        const clearBtn = el('button', 'pmz-act pmz-danger', tr('sb.set.clearCache'));
        clearBtn.type = 'button';
        clearBtn.addEventListener('click', async () => {
          await chrome.runtime.sendMessage({ t: 'translation:clear' }).catch(() => {});
          state.transStatus = null;
          state.dataMsg = { ok: true, text: tr('sb.set.clearCache.done') };
          render();
        });
        clearRow.appendChild(clearBtn);
        box.appendChild(clearRow);
      });
    }

    // ── 快捷鍵說明(使用者 2026-12-08:要有地方看得到有哪些快捷鍵;不做全域快捷鍵、不提供更改按鍵)──
    accSection(body, 'keys', tr('sb.set.sec.keys'), tr('sb.keys.sum'), (box) => renderShortcuts(box));

    // ── 6. 備份、匯入與進階 ──
    accSection(body, 'backup', tr('sb.set.sec.backup'), tr('sb.set.sum.backup'), (box) => renderBackupAdvanced(box));

    if (state.dataMsg) {
      body.appendChild(el('div', state.dataMsg.ok ? 'pmz-ok' : 'pmz-error', state.dataMsg.text));
    }
    body.appendChild(el('div', 'pmz-hint pmz-detail-foot', tr('sb.set.reloadHint')));
    renderAbout(body);
  }

  // 一列:按鍵(kbd 樣式)+ 作用
  function keyRow(box, keys, what) {
    const row = el('div', 'pmz-key-row');
    const k = el('span', 'pmz-key-keys');
    keys.split(' / ').forEach((part, i) => {
      if (i) k.appendChild(el('span', 'pmz-key-or', '/'));
      part.split('+').forEach((key, j) => {
        if (j) k.appendChild(el('span', 'pmz-key-plus', '+'));
        k.appendChild(el('kbd', 'pmz-kbd', key));
      });
    });
    row.append(k, el('span', 'pmz-key-what', what));
    box.appendChild(row);
  }

  function renderShortcuts(box) {
    keyRow(box, tr('sb.keys.k.newTab'), tr('sb.keys.newTab'));
    keyRow(box, 'Enter / Esc', tr('sb.keys.rename'));
    keyRow(box, 'Esc', tr('sb.keys.dialog'));
    keyRow(box, '↑ / ↓', tr('sb.keys.tier'));
    keyRow(box, 'Enter / Esc', tr('sb.keys.tierPick'));
    keyRow(box, '← / →', tr('sb.keys.tour'));
    keyRow(box, 'Esc', tr('sb.keys.tourEsc'));
  }

  // 備份與匯入 + 進階(內容與 2026-11-04 之前相同,只是收進摺疊的一區)
  function renderBackupAdvanced(body) {
    // ⚠ 直觀優先:匯出是**三顆各自寫清楚做什麼的鈕**(不必先選再按);
    //   匯入是**先開檔、把裡面有什麼攤出來**,再按對應的鈕(開檔前根本不知道有什麼)。
    const have = M.countByGame(state.data.folders);

    body.appendChild(el('div', 'pmz-sub-title', tr('sb.set.export')));
    const expFull = el('button', 'pmz-primary', tr('sb.set.exportFull'));
    expFull.addEventListener('click', () => exportBackup('all'));
    body.appendChild(expFull);
    const expRow = el('div', 'pmz-btnrow');
    for (const [game, label] of [['Poe1', 'PoE1'], ['Poe2', 'PoE2']]) {
      const n = have[game];
      const btn = el('button', 'pmz-secondary', tr('sb.set.exportGame', { game: label, n }));
      btn.disabled = !n;
      btn.addEventListener('click', () => exportBackup(game));
      expRow.appendChild(btn);
    }
    body.appendChild(expRow);
    body.appendChild(el('div', 'pmz-hint',
      // ⚠ 這是 DOM 文字不是 markdown,不要寫 ** ** —— 會原樣顯示成星號
      tr('sb.set.exportHint')));

    body.appendChild(el('div', 'pmz-sub-title', tr('sb.set.import')));
    const pend = state.pendingImport;
    if (pend) {
      // 檔案已經解析好:把內容攤開,讓使用者看著數字決定
      const card = el('div', 'pmz-import-card');
      card.appendChild(el('div', 'pmz-import-name', pend.name));
      const when = pend.exportedAt ? tr('sb.set.pend.exportedOn', { date: pend.exportedAt.slice(0, 10) }) : '';
      card.appendChild(el('div', 'pmz-hint',
        tr('sb.set.pend.summary', {
          kind: pend.isBackup ? tr('sb.set.pend.fullBackup') : tr('sb.set.pend.bookmarkFile'),
          when,
          poe1: pend.counts.Poe1,
          poe2: pend.counts.Poe2,
        })
        + (pend.isBackup ? tr('sb.set.pend.history', { n: pend.history.length }) : '')));
      const acts = el('div', 'pmz-btnrow');
      for (const [game, label] of [['Poe1', 'PoE1'], ['Poe2', 'PoE2']]) {
        const btn = el('button', 'pmz-primary', tr('sb.set.pend.addGame', { game: label, n: pend.counts[game] }));
        btn.disabled = !pend.counts[game];
        btn.addEventListener('click', () => importOneGame(pend, game));
        acts.appendChild(btn);
      }
      card.appendChild(acts);
      const acts2 = el('div', 'pmz-btnrow');
      const addAll = el('button', 'pmz-secondary', tr('sb.set.pend.addBoth'));
      addAll.addEventListener('click', () => {
        const r = pend;
        state.pendingImport = null;
        applyImport({ folders: r.folders, report: r.report }, tr('sb.data.sourceFile'));
      });
      acts2.appendChild(addAll);
      if (pend.isBackup) {
        // 只有完整備份才給「還原」—— 單款檔拿去取代會把另一款刪光,那條路不開
        const restore = el('button', 'pmz-secondary pmz-danger', tr('sb.set.pend.restore'));
        restore.addEventListener('click', () => restoreBackup(pend));
        acts2.appendChild(restore);
      }
      const cancel = el('button', 'pmz-secondary', tr('common.cancel'));
      cancel.addEventListener('click', () => {
        state.pendingImport = null;
        render();
      });
      acts2.appendChild(cancel);
      card.appendChild(acts2);
      body.appendChild(card);
    } else {
      const importBtn = el('button', 'pmz-primary', tr('sb.set.chooseFile'));
      const importInput = el('input');
      importInput.type = 'file';
      importInput.accept = 'application/json,.json,.txt'; // .txt = Better PathOfExile Trading 的備份
      importInput.style.display = 'none'; // 行內樣式,避免官網 CSS 蓋掉 hidden 屬性
      importInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) importBackupFile(file);
      });
      importBtn.addEventListener('click', () => importInput.click());
      body.append(importBtn, importInput);
      body.appendChild(el('div', 'pmz-hint', tr('sb.set.chooseFileHint')));
    }

    // ⚠ **PoB code 匯入是 PoE1 專屬,PoE2 不顯示**(使用者 2026-08-26 裁定)。
    //   它靠 `statIdMap` 反查英文模板拿官方詞綴代碼,還要靠 POB `Data/Mod*.lua` 的
    //   `tradeHashes` + `weightKey` 判 local/global —— PoE2 沒有任何一份對應資料,
    //   硬給只會產出查不到東西的搜尋(而且是 0 筆那種無聲的失敗)。
    const CODE_SOURCES = [
      ['ext', tr('sb.set.ext.label'), tr('sb.set.ext.hint'), tr('sb.set.ext.placeholder'), importExtensionCode],
      ['pob', tr('sb.set.pob.label'), tr('sb.set.pob.hint'), tr('sb.set.pob.placeholder'), importPobCode],
    ].filter(([key]) => !(IS_POE2 && key === 'pob'));
    for (const [key, label] of CODE_SOURCES) {
      const btn = el('button', 'pmz-secondary', label);
      btn.addEventListener('click', () => {
        state.codeBoxOpen = state.codeBoxOpen === key ? null : key;
        render();
      });
      body.appendChild(btn);
    }

    const active = CODE_SOURCES.find(([key]) => key === state.codeBoxOpen);
    if (active) {
      const [, , hint, placeholder, handler] = active;
      const form = el('div', 'pmz-form');
      form.appendChild(el('div', 'pmz-hint', hint));
      const area = el('textarea', 'pmz-textarea');
      area.placeholder = placeholder;
      area.rows = 4;
      form.appendChild(area);
      const btns = el('div', 'pmz-form-btns');
      const okBtn = el('button', 'pmz-primary', tr('sb.set.import'));
      okBtn.addEventListener('click', () => handler(area.value));
      const cancelBtn = el('button', 'pmz-act', tr('common.cancel'));
      cancelBtn.addEventListener('click', () => {
        state.codeBoxOpen = null;
        render();
      });
      btns.append(okBtn, cancelBtn);
      form.appendChild(btns);
      body.appendChild(form);
    }

    // 進階
    body.appendChild(el('div', 'pmz-sub-title', tr('sb.set.section.advanced')));
    // 舊網址(只在真的有舊書籤時才出現)
    const legacy = legacyBookmarks();
    if (legacy.length) {
      body.appendChild(el('div', 'pmz-hint', tr('sb.set.legacyNotice', { n: legacy.length })));
    }
    // 清除資料:匯入三條路都是「附加」,沒有一鍵歸零的入口;匯入錯一次就得手動刪十幾個資料夾。
    body.appendChild(el('div', 'pmz-hint', tr('sb.set.clearHint')));
    const clearBtn = el('button', 'pmz-secondary pmz-danger', tr('sb.set.clearAll', { n: M.countBookmarks(state.data.folders) }));
    clearBtn.disabled = !state.data.folders.length;
    clearBtn.addEventListener('click', clearAllBookmarks);
    body.appendChild(clearBtn);
  }

  function render() {
    // 停在已被設定關掉的分頁(大量賣家)→ 退回書籤
    if (!tabEnabled(state.tab)) state.tab = 'bookmarks';
    panel.querySelectorAll('.pmz-tab').forEach((t) => {
      t.classList.toggle('pmz-tab-active', t.dataset.tab === state.tab);
      t.hidden = !tabEnabled(t.dataset.tab);
    });
    applyShellText(); // 介面語言可能在外殼建好後才切換
    updateRail(); // 面板內切分頁時 rail 的高亮也要跟著走
    // 設定首頁底部的「關於」已經有版本,首頁就不重複;子頁看不到關於,版本留在右上角
    panel.querySelector('.pmz-header-version').hidden = true; // 版本號改在設定最下方的「關於」
    const body = panel.querySelector('.pmz-body');
    body.textContent = '';
    renderLangChooser(body);
    if (isDemo() && ['bookmarks', 'history', 'prices'].includes(state.tab)) body.appendChild(el('div', 'pmz-demo-banner', tr('sb.demo.banner')));
    renderPoe2SiteBanner(body);
    if (state.tab === 'bookmarks') renderBookmarks(body);
    else if (state.tab === 'history') renderHistory(body);
    else if (state.tab === 'prices') renderPrices(body);
    else if (state.tab === 'bulk') renderBulk(body);
    else renderSettings(body);
    paintSellerBadges(); // 門檻、功能開關改了都會走到這裡
  }

  // ── 開頁自動把狀態設為「即刻購買」 ──
  // 原本住在 page/filter-actions.js(MAIN world),快捷篩選整組移除後搬來這裡:
  // 它只用 DOM 事件,不碰官網 Vue 的私有結構,在 isolated world 一樣有效
  // (DOM 事件會傳到 MAIN world 的監聽器)。
  const MULTISELECT_OPTION = '.multiselect__option';
  function maybeApplyInstantBuyout(attempt = 0) {
    if (state.settings.autoInstantBuyout !== true) return;
    // 以選項文字定位狀態下拉(中英模式皆可),排除「即刻購買和面交」
    const option = [...document.querySelectorAll(MULTISELECT_OPTION)].find((o) => {
      const t = o.textContent ?? '';
      return /instant buyout|即刻購買/i.test(t) && !/in person|面交/i.test(t);
    });
    const select = option?.closest('.multiselect');
    if (!select) {
      if (attempt < 10) setTimeout(() => maybeApplyInstantBuyout(attempt + 1), 500);
      else console.warn('[PTM] 找不到狀態下拉,略過自動即刻購買');
      return;
    }
    const current = select.querySelector('.multiselect__single')?.textContent ?? '';
    if (/instant buyout|即刻購買/i.test(current) && !/in person|面交/i.test(current)) return;
    select.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    option.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  }

  // ── 啟動 ──
  async function init() {
    const { bookmarkData, settings, searchHistory, sidebarEnabled, language, bilingualMods, uiLang, siteZh, openSettingsReq, bilingualColor, bilingualFontSize, [UI_KEY]: savedUi } =
      await chrome.storage.local.get([
        'bookmarkData',
        'settings',
        'searchHistory',
        'sidebarEnabled',
        'language',
        'bilingualMods',
        'uiLang',
        'siteZh',
        'bilingualColor',
        'bilingualFontSize',
        'openSettingsReq',
        UI_KEY,
      ]);
    // 點工具列圖示時背景開回「上一次的交易站」(台服 / PoE2 使用者開回自己那一站;bg/open-settings.js)
    const tradeHome = ON_POE2_SITE ? `${LOCALE ? `${LOCALE}/` : ''}trade/search/poe2` : `${IS_POE2 ? 'trade2' : 'trade'}/search`;
    chrome.storage.local.set({ lastTradeUrl: `${location.origin}/${tradeHome}` }).catch(() => {});
    state.siteZh = siteZh === true;
    state.biColor = bilingualColor ?? null;
    state.biSize = bilingualFontSize ?? null;
    if (savedUi && 'settingsOpen' in savedUi) {
      state.settingsOpen = SETTINGS_SECTIONS.includes(savedUi.settingsOpen) ? savedUi.settingsOpen : null;
    }
    // ⚠ 一定要在建任何資料(預設資料夾名會存進 storage)與第一次 render 之前設好語言
    // 沒有 uiLang 但有 language = 舊使用者 → 中文(更新後不跳選擇列、不變英文)
    setUiLang(globalThis.PMZ_I18N.effectiveUiLang(uiLang, language));
    // 上限下修後,舊的超量紀錄在開頁時就裁掉(否則要等下一次搜尋才會生效);
    // 只在真的超量時才寫回,不要每次開頁都動 storage。
    const rawHistory = Array.isArray(searchHistory) ? searchHistory : [];
    state.history = rawHistory.slice(0, HISTORY_MAX);
    if (rawHistory.length > state.history.length) {
      chrome.storage.local.set({ searchHistory: state.history });
    }
    // 與 popup 共用的兩個鍵先讀進 state,設定分頁才能同步畫出來(見 renderSettings)
    state.language = language ?? 'zh_tw';
    state.bilingualMods = bilingualMods === true;
    state.data = M.migrate(bookmarkData);
    state.settings = { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
    // 舊設定遷移:「物價聯盟」改名成共用的「聯盟」,快捷篩選整組移除。
    // 不遷移的話使用者原本設好的聯盟會靜靜消失,舊鍵也會一直留在設定裡。
    if (!state.settings.league && state.settings.priceLeague) state.settings.league = state.settings.priceLeague;
    for (const gone of ['priceLeague', 'quickFilters', 'presetPanel', 'autoTilde', 'priceNote', 'resultTranslate']) {
      delete state.settings[gone];
    }
    persistSettings(); // 把預設值同步給 MAIN world(filter-actions.js 讀 localStorage)
    // 遊戲圖像清單為內建檔,不依賴翻譯建置,離線也可用
    try {
      const res = await fetch(chrome.runtime.getURL('data/icons.json'));
      const icons = await res.json();
      if (Array.isArray(icons)) {
        state.iconList = icons;
        state.iconIndex = M.buildIconIndex(icons);
      }
    } catch (err) {
      console.warn('[PTM] 圖示清單載入失敗,僅提供符號圖示:', err);
    }
    // 330.5.5 出貨過、330.5.6 精簡掉的 PoE2 圖 → 同類保留的那張(tools/gen-icons-legacy.mjs 產生)
    try {
      const legacy = await (await fetch(chrome.runtime.getURL('data/icons-legacy.json'))).json();
      if (legacy && typeof legacy === 'object') state.iconLegacy = legacy;
    } catch (_) { /* 沒有對照表:舊圖破圖而已,不影響其他功能 */ }
    // 這兩個不需要側邊欄的 UI,即使使用者把側邊欄關掉也照設定運作
    applyPseudoHighlight();
    if (!LOCALE) maybeApplyInstantBuyout(); // 靠中英文選項文字找下拉
    if (sidebarEnabled === false) {
      dbg('[PTM] 側邊欄已關閉,不建立面板(點工具列的擴充圖示可重新打開)');
      // 點圖示時背景會寫回 sidebarEnabled: true:就地建起來,不必重新整理
      const onEnable = (changes, area) => {
        if (area !== 'local' || changes.sidebarEnabled?.newValue !== true) return;
        chrome.storage.onChanged.removeListener(onEnable);
        startSidebar(savedUi, changes.openSettingsReq?.newValue).catch((err) => console.warn('[PTM] sidebar 啟動失敗:', err));
      };
      chrome.storage.onChanged.addListener(onEnable);
      return;
    }
    await startSidebar(savedUi, openSettingsReq);
  }

  // 「打開設定」的請求(點工具列圖示,bg/open-settings.js):
  //   只由**看得見**的分頁處理(其他交易站分頁不跟著彈開、擠窄頁面),處理完就刪掉旗標
  //   (之後重新整理不會又被開回設定、載入慢的新分頁也不會因為逾時錯過);背景分頁切到前景時再看一次。
  //   60 秒的時效只防當掉的分頁留下沒人處理的舊旗標。
  const OPEN_SETTINGS_TTL = 60000;
  let handledOpenReq = 0;
  function maybeOpenSettings(req) {
    if (typeof req !== 'number' || req <= handledOpenReq || Date.now() - req > OPEN_SETTINGS_TTL) return;
    if (document.visibilityState !== 'visible') return;
    handledOpenReq = req;
    chrome.storage.local.remove('openSettingsReq').catch(() => {});
    state.tab = 'settings';
    state.settingsOpen = null; // 從工具列圖示打開:摺疊區全收,先看到基礎設定
    setOpen(true);
    render();
  }

  async function startSidebar(savedUi, openSettingsReq) {
    buildShell();
    applyPageSqueeze(); // 新官網從首頁等非交易頁進來時,先把側邊欄收起來
    // 大量賣家的資料:fetch-tap 送來的物品 JSON(含 listing);比它晚掛上時請它把送過的再送一次
    window.addEventListener('message', onBulkItems);
    try { window.postMessage({ __pmz: 'itemsReplay' }, location.origin); } catch (_) { /* 忽略 */ }
    // 自動載入:官方額度(同樣請 fetch-tap 把最後一份再送一次)、官網那一端的回覆、滑鼠 / 前景狀態
    watchBulkLoad();
    // 「常駐維持展開」關掉時完全照舊:收合、書籤分頁
    const keepOpen = state.settings.keepPanelOpen !== false;
    if (keepOpen) state.tab = restoredTab(savedUi);
    rememberLeague();
    adoptSearchId(); // 剛剛是從帶條件的書籤點進來的話,把官方編號記回去(要在第一次 render 之前)
    if (keepOpen && savedUi?.open === true) {
      // 上一頁離開時面板是開的:直接出現在開啟位置,不要每換一頁就滑進來一次。
      // 讀回來的狀態不必再寫回去(save: false),每次開頁都寫一次 storage 是白費。
      panel.classList.add('pmz-no-anim');
      setOpen(true, { save: false });
      // 強制算一次樣式,讓「已開啟」在沒有 transition 的狀態下定案,拿掉 class 後才不會補播。
      // ⚠ 不用 requestAnimationFrame:背景分頁不跑 rAF,class 會一直留著,之後開關都沒動畫。
      void panel.offsetWidth;
      panel.classList.remove('pmz-no-anim');
    }
    // 面板一開始就是開的話,官網內容也要先讓開(setOpen 已套一次);document_end 時官網的
    // .content 可能還沒渲染(Vue 掛載晚於 DOM 解析),仿 PTE 在 window load 再套一次。
    if (document.readyState !== 'complete') {
      window.addEventListener('load', () => applyPageSqueeze(), { once: true });
    }
    scheduleHistory();
    maybeOpenSettings(openSettingsReq);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      chrome.storage.local.get('openSettingsReq').then((o) => maybeOpenSettings(o.openSettingsReq)).catch(() => {});
      // 授權可能在別頁改了(Firefox 的授權頁按了允許):回到設定時重查,開關才不會停在「未授權」
      // ⚠ 不先設回 null:查詢期間開關會畫成「關」,這時點下去反而是打開。保留舊值在背景重查,
      //   有變才重畫,而且只在「中文化與網站」展開時(別區可能正在輸入匯入碼)
      if (state.open && state.tab === 'settings') {
        const before = `${state.pobbPerm}|${state.ninjaPerm}|${state.poe2Perm}`;
        Promise.all([checkPobbPermission(), checkNinjaPermission(), checkPoe2Permission()]).then(() => {
          if (`${state.pobbPerm}|${state.ninjaPerm}|${state.poe2Perm}` !== before && state.tab === 'settings') render();
        }).catch(() => {});
      }
    });
    dbg(`[PTM] 側邊欄就緒:${state.data.folders.length} 個資料夾 / ${M.countBookmarks(state.data.folders)} 個書籤`);
    // 同步外部寫入(popup 匯入、其他分頁);自己寫的依 _writer 蓋章略過
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      // 語系與雙語顯示是與 popup 共用的鍵:popup 那邊改了,這裡的 state 要跟著更新。
      // ⚠ 先更新 state 再 render —— 按鈕狀態一律從 state 畫(見 renderSettings 的註解)。
      if (changes.bilingualColor) state.biColor = changes.bilingualColor.newValue ?? null;
      if (changes.bilingualFontSize) state.biSize = changes.bilingualFontSize.newValue ?? null;
      if (changes.language || changes.bilingualMods || changes.siteZh) {
        if (changes.language) state.language = changes.language.newValue ?? 'zh_tw';
        if (changes.bilingualMods) state.bilingualMods = changes.bilingualMods.newValue === true;
        if (changes.siteZh) state.siteZh = changes.siteZh.newValue === true;
        if (state.open && state.tab === 'settings') render();
      }
      // 點工具列圖示:重新顯示(若被關掉)並展開到設定;另一個分頁關掉側邊欄時這裡也跟著藏
      if (changes.sidebarEnabled) setSidebarVisible(changes.sidebarEnabled.newValue !== false);
      if (changes.openSettingsReq) maybeOpenSettings(changes.openSettingsReq.newValue);
      // 背景建置 / 字典狀態變了:「翻譯資料」區重抓(否則會一直停在「建置中…」)
      if (Object.keys(changes).some((k) => /^(buildStatus2?|lscacheError2?|dictStatus)$/.test(k))) {
        state.transStatus = null;
        if (state.open && state.tab === 'settings' && panel?.querySelector('[data-pmz-section="data"], [data-pmz-row="data"]')) loadTransStatus();
      }
      // 介面語言(popup 或另一個分頁改的):整個重畫成新語言
      // ⚠ 「還沒選 → 選了中文」語言字面上沒變,但選擇列要收起來,所以也要比 chosen
      const nextLang = changes.uiLang?.newValue;
      if (changes.uiLang && (globalThis.PMZ_I18N.normalize(nextLang) !== state.uiLang
        || globalThis.PMZ_I18N.isChosen(nextLang) !== state.uiLangChosen)) {
        if (changes.language) state.language = changes.language.newValue ?? 'zh_tw';
        setUiLang(changes.uiLang.newValue);
        if (state.open) render();
      }
      if (!changes.bookmarkData) return;
      const incoming = changes.bookmarkData.newValue;
      if (!incoming || incoming._writer === INSTANCE_ID) return;
      if (demoSaved) {
        demoSaved.data = M.migrate(incoming); // 導覽示範中:更新真資料那份,示範結束換回來時就是最新的
        return;
      }
      state.data = M.migrate(incoming);
      if (state.open) render();
    });
  }

  init().catch((err) => console.warn('[PTM] sidebar 初始化失敗:', err));
})();
