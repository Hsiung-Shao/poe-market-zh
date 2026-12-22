// 翻譯資料建置:同時抓美服(英文)與台服(繁中)官方 trade data API,
// 依官方 id 對接產生中文化資料。資料來自 GGG 官方公開 API,
// 另有 data/ggpk.json 離線層(解析本機 Content.ggpk 的官方遊戲資料,
// 由 tools/gen-ggpk-data.mjs 產生)作為詞綴種子與物品遞補。
//
// 字典本身走 bg/dict-source.js 的三層降級(遠端 → storage 快取 → 內建),
// 這個檔只管「拿到字典之後怎麼用」,以及任一字典拿不到時如何只降級那一項。
//
// ── 兩款遊戲 ──
// PoE1(`/trade/`)與 PoE2(`/trade2/`)的官方 API **回應形狀逐欄相同**
// (2026-08-26 兩服四端點逐一實測),所以整段建置邏輯共用一份,差異全部收在
// shared/games.js 的 GAMES 表。storage 鍵分兩組(PoE2 一律 `2` 後綴),
// **PoE1 的鍵一個都沒動** —— 動了等於要求所有現有使用者重建資料。
// 建置是**依實際開過的交易站觸發**的(content/bootstrap.js 寫 gamesSeen),
// 不會為了沒在用的那一款每天多抓 4 個端點。

import { clearDictCache, loadDict, resetDictStatus, saveDictStatus } from './dict-source.js';
import { GAMES, GAME_IDS, allStoreKeys } from '../shared/games.js';

const API_ORIGIN = 'https://www.pathofexile.com';
const KINDS = ['items', 'stats', 'static', 'filters'];
// 不含正負號:官方模板寫作「+#%」,若把 +12 整段換成 # 會與模板 key 對不上
const NUM_RE = /\d+(?:\.\d+)?/g;
// 開發診斷 log:發佈打包(tools/pack.mjs)會把下行替換為 no-op,勿改動格式
const dbg = (...a) => console.info(...a);

// 官方 API 卡住不回時不能無限等(新賽季開季常見):逾時視同連不上,改吃遠端快照。
const API_TIMEOUT_MS = 12000;
async function fetchKind(base, kind) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), API_TIMEOUT_MS);
  try {
    const res = await fetch(base + kind, { credentials: 'omit', signal: ctrl.signal });
    if (!res.ok) throw new Error(`fetch ${base}${kind} => HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error(`fetch ${base}${kind} => 逾時(${API_TIMEOUT_MS}ms)`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAll(base) {
  const results = await Promise.all(KINDS.map((k) => fetchKind(base, k)));
  return Object.fromEntries(KINDS.map((k, i) => [k, results[i]]));
}

// ── 官方 API 的遠端快照 ──
// 四個端點被擋住時的後路。快照是**API 回應的逐字副本**({items,stats,static,filters}
// 各自原樣),所以走這條路與走正常路徑,下游拿到的資料形狀完全一樣,不必有第二套
// 程式碼 —— 替身與本尊不同等於沒測。
// 走 dict-source 的「遠端 → 快取 → 內建」三層;快照刻意不內建(擴充包不為此變大),
// 所以三層全滅時 loadDict 會 throw,這裡吞掉並回 null 交給呼叫端決定。
export async function loadApiSnapshot(name) {
  try {
    const json = await loadDict(name);
    // 形狀先驗:缺任一個端點就不能用,否則下游會拿到 undefined 再炸在別的地方
    const missing = KINDS.filter((k) => !json?.[k]);
    if (missing.length) {
      dbg(`[PTM] 快照 ${name} 缺端點:${missing.join('、')},不採用`);
      return null;
    }
    return json;
  } catch (err) {
    dbg(`[PTM] 快照 ${name} 取不到:${String(err?.message ?? err)}`);
    return null;
  }
}

/**
 * 官方 API 失敗時,把「Failed to fetch」翻成使用者真的能據以行動的說明。
 *
 * ⚠ 判準的核心是那組矛盾:**`permissions.contains` 回 true、fetch 卻拋
 * TypeError,就不是權限問題**,而是瀏覽器管理原則(Edge/Chrome 的
 * ExtensionSettings.runtime_blocked_hosts)或安全軟體在 network 層攔截 ——
 * permissions API 看的是擴充自身的權限集合,原則作用在 URLLoaderFactory,兩者不同層。
 *
 * ⚠ 再往下分一層:原則的封鎖**連 content script 注入都擋**。所以要看
 * `contentAliveAt`(交易站上的 content script 自己寫的)——
 * 有值 = 注入還活著,只有背景請求被擋,翻譯其實還在動;
 * 從來沒有 = 那個網域上我們一行程式都跑不了,講「詞綴暫不可用」會誤導。
 */
export async function diagnoseApiFailure(err) {
  const raw = String(err?.message ?? err);
  // 有 HTTP 狀態碼代表請求確實到得了對方,那是站方的事,不是這台機器的環境
  if (/HTTP \d{3}/.test(raw)) return `官方站台回應異常(${raw}),稍後會自動重試`;

  let granted = null;
  try {
    granted = await chrome.permissions.contains({ origins: [`${API_ORIGIN}/*`] });
  } catch (_) {
    // 問不到就別猜,退回原始訊息那一路
  }
  if (granted === false) {
    return `擴充沒有存取 ${API_ORIGIN} 的權限(${raw})。請到擴充管理頁把本擴充的「網站存取」設為允許`;
  }
  if (granted === true) {
    let alive = null;
    try {
      ({ contentAliveAt: alive = null } = await chrome.storage.local.get('contentAliveAt'));
    } catch (_) { /* 讀不到就當作沒有 */ }
    // ⚠ 網址後面不要緊接 ASCII 括號:主控台/聊天視窗的自動連結化會把 `(Chrome`
    //   一起吃進網址裡,點下去就是壞連結。網址後面一律留空白。
    // ⚠ **不要叫使用者只看 edge://policy**(2026-08-17 實際個案推翻):那頁顯示
    //   「未設定任何原則」時問題照樣在,最後是刪掉登錄檔機碼才好的。
    //   看得見的原則是子集合,登錄檔才是真相。
    const how =
      '這通常是瀏覽器管理原則在擋,不是擴充自身的權限問題。' +
      '⚠ edge://policy 那頁就算顯示「未設定任何原則」也不代表沒有 — 要直接查登錄檔。' +
      '以系統管理員身分開啟命令提示字元,三個位置都要查:' +
      'reg query "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge" /s ,' +
      'reg query "HKCU\\SOFTWARE\\Policies\\Microsoft\\Edge" /s ,' +
      'reg query "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge" /s /reg:32 。' +
      '⚠ 只刪 HKLM 那一個常常沒用,原則可能設在使用者層或 32 位元檢視。' +
      'Chrome 把路徑裡的 Microsoft\\Edge 換成 Google\\Chrome。' +
      '若擴充管理頁左下角出現「由您的組織管理」,代表原則來自公司派送,刪掉會被刷回來。';
    // ⚠ 沒有 contentAliveAt 有兩種可能:注入被擋,或使用者根本還沒開過交易站。
    //   分不出來就不要替使用者斷定 —— 給條件式的判斷法,讓他自己一眼確認。
    return alive
      ? `連得到網路但官方資料被擋(${raw})。交易站頁面上的翻譯仍可運作。${how}`
      : `官方站台被擋(${raw})。若你開過交易站頁面卻完全沒有中文,` +
          `代表擴充在該網站上整個沒有作用。${how}`;
  }
  return `官方資料取得失敗(${raw})`;
}

// 建立 tw stats 的 id → entry 索引
function indexStatEntries(statsData) {
  const map = new Map();
  for (const group of statsData?.result ?? []) {
    for (const entry of group.entries ?? []) {
      if (entry.id) map.set(entry.id, entry);
    }
  }
  return map;
}

function bilingual(zh, en) {
  if (!zh || zh === en) return en;
  return `${zh} (${en})`;
}

// 美服(英文基準)資料的語言健檢。GGG 曾發生 www 英文站的 stats endpoint
// 整份回傳日文的事故(credentials:'omit'、無痕、繞快取皆同,items/static/
// filters 卻正常)。英文模板既是 statMap 的 key 也是下拉的英文半邊,一旦混入
// 他國語言,下拉會變成「中文 (日文)」、statMap 的 key 全部對不上結果列。
// 抽樣條目文字,非 ASCII 占比過高即判定不可用。
// ⚠ 抽樣必須**跨所有群組**:實測事故中 pseudo 群組仍是英文而其餘 13 組是日文,
// 只取開頭 N 筆會全部落在 pseudo 而誤判整份可用。
function looksEnglish(data, sample = 400, threshold = 0.2) {
  const groups = data?.result ?? [];
  if (!groups.length) return false;
  const perGroup = Math.max(5, Math.ceil(sample / groups.length));
  const texts = [];
  for (const group of groups) {
    let taken = 0;
    for (const entry of group.entries ?? []) {
      if (!entry.text) continue;
      texts.push(entry.text);
      if (++taken >= perGroup) break;
    }
  }
  if (!texts.length) return false;
  return texts.filter((t) => /[^\x00-\x7F]/.test(t)).length / texts.length <= threshold;
}

// stats:依 entry.id 對接;option 型詞綴依 option.id 對接。
// 台服查無該 id 時,以現有詞綴模板字典(ggpk 官方繁中,key 為 # 正規化
// 英文模板,與 stats API 的 text 同格式)補上 —— 台服 API 落後或缺席的
// 詞綴(如 Map is occupied by The Purifier)結果列翻得出來,下拉也應一致;
// 字典也查無才保留英文。
// 每個編號的所有寫法(文字去重)。translateStats 與 buildStatMap 共用。
function statFormsById(stats) {
  const map = new Map();
  for (const group of stats?.result ?? []) {
    for (const entry of group.entries ?? []) {
      if (!entry.id || !entry.text) continue;
      if (!map.has(entry.id)) map.set(entry.id, new Set());
      map.get(entry.id).add(entry.text);
    }
  }
  return map;
}

// 同編號多寫法時挑台服中文:要「雙向唯一」—— 這條英文只有一條台服過守門,而且那條台服
// 過不了同編號其他英文寫法的守門。挑不出來回 null(呼叫端留英文或交給遊戲檔)。
function uniqueTwForm(en, id, usForms, twForms) {
  const fits = (enText, zhText) => !gateTwStat(enText, zhText, false);
  const ok = [...(twForms.get(id) ?? [])].filter((text) => fits(en, text));
  if (ok.length !== 1) return null;
  for (const other of usForms.get(id) ?? []) if (other !== en && fits(other, ok[0])) return null;
  return ok[0];
}

