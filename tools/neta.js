#!/usr/bin/env node
/* ブロッコZのネタ帳(データ/元/neta.csv)を読み、数字を入れ、確かめる。アプリのひとことと、動画のネタの元はここ1つ。
   build_foods.js が呼んで、「使う所」が アプリ・両方 の行を index.html の ZN にする。
   直接動かすと、ジャンルごとの数と点検: node tools/neta.js   全部を見る: node tools/neta.js --list
   文の中の {…} は、道具が食品の表から数字を入れる。数字を手で書かない:
     {p1}  = 「食品」の1番目の、たんぱく質の量    {p1%} = 1日の目安(男性30〜49歳)の何%か    {p1x2} = 1番目が2番目の何倍か
     {w1}  = 1番目の食品のカロリーは、ふつうに歩いて何分ぶんか    {e1} = 「運動」の1番目で使うカロリー(どちらも体重60kg)
   「食品」は 番号=グラム を | でつなぐ(グラムを書かなければ1食の量)。「運動」は 鍵=分。
   「確かめ方」は、p1>p2*2 のような式。p1G は1日の目安に対する割合(1で100%) */
'use strict';
const L = require('./foods_lib.js'), { path } = L;
const FILE = path.join(L.SRC, 'neta.csv'), KG = 60;
const HEAD = ['番号', 'ジャンル', '場面', '日本語', '英語', '栄養素', '食品', '運動', '確かめ方', '使う所', '動画', '出どころ', 'メモ'];
const GENRES = ['栄養の豆知識', '運動', '健康', '量くらべ', 'ダメな例', '買い方・見分け方', '怖い話', '本当?ウソ?', 'Zネタ', '昔話・妖怪', '映画・アニメ', '生活の知恵', '関係ない話', 'ジョーク', 'キザ', '愛・男女', '格言', '偉人の話', 'うんちく', '様子', '宣伝', '動画の台本'];
const FACTS = GENRES.slice(0, 8).filter(g => g !== '健康').concat('偉人の話', 'うんちく'); // 事実を言うジャンル。出どころが要る(健康と生活の知恵の、ただのすすめ(手を洗え、など)には要らない。場面が fact なら要る)
const SCENES = ['any', 'none', 'ok', 'over', 'move', 'rest', 'rare', 'ask0', 'ask1', 'ask2', 'done0', 'done1', 'done2', 'full', 'much']; // 様子ごとの言葉。頭に hard. を付けると「ビシッと」
const BUCKETS = ['mi.gasp', ...SCENES, ...SCENES.map(s => 'hard.' + s), 'fact', 'nudge',
  ...['any', 'tip', 'rest', 'ask0', 'ask1', 'ask2', 'done0', 'done1', 'done2', 'full', 'much'].map(s => 'mi.' + s), // 右上のブロミー(やさしい京都・関西のことば)
  ...['sh', 'cd', 'ms'].flatMap(w => ['any', 'tip', 'ask', 'good', 'much', 'full', 'still'].map(s => w + '.' + s)), // 右上にたまに出る、レディー・シュガ(sh)とミス・キャンディー(cd)とムッシュ・マッシュ(ms。筋肉とたんぱく質。漢気のある体育会の口調「押忍!」「〜だ!」の言い切り、自分は「吾輩」。ザマスはシュガだけ)。tip=豆知識(栄養・運動・体・スポーツ。押した時と、後から開いた時に出る)、full=3食そろった時だけ、still=運動の記録がまだ無い日だけ、足す言葉
  'sake', 'toku', 'wait']; // お酒を記録した日の、トックリー(飲め飲め)と、止めるブロッコZ。toku=お酒の無い日にも、たまに出るトックリー(お酒をすすめない)
const USE = ['アプリ', '両方', '動画'];
const MAX = { fact: 40, hard: 30, 'cd.any': 40, other: 32 }; // cd.any=キャンディーの語り(阿部さんのせりふが37字)
const NG = /デブ|太い|太った|太る|痩|食うな。|食べるな。|飯を抜け|食事を抜け/;
const NG_OK = new Set(['痩せたいの?太りたいの?どっちなの?']); // 阿部さんが決めたせりふだけは通す(2026-12-31。ミス・キャンディー)
const fmt = v => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('en-US');
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };

