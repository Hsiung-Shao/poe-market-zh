// MAIN world / document_start:走訪官網 Vue 元件樹的共用小工具(page/stat-search.js、page/mod-filter.js 共用)。
//
// ── 為什麼需要這支 ──
// 以前兩支檔都從 `window.app` 進入元件樹,再走 `$children`(Vue 2,或 Vue 3 compat 模式)。
// 2026-12 活站實測:官網不再把根實例掛到 `window.app`,`window.app` 變成瀏覽器 id 具名存取拿到的
// `<div id="app">` 元素;Vue 3 實例也沒有 `$children`。結果是下拉模糊搜尋、結果列「加入篩選」、
// 階級選單填值、導覽示範、大量賣家自動載入全部靜默失效(找不到元件 → 一律當作「結構不符」不啟用)。
//
// 現在的進入點(依序,全部收集、去重):
//   1. `window.app` —— 只在它真的是 Vue 實例(不是 DOM 元素)時才用,保留舊版 / 台服相容
//   2. Vue 3:`createApp().mount(el)` 會在容器加上 `data-v-app` 屬性,容器的 `_vnode.component.proxy`
//      就是根實例(production 也有;實測 `#trade`)
//   3. Vue 2 沒有 window.app 時:`#app` / `#trade` 元素上的 `__vue__`
// 子元件:有 `$children` 陣列就用它(Vue 2 / compat);否則從內部實例 `$.subTree` 的 vnode 樹往下找,
// 碰到元件 vnode 就收它的 proxy(無 proxy 的函式型元件直接穿過去看它的 subTree)。
// 任何例外都當作「沒有」,呼叫端本來就會靜默不啟用。

(() => {
  if (window.__ptmVue) return;

  const isNode = (v) => typeof Node !== 'undefined' && v instanceof Node;
  const isVm = (v) => !!v && typeof v === 'object' && !isNode(v) && ('$children' in v || '$' in v || '$el' in v);

  function roots() {
    const out = [];
    const add = (v) => { if (isVm(v) && !out.includes(v)) out.push(v); };
    try { add(window.app); } catch (_) { /* 取值失敗就跳過 */ }
    try {
      for (const el of document.querySelectorAll('[data-v-app]')) add(el._vnode?.component?.proxy);
    } catch (_) { /* 同上 */ }
    try {
      for (const id of ['app', 'trade']) add(document.getElementById(id)?.__vue__?.$root);
    } catch (_) { /* 同上 */ }
    return out;
  }

  // 上限防呆:vnode 樹再大也不會無止境走下去
  const VNODE_LIMIT = 50000;
  function childrenOf(vm) {
    let kids;
    try { kids = vm?.$children; } catch (_) { kids = null; }
    if (Array.isArray(kids)) return kids;
    let inst;
    try { inst = vm?.$; } catch (_) { inst = null; }
    if (!inst || typeof inst !== 'object') return [];
    const out = [];
    const stack = [inst.subTree];
    let n = 0;
    while (stack.length && n++ < VNODE_LIMIT) {
      const v = stack.pop();
      if (!v || typeof v !== 'object') continue;
      const c = v.component;
      if (c && typeof c === 'object') {
        if (c.proxy) out.push(c.proxy);
        else stack.push(c.subTree);
        continue;
      }
      if (v.suspense) stack.push(v.suspense.activeBranch);
      // 反向推入,彈出時才是文件順序(跟 Vue 2 $children 一樣由上而下)
      if (Array.isArray(v.children)) for (let i = v.children.length - 1; i >= 0; i--) stack.push(v.children[i]);
    }
    return out;
  }

  // 深度優先走訪所有根;fn 回傳 true = 找到了、整個停下
  function walk(fn, maxDepth = 60) {
    const seen = new Set();
    let stop = false;
    const visit = (vm, d) => {
      if (stop || !vm || seen.has(vm) || d > maxDepth) return;
      seen.add(vm);
      if (fn(vm, d) === true) { stop = true; return; }
      for (const c of childrenOf(vm)) visit(c, d + 1);
    };
    for (const r of roots()) {
      try { visit(r, 0); } catch (_) { /* 結構不符就當沒找到 */ }
      if (stop) break;
    }
  }

  // 交易 App 的 Vuex store(Vue 2 / Vue 3 的 proxy 都能直接讀 $store)
  function store() {
    for (const r of roots()) {
      try {
        const s = r.$store;
        if (s?.state) return s;
      } catch (_) { /* 下一個 */ }
    }
    return null;
  }

  window.__ptmVue = { roots, childrenOf, walk, store };
})();
