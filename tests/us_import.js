#!/usr/bin/env node
/* アメリカの表を作り直しても番号が動かないことと、番人(ids.lock)が落ちることの点検。
   node tests/us_import.js
   リポジトリの写しを一時フォルダーに作り、その中で import_us.js と build_foods.js を動かす(本物は変えない) */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const L = require('../tools/foods_lib.js');

const ROOT = L.ROOT, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karada-us-'));
for (const p of ['index.html', 'foods-jp-co.js', 'foods-us.js', 'server', 'tools', path.join('データ', '元')])
  fs.cpSync(path.join(ROOT, p), path.join(dir, p), { recursive: true, filter: s => path.basename(s) !== 'out' });

const at = (...p) => path.join(dir, ...p);
const CSV = at('データ', '元', 'us', 'foods.csv'), LOCK = at('データ', '元', 'ids.lock'), INPUT = at('input.json');
const read = f => fs.readFileSync(f, 'utf8');
const START = at('データ', '元', 'us', 'starters.csv'), PAGE = at('foods-us.js');
const real = { start: read(START), page: read(PAGE), csv: read(CSV), lock: read(LOCK), html: read(at('index.html')) };
const core = JSON.parse(read(at('tools', 'us', 'us_foods_core.json')));
const reset = () => { fs.writeFileSync(CSV, real.csv); fs.writeFileSync(LOCK, real.lock); fs.writeFileSync(START, real.start); fs.writeFileSync(PAGE, real.page); };
const node = (...args) => { const r = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); return { ok: r.status === 0, out: r.stdout + r.stderr }; };
const clone = x => JSON.parse(JSON.stringify(x));
const run = foods => { fs.writeFileSync(INPUT, JSON.stringify({ ...core, foods })); return node('tools/us/import_us.js', '--in', INPUT, '--overwrite'); };
const good = foods => { const r = run(foods); assert(r.ok, r.out); return r; };
const stops = (foods, word) => {
  const before = read(CSV), r = run(foods);
  assert(!r.ok && r.out.includes(word), `止まるはず(${word}): ${r.out}`);
  assert.strictEqual(read(CSV), before, '止まったときは表を変えない');
  assert(!fs.existsSync(CSV + '.tmp'));
};
const rows = () => L.readTable(CSV).rows;
const row = id => rows().find(r => r['番号'] === id);
const numbers = () => rows().map(r => [r['番号'], r['成分表番号'], r['状態']]);
const write = () => { const r = node('tools/build_foods.js', '--write'); assert(r.ok, r.out); };
const check = () => node('tools/build_foods.js', '--check');
const fresh = (id, n) => ({ ...clone(core.foods[0]), id, n, d: `${n}, test` });

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('控え: アメリカの全部の番号が入っていて、日本の分は変わらず先にある', () => {
  const ids = real.lock.split('\n').filter(Boolean).map(l => l.split('\t')[0]);
  assert.deepStrictEqual(ids.filter(i => i.startsWith('us-')), rows().map(r => r['番号']).sort());
  assert(ids.findIndex(i => i.startsWith('us-')) === ids.filter(i => i.startsWith('jp-')).length);
});

test('同じ中身でも、並びを逆にしても、表は1バイトも変わらない', () => {
  good(core.foods);
  assert.strictEqual(read(CSV), real.csv);
  good([...core.foods].reverse());
  assert.strictEqual(read(CSV), real.csv);
});

test('追加・削除・名前の変更: 番号は動かず、消えた食品は廃止、前の名前は積み重なる', () => {
  const foods = clone(core.foods).reverse();
  const banana = foods.find(f => f.id === core.foods[0].id);
  banana.n = 'Banana, ripe';
  foods.splice(foods.findIndex(f => f.id === core.foods[1].id), 1);
  foods.unshift(fresh(1, 'Test food A'));
  good(foods);
  const gone = node('tools/build_foods.js', '--write');
  assert(!gone.ok && gone.out.includes('us-0002): その番号の食品がありません'), 'はじめの候補にある食品を廃止にしたら、止まる');
  fs.writeFileSync(START, real.start.replace(/^[^,\r\n]+,us-0002\r\n/m, ''));
  assert.strictEqual(row('us-0001')['名前'], 'Banana, ripe');
  assert.strictEqual(row('us-0001')['前の名前'], 'Banana');
  assert.strictEqual(row('us-0002')['状態'], '廃止');
  assert.strictEqual(row('us-0002')['名前'], 'Apple', '廃止した行の中身は残る');
  assert.strictEqual(row('us-1239')['名前'], 'Test food A');
  assert.strictEqual(row('us-0003')['成分表番号'], String(core.foods[2].id));
  assert(!check().ok, '控えを書く前は、--check が気づく');
  write();
  assert(check().ok, check().out);
  assert(read(LOCK).includes('us-0001\tBanana, ripe\n') && read(LOCK).includes('us-0002\tApple\n'));
  assert.strictEqual(read(at('index.html')), real.html);

  banana.n = 'Banana, yellow';
  good(foods);
  assert.strictEqual(row('us-0001')['前の名前'], 'Banana|Banana, ripe');
  banana.n = 'Banana';
  good(foods);
  assert.strictEqual(row('us-0001')['前の名前'], 'Banana, ripe|Banana, yellow', '今の名前は、前の名前に入れない');
  write();
  assert(check().ok, check().out);
});