// 台服原文的筆誤:句尾多一個沒有左括號的 `]`(「…生成一名額外稀有怪物]」)。
// 只拿掉這種落單的右括號,成對的不動。回傳新物件,不改傳入的資料。
const cleanTwText = (s) =>
  (typeof s === 'string' && s.endsWith(']') && !s.includes('[') ? s.slice(0, -1).trimEnd() : s);
function cleanTwStats(twStats) {
  if (!twStats?.result) return twStats;
  return {
    ...twStats,
    result: twStats.result.map((g) => ({
      ...g,
      entries: (g.entries ?? []).map((e) => {
        const text = cleanTwText(e.text);
        return text === e.text ? e : { ...e, text };
      }),
    })),
  };
}

function translateStats(usStats, twStats, statFallback = {}) {
  const out = structuredClone(usStats);
  const twIndex = indexStatEntries(twStats);
  const twGroupLabel = new Map(
    (twStats?.result ?? []).map((g) => [g.id, g.label])
  );
  // 同一個編號的所有寫法。國際服或台服任一邊有兩種以上(多為「Area …」/「Your Maps …」),
  // 就不能只憑編號決定哪條中文配哪條英文 —— 以前一律拿台服最後一條,第一種寫法會配到第二種的中文。
  const usForms = statFormsById(usStats);
  const twForms = statFormsById(twStats);
  const fromGameFile = (en) => {
    const zh = statFallback[en] ?? statFallback[`${en} (Local)`];
    if (zh) return zh;
    // 帶實數的變體條目(如 You have Igniting Conflux for 3 seconds…):
    // 數值正規化成 # 查模板,命中後把原數值依序回填中文模板
    const key = en.replace(NUM_RE, '#');
    const tpl = statFallback[key] ?? statFallback[`${key} (Local)`];
    if (!tpl) return null;
    const nums = en.match(NUM_RE) ?? [];
    let i = 0;
    return tpl.replace(/#/g, () => nums[i++] ?? '#');
  };
  for (const group of out.result ?? []) {
    const zhLabel = twGroupLabel.get(group.id);
    if (zhLabel) group.label = zhLabel;
    for (const entry of group.entries ?? []) {
      const en = entry.text;
      const tw = twIndex.get(entry.id);
      const zhForms = [...(twForms.get(entry.id) ?? [])];
      const ambiguous = (usForms.get(entry.id)?.size ?? 1) > 1 || zhForms.length > 1;
      // 單一寫法:台服優先,但佔位符對不上的不採用(與 buildStatIdMap 同一道守門)。
      // 多寫法:遊戲檔依英文全文定錨;遊戲檔沒有時,台服要「雙向唯一」才用 —— 這條英文只有一條台服
      // 過守門,而且那條台服過不了同編號其他英文寫法的守門。只看單向會把另一種寫法的中文配過來
      // (Area … Invasion Boss:台服對應的那條帶 #、被擋掉,剩下的是 Your Maps 那條)。否則留英文。
      let zh = tw && !ambiguous && !gateTwStat(en, tw.text, false) ? tw.text : null;
      if (!zh) {
        zh = fromGameFile(en);
        if (!zh) zh = uniqueTwForm(en, entry.id, usForms, twForms);
      }
      if (zh) entry.text = bilingual(zh, en);
      if (!tw) continue;
      if (entry.option?.options && tw.option?.options) {
        const twOpts = new Map(tw.option.options.map((o) => [o.id, o.text]));
        for (const opt of entry.option.options) {
          const zh = twOpts.get(opt.id);
          if (zh) opt.text = bilingual(zh, opt.text);
        }
      }
    }
  }
  return out;
}

// items:GGG 的 items API 沒有跨語系共用 id,兩服清單只能靠位置對位 ——
// 但位置對位在兩服更新進度不同步時會整段錯位(實測 3.29 台服 gem 缺
// Raging Spirit of Enormity 但總數巧合相同,Chaos Golem 被配到食腐魔像
// 的翻譯)。因此條目層一律**以英文為準查字典**(fallbackItems:ggpk 官方
// 繁中 + 承襲字典,key 為英文全名/傳奇名),不做任何位置對位;
// 查無翻譯保留英文原文(寧缺勿錯)。分類標題依 cat.id 對接台服(id 為
// 語言無關鍵,安全)。
// 組合條目拆解:「Outer (Inner)」兩段各自可譯才組合(如 Scrying Orb (Strand)
// → 占卜寶珠(致命岩灘)、Vaal Arc (Arc of Oscillating) → 瓦爾.電弧(電弧.震盪)、
// Blighted Map (Strand) → 凋落地圖(致命岩灘));內圈為區域名時退查「Inner Map」。
// 任一段查無就不組(寧缺勿錯)。
const COMBO_RE = /^(.+?) \((.+)\)$/;
const stripEnSuffix = (v) => v.replace(/ \((?=[A-Za-z+#])[^()]*\)$/, ''); // 去字典值尾端的英文對照段
function comboLookup(fallbackItems, text) {
  const m = text.match(COMBO_RE);
  if (!m) return null;
  const outer = fallbackItems[m[1]];
  const inner = fallbackItems[m[2]] ?? fallbackItems[`${m[2]} Map`];
  if (!outer || !inner) return null;
  return `${stripEnSuffix(outer)}(${stripEnSuffix(inner)}) (${text})`;
}

// 變體條目(占卜寶珠、海圖等)在兩服 items API 的 `type` 是**語言無關的內部
// id**(兩服皆 `AbyssalPlain`),`disc` 亦同 —— 實測 839 筆帶 disc 的條目中
// 410 筆可用 `cat.id+type+disc` 唯一對接、零多重零錯配。這條路拿到的是台服
// 官方用語,優先於承襲字典。(基底條目的 type 是本地化名稱,對接不到,
// 由 ggpk 字典負責。)
function indexTwVariants(twItems) {
  const map = new Map();
  for (const cat of twItems?.result ?? []) {
    for (const entry of cat.entries ?? []) {
      if (!entry.disc || !entry.text) continue;
      const key = `${cat.id}|${entry.type ?? ''}|${entry.disc}`;
      if (!map.has(key)) map.set(key, entry.text);
    }
  }
  return map;
}

// 台服 trade API 的變體條目,基底段有時與遊戲檔用字不一致(實例:trade 寫
// 「砂質海床海圖」,而遊戲檔與 trade 自己的基底條目都寫「沙質海床海圖」)。
// 以遊戲檔為準改寫基底段,同一批條目才不會兩種字混用。
const VARIANT_RE = /^(.*?)\s*[(（](.+)[)）]\s*$/;
function normalizeBaseName(zhText, enText, officialItems) {
  const zhM = zhText.match(VARIANT_RE);
  const enM = enText.match(VARIANT_RE);
  if (!zhM || !enM) return zhText;
  const officialBase = stripEnSuffix(officialItems[enM[1]] ?? '');
  if (!officialBase || officialBase === zhM[1]) return zhText;
  return `${officialBase} (${zhM[2]})`;
}

// 傳奇條目的判別:text 為「傳奇名 + 空格 + 基底名」,後面可能再帶交易站的變體
// 標記(遺產版)。回傳該標記的中文,無法判別則回 null。
const UNIQUE_SUFFIX = [[' (Legacy)', '(遺產)']];
function uniqueSuffix(entry, en) {
  if (!entry.name || !entry.type) return null;
  const base = `${entry.name} ${entry.type}`;
  if (en === base) return '';
  for (const [enSfx, zhSfx] of UNIQUE_SUFFIX) if (en === base + enSfx) return zhSfx;
  return null;
}
const uniqueName = (entry, en) => uniqueSuffix(entry, en) !== null;

function translateItems(usItems, twItems, fallbackItems = {}, officialItems = fallbackItems, ggpkItems = {}, ggpkUniques = {}) {
  const out = structuredClone(usItems);
  const twCats = new Map((twItems?.result ?? []).map((c) => [c.id, c]));
  const twVariants = indexTwVariants(twItems);
  for (const cat of out.result ?? []) {
    const twLabel = twCats.get(cat.id)?.label;
    if (twLabel) cat.label = twLabel;
    for (const entry of cat.entries ?? []) {
      // 注意:name/type 是送給官方 API 的查詢值,必須保持英文,只改顯示用的 text
      // ⚠ 不得退用基底 type 的翻譯 —— text 含有比 type 更多資訊的條目
      // (傳奇名、寶石變體、地圖階級標註等)會被基底翻譯吃掉資訊,
      // 官網下拉比對 text,被吃掉的部分連英文都搜不到。
      const en = entry.text ?? entry.type;
      if (!en) continue;
      // 優先序:遊戲檔傳奇組合 → 官方精確 → 官方組合 → 承襲字典 → 台服(最後遞補)
      //
      // 傳奇條目的 text 是「傳奇名 基底名」,而字典兩者分開收錄。只查傳奇名會把
      // 基底名吃掉(「漁夫之辮」少了「潛能之戒」),下拉就無法區分同名不同基底的
      // 傳奇。而且這裡刻意只用**遊戲檔**的兩段來組:內建字典雖有完整詞條,卻是
      // 舊賽季快照,會蓋掉改過的譯名(實例:Heroic Tragedy 已由「英勇悲劇」改為
      // 「英勇的悲劇」)。
      // ⚠ 傳奇條目**不得只用傳奇名的譯法**:那會把基底名與遺產標記一起吃掉,連英文
      // 原文都殘缺(「Auxium Chain Belt (Legacy)」被壓成「奧術之符 (Auxium)」,
      // 搜 Legacy 或 Chain Belt 都找不到)。兩段都查得到才組,否則保留英文。
      const uSfx = uniqueSuffix(entry, en);
      const isUnique = uSfx !== null;
      // ⚠ 傳奇名先查 nameDict(GGPK 的 words),查不到才退回一般表;基底名恆用一般表。
      //   同一個英文可以既是基底/寶石名又是傳奇名(PoE2 的 `Briarpatch` = 技能寶石
      //   「荊棘叢」+ 傳奇靴「薔薇眼罩」,台服 trade2 兩者都證實),壓成一張必然錯一個
      //   —— 這正是 PoE1 `Wildfire` 那個 first-wins 的坑。
      const uCombo = (dict, nameDict) => {
        const outer = nameDict?.[entry.name] ?? dict[entry.name], inner = dict[entry.type];
        return outer && inner ? bilingual(`${stripEnSuffix(outer)} ${stripEnSuffix(inner)}${uSfx}`, en) : null;
      };
      let zh = isUnique ? uCombo(ggpkItems, ggpkUniques) : null; // 遊戲檔優先(內建字典是舊賽季快照)
      zh = zh ?? officialItems[en];
      if (!zh && isUnique) zh = uCombo(officialItems, ggpkUniques);
      zh = zh
        ?? (isUnique ? null : officialItems[entry.name])
        ?? comboLookup(officialItems, en)
        ?? fallbackItems[en];
      if (!zh && isUnique) zh = uCombo(fallbackItems, ggpkUniques);
      zh = zh
        ?? (isUnique ? null : fallbackItems[entry.name])
        ?? comboLookup(fallbackItems, en);
      // 台服 trade API 擺最後:它的用字與遊戲檔常有出入(實例:區域「硫磺蝕岸」
      // 台服寫成別的字),只在官方三源都組不出來時才用,並把基底名正規化回官方
      if (!zh && entry.disc) {
        const twText = twVariants.get(`${cat.id}|${entry.type ?? ''}|${entry.disc}`);
        if (twText) zh = bilingual(normalizeBaseName(twText, en, officialItems), en);
      }
      if (zh) entry.text = zh;
    }
  }
  return out;
}

// 遞補字典合併,優先序低到高:
//   承襲字典(ggpk.json 的 legacyItems)< ggpk items(本機遊戲檔官方繁中)
// ggpk 擺最高的理由:它是從**當前版本遊戲檔**抽出來的,也就是玩家在遊戲裡真正
// 看到的字;承襲字典(原 translate.json,源自 POE Trade zh)則是某個舊賽季的快照,
// GGG 改譯名後就過期了(實測 3159 筆交集中有 16 筆過期,例如 Split Arrow 在 3.29
// 已從「分裂箭矢」改為「裂化箭矢」)。2026-09-08 起產生器只把 items 沒有的鍵收進
// legacyItems(傳奇+基底組合名、贗品、野獸名),兩層的值都是純中文,在這裡統一
// 補成「中文 (English)」。
// ⚠ 2026-09-08 使用者裁定**移除社群字典層**(cswzhang/Poe-trade-zh 簡轉繁、
//   cswzhang/POE2-Trade-zh_tw):它是單一未驗證來源,物品與詞綴翻譯官方 API 與遊戲檔
//   都有,不再需要;s2t 簡→繁字表也一併退役。
function mergeFallbackItems(legacyItems, ggpkItems = {}) {
  const merged = {};
  for (const [en, zh] of Object.entries(legacyItems)) merged[en] = bilingual(zh, en);
  for (const [en, zh] of Object.entries(ggpkItems)) merged[en] = bilingual(zh, en);
  return merged;
}

// 官方層(遊戲檔 + 承襲字典):供 translateItems 判斷「這個譯名是否有官方依據」,
// 以及基底名正規化的比對基準。沒有社群層之後與 mergeFallbackItems 相同,保留名字是
// 讓呼叫端讀得出「這裡要的是官方依據」。
function mergeOfficialItems(legacyItems, ggpkItems = {}) {
  return mergeFallbackItems(legacyItems, ggpkItems);
}

// 分隔列(`{ id: 'sep', text: '標題' }`,大宗交易選單的小標題,例如「Low-Tier Contracts」)
// 的 id 全是 `sep`,不能靠 id 對接:同一個鍵會互相覆蓋,Map 只留最後一筆(那筆字是空的),
// 有字的 9 筆全部不翻,台服哪天最後一筆有字就會把 23 筆都蓋成同一句。
// 身分 = 所在群組 + 緊接其後第一個非分隔列的 id(那個 id 兩服相同)。不用位置:台服與美服
// 同群組筆數相同也可能整排錯一格。後面沒有項目就用「結尾」;連續幾個分隔列共用同一個身分、
// 或兩服任一邊同身分出現兩次 → 沒有身分可分,不翻(寧可英文也不錯位)。
// 回傳 Map<身分, 分隔列物件>,重複的身分不放進去。
const SEP_ID = 'sep';
function sepKey(group, entries, i) {
  const next = entries.slice(i + 1).find((e) => e.id !== SEP_ID);
  return `${group.id}\u0000${next ? next.id : '\u0000end'}`;
}
function indexSeparators(groups) {
  const found = new Map(); // 身分 → 分隔列;重複 → null
  for (const group of groups ?? []) {
    const entries = group.entries ?? [];
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].id !== SEP_ID) continue;
      const key = sepKey(group, entries, i);
      found.set(key, found.has(key) ? null : entries[i]);
    }
  }
  return found;
}

// static(通貨等大宗交易項目):依 entry.id 對接;分隔列另走 indexSeparators。
// text 雙語(「中文 (English)」,下拉選項慣例);subtext(官網 currencyText 組成
// 「text (subtext)」)與 description(滑過項目的提示、選單搜尋也比對它)是整句說明,
// 與 filters 的 title 一樣用純中文;分隔列標題同群組標題 label,也是純中文。
// 這三種欄位台服沒有值(或美服本來就沒有)就維持原樣,不憑空新增。
function translateStatic(usStatic, twStatic) {
  const out = structuredClone(usStatic);
  const twIndex = new Map();
  for (const group of twStatic?.result ?? []) {
    for (const entry of group.entries ?? []) {
      if (entry.id && entry.id !== SEP_ID) twIndex.set(entry.id, entry);
    }
  }
  const twSeps = indexSeparators(twStatic?.result);
  const usSeps = indexSeparators(usStatic?.result);
  const twGroupLabel = new Map(
    (twStatic?.result ?? []).map((g) => [g.id, g.label])
  );
  const zhStr = (v) => (typeof v === 'string' && v ? v : null);
  for (const group of out.result ?? []) {
    const zhLabel = twGroupLabel.get(group.id);
    if (zhLabel) group.label = zhLabel;
    const entries = group.entries ?? [];
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.id === SEP_ID) {
        const key = sepKey(group, entries, i);
        const zh = zhStr(twSeps.get(key)?.text);
        // 美服本來就空字的分隔列不填字(只翻譯、不新增標題)
        if (zh && usSeps.get(key) && entry.text) entry.text = zh;
        continue;
      }
      const tw = twIndex.get(entry.id);
      if (!tw) continue;
      if (tw.text) entry.text = bilingual(tw.text, entry.text);
      for (const field of ['subtext', 'description']) {
        const zh = zhStr(tw[field]);
        if (zh && typeof entry[field] === 'string') entry[field] = zh;
      }
    }
  }
  return out;
}

