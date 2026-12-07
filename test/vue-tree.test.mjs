// 官網元件樹的進入點:2026-12 官網不再把根實例掛到 window.app(window.app 變成 <div id="app"> 元素),
// 下拉模糊搜尋、結果列加入篩選、階級選單填值因此全部靜默失效。這裡用最小的假 Vue 3 / Vue 2 樹鎖住:
//   · Vue 3:從 [data-v-app] 容器的 _vnode.component.proxy 進入,沿 $.subTree 找子元件
//   · Vue 2:window.app 是真的實例時照舊走 $children
// 執行:node --test test/vue-tree.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const read = (p) => fs.readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf-8');
const SRC = {
  tree: read('page/vue-tree.js'),
  search: read('page/stat-search.js'),
  filter: read('page/mod-filter.js'),
};

// ── 最小假 DOM ──
class Node {}
class Element extends Node {
  constructor(cls = '') {
    super();
    this.attrs = new Map();
    this.dataset = {};
    this.className = cls;
    this.classList = { contains: (c) => this.className.split(/\s+/).includes(c) };
    this.parent = null;
  }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  closest(sel) {
    const cls = sel.replace(/^\./, '');
    for (let e = this; e; e = e.parent) if (e.classList.contains(cls)) return e;
    return null;
  }
}
class HTMLElement extends Element {}

// ── 假 Vue 3:元件 = { proxy, subTree, ctx };proxy 上有 $、$el 與 props/方法 ──
function comp(fields = {}, el = new HTMLElement(), kids = [], name = '') {
  const inst = { ctx: {}, type: { name } };
  const proxy = { $: inst, $el: el, $options: { name }, ...fields };
  inst.proxy = proxy;
  inst.subTree = { el, children: kids.map((k) => (k.$ ? { component: k.$ } : k)) };
  return proxy;
}
// 無 proxy 的函式型元件:要能穿過去
const functional = (kids) => ({ component: { proxy: null, subTree: { children: kids.map((k) => ({ component: k.$ })) } } });

// vue-multiselect:filteredOptions 是 ctx 上 configurable 的 getter(與活站相同),原生 = 連續子字串
function multiselect(options) {
  const el = new HTMLElement('multiselect');
  const input = new HTMLElement('multiselect__input');
  input.parent = el;
  const p = comp({ search: '', isOpen: false, options }, el, [], 'vue-multiselect');
  Object.defineProperty(p.$.ctx, 'filteredOptions', {
    configurable: true,
    enumerable: true,
    get() { return p.options.filter((o) => o.toLowerCase().includes(String(p.search).toLowerCase())); },
  });
  Object.defineProperty(p, 'filteredOptions', { get: () => p.$.ctx.filteredOptions });
  return { p, el, input };
}

function load({ legacy = false } = {}) {
  const LABELS = ['增加 #% 移動速度 (#% increased Movement Speed)', '+# 最大生命 (+# to maximum Life)', '+#% 火焰抗性 (+#% to Fire Resistance)'];
  const ms = multiselect(LABELS);
  const statEntry = { id: 'explicit.stat_3299347043', text: '+# to maximum Life' };
  const rowEl = new HTMLElement('filter');
  const row = comp({ filter: { id: statEntry.id }, index: 0 }, rowEl);
  const calls = [];
  const group = comp({
    group: { id: 0, type: 'and' },
    state: { filters: [{ id: statEntry.id }] },
    availableOptions: [{ entries: [statEntry] }],
    selectFilter: (e) => calls.push(['select', e.id]),
    removeFilter: () => {},
    updateFilter: (i, v) => calls.push(['update', i, v]),
    $refs: { search: ms.p },
  }, new HTMLElement(), [ms.p, comp({}, new HTMLElement(), [row], 'TransitionGroup')]);
  const panel = comp({ selectStatGroup: () => {} }, new HTMLElement(), [functional([group])]);
  const store = {
    state: { persistent: { stats: [{ filters: [{ id: statEntry.id }] }], filters: {}, type: '' }, transient: { search: { active: { live: false } } } },
    subscribe() {},
  };
  const rootProxy = comp({ $store: store }, new HTMLElement(), [panel], 'App');

  const docEl = new HTMLElement();
  const listeners = { doc: {}, win: {} };
  const container = new HTMLElement();
  container._vnode = { component: rootProxy.$ };
  const appDiv = new HTMLElement(); // window.app 在新官網是 <div id="app">
  const document = {
    documentElement: docEl,
    addEventListener: (t, fn) => ((listeners.doc[t] ??= []).push(fn)),
    querySelectorAll: (sel) => (sel === '[data-v-app]' && !legacy ? [container] : []),
    querySelector: () => null,
    getElementById: () => null,
  };
  let app = appDiv;
  if (legacy) {
    // Vue 2:實例直接掛 window.app,子元件在 $children
    const v2 = (o, kids = []) => Object.assign(o, { $children: kids });
    const g2 = v2({ ...group }, [ms.p, v2({ ...row })]);
    delete g2.$;
    app = v2({ $store: store, $el: new HTMLElement() }, [v2({ selectStatGroup() {} }, [g2])]);
    ms.p.$children = [];
  }
  const ls = new Map([['ptm-ui-mode', 'zh']]);
  const window = {
    app,
    addEventListener: (t, fn) => ((listeners.win[t] ??= []).push(fn)),
    postMessage: () => {},
  };
  const ctx = vm.createContext({
    window, document, Node, Element, HTMLElement, console: { info() {}, warn() {}, log() {} },
    localStorage: { getItem: (k) => ls.get(k) ?? null },
    location: { origin: 'https://www.pathofexile.com' },
    setTimeout: () => 0,
  });
  window.window = window;
  vm.runInContext(SRC.tree, ctx);
  vm.runInContext(SRC.search, ctx);
  vm.runInContext(SRC.filter, ctx);
  const focus = (target) => listeners.doc.focusin.forEach((fn) => fn({ target }));
  return { window, ms, group, row, rowEl, docEl, calls, focus, store };
}

