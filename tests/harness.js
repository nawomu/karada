/* モンキーテストと意地悪な入力の点検が使う、共通の土台。
   アプリの読み込み方(偽の画面・保存・時計)は tests/run.js が元なので、ここには写さず、run.js の
   「const cases」より前の部分をそのまま読んで使う。足すのは次の3つだけ。
   ・時計を進められる(run.js は固定)
   ・innerHTML に書かれた id の入力欄が、その値を持つ(かんたんな DOM)
   ・押したボタンが classList などを持つ
   別の index.html を試すときは KARADA_HTML=/path/to/index.html。 */
'use strict';
const fs = require('fs'), path = require('path');

const RUN = fs.readFileSync(path.join(__dirname, 'run.js'), 'utf8');
const HTMLFILE = process.env.KARADA_HTML || path.join(__dirname, '..', 'index.html');

function must(src, from, to) {
  if (!src.includes(from)) throw new Error(`tests/run.js の形が変わりました。harness.js を直してください: ${from}`);
  return src.replace(from, () => to);
}

const unescapeHTML = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const TAG = /<([a-z][a-z0-9]*)((?:\s+[^\s=<>\/"]+(?:="[^"]*")?)*)\s*\/?>/g;
const ATTR = /([^\s=<>\/"]+)(?:="([^"]*)")?/g;
/* HTML のタグと属性。値は実体参照を戻す */
function tags(html) {
  const out = [];
  for (const m of html.matchAll(TAG)) {
    const attrs = {};
    for (const a of m[2].matchAll(ATTR)) attrs[a[1]] = unescapeHTML(a[2] === undefined ? '' : a[2]);
    out.push({ tag: m[1], attrs, end: m.index + m[0].length });
  }
  return out;
}
const datasetOf = attrs => Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith('data-'))
  .map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase()), v]));

/* 中身を書きかえると、前の中の欄は消えて、新しい欄ができる */
function domify(element0) {
  function element() {
    const e = element0();
    let html = '';
    e._kids = [];
    Object.defineProperty(e, 'innerHTML', { enumerable: false, get: () => html, set(v) { html = String(v); if (e._reg) adopt(e); } });
    return e;
  }
  function drop(reg, key) {
    const e = reg[key];
    if (!e) return;
    for (const k of e._kids || []) drop(reg, k);
    delete reg[key];
  }
  function adopt(e) {
    for (const k of e._kids) drop(e._reg, k);
    e._kids = [];
    const html = e.innerHTML;
    for (const t of tags(html)) {
      const id = t.attrs.id;
      if (!id) continue;
      const c = element(), key = '#' + id;
      c.dataset = datasetOf(t.attrs);
      c.id = id;
      c.tagName = t.tag.toUpperCase();
      c.hidden = 'hidden' in t.attrs;
      if (t.tag === 'textarea') {
        const close = html.indexOf('</textarea>', t.end);
        c.value = unescapeHTML(html.slice(t.end, close < 0 ? t.end : close));
      } else c.value = t.attrs.value || '';
      e._reg[key] = c;
      e._kids.push(key);
    }
  }
  const registry = () => {
    const reg = new Proxy({}, { set(o, k, el) { el._reg = reg; o[k] = el; return true; } });
    return reg;
  };
  return { element, registry };
}

function makeHarness(htmlFile = HTMLFILE) {
  let src = RUN.slice(0, RUN.indexOf('const cases = [];')).replace(/^#!.*/, '');
  if (src.length < 1000) throw new Error('tests/run.js の形が変わりました(const cases が無い)');
  src = must(src, "fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')", '__HTML');
  src = must(src, 'const NOW =', 'let NOW =');
  src = must(src, 'function element() {', 'function element0() {');
  src = must(src, 'els = {}, handlers', 'els = __dom.registry(), handlers');
  src = must(src, '({ dataset: { act, ...data } })', '(__btn({ act, ...data }))');
  // 通信はしない。無いままだと、アプリは「サーバーが断った」と受けとるので、つながらないときと同じ失敗を返す
  src = must(src, 'navigator: {}, location:', "fetch: () => Promise.reject(new Error('net')), navigator: {}, location:");
  const body = `const __dom = __domify(element0); const element = __dom.element;
    const __btn = d => Object.assign(element(), { dataset: d });
    return { load, withHistory, mixed, SEED, clean, textOf, attrsOf, element, setNow: v => { NOW = v; }, getNow: () => NOW };`;
  // run.js の中の require・__dirname を、そのまま使えるように渡す
  const make = new Function('require', '__dirname', '__HTML', '__domify', src + body);
  const h = make(require, __dirname, fs.readFileSync(htmlFile, 'utf8'), domify);
  h.htmlFile = htmlFile;
  return h;
}

/* 決まった種から同じ並びを出す乱数 */
function rng(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.int = n => Math.floor(r() * n);
  r.pick = l => l[Math.floor(r() * l.length)];
  r.chance = p => r() < p;
  return r;
}

/* いま画面に出ている HTML(シートが開いていればシートだけ) */
function shownHTML(app) {
  if (!app.run('document.body.classList.contains("open")')) return app.$('#view').innerHTML;
  const all = e => e.innerHTML + (e._kids || []).map(k => (app.els[k] ? all(app.els[k]) : '')).join('');
  return all(app.$('#sheet'));
}

module.exports = { makeHarness, rng, tags, datasetOf, shownHTML, unescapeHTML };