// 傳奇物品下拉(`option.knownItem`):選項不在 filters 資料裡,官網自己從 items 組,
//   uniques → { id: entry.name, text: entry.name }   ← 讀 name,不是 text
//   cards / currency → { id: entry.type, text: entry.text || entry.type }  ← items 的 text 本來就是雙語
// name 同時是搜尋送出的值、必須維持英文,所以翻 items 的 text 管不到傳奇那一段
// (「完成地圖獎勵」下拉整排英文,2026-10-25 回報)。這裡把 knownItem 展開成靜態 options:
// id 照舊、text 改成「中文 (English)」(卡片與通貨沿用 items 已翻好的 text)。
// ⚠ 組法與順序必須和官網 trade bundle 一致(tools/verify-known-item.mjs 以逐筆 id 比對鎖住):
//   傳奇(七個類別依序、每個類別內以 name 去重、類別之間不去重)→ 卡片 → 通貨;
//   卡片與通貨**不去重**(官方 currency 類別自己就有 26 個重複 type,官網照單全收,真頁面 795 筆)。
// ⚠ 第一個選項「任何」要自己放:官網只在「不是(property 篩選器且沒有 knownItem)」時才補,
//   展開成 options 之後它就不補了。
// ⚠ 展開的代價是體積:整份 filters 會被 bootstrap.js 寫進官網網域的 localStorage(lscache-tradefilters)。
//   2026-10-25 在使用者 Chrome 量到該網域總用量 3.95M / 5.24M 字元(上限是假設值、未實測;
//   同網域其他擴充另佔約 0.5M)。完成地圖獎勵 ≈ +77 KB、最後通牒的傳奇獎勵 ≈ +79 KB、
//   獻祭物(傳奇 + 卡片 467 + 通貨 795)≈ +161 KB;三個合計比完全沒展開多約 +311 KB
//   (filters 17.5 → 328 KB),相對「只展開一個」的舊狀態多約 +231 KB。
//   ⚠ 那台只有 PoE1 的快取(約 3.3M)。PoE2 的 lscache 約 1.48M 字元(實跑建置量到)與它共用同一個網域:
//   兩款都玩、沒有其他擴充時,頭房約從 0.34M 縮到 0.11M;再加其他擴充就超過,bootstrap 會清掉另一款讓路。
//   使用者 2026-10-25 要求三個都翻;若 popup 回報 filters 寫入失敗(lscacheError),
//   先把 `ultimatum_input` 從這個集合拿掉(省約 161 KB),仍寫不進再拿掉 `ultimatum_output`,
//   再評估「服務端展開 + 緊湊名單」。
//   要再加別的欄位:先量額度,並在 tools/verify-known-item.mjs 的 B9 調整體積區間。
// ⚠ knownItem 帶 uniques / cards / currency 以外的旗標時整個欄位原樣保留:哪天官網加了新的選項來源,
//   不能靜默丟掉那一段。
const KNOWN_ITEM_EXPAND = new Set(['map_completion_reward', 'ultimatum_output', 'ultimatum_input']);
const KNOWN_ITEM_SOURCES = ['uniques', 'cards', 'currency'];
const KNOWN_UNIQUE_CATS = ['weapon', 'armour', 'accessory', 'gem', 'jewel', 'flask', 'map'];
// 「任何」的中文:找美服「空代號且文字是 Any」的選項,取台服同群組同欄位的空選項文字。
// ⚠ 不能直接取台服第一個空代號選項:trade_filters 的空選項是「否」「任何時間」…,
//   群組順序一變就取錯。
function anyOptionText(usFilters, twFilters) {
  const twField = new Map();
  for (const g of twFilters?.result ?? []) for (const f of g.filters ?? []) twField.set(`${g.id}/${f.id}`, f);
  for (const g of usFilters?.result ?? []) {
    for (const f of g.filters ?? []) {
      if (!(f.option?.options ?? []).some((o) => o.id == null && o.text === 'Any')) continue;
      const zh = twField.get(`${g.id}/${f.id}`)?.option?.options?.find((o) => o.id == null)?.text;
      if (zh) return zh;
    }
  }
  return 'Any';
}
function expandKnownItem(field, ctx, anyText) {
  const { knownItem, ...rest } = field.option;
  if (Object.keys(knownItem).some((k) => !KNOWN_ITEM_SOURCES.includes(k))) return;
  if (!KNOWN_ITEM_SOURCES.some((k) => knownItem[k])) return;
  const cat = (id) => ctx.items?.result?.find((c) => c.id === id)?.entries ?? [];
  const opts = [{ id: null, text: anyText }];
  if (knownItem.uniques) {
    for (const id of KNOWN_UNIQUE_CATS) {
      const seen = new Set();
      for (const e of cat(id)) {
        if (!e.flags?.unique || seen.has(e.name)) continue;
        seen.add(e.name);
        opts.push({ id: e.name, text: bilingual(ctx.uniqueZh?.(e.name, e), e.name) });
      }
    }
  }
  if (knownItem.cards) for (const e of cat('card')) opts.push({ id: e.type, text: e.text || e.type });
  if (knownItem.currency) for (const e of cat('currency')) opts.push({ id: e.type, text: e.text || e.type });
  field.option = { ...rest, options: opts };
}

