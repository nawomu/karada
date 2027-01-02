#!/usr/bin/env node
/* ブラウザを使わない点検を、順に全部回す。1つでも落ちたら終了コード1。
   node tests/all.js        … ふつうの回(約4分)
   node tests/all.js 2      … 同じものを2回続けて回す(直したあとの確かめ。2回とも全部通ること)
   画面の幅の点検は、ここに入らない(テストのやり方.md の「画面の幅と見た目」)。 */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const STEPS = [
  ['いつものテスト', ['tests/run.js']],
  ['表とアプリの一致', ['tools/build_foods.js', '--check']],
  ['アメリカの表の番号', ['tests/us_import.js']],
  ['断られた記録が残る', ['tests/sync_reject.js']],
  ['データのつじつま', ['tests/consistency.js']],
  ['意地悪な入力', ['tests/hostile.js']],
  ['でたらめ操作', ['tests/monkey.js', '--seeds', '8', '--steps', '5000']],
  ['でたらめ操作(みんなの日記)', ['tests/monkey.js', '--seeds', '4', '--steps', '3000', '--sns']],
  ['並べて確かめる(みんなの日記の表。初め)', ['tests/sns_lineup.js', '--short']],
  ['並べて確かめる(みんなの日記の表。でたらめ操作の後)', ['tests/sns_lineup.js', '--short', '--monkey', '--seed', '5', '--steps', '1500']],
  ['顔を押す(本物のChrome)', ['tests/press.js']],
  ['でたらめ操作(2台の同期)', ['tests/monkey.js', '--seeds', '20', '--steps', '1', '--sync', '--rounds', '150']],
];
const times = Math.max(1, +process.argv[2] || 1);
let failed = 0;
for (let n = 1; n <= times; n++) {
  for (const [name, args] of STEPS) {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const ok = r.status === 0;
    if (!ok) failed++;
    console.log(`${ok ? 'ok ' : 'NG '} ${n}回目 ${name}(${Math.round((Date.now() - t0) / 1000)}秒)`);
    const out = (r.stdout || '') + (ok ? '' : r.stderr || '');
    console.log('     ' + (ok ? out.trim().split('\n').slice(-1) : out.trim().split('\n').slice(-30)).join('\n     '));
  }
}
console.log(failed ? `\n失敗 ${failed}` : '\n全部通りました');
process.exit(failed ? 1 : 0);
