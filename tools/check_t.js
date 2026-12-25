/* index.html の中で、t(言葉の辞書を引く関数)のほかに t という名前を使っていないかを調べる。
   ほかの変数が t だと、その中では言葉が呼べなくなる(画面が止まる)。node --expose-internals tools/check_t.js(tests/run.js が動かす)。
   見つかった名前の場所を出す。node に入っている JavaScript の読み取り(acorn)を使う */
'use strict';
const fs = require('fs'), path = require('path');
const acorn = require('internal/deps/acorn/acorn/dist/acorn');
const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').match(/<script>([\s\S]*)<\/script>/)[1];
const bad = [];
const names = p => !p ? [] : p.type === 'Identifier' ? [p] : p.type === 'AssignmentPattern' ? names(p.left) : p.type === 'RestElement' ? names(p.argument)
  : p.type === 'ArrayPattern' ? p.elements.flatMap(names) : p.type === 'ObjectPattern' ? p.properties.flatMap(q => names(q.value || q.argument)) : [];
(function walk(n, top) {
  if (!n || typeof n.type !== 'string') return;
  const found = n.type === 'VariableDeclarator' ? names(n.id) : /Function/.test(n.type) ? [...n.params.flatMap(names), ...(n.id && !top ? [n.id] : [])]
    : n.type === 'CatchClause' ? names(n.param) : [];
  for (const id of found) if (id.name === 't') bad.push(src.slice(Math.max(0, id.start - 40), id.start + 40).replace(/\n/g, ' '));
  for (const v of Object.values(n)) for (const c of Array.isArray(v) ? v : [v]) if (c && typeof c.type === 'string') walk(c, n.type === 'Program');
})(acorn.parse(src, { ecmaVersion: 'latest' }), false);
console.log(JSON.stringify(bad));