// 從物品下拉已翻好的文字取中文傳奇名:translateItems 把傳奇組成「傳奇名 基底名(遺產)」,
// 基底名查得到時,去掉結尾的基底(與遺產標記)就是傳奇名。承襲字典只有「傳奇名 基底名」的組合鍵、
// 沒有單獨的傳奇名,單看名字查不到(2026-10-25 交叉審查量到 16 個傳奇在物品下拉是中文、這裡是英文)。
// 對不上就回 null,不猜。
const CJK_RE = /[一-鿿]/;
function zhNameFromItemText(entry, officialItems, fallbackItems) {
  if (!entry?.text || !CJK_RE.test(entry.text)) return null;
  const base = officialItems[entry.type] ?? fallbackItems[entry.type];
  if (!base) return null;
  // 英文尾巴不用 stripEnSuffix:遺產版的英文自帶括號「(… (Legacy))」,它的 [^()] 吃不下
  const en = `${entry.name} ${entry.type}`;
  let zhCombo = null;
  for (const e of [en, ...UNIQUE_SUFFIX.map(([enSfx]) => en + enSfx)]) {
    const tail = ` (${e})`;
    if (entry.text.endsWith(tail)) { zhCombo = entry.text.slice(0, -tail.length); break; }
  }
  zhCombo ??= stripEnSuffix(entry.text);
  const zhBase = stripEnSuffix(base);
  for (const sfx of ['', ...UNIQUE_SUFFIX.map(([, zh]) => zh)]) {
    const tail = ` ${zhBase}${sfx}`;
    if (zhCombo.length > tail.length && zhCombo.endsWith(tail)) return zhCombo.slice(0, -tail.length);
  }
  return null;
}

// 英文傳奇名 → 中文(純中文,查不到回 null)。優先序:遊戲檔 → 官方層 → 承襲字典(同 translateItems)
// → 物品下拉已翻好的組合文字;字典整個載入失敗時退回「上一輪已展開的選項」,不讓失敗的建置
// 把已翻好的下拉洗回英文(失敗路徑不得產出比現況差的狀態)。呼叫端傳 (名稱, 物品條目)。
function makeUniqueZh({ ggpk, officialItems, fallbackItems, prevFilters }) {
  const prevZh = new Map();
  for (const g of prevFilters?.result ?? []) {
    for (const f of g.filters ?? []) {
      for (const o of f.option?.options ?? []) {
        if (typeof o.id === 'string' && o.text && o.text !== o.id) prevZh.set(o.id, stripEnSuffix(o.text));
      }
    }
  }
  return (name, entry) => {
    const raw = ggpk.uniques?.[name] ?? ggpk.items?.[name] ?? officialItems[name] ?? fallbackItems[name];
    if (raw) return stripEnSuffix(raw);
    return zhNameFromItemText(entry, officialItems, fallbackItems) ?? prevZh.get(name) ?? null;
  };
}

// filters:群組與欄位依 id 對接,標題用純中文;下拉選項雙語
// ctx = { items, uniqueZh }(翻譯後的 items 與「英文傳奇名 → 中文」查詢);沒給就不展開 knownItem
function translateFilters(usFilters, twFilters, ctx = null) {
  const out = structuredClone(usFilters);
  const twGroups = new Map((twFilters?.result ?? []).map((g) => [g.id, g]));
  for (const group of out.result ?? []) {
    const twGroup = twGroups.get(group.id);
    if (!twGroup) continue;
    if (twGroup.title) group.title = twGroup.title;
    const twFields = new Map((twGroup.filters ?? []).map((f) => [f.id, f]));
    for (const field of group.filters ?? []) {
      const tw = twFields.get(field.id);
      if (!tw) continue;
      if (tw.text) field.text = tw.text;
      if (tw.title) field.title = tw.title;
      // tip:滑過篩選名稱旁「(?)」顯示的說明(官網原樣渲染成 `.filter-tip`,不經 `__` 字典,
      // 所以字典裡有中文也管不到)。整句說明用純中文;美服沒有 tip 的欄位不憑空新增
      if (typeof field.tip === 'string' && typeof tw.tip === 'string' && tw.tip) field.tip = tw.tip;
      if (field.option?.options && tw.option?.options) {
        const twOpts = new Map(tw.option.options.map((o) => [String(o.id), o.text]));
        for (const opt of field.option.options) {
          const zh = twOpts.get(String(opt.id));
          if (zh && opt.text) opt.text = bilingual(zh, opt.text);
        }
      }
    }
  }
  if (ctx) {
    const anyText = anyOptionText(usFilters, twFilters);
    for (const group of out.result ?? []) {
      for (const field of group.filters ?? []) {
        if (!field.option?.knownItem || !KNOWN_ITEM_EXPAND.has(field.id)) continue;
        // 展開是加強功能:出任何錯都只讓這個欄位維持官網原樣(expandKnownItem 最後才一次寫入 option),
        // 不能連累整份 filters、甚至整個第二階段(items / stats / static / filters 四份都不更新)
        try {
          expandKnownItem(field, ctx, anyText);
        } catch (err) {
          console.warn(`[PTM] 傳奇下拉「${field.id}」展開失敗,維持官網原樣:`, err);
        }
      }
    }
  }
  return out;
}

// 結果頁翻譯引擎的查表:正規化英文模板(數值→#)→ 中文模板。
// # 數量不一致的項目跳過,避免回填錯位。
// 多行模板的「每行 trim」別名:GGPK 與官方 API 的模板都可能在換行前留一個空白
// (「Adds Ritual Altars to a Map \n# uses remaining」),結果頁 modText 逐行 trim 過,
// 拿畫面文字查表永遠比不中。只對含換行的鍵補一份 trim 版(已存在就不蓋)。
const lineTrim = (s) => String(s ?? '').split('\n').map((l) => l.trim()).join('\n');
function addLineTrimAliases(statMap) {
  let added = 0;
  for (const k of Object.keys(statMap)) {
    if (!k.includes('\n')) continue;
    const t = lineTrim(k);
    if (t !== k && !(t in statMap)) { statMap[t] = lineTrim(statMap[k]); added++; }
  }
  return added;
}

// 天賦名英→繁(結果卡「天賦說明」區)。**台服 trade2 為準,遊戲檔墊底**(使用者 2026-09-24 裁定:
// 遊戲檔的天賦表混著天賦樹、輿圖等同名資料,台服有就以台服為準)。
// 對接鍵是天賦節點編號:國際服 `…stat_2954116742|<節點>` 的「Allocates X」對台服同一個 id 的「配置Y」,
// 不靠文字比對。同一個英文名在台服對到兩種以上譯名就不採台服(交給遊戲檔,遊戲檔也歧義就保留英文)。
const ALLOCATES_STAT = 'stat_2954116742|';
function buildPassiveMap(usStats, twStats, ggpkPassives = {}) {
  const twIndex = indexStatEntries(twStats);
  const byEn = new Map();
  for (const group of usStats?.result ?? []) {
    for (const entry of group.entries ?? []) {
      if (!String(entry.id).includes(ALLOCATES_STAT)) continue;
      const tw = twIndex.get(entry.id);
      const en = /^Allocates (.+)$/.exec(entry.text ?? '')?.[1]?.trim();
      const zh = /^配置(.+)$/.exec(tw?.text ?? '')?.[1]?.trim();
      if (!en || !zh || !/[一-鿿]/.test(zh)) continue; // 台服沒翻(照英文)就不收
      if (!byEn.has(en)) byEn.set(en, new Set());
      byEn.get(en).add(zh);
    }
  }
  const map = { ...ggpkPassives };
  let fromTrade = 0;
  for (const [en, zhs] of byEn) {
    if (zhs.size !== 1) continue;
    map[en] = [...zhs][0];
    fromTrade++;
  }
  return { map, fromTrade };
}