/* x = { N, foods, fids, unit, std, mets } → { rows(文に数字を入れたもの), app, errors } */
function build(x, file = FILE) {
  const table = L.readTable(file), errors = [], rows = [], seen = new Set(), ids = new Set();
  if (table.head.join() !== HEAD.join()) errors.push('neta.csv: 列は ' + HEAD.join('・') + ' の順です');
  const at = new Map(x.fids.map((id, i) => [id, x.foods[i]])), keys = x.N.map(n => n[0]);
  for (const r of table.rows) {
    const bad = m => errors.push(`neta.csv ${r.line}行目(${r['番号']}): ${m}`), G = r['ジャンル'], place = r['場面'], use = r['使う所'];
    if (!/^z\d{4}$/.test(r['番号']) || ids.has(r['番号'])) bad('番号は z0001 の形で、重ねません'); ids.add(r['番号']);
    if (!GENRES.includes(G)) bad('知らないジャンルです: ' + G);
    if (!USE.includes(use)) bad('使う所は アプリ・両方・動画 のどれか');
    if (use === '動画' ? place : !BUCKETS.includes(place)) bad('場面が違います: ' + place);
    if ((FACTS.includes(G) && place !== 'nudge' || place === 'fact') && !r['出どころ']) bad('事実の話には出どころを書きます');
    const v = {};
    r['食品'].split('|').filter(Boolean).forEach((s, i) => {
      const [id, g] = s.split('='), f = at.get(id), u = x.unit[id], w = g ? Number(g) : u && u[1];
      if (!f || !(w > 0)) return bad('食品か、量がありません: ' + s);
      keys.forEach((k, j) => { if (f[j + 2] == null) return; const n = v[k + (i + 1)] = f[j + 2] * w / 100, goal = (x.std[j] || [])[0]; if (goal) v[k + (i + 1) + 'G'] = n / goal; });
      v['w' + (i + 1)] = v['kcal' + (i + 1)] / kcalOf(x, 'walk', 1);
    });
    r['運動'].split('|').filter(Boolean).forEach((s, i) => { const [k, m] = s.split('='); if (!x.mets[k] || !(m > 0)) return bad('運動の鍵か分が違います: ' + s); v['e' + (i + 1)] = kcalOf(x, k, Number(m)); });
    const get = k => { if (!(k in v)) { bad('数字がありません: ' + k); return 0; } return v[k]; };
    const ja = r['日本語'].replace(/\{(\w+?)(%|x(\d))?\}/g, (m, k, op, b) => op === '%' ? String(Math.round(get(k + 'G') * 100)) : op ? fmt(get(k) / get(k.slice(0, -1) + b)) : fmt(get(k)));
    if (/[{}<"]/.test(ja + r['英語'])) bad('{ } < " が残っています');
    if (r['確かめ方']) { let ok = false; try { ok = new Function(...Object.keys(v), `return (${r['確かめ方']})`)(...Object.values(v)) === true; } catch (e) { bad('確かめ方が読めません: ' + e.message); ok = true; } if (!ok) bad(`表の数字と合いません: ${ja} / ${r['確かめ方']}`); }
    else if (r['食品'] && ja === r['日本語'] && place !== 'any') bad('食品の話なのに、入れる数字も確かめ方もありません');
    if (/\d(g|mg|µg)/.test(ja) && !/たんぱく質|糖質|糖類|食物繊維|ビタミン|脂質|塩|カルシウム|鉄|亜鉛|葉酸|カリウム|マグネシウム|DHA|オメガ3|油|炭水化物|砂糖|アルコール|ヨウ素|kcal/.test(ja)) bad('何の量か、同じ文で言います: ' + ja);
    if (use !== '動画') { const max = place.startsWith('hard.') ? MAX.hard : MAX[place] || MAX.other; if ([...ja].length > max) bad(`${[...ja].length}字あります(${max}字まで): ${ja}`); }
    if (use !== '動画' && NG.test(ja) && !NG_OK.has(ja)) bad('体つきのこと、食べないことは言いません: ' + ja);
    if (seen.has(ja)) bad('同じ文があります: ' + ja); seen.add(ja);
    rows.push({ ...r, ja, use, place, genre: G });
  }
  const app = {};
  for (const b of BUCKETS) app[b] = rows.filter(r => r.use !== '動画' && r.place === b).sort((a, c) => hash(a['番号']) - hash(c['番号'])).map(r => r['英語'] ? [r.ja, r['英語']] : r.ja); // 同じジャンルが続かないように混ぜる
  return { rows, app, errors };
}
const kcalOf = (x, k, min) => (x.mets[k] - 1) * KG * min / 60 * x.exFactor;
const readMets = html => ({ mets: Object.fromEntries(new Function('return ' + html.match(/const EXMET=(\[\[.*?\]\]);/)[1])()), exFactor: Number(html.match(/exFactor:([\d.]+)/)[1]) });
function fromApp() { const a = L.loadApp(); return build({ N: a.N, foods: a.FOODS, fids: a.FID, unit: a.UNIT, std: a.STD, ...readMets(L.fs.readFileSync(path.join(L.ROOT, 'index.html'), 'utf8')) }); }
module.exports = { FILE, HEAD, GENRES, BUCKETS, SCENES, build, readMets, fromApp };

if (require.main === module) {
  const r = fromApp(), n = f => r.rows.filter(f).length;
  if (process.argv.includes('--list')) for (const x of r.rows) console.log([x['番号'], x.genre, x.place || '動画', x.ja].join('\t'));
  for (const g of GENRES) console.log(`${g}: ${n(x => x.genre === g)}`);
  console.log(`全部 ${r.rows.length}(アプリで使う ${n(x => x.use !== '動画')}、動画にも使う ${n(x => x.use !== 'アプリ')}、動画にした ${n(x => x['動画'])})`);
  if (r.errors.length) { console.error(`エラー ${r.errors.length} 件\n  ${r.errors.slice(0, 80).join('\n  ')}`); process.exit(1); }
}