test('削除したあとの追加: 使った番号は使い回さない。戻ってきた食品は前の番号', () => {
  reset();
  const base = [...core.foods, fresh(1, 'Test food A')];
  good(base); write();
  good(core.foods);                              // 一番大きい番号の食品が消える
  good([...core.foods, fresh(2, 'Test food B')]);
  assert.strictEqual(row('us-1239')['状態'], '廃止');
  assert.strictEqual(row('us-1240')['名前'], 'Test food B');
  write();
  good([...base, fresh(2, 'Test food B')]);
  assert.strictEqual(row('us-1239')['状態'], '');
  assert.strictEqual(rows().length, 1240);
  write();
  assert(check().ok, check().out);
});

test('成分表番号が変わっても、FNDDS 名が同じなら同じ番号', () => {
  reset();
  const foods = clone(core.foods);
  foods[4].id = 9999999;
  good(foods);
  assert.strictEqual(row('us-0005')['成分表番号'], '9999999');
  assert.strictEqual(rows().length, 1238);
});

test('FNDDS 名が直っても、成分表番号が同じなら同じ番号', () => {
  reset();
  const foods = clone(core.foods);
  foods[4].d = 'Renamed description';
  foods[4].n = 'Renamed food';
  good(foods);
  assert.strictEqual(row('us-0005')['名前'], 'Renamed food');
  assert.strictEqual(row('us-0005')['前の名前'], core.foods[4].n);
  assert.strictEqual(rows().length, 1238);
});

test('重複: 同じ番号は FNDDS 名で分け、決められないときは止まる', () => {
  reset();
  good([...core.foods, { ...fresh(core.foods[0].id, 'Test food A') }]); // 同じ番号、違う FNDDS 名 = 新しい食品
  assert.strictEqual(row('us-1239')['名前'], 'Test food A');
  assert.strictEqual(row('us-0001')['名前'], 'Banana');
  const before = numbers();
  good([...core.foods, fresh(core.foods[0].id, 'Test food A')].reverse());
  assert.deepStrictEqual(numbers(), before);

  reset();
  stops([...core.foods, clone(core.foods[0])], '同じ食品が2つ');
  stops([{ ...core.foods[0], d: 'x' }, { ...core.foods[0], d: 'y', n: 'Other' }, ...core.foods.slice(1)], '決められません');
  stops([{ ...core.foods[0], id: 1 }, { ...core.foods[0], id: 2, n: 'Other' }, ...core.foods.slice(1)], '決められません');
  stops([{ ...core.foods[0], id: 1, d: 'x' }, ...core.foods.slice(1)], '名前は同じですが');
  stops([...core.foods, fresh(1, 'Banana')], '名前が');
});

test('表か控えが欠けているときは、番号を振り直さずに止まる', () => {
  reset();
  fs.rmSync(CSV);
  const r = run(core.foods);
  assert(!r.ok && r.out.includes('今の表にありません') && !fs.existsSync(CSV), r.out);
  fs.writeFileSync(CSV, real.csv.replace(/^us-0002,.*\r\n/m, ''));
  stops(core.foods, 'us-0002 が今の表にありません');
});

test('番人: 番号を変える・消す・使い回すと、--check が落ち、--write は控えを書きかえない', () => {
  const lines = real.csv.split('\r\n');
  const swap = s => s.replace(/^us-000([12]),/gm, (m, d) => `us-000${d === '1' ? 2 : 1},`);
  const bad = {
    '番号の入れかえ': swap(real.csv),
    '行を消す': lines.filter(l => !l.startsWith('us-0002,')).join('\r\n'),
    '使い回し': real.csv.replace('us-0002,Apple,', 'us-0002,Test food A,'),
    '番号を変える': real.csv.replace('us-0002,Apple,', 'us-9999,Apple,'),
  };
  for (const [name, text] of Object.entries(bad)) {
    reset();
    assert(text !== real.csv, name);
    fs.writeFileSync(CSV, text);
    for (const args of [['--check'], ['--write'], ['--check', '--region', 'us']]) {
      const r = node('tools/build_foods.js', ...args);
      assert(!r.ok && r.out.includes('ids.lock: us-000'), `${name} ${args.join(' ')}: ${r.out.slice(-600)}`);
    }
    assert.strictEqual(read(LOCK), real.lock, name);
  }
  reset();
  assert(check().ok, check().out);
});

// node tests/us_import.js 3/9 で、9つに分けた3つ目だけ。写しのフォルダーは回すたびに別なので、同時に回せる
const [pi, pn] = (process.argv[2] || '1/1').split('/').map(Number), mine = tests.filter((_, i) => i % pn === pi - 1);
assert(pi >= 1 && pi <= pn && mine.length, '分け方は 1/9 のように書く');
let failed = 0;
for (const [name, fn] of mine) {
  try { reset(); fn(); console.log('ok  ' + name); }
  catch (e) { failed++; console.log(`NG  ${name}\n    ${e.message.slice(-1200)}`); }
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(`${mine.length - failed} / ${mine.length} 通りました`);
process.exit(failed ? 1 : 0);