function buildStatMap(usStats, twStats) {
  const map = {};
  const twIndex = indexStatEntries(twStats);
  const usForms = statFormsById(usStats);
  const twForms = statFormsById(twStats);
  const countHash = (s) => (s.match(/#/g) ?? []).length;
  const addPair = (en, zh) => {
    if (!en || !zh || en === zh) return;
    const key = en.replace(NUM_RE, '#');
    const zhTpl = zh.replace(NUM_RE, '#');
    if (countHash(key) !== countHash(zhTpl)) return;
    if (!(key in map)) map[key] = zhTpl;
  };
  for (const group of usStats?.result ?? []) {
    for (const entry of group.entries ?? []) {
      const tw = twIndex.get(entry.id);
      if (!tw) continue;
      if (entry.option?.options && tw.option?.options) {
        const twOpts = new Map(tw.option.options.map((o) => [o.id, o.text]));
        for (const opt of entry.option.options) {
          const zhOpt = twOpts.get(opt.id);
          if (!zhOpt) continue;
          addPair(entry.text.replace('#', opt.text), tw.text.replace('#', zhOpt));
        }
      } else if ((usForms.get(entry.id)?.size ?? 1) > 1 || (twForms.get(entry.id)?.size ?? 1) > 1) {
        // 同編號多寫法:tw 是台服「最後一條」,直接配會把第一種寫法配到第二種的中文,
        // 還會蓋掉遊戲檔種子裡正確的值。台服雙向唯一才配,否則不寫入(留給遊戲檔)。
        addPair(entry.text, uniqueTwForm(entry.text, entry.id, usForms, twForms));
      } else {
        addPair(entry.text, tw.text);
      }
    }
  }
  return map;
}

// ── 結果列查表的主鍵:國際服 stat id ──
// 官網在結果列每條詞綴的 DOM 上帶 `data-field="stat.<id>"`,直接取官方 id
// 查表即可,不必拿英文全句去比對 —— 後者只要措辭有一點出入(遊戲檔的
// stat_descriptions 與交易站措辭本來就不同一套)整條就翻不出來。
//
// 譯文來源優先序(使用者 2026-07-27 裁定):台服 → GGPK → 保留英文。
//
// 台服譯文必須通過守門才採用,因為**同 id 不保證同義**:
//   R1 同一 id 在國際服清單對應多種英文。GGG 會把語意不同的詞綴併成同一
//      個 id(「Area contains The Sacred Grove」與「Your Maps have +#%
//      chance to contain The Sacred Grove」),台服只給一條中文,無從判定
//      它對應哪一條 —— 硬配就會把「必定含有」翻成「有 #% 機率含有」。
//   R2/R3 佔位符數量或百分比型態與英文不符,回填會產生殘缺(「含有額外
//      # 個保險箱」)或單位錯置。
//   R4 台服根本沒翻(整條純 ASCII),讓 GGPK 有機會接手。
//
// 刻意**不做**「中文有『機率』但英文沒有 chance」這類詞彙特徵比對:實測
// 會把「+#% Chance to Block」→「+#% 格擋率」這種正確譯法誤殺 395 條,而
// 真正該擋的案例 R1 已全數涵蓋。守衛型過濾一律先量化誤殺率再上線。
// ── 跨群橋接:同一個 stat 在不同群組是不同 id,但雜湊後綴相同 ──
//
// 交易站的 stat id 長成 `<群組>.stat_<雜湊>`,而**同一個雜湊會出現在多個群組**
// (`explicit.stat_1234` / `crafted.stat_1234` / `fractured.stat_1234`)。
// PoE2 的台服資料只有 71.6% 的 id 有譯文,缺口幾乎全在 crafted(238/1081)與
// fractured(458/1242)—— 但那些詞綴的 explicit 版台服**有翻**。把同後綴的譯文
// 借過來即可補到 98.9%(2026-08-26 實測 8,258 條:同 id 5,911、橋接 2,257、
// 英文守門擋下 2、無候選 88)。
//
// ⚠ **不可以裸借**:實測 US 端有 **68 組**後綴的英文其實不同 ——
//   `stat_689816330` 在一群是「Area has #% increased chance to contain Shrines」、
//   另一群是「Map has …」。借過去就是譯錯。
//   守門:**只有當國際服兩條的英文模板逐字相同才採用**,否則放棄(保留英文)。
// ⚠ 帶 option 的條目一律不借:它們的 # 放的是選項文字,選項 id 兩邊未必對得上。
//
// 產出是一份「補過的 twStats」,形狀與原始 API 回應完全相同 —— 下游的
// translateStats / buildStatMap / buildStatIdMap 一行都不用改,gateTwStat 的
// R1-R4 照樣跑在借來的譯文上(兩層守門疊加)。
//
// 2026-12-12 起 PoE1 也開(以前只開 PoE2):剩下的缺譯幾乎都是別的群組台服有翻的同一句。
const statSuffix = (id) => String(id ?? '').split('.').slice(1).join('.');

function bridgeTwStats(usStats, twStats) {
  const counts = { adopted: 0, rejectedEn: 0, noCandidate: 0, skippedOption: 0 };
  if (!usStats?.result || !twStats?.result) return { stats: twStats, counts };
  const out = structuredClone(twStats);

  const usById = new Map();
  for (const g of usStats.result) for (const e of g.entries ?? []) if (e.id) usById.set(e.id, e);

  const twById = new Map();
  const twBySuffix = new Map();
  for (const g of out.result) {
    for (const e of g.entries ?? []) {
      if (!e.id) continue;
      twById.set(e.id, e);
      const k = statSuffix(e.id);
      if (!twBySuffix.has(k)) twBySuffix.set(k, []);
      twBySuffix.get(k).push(e);
    }
  }

  const outGroups = new Map(out.result.map((g) => [g.id, g]));
  for (const usGroup of usStats.result) {
    for (const usEntry of usGroup.entries ?? []) {
      if (!usEntry?.id || !usEntry.text) continue;
      if (twById.has(usEntry.id)) continue;
      if (usEntry.option?.options) { counts.skippedOption++; continue; }
      const cands = twBySuffix.get(statSuffix(usEntry.id)) ?? [];
      if (!cands.length) { counts.noCandidate++; continue; }
      // 英文守門:借出方在國際服的英文模板必須與本條逐字相同
      const donor = cands.find((c) => !c.option?.options && usById.get(c.id)?.text === usEntry.text);
      if (!donor) { counts.rejectedEn++; continue; }
      let group = outGroups.get(usGroup.id);
      if (!group) {
        group = { id: usGroup.id, label: usGroup.label, entries: [] };
        out.result.push(group);
        outGroups.set(usGroup.id, group);
      }
      if (!group.entries) group.entries = [];
      group.entries.push({ id: usEntry.id, text: donor.text, type: usGroup.id });
      twById.set(usEntry.id, group.entries[group.entries.length - 1]);
      counts.adopted++;
    }
  }
  return { stats: out, counts };
}

// ── 前綴組合:「前綴 + 另一條詞綴」型的條目,台服缺 id 時用內層的台服譯文組出來 ──
//
// PoE2 的符文命定詞綴(`Bonded: …`)與珠寶範圍詞綴(`Small/Notable Passive Skills
// in Radius also grant …`)都是「固定前綴 + 一條獨立存在的詞綴」。台服有翻的那幾百
// 條,譯文一律是「中文前綴 + 內層那條詞綴自己的台服譯文」;但新加的 id 台服常常
// 還沒有(2026-10-29 即時資料橋接後仍缺 36 條),整條就停在英文。
//
// 前綴譯文兩個獨立來源一致(2026-10-29 核對):
//   台服 trade2 已翻條目逐條以此開頭(命定 181/181、小型 245/245、核心 279/279,
//   遠端 dict v17 快照亦同);GGPK clientstrings `ItemDisplayShamanOnly`、
//   `ModStatJewelAddToSmall`、`ModStatJewelAddToNotable` 同字。
// 回測:拿台服已翻的條目用本規則重組,即時 692/692、遠端快照 691/691 逐字相同。
//
// 守門:內層只認台服譯文(不拿遊戲檔墊,維持台服優先)、譯文必須唯一、
// 同 id 多種英文(R1)的不收;內層原字沒有任何可用台服譯文時才退一步找 `+` 版(`Bonded: # to maximum Life` 的內層是
// `+# to maximum Life`),其譯文開頭的 + 要剝掉,台服原譯也是這樣寫。
// 產出形狀同 bridgeTwStats,下游的 gateTwStat R1-R4 照樣會跑。
const STAT_PREFIXES = [
  ['Bonded: ', '命定: '],
  ['Small Passive Skills in Radius also grant ', '範圍內小型天賦也會賦予 '],
  ['Notable Passive Skills in Radius also grant ', '範圍內核心天賦也會賦予 '],
];

function composePrefixTwStats(usStats, twStats) {
  const counts = { adopted: 0, noInner: 0, skippedOption: 0 };
  if (!usStats?.result || !twStats?.result) return { stats: twStats, counts };
  const out = structuredClone(twStats);

  const twById = new Map();
  for (const g of out.result) for (const e of g.entries ?? []) if (e.id) twById.set(e.id, e);

  // 同 id 在國際服對到多種英文(buildStatIdMap 的 R1)的,台服那一條中文無從判定屬於哪條英文,不收
  const enFormsById = new Map();
  for (const g of usStats.result) {
    for (const e of g.entries ?? []) {
      if (!e?.id || !e.text) continue;
      if (!enFormsById.has(e.id)) enFormsById.set(e.id, new Set());
      enFormsById.get(e.id).add(e.text);
    }
  }

  // 英文模板 → 台服譯文集合(只收有翻、非選項型、非 R1 的)
  const zhByEn = new Map();
  for (const g of usStats.result) {
    for (const e of g.entries ?? []) {
      if (!e?.id || !e.text || e.option?.options) continue;
      if (enFormsById.get(e.id).size > 1) continue;
      const tw = twById.get(e.id);
      if (!tw?.text || tw.option?.options || tw.text === e.text) continue;
      if (!zhByEn.has(e.text)) zhByEn.set(e.text, new Set());
      zhByEn.get(e.text).add(tw.text);
    }
  }
  const uniqueZh = (en) => {
    const set = zhByEn.get(en);
    return set?.size === 1 ? [...set][0] : null;
  };
  // 原字查得到但有歧義就放棄;原字沒有任何可用台服譯文(不存在、未翻或被 R1 排除)才退一步找 + 版
  const innerZh = (inner) => {
    if (zhByEn.has(inner)) return uniqueZh(inner);
    const signed = uniqueZh(`+${inner}`);
    return signed?.startsWith('+') ? signed.slice(1) : null;
  };

  const outGroups = new Map(out.result.map((g) => [g.id, g]));
  for (const usGroup of usStats.result) {
    for (const usEntry of usGroup.entries ?? []) {
      if (!usEntry?.id || !usEntry.text || twById.has(usEntry.id)) continue;
      const prefix = STAT_PREFIXES.find(([en]) => usEntry.text.startsWith(en));
      if (!prefix) continue;
      if (usEntry.option?.options) { counts.skippedOption++; continue; }
      const zh = innerZh(usEntry.text.slice(prefix[0].length));
      if (!zh) { counts.noInner++; continue; }
      let group = outGroups.get(usGroup.id);
      if (!group) {
        group = { id: usGroup.id, label: usGroup.label, entries: [] };
        out.result.push(group);
        outGroups.set(usGroup.id, group);
      }
      if (!group.entries) group.entries = [];
      group.entries.push({ id: usEntry.id, text: prefix[1] + zh, type: usGroup.id });
      twById.set(usEntry.id, group.entries[group.entries.length - 1]);
      counts.adopted++;
    }
  }
  return { stats: out, counts };
}

// ── 只能靠交易站編號認的詞綴(ggpk2.json 的 statById,tools/gen-ggpk2-data.mjs 產)──
// 兩種情況用英文全文當鍵會錯:同一句英文是兩個東西(兩個天賦都叫 Strike True),
// 或中英文的數值順序相反(`order`:中文第 n 格要填英文的第幾個數值)。只補台服沒有中文的。
function applyStatById(usStats, twStats, statById = {}) {
  if (!usStats?.result || !twStats?.result || !Object.keys(statById).length) return twStats;
  const out = structuredClone(twStats);
  const twById = indexStatEntries(out);
  for (const usGroup of usStats.result) {
    for (const e of usGroup.entries ?? []) {
      const own = statById[e.id];
      if (!own || own.en !== e.text) continue; // 官方改了這個編號的內容 → 不套
      const tw = twById.get(e.id);
      if (tw && !gateTwStat(e.text, tw.text, false)) continue;
      if (tw) { tw.text = own.zh; continue; }
      let group = out.result.find((g) => g.id === usGroup.id);
      if (!group) out.result.push((group = { id: usGroup.id, label: usGroup.label, entries: [] }));
      (group.entries ??= []).push({ id: e.id, text: own.zh, type: usGroup.id });
    }
  }
  return out;
}

const HASH_RE = /#/g;
// 台服譯文裡還留著一整段英文句子(連續四個以上英文單字)= 只翻了一半:
// 「範圍內核心天賦也會賦予 #% Surpassing chance to Pierce a target」
const HALF_EN_RE = /(?:[A-Za-z']+\s+){3,}[A-Za-z']+/;
const PERCENT_RE = /#\s*%/g;
const countOf = (s, re) => (String(s ?? '').match(re) ?? []).length;

// 回傳 null 表示台服譯文可用,否則回傳退回原因代碼
function gateTwStat(enText, zhText, ambiguousId) {
  if (!zhText) return 'TW_MISSING';
  if (ambiguousId) return 'R1_AMBIGUOUS_ID';
  if (countOf(zhText, HASH_RE) !== countOf(enText, HASH_RE)) return 'R2_PLACEHOLDER_COUNT';
  if (countOf(zhText, PERCENT_RE) !== countOf(enText, PERCENT_RE)) return 'R3_PERCENT_SHAPE';
  if (!/[^\x00-\x7F]/.test(zhText)) return 'R4_UNTRANSLATED';
  if (HALF_EN_RE.test(zhText)) return 'R5_HALF_TRANSLATED';
  return null;
}

// { [statId]: { en, zh, src } }
//   en  = 國際服模板,結果列用它建擷取正則抓出實際數值(不可省:省了就
//         退回「數字→#」的脆弱比對,正負號與字面數字都會出錯)
//   zh  = 中文模板
//   src = 'tw' | 'ggpk',供診斷與稽核用
// 帶 option 的條目(星團珠寶、塗油等)刻意不收 —— 它們的 # 放的是選項
// 文字不是數值,擷取正則會抓錯;那類條目由 buildStatMap 逐選項展開處理。
function buildStatIdMap(usStats, twStats, ggpkStatMap = {}) {
  const map = {};
  const rejected = {};
  const twIndex = indexStatEntries(twStats);

  // R1:先掃一次,統計每個 id 對應幾種不同英文
  const enFormsById = new Map();
  for (const group of usStats?.result ?? []) {
    for (const entry of group.entries ?? []) {
      if (!entry?.id || !entry.text) continue;
      let set = enFormsById.get(entry.id);
      if (!set) enFormsById.set(entry.id, (set = new Set()));
      set.add(entry.text);
    }
  }

  for (const group of usStats?.result ?? []) {
    for (const entry of group.entries ?? []) {
      if (!entry?.id || !entry.text || entry.option?.options) continue;
      if (map[entry.id]) continue; // 同 id 多筆時第一筆為準(R1 已擋掉歧義的)
      const en = entry.text;
      const tw = twIndex.get(entry.id);
      const reason = gateTwStat(en, tw?.text, (enFormsById.get(entry.id)?.size ?? 1) > 1);
      if (!reason) {
        map[entry.id] = { en, zh: tw.text, src: 'tw' };
        continue;
      }
      rejected[reason] = (rejected[reason] ?? 0) + 1;
      const zh = ggpkStatMap[en] ?? ggpkStatMap[`${en} (Local)`];
      if (zh) map[entry.id] = { en, zh, src: 'ggpk' };
      // 兩源都沒有 → 不寫入,結果列保留英文(寧缺勿錯)
    }
  }
  return { map, rejected };
}

// ── 四個字典 ──
// translate.zh_TW.json:官網 UI 字串 1,760 條(繁中;源自 POE Trade zh)
// clusterJewel.json / passivesNotable.json:結果頁天賦卡名稱+描述(源自 POE Trade zh)
// ggpk.json:本機 Content.ggpk 抽出的官方繁中(詞綴種子 + 物品遞補 + 詞綴群組名),
//   另帶 legacyItems 區塊 = 原 translate.json(POE Trade zh)只剩 ggpk 沒有的物品名
//   (2026-09-08 併入,獨立區塊保留來源標記)
// ggpk2.json:PoE2 同型檔(statMap / items / uniques)
//
// 取得方式一律經 loadDict():遠端 → storage 快取 → 擴充內建。

// 單檔容錯:三層全滅時只讓那一個字典變空,其餘照常。
// ⚠ 遠端化之前這幾個呼叫**完全沒有錯誤處理**,任一失敗就讓整個 buildTranslation
// 回 { ok:false }。當時每個檔都在擴充包裡、失敗機率實質為零所以沒事;一旦多了
// 網路那一層,不補容錯等於把「必定成功」這個性質弄壞。
async function loadDictOr(file, empty, failed) {
  try {
    return await loadDict(file);
  } catch (err) {
    failed.add(file);
    dbg(`[PTM] 字典 ${file} 三層(遠端/快取/內建)全部失敗:`, err?.message ?? err);
    return empty;
  }
}

// ── ggpk 離線層:解析本機 Content.ggpk 取得的官方繁中(GGG 遊戲資料)──
// 由 tools/gen-ggpk-data.mjs 產生 data/ggpk.json;拿不到時回空集合,
// 只影響詞綴種子與物品遞補的覆蓋率,不影響建置流程。
// meta(遊戲版本、產生時間)一併帶出來給 popup 顯示 —— 以前讀進來就丟掉,
// 使用者無從得知手上這份遊戲資料是哪個版本抽的。
async function loadGgpk(failed, file = 'ggpk.json') {
  const g = await loadDictOr(file, null, failed);
  return {
    statMap: g?.statMap ?? {},
    items: g?.items ?? {},
    // PoE2 的字典多一張傳奇名表(見 translateItems 的 uCombo 註解);PoE1 沒有,回空的
    uniques: g?.uniques ?? {},
    // 承襲物品名(原 translate.json),只有 PoE1 的 ggpk.json 有;PoE2 回空表
    legacyItems: g?.legacyItems ?? {},
    // 詞綴群組名(Mods.Name)英→繁,結果卡右欄那一格用。目前只有 PoE1 的
    // ggpk.json 有(PoE2 走另一支管線),PoE2 拿到的是空表 → 那一格顯示英文。
    modNames: g?.modNames ?? {},
    // 天賦名(passiveskills.Name)英→繁,結果卡「天賦說明」區用;只有 PoE2 的 ggpk2.json 有
    passives: g?.passives ?? {},
    // 只能靠交易站編號認的詞綴:{ [id]: { en, zh, order? } }(見 applyStatById)。只有 ggpk2.json 有
    statById: g?.statById ?? {},
    meta: g?.meta ?? null,
  };
}



// 結果頁物品名/基底翻譯查表:英文 → 中文
// 結果列物品名查表:與 translateItems 同原則,以英文為準查字典,
// 不做任何位置對位(參數保留 usItems/twItems 以維持既有呼叫介面)。
function buildItemMap(_usItems, _twItems, fallbackItems = {}) {
  return { ...fallbackItems };
}

// 結果列的傳奇名查表。與 buildItemMap 分開的理由同 uCombo(Briarpatch)。
function buildUniqueMap(ggpkUniques = {}) {
  return { ...ggpkUniques };
}

// 供離線測試腳本驗證對照邏輯用,執行期不使用
export const _test = {
  looksEnglish,
  cleanTwStats,
  translateStats,
  translateItems,
  translateStatic,
  translateFilters,
  makeUniqueZh,
  buildStatMap,
  buildPassiveMap,
  addLineTrimAliases,
  buildStatIdMap,
  gateTwStat,
  bridgeTwStats,
  composePrefixTwStats,
  applyStatById,
  statSuffix,
  buildItemMap,
  buildUniqueMap,
  mergeFallbackItems,
  mergeOfficialItems,
  normalizeBaseName,
  indexTwVariants,
  GAMES,
};

// 每款遊戲各一個進行中的建置(同 game 去重),但**跨 game 串成一條鏈** ——
// 字典來源 session(resetDictStatus)是全域單例,兩份同時跑會互相蓋掉來源記錄。
const building = new Map();
let buildChain = Promise.resolve();

// 兩階段建置:
// 第一階段「內建字典」不需網路、必定成功 —— UI 字串、物品名、天賦卡立即可用;
// 第二階段「官方 API」best-effort(連不上退遠端快照)—— 提供詞綴/篩選器 lscache 資料與
// 台服官方用語強化,失敗只降級不影響第一階段成果。
export function buildTranslation(game = 'poe1') {
  if (!GAMES[game]) return Promise.resolve({ ok: false, error: `unknown game: ${game}` });
  // ⚠ 中央守門:所有觸發點(安裝、bootstrap、popup、側邊欄)都經過這裡。
  //   English 介面或關閉翻譯時**一個中文字典、一個台服請求都不發**(使用者 2026-09-21 裁定)。
  return chineseDataAllowed().then((allowed) =>
    allowed ? startBuild(game) : { ok: false, game, skipped: true, error: 'translation disabled' }
  );
}

// 只有「使用者選了中文介面 + 交易站翻譯開著」才建中文資料。
// ⚠ uiLang 沒有值 = 新安裝還沒選語言(使用者 2026-09-21 裁定:不自動判斷,由使用者自己選)
//   → 也不建。舊使用者在更新時由 background.js onInstalled 補成 'zh',不受影響。
export async function chineseDataAllowed() {
  const { language, uiLang } = await chrome.storage.local.get(['language', 'uiLang']);
  // 與 shared/i18n.js 的 effectiveUiLang 同一條規則:沒有 uiLang 但有 language = 舊使用者 = 中文
  const ui = /^(zh|en|pt|ru|th|de|fr|es|ja)$/.test(uiLang) ? uiLang : language !== undefined ? 'zh' : undefined;
  return ui === 'zh' && (language ?? 'zh_tw') === 'zh_tw';
}

// 切到 English 時把中文資料整批清掉(使用者 2026-09-21 要求:選過中文再改 English → 清理)。
// 清的是翻譯建置產物、天賦卡、遠端字典快取與來源狀態;**PoB 用的純英文 stat 索引留著**
// (它不含中文,English 照樣要用)。官網頁面的 lscache 覆寫由 bootstrap.js 在下次開頁時清。
export async function purgeChineseData() {
  const keys = [
    ...GAME_IDS.flatMap((id) => Object.values(GAMES[id].store)),
    'passives',
    'statGroups',
    'dictStatus',
    'siteNamesChecked', // pobb.in / poe.ninja 名稱表的確認時間(名稱表本身是遠端字典快取,由 clearDictCache 清)
    'siteLeagues', // pobb.in / poe.ninja 看過的聯盟名(不翻用,content/site-zh.js)
    // 篩選列階級表的確認時間。階級表本身不是中文資料(只有 stat id 與數值,English 介面照樣可用,見 bg/tiers.js),
    // 但它的快取在 DICT_STORAGE_KEYS 裡、會被下面的 clearDictCache 一併清掉 —— 確認時間跟著清,下次開交易站重抓
    'tierLaddersChecked',
  ];
  await chrome.storage.local.remove(keys);
  await clearDictCache();
  return { ok: true, removed: keys.length };
}

function startBuild(game) {
  if (building.has(game)) return building.get(game);
  const p = buildChain.then(() => buildOne(game)).finally(() => building.delete(game));
  buildChain = p.then(() => {}, () => {});
  building.set(game, p);
  p.then((r) => { if (r?.ok) return prebuildOthers(game); }).catch(() => {});
  return p;
}

// 一款建好就順手把還沒建過的另一款也建起來,第一次點過去時資料已經在,不必現等。
// (2026-08-26 原裁定只建開過的那款以省流量;使用者 2026-12-12 要求不得有任何延遲,改為預建。
//  只建「從沒建過」的,之後的更新仍依實際開過的款。)
async function prebuildOthers(game) {
  for (const id of GAME_IDS) {
    if (id === game) continue;
    const key = GAMES[id].store.updated;
    if (!(await chrome.storage.local.get(key))[key]) await buildTranslation(id);
  }
}

async function buildOne(game) {
  const CFG = GAMES[game];
  const K = CFG.store;
  const tag = CFG.label;
  try {
    // ── 第一階段:字典(遠端 → 快取 → 內建)──
    resetDictStatus();
    await chrome.storage.local.set({
      [K.buildStatus]: { state: 'building', msg: `載入 ${tag} 翻譯字典…`, at: Date.now() },
    });
    const dictFailed = new Set();
    // ⚠ PoE2 沒有天賦卡(星團珠寶/塗油是 PoE1 的東西,PoE2 結果列根本沒有
    //   `.notableProperty`),那兩份字典不載入;物品名由 ggpk2.items/uniques 負責。
    //   translate.zh_TW.json 兩款共用當介面字串的底。
    const [bundledUI, clusterJewel, passivesNotable, ggpk] =
      await Promise.all([
        loadDictOr('translate.zh_TW.json', {}, dictFailed),
        CFG.passives ? loadDictOr('clusterJewel.json', {}, dictFailed) : Promise.resolve({}),
        CFG.passives ? loadDictOr('passivesNotable.json', {}, dictFailed) : Promise.resolve({}),
        loadGgpk(dictFailed, CFG.ggpkDict),
      ]);
    // 遊戲版本是 per-game 的:寫自己那份時要把另一款的欄位原樣帶過去,
    // 否則建完 PoE2 就會把 popup 上的 PoE1 遊戲資料版本抹掉。
    const { dictStatus: prevStatus = {} } = await chrome.storage.local.get('dictStatus');
    const verFields =
      game === 'poe1'
        ? {
            gameVersion: ggpk.meta?.game_version ?? null,
            gameDataGeneratedAt: ggpk.meta?.generated_at ?? null,
            gameVersion2: prevStatus.gameVersion2 ?? null,
            gameDataGeneratedAt2: prevStatus.gameDataGeneratedAt2 ?? null,
          }
        : {
            gameVersion2: ggpk.meta?.game_version ?? null,
            gameDataGeneratedAt2: ggpk.meta?.generated_at ?? null,
            gameVersion: prevStatus.gameVersion ?? null,
            gameDataGeneratedAt: prevStatus.gameDataGeneratedAt ?? null,
          };
    const dictStatus = await saveDictStatus({
      failed: [...dictFailed],
      lastBuiltGame: game,
      ...verFields,
    });
    dbg(
      `[PTM/${tag}] 字典來源:遠端 ${dictStatus.counts.remote}、快取 ${dictStatus.counts.cache}、` +
        `內建 ${dictStatus.counts.bundled}` +
        (dictStatus.indexVersion != null ? `(遠端索引 v${dictStatus.indexVersion})` : '') +
        (dictFailed.size ? `;取得失敗:${[...dictFailed].join('、')}` : '')
    );

    // 第一階段的物品表:遊戲檔 items + 承襲字典 legacyItems(皆在 ggpk.json 裡),
    // 值補成「中文 (English)」。以前只有 translate.json 那 4,636 條,現在 8,000 餘條。
    const itemMapBundled = mergeOfficialItems(ggpk.legacyItems, ggpk.items);
    // 只在資料不存在時寫入(首次啟動);重建時不可用純內建版本降級掉上一輪
    // 第二階段已成功的完整資料
    const existing = await chrome.storage.local.get([
      K.itemMap, K.uiExtra, K.statMap, K.updated, 'passives',
    ]);
    const stageOne = {
      [K.buildStatus]: {
        state: 'building',
        msg: `${tag} 字典已載入(物品 ${Object.keys(itemMapBundled).length}、UI ${Object.keys(bundledUI).length}),更新官方資料中…`,
        at: Date.now(),
      },
    };
    // 天賦卡:兩份都拿得到才覆寫。任一份失敗時若已有舊資料就原封不動 ——
    // 失敗路徑不得產出比現況差的狀態。
    // ⚠ `passives` 是**兩款共用的 storage 鍵**,而且只有 PoE1 有 —— PoE2 的建置
    //   一律不碰它,碰了會把 PoE1 的天賦卡資料寫成空的。
    if (CFG.passives) {
      const passivesOk =
        !dictFailed.has('clusterJewel.json') && !dictFailed.has('passivesNotable.json');
      if (passivesOk || !existing.passives) {
        stageOne.passives = { clusterJewel, passivesNotable };
      }
    }
    if (!existing[K.itemMap]) stageOne[K.itemMap] = itemMapBundled;
    if (!existing[K.uiExtra]) stageOne[K.uiExtra] = bundledUI;
    // ggpk 詞綴種子:讓詞綴翻譯離線即可用;第二階段成功時被官方值覆蓋
    if (!existing[K.statMap] && Object.keys(ggpk.statMap).length) {
      stageOne[K.statMap] = ggpk.statMap;
    }
    if (!existing[K.updated]) stageOne[K.updated] = Date.now();
    await chrome.storage.local.set(stageOne);

    // ── 第二階段:官方雙服 API(失敗不影響內建字典)──
    // 分項容錯:美服(英文基準)必須成功,否則整段降級;台服單獨失敗
    // 只影響中文覆蓋率 —— 新賽季物品仍以最新美服資料入庫(英文可搜),
    // 不因台服尚未更新而整批沿用舊快照(否則新物品從官網下拉消失)。
    try {
      dbg(`[PTM/${tag}] build:抓取官方雙服 API…`);
      const [usRes, twRes] = await Promise.allSettled([
        fetchAll(CFG.api.us),
        fetchAll(CFG.api.tw),
      ]);
      const degraded = [];

      // 官方 API 連不上時改吃遠端快照。快照與 API 回應同形狀,所以換完之後
      // 底下那一整段建置邏輯完全不必知道資料是哪來的。
      // ⚠ 兩服分開退:台服拿不到只影響中文覆蓋率,不該讓它把英文基準一起拖下水。
      const snapNote = (snap) =>
        snap.generatedAt ? `遠端快照(${String(snap.generatedAt).slice(0, 10)})` : '遠端快照';
      let us = usRes.status === 'fulfilled' ? usRes.value : null;
      if (!us) {
        const snap = await loadApiSnapshot(CFG.snapshot.us);
        if (!snap) throw usRes.reason; // 快照也沒有 → 英文基準真的沒了,整段降級
        us = snap;
        degraded.push(`美服 API 連不上,改用${snapNote(snap)}`);
      }
      let tw = twRes.status === 'fulfilled' ? twRes.value : null;
      if (!tw) {
        const snap = await loadApiSnapshot(CFG.snapshot.tw);
        if (snap) {
          tw = snap;
          degraded.push(`台服 API 連不上,改用${snapNote(snap)}`);
        } else {
          degraded.push(`台服 API(${String(twRes.reason?.message ?? twRes.reason)})`);
        }
      }
      for (const f of dictFailed) degraded.push(`字典 ${f}`);
      if (degraded.length) {
        dbg(`[PTM/${tag}] build:部分來源失敗,以遞補字典補中文:`, degraded.join('、'));
      }

      // 英文基準語言健檢:stats 異常時只降級 stats 一項,items/static/filters
      // 照常更新(與上方分項容錯同精神)
      const statsUsable = looksEnglish(us.stats);
      if (!statsUsable) degraded.push('官方英文詞綴資料異常(非英文)');

      // ── 跨群橋接(只有需要的遊戲才開,見 bridgeTwStats 的註解)──
      let twStats = cleanTwStats(tw?.stats);
      if (CFG.bridgeStats && statsUsable && twStats) {
        const bridged = bridgeTwStats(us.stats, twStats);
        twStats = bridged.stats;
        dbg(
          `[PTM/${tag}] build:跨群橋接 採用 ${bridged.counts.adopted}、` +
            `英文不符退回 ${bridged.counts.rejectedEn}、無候選 ${bridged.counts.noCandidate}、` +
            `選項型跳過 ${bridged.counts.skippedOption}`
        );
      }

      // ── 前綴組合(命定 / 範圍天賦也會賦予;PoE1 沒有這些前綴,等於空轉)──
      if (statsUsable && twStats) {
        const composed = composePrefixTwStats(us.stats, twStats);
        twStats = composed.stats;
        dbg(
          `[PTM/${tag}] build:前綴組合 採用 ${composed.counts.adopted}、` +
            `內層無譯文 ${composed.counts.noInner}、選項型跳過 ${composed.counts.skippedOption}`
        );
      }

      // 天賦名表要用套 statById 之前的(兩個天賦同名時,名稱表沒有編號可分,維持台服那一個)
      const twStatsByName = twStats;
      if (statsUsable && twStats) twStats = applyStatById(us.stats, twStats, ggpk.statById);

      const prev =
        statsUsable && !dictFailed.size
          ? {}
          : await chrome.storage.local.get([
              K.translation, K.statMap, K.statIdMap, K.itemMap, K.uniqueMap, K.uiExtra, K.passiveMap,
            ]);

      // 字典降級時不得用縮水的結果蓋掉上一輪的完整資料;但如果從來沒有過舊值,
      // 就照寫這一份(英文仍搜得到,比整個沒有好)。與上面 stats 的處理同一條規則。
      const keep = (ok, fresh, old) => (ok || old === undefined ? fresh : old);
      // 物品字典兩款都在各自的 ggpk 檔裡(PoE1 ggpk.json 含 legacyItems,PoE2 ggpk2.json)
      const itemsDictOk = !dictFailed.has(CFG.ggpkDict);
      const uiDictOk = !dictFailed.has('translate.zh_TW.json');

      const fallbackItems = mergeFallbackItems(ggpk.legacyItems, ggpk.items);
      const officialItems = mergeOfficialItems(ggpk.legacyItems, ggpk.items);
      const translatedItems = keep(
        itemsDictOk,
        translateItems(us.items, tw?.items, fallbackItems, officialItems, ggpk.items, ggpk.uniques),
        prev[K.translation]?.items
      );
      const translation = {
        items: translatedItems,
        static: translateStatic(us.static, tw?.static),
        // 傳奇物品下拉(完成地圖獎勵等)要用翻譯後的 items 與傳奇名字典展開,見 expandKnownItem
        filters: translateFilters(us.filters, tw?.filters, {
          items: translatedItems,
          uniqueZh: makeUniqueZh({ ggpk, officialItems, fallbackItems, prevFilters: prev[K.translation]?.filters }),
        }),
      };
      // stats 不可用時沿用上次成功的快照;從未成功過就整個不寫,
      // bootstrap 便不覆寫官網的 stats 快取,官網用自己的資料
      const prevStats = prev[K.translation]?.stats;
      if (statsUsable) translation.stats = translateStats(us.stats, twStats, ggpk.statMap);
      else if (prevStats) translation.stats = prevStats;
      // ggpk 種子墊底,官方 trade API 值(台服現行用語)同 key 覆蓋
      const statMap = statsUsable
        ? { ...ggpk.statMap, ...buildStatMap(us.stats, twStats) }
        : { ...ggpk.statMap, ...(prev[K.statMap] ?? {}) };
      addLineTrimAliases(statMap);
      // 結果列的主要查表(依官方 stat id);英文基準異常時沿用上次的,
      // 絕不用汙染的英文重建 —— 那會讓 R2/R3 守門全數誤判
      let statIdMap = prev[K.statIdMap] ?? {};
      let idRejected = null;
      if (statsUsable) {
        const built = buildStatIdMap(us.stats, twStats, ggpk.statMap);
        statIdMap = built.map;
        for (const [id, own] of Object.entries(ggpk.statById)) {
          if (own.order && statIdMap[id]?.zh === own.zh) statIdMap[id].order = own.order;
        }
        idRejected = built.rejected;
      }
      const itemMap = keep(
        itemsDictOk,
        buildItemMap(us.items, tw?.items, fallbackItems),
        prev[K.itemMap]
      );
      const uniqueMap = keep(itemsDictOk, buildUniqueMap(ggpk.uniques), prev[K.uniqueMap]);
      // 天賦名:台服 trade2 為準、遊戲檔墊底;stats 不可用時沿用上次(沒有上次就只有遊戲檔)
      const passiveMap = statsUsable
        ? buildPassiveMap(us.stats, twStatsByName, ggpk.passives).map
        : (prev[K.passiveMap] ?? ggpk.passives);
      // 內建繁中字典優先。
      // 介面字串只剩內建的 translate.zh_TW.json(兩款共用);社群層已於 2026-09-08 移除
      const uiExtra = keep(uiDictOk, { ...bundledUI }, prev[K.uiExtra]);
      const updated = Date.now();
      const doneMsg =
        `${tag} 完成:詞綴 ${Object.keys(statMap).length} 條、物品 ${Object.keys(itemMap).length} 條、UI ${Object.keys(uiExtra).length} 條` +
        (degraded.length ? `(部分來源失敗:${degraded.join('、')})` : '') +
        (statsUsable ? '' : `;詞綴下拉${prevStats ? '沿用前次資料' : '暫用官網原文'}`);
      if (idRejected) {
        dbg(
          `[PTM/${tag}] build:詞綴 id 對照表`,
          Object.keys(statIdMap).length,
          '條;退回原因',
          idRejected
        );
      }
      await chrome.storage.local.set({
        [K.translation]: translation,
        [K.statMap]: statMap,
        [K.statIdMap]: statIdMap,
        [K.itemMap]: itemMap,
        [K.uniqueMap]: uniqueMap,
        [K.uiExtra]: uiExtra,
        // 純內建字典,不受官方 API 成敗影響,所以不走 keep()
        [K.modNames]: ggpk.modNames,
        [K.passiveMap]: passiveMap,
        [K.updated]: updated,
        [K.buildStatus]: { state: 'done', msg: doneMsg, at: updated },
      });
      dbg(`[PTM/${tag}] build:`, doneMsg);
      return { ok: true, game, updated, degraded: degraded.length ? degraded : undefined };
    } catch (apiErr) {
      // 如實揭露降級範圍:曾成功建置過 → 沿用舊官方資料;從未成功 → 詞綴暫不可用
      const prevTranslation = (await chrome.storage.local.get(K.translation))[K.translation];
      const scope = prevTranslation
        ? '沿用上次成功的官方資料'
        : Object.keys(ggpk.statMap).length
          ? '詞綴改用本機遊戲檔字典,篩選器翻譯暫不可用(字典的物品/UI/天賦卡翻譯不受影響)'
          : '詞綴與篩選器翻譯暫不可用(字典的物品/UI/天賦卡翻譯不受影響)';
      // ⚠ 字典的降級也要在這條路徑講出來。第二階段失敗時原本只報「官方資料更新
      // 失敗」,字典缺了哪幾份完全不見 —— 有 fallback 的地方,缺口本來就安靜,
      // 再被另一個錯誤蓋掉就徹底查不到了。
      const dictNote = dictFailed.size ? `;字典取得失敗:${[...dictFailed].join('、')}` : '';
      // 原本這裡直接印 apiErr.message,使用者只看得到「Failed to fetch」,
      // 既不知道發生什麼事也無從自救。改成可據以行動的說明。
      const failMsg = `${tag} 官方資料更新失敗,${scope}:${await diagnoseApiFailure(apiErr)}${dictNote}`;
      dbg(`[PTM/${tag}] build:`, failMsg);
      await chrome.storage.local.set({
        [K.buildStatus]: { state: 'done', msg: failMsg, at: Date.now() },
      });
      return { ok: true, game, partial: true };
    }
  } catch (err) {
    await chrome.storage.local.set({
      [K.buildStatus]: { state: 'error', msg: String(err?.message ?? err), at: Date.now() },
    });
    return { ok: false, game, error: String(err?.message ?? err) };
  }
}

// ── PoB 匯入用的純英文 stat 索引 ──
// PoB 匯入只需要「官方 id ↔ 英文模板」,原本借用中文建置產出的 statIdMap —— 那份只收
// 有中文的條目,而且依賴台服 API,English 介面與台服站都拿不到。這裡只抓國際服的
// stats 端點,**不讀任何中文字典、不連台服**。形狀與 statIdMap 相同({ id: { en } }),
// pob-import.js 的 buildStatIndex 直接吃。
const EN_INDEX_TTL = 6 * 60 * 60 * 1000;

export function buildEnStatIndex(usStats) {
  const map = {};
  for (const group of usStats?.result ?? []) {
    for (const entry of group.entries ?? []) {
      // 與 buildStatIdMap 同一套取捨:帶選項的(option.options)不收、同 id 第一筆為準
      if (!entry?.id || !entry.text || entry.option?.options) continue;
      if (!map[entry.id]) map[entry.id] = { en: entry.text };
    }
  }
  return map;
}

async function ensureEnStatIndex(game) {
  const CFG = GAMES[game];
  if (!CFG) return { ok: false, error: `unknown game: ${game}` };
  const key = CFG.enStatIndex;
  const cur = (await chrome.storage.local.get(key))[key];
  if (cur?.at && Date.now() - cur.at < EN_INDEX_TTL && Object.keys(cur.map ?? {}).length) {
    return { ok: true, key, cached: true };
  }
  let stats = null;
  try {
    stats = await fetchKind(CFG.api.us, 'stats');
  } catch (err) {
    // 國際服 API 被擋 → 退遠端的**英文**快照(api-us.json,純官方英文回應)
    stats = (await loadApiSnapshot(CFG.snapshot.us))?.stats ?? null;
    if (!stats) {
      // 過期的舊索引總比沒有好
      if (Object.keys(cur?.map ?? {}).length) return { ok: true, key, stale: true };
      return { ok: false, error: String(err?.message ?? err) };
    }
  }
  const map = buildEnStatIndex(stats);
  await chrome.storage.local.set({ [key]: { at: Date.now(), map } });
  return { ok: true, key };
}

export async function handleTranslationMessage(msg) {
  switch (msg.t) {
    case 'translation:purgeZh':
      return purgeChineseData();
    case 'translation:enStatIndex':
      return ensureEnStatIndex(msg.game ?? 'poe1');
    case 'translation:build':
      // 呼叫端(bootstrap.js / background.js / popup)一律帶 game;
      // 沒帶就是舊訊息,當 PoE1
      return buildTranslation(msg.game ?? 'poe1');
    case 'translation:status': {
      // popup 顯示的是「這台裝置的整體狀態」,兩款都要看得到。
      // ⚠ 舊欄位(buildStatus/updated)保持原樣回傳,既有版面不必動;
      //   兩款的細節走 games 這個新欄位。
      const keys = [
        'dictStatus',
        ...allStoreKeys().filter((k) => /buildStatus|updated|lscacheError/.test(k)),
      ];
      const all = await chrome.storage.local.get(keys);
      const games = {};
      for (const id of GAME_IDS) {
        const K = GAMES[id].store;
        games[id] = {
          label: GAMES[id].label,
          buildStatus: all[K.buildStatus] ?? null,
          updated: all[K.updated] ?? null,
          // 建置成功但 lscache 寫不進頁面(localStorage 5 MB 配額爆掉)。
          // 這種情況下「建置完成」是真的,下拉卻還是英文 —— 不講出來使用者
          // 只會覺得擴充壞了。
          lscacheError: all[K.lscacheError] ?? null,
        };
      }
      return {
        buildStatus: games.poe1.buildStatus,
        updated: games.poe1.updated,
        dictStatus: all.dictStatus ?? null,
        games,
      };
    }
    case 'translation:clear': {
      // 沒指定 game 就是兩款一起清(popup 的「清除快取」)
      const targets = msg.game ? [msg.game] : GAME_IDS;
      const keys = targets.flatMap((id) => [...Object.values(GAMES[id].store), GAMES[id].enStatIndex]);
      // statGroups 是 0.3.x 合併選單的產物,功能移除後一併清掉舊資料;
      // passives 是 PoE1 專屬的共用鍵
      if (targets.includes('poe1')) keys.push('passives', 'statGroups');
      await chrome.storage.local.remove(keys);
      // 字典快取一併清掉:使用者按「清除快取」就是要重新拉一份,留著下載好的
      // 舊字典等於清了一半
      if (!msg.game) await clearDictCache();
      return { ok: true };
    }
    default:
      return null;
  }
}