test('Vue 3:window.app 是 DOM 元素時,仍從 [data-v-app] 容器找到下拉實例', () => {
  const t = load();
  assert.ok(t.window.app instanceof Node, '前提:window.app 是元素');
  assert.equal(t.window.__ptmSearch.vmOf(t.ms.el), t.ms.p);
});

test('Vue 3:focusin 掛上 patch 後,「移速」補出「移動速度」(原生子字串比對零命中)', () => {
  const t = load();
  t.ms.p.search = '移速';
  assert.equal(t.ms.p.$.ctx.filteredOptions.length, 0, '前提:原生零命中');
  t.focus(t.ms.input);
  const out = t.ms.p.$.ctx.filteredOptions;
  assert.ok(out.some((o) => typeof o === 'string' && o.includes('移動速度')), JSON.stringify(out));
});

test('Vue 3:多關鍵字(不連續、不限順序)也補得出來', () => {
  const t = load();
  t.focus(t.ms.input);
  t.ms.p.search = 'fire resistance';
  assert.ok(t.ms.p.$.ctx.filteredOptions.some((o) => String(o).includes('Fire Resistance')));
  t.ms.p.search = 'life maximum';
  assert.ok(t.ms.p.$.ctx.filteredOptions.some((o) => String(o).includes('maximum Life')));
});

test('Vue 3:mod-filter 找得到群組 / 面板,穿過包裝元件找到篩選列,能加入篩選與填值', async () => {
  const t = load();
  const MF = t.window.__pmzModFilter;
  const { groups, panel } = MF.findVms();
  assert.equal(groups.length, 1);
  assert.ok(panel);
  assert.equal(MF.refreshReady(), true);
  assert.equal(t.docEl.dataset.pmzFilterReady, '1');
  const rows = MF.rowsOf(t.group);
  assert.equal(rows.length, 1);
  assert.equal(rows[0], t.row);
  assert.equal(MF.annotateFilters(), 1);
  assert.equal(t.rowEl.getAttribute('data-pmz-stat-id'), 'explicit.stat_3299347043');
  assert.equal(t.rowEl.getAttribute('data-pmz-gi'), '0');
  const r = await MF.addStatFilter('explicit.stat_3299347043', false);
  assert.equal(r.ok, true);
  assert.equal(MF.setFilterValue({ statId: 'explicit.stat_3299347043', gi: 0, fi: 0, min: 80 }).ok, true);
  assert.equal(JSON.stringify(t.calls), JSON.stringify([['select', 'explicit.stat_3299347043'], ['update', 0, { min: 80 }]]));
  assert.notEqual(MF.resultsStep({}).why, 'noApp');
});

test('Vue 2 舊版:window.app 是實例時照舊走 $children', () => {
  const t = load({ legacy: true });
  const MF = t.window.__pmzModFilter;
  assert.equal(MF.findVms().groups.length, 1);
  assert.equal(MF.annotateFilters(), 1);
  assert.equal(t.window.__ptmVue.store(), t.store);
});

test('兩支 MAIN world 檔都要排在 vue-tree.js 之後注入', () => {
  const m = JSON.parse(read('manifest.json'));
  for (const f of ['page/stat-search.js', 'page/mod-filter.js']) {
    const cs = m.content_scripts.find((c) => c.js.includes(f));
    assert.equal(cs.world, 'MAIN');
    assert.ok(cs.js.indexOf('page/vue-tree.js') >= 0 && cs.js.indexOf('page/vue-tree.js') < cs.js.indexOf(f), f);
  }
});
