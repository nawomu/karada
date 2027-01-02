#!/usr/bin/env node
/* 元の表(データ/元/)から、index.html の中の FOODS・UNIT・ALIAS・YOMI と、栄養素の N・GROUPS・KEYN・PINS・STD、性別と年齢ごとの目標の REF(targets.csv)、食事ごとの候補の START(starters.csv)、画面の言葉の WORDS(ui.csv と nutrients.csv の名前)を作る道具。
   node tools/build_foods.js          … 表の点検だけ(何も書きかえない)
   node tools/build_foods.js --check  … 点検のうえ、index.html の印の間が、いまの表から作る中身と同じかを比べる
   node tools/build_foods.js --write  … index.html の印の間(▼表から作る: 〜 ▲表から作る:)だけを作り直し、会社の商品(foods-jp-co.js)・AI の受け口が読む表(foods-ai.json)・データ/ の一覧表も作り直す
   node tools/build_foods.js --print [--region us] … その地域の JS の塊を tools/out/<地域>.js に書き出す(index.html は変えない)
   --region us を付けると、その地域の表だけを点検する。付けないと全部の地域を点検する。
   表は データ/元/<地域>/foods.csv。index.html に入るのは日本(jp)だけ。
   エラーがあれば終了コード1。料理の行が dishes.js の計算とずれている、のときは --write を止める。
   server/mcp.ts の栄養素は道具では書きかえない。違いは警告し、テストで落とす。
   tests/run.js は generate() と apply() を使って、ずれを見つける。 */
'use strict';
const L = require('./foods_lib.js'), { fs, path, vm, ROOT, FILES } = L;
const dishes = require('./dishes.js');
const INDEX = path.join(ROOT, 'index.html');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ===== 栄養素の表の、並び以外の列(画面の分類・目標・いつも見る項目・重点)。番号は N の位置 ===== */
const PINMAX = 12; // index.html の PINMAX と同じ
function readNutrientExtras(rows, errors) {
  const err = (r, s) => errors.push(`nutrients.csv ${r.line}行目(${r['記号']}): ${s}`);
  const limit = (r, h) => {
    const s = (r[h] ?? '').trim(), x = Number(s);
    if (s === '') return null;
    if (!Number.isFinite(x) || x < 0) err(r, `${h}は0以上の数か空欄です「${s}」`);
    return x;
  };
  const std = rows.map(r => {
    for (const h of ['記号', '名前', '単位', '分類']) if (!r[h]) err(r, `${h}がありません`);
    const lo = limit(r, '目標の下限'), hi = limit(r, '目標の上限');
    if (lo != null && hi != null && lo > hi) err(r, '目標の下限が上限より大きいです');
    if (r['重点'] && r['重点'] !== '○') err(r, '重点は○か空欄です');
    return [lo, hi];
  });
  // 画面の順。分類は、表示順で並べたときにひとまとまりになる
  const shown = rows.map((r, i) => [Number(r['表示順']), r['分類'], i]).sort((a, b) => a[0] - b[0]);
  if (shown.some((x, k) => x[0] !== k + 1)) errors.push('nutrients.csv: 表示順が 1 からの連番ではありません');
  const groups = [];
  for (const [, g, i] of shown) {
    if (groups.length && groups[groups.length - 1][0] === g) groups[groups.length - 1][1].push(i);
    else if (groups.some(x => x[0] === g)) errors.push(`nutrients.csv: 分類「${g}」が表示順で離れています`);
    else groups.push([g, [i]]);
  }
  const pinned = rows.map((r, i) => [(r['いつも見る順'] ?? '').trim(), i]).filter(x => x[0] !== '').sort((a, b) => a[0] - b[0]);
  if (pinned.some((x, k) => Number(x[0]) !== k + 1)) errors.push('nutrients.csv: いつも見る順が 1 からの連番ではありません');
  if (pinned.length > PINMAX) errors.push(`nutrients.csv: いつも見る項目は ${PINMAX} 個までです`);
  return { groups, keyn: rows.flatMap((r, i) => r['重点'] === '○' ? [i] : []), pins: pinned.map(x => x[1]), std };
}

/* ===== server/mcp.ts の栄養素の並びと単位(読むだけ)。読めないときは null ===== */
function readServerNutrients(text) {
  try {
    const ts = text ?? fs.readFileSync(path.join(ROOT, 'server', 'mcp.ts'), 'utf8');
    const get = re => JSON.parse(JSON.stringify(vm.runInNewContext(`(${ts.match(re)[1]})`)));
    const keys = get(/^const N = (\[.*\]);/m), unit = get(/^const UNIT\b[^=]*= (\{.*\});/m);
    // UNIT は「単位 説明」(例: "mg calcium")。並びも N と同じ
    return { keys, unitKeys: Object.keys(unit), units: keys.map(k => String(unit[k]).split(' ')[0]) };
  } catch (e) { return null; }
}
function serverDiff(N, server) {
  if (!server) return ['server/mcp.ts の N と UNIT が読み出せません'];
  const keys = N.map(n => n[0]), out = [];
  if (!same(server.keys, keys)) out.push('栄養素の並びが nutrients.csv と server/mcp.ts で違います');
  if (!same(server.unitKeys, keys)) out.push('server/mcp.ts の UNIT の並びが nutrients.csv と違います');
  N.forEach(([k, name, u]) => { const i = server.keys.indexOf(k); if (i >= 0 && server.units[i] !== u) out.push(`${name}(${k})の単位が違います: 表 ${u} / server/mcp.ts ${server.units[i]}`); });
  return out;
}

/* ===== 栄養素の表(全部の地域で1つ) ===== */
function readNutrients(errors) {
  const rows = L.readTable(FILES.nutrients).rows.sort((a, b) => Number(a['順番']) - Number(b['順番']));
  const N = rows.map(r => [r['記号'], r['名前'], r['単位']]);
  rows.forEach((r, i) => { if (Number(r['順番']) !== i + 1) errors.push(`nutrients.csv: 順番が 1 からの連番ではありません(${r['記号']})`); });
  if (new Set(N.map(n => n[0])).size !== N.length) errors.push('nutrients.csv: 記号が重なっています');
  return { N, extras: readNutrientExtras(rows, errors) };
}

/* ===== 性別と年齢ごとの目標の表(targets.csv。アプリに入る地域だけ) =====
   アプリには REF={ids:栄養素の番号, m:年齢区分ごとの[下限,上限], f:同じ(鉄は月経なし), fe:女性の月経ありの鉄の下限(18〜64歳の3区分)} の形で入れる。
   男 30–49 は nutrients.csv の目標(STD)と同じでなければエラーにする(元は1か所にする、の代わりの点検) */
const REF_SEX = [['m', '男'], ['f', '女']];
const REF_AGE = ['18–29', '30–49', '50–64', '65–74', '75以上'];
function readTargets(N, std, errors, file = FILES.targets) {
  const at = new Map();
  for (const r of L.readTable(file).rows) {
    const where = `targets.csv ${r.line}行目(${r.key} ${r['性別']} ${r['年齢']})`;
    const i = N.findIndex(n => n[0] === r.key);
    if (i < 0) errors.push(`${where}: 知らない記号です`);
    if (!REF_SEX.some(s => s[1] === r['性別']) || !REF_AGE.includes(r['年齢'])) errors.push(`${where}: 性別か年齢の区分が違います`);
    const v = ['下限', '上限'].map(h => {
      const s = r[h].trim(), x = Number(s);
      if (s === '') return null;
      if (!Number.isFinite(x) || x < 0) errors.push(`${where}: ${h}は0以上の数か空欄です「${s}」`);
      return x;
    });
    if (v[0] != null && v[1] != null && v[0] > v[1]) errors.push(`${where}: 下限が上限より大きいです`);
    const mens = r['種類'].includes('(月経あり)');
    if (mens && !(r.key === 'fe' && r['性別'] === '女' && REF_AGE.indexOf(r['年齢']) < 3)) errors.push(`${where}: 月経ありの行は、女性の鉄の18〜64歳だけです`);
    const key = [i, r['性別'], r['年齢'], mens].join('|');
    if (at.has(key)) errors.push(`${where}: 同じ行が2つあります`);
    at.set(key, v);
  }
  const ids = [...new Set([...at.keys()].map(k => Number(k.split('|')[0])))].filter(i => i >= 0).sort((a, b) => a - b);
  const get = (i, sex, age, mens) => {
    const v = at.get([i, sex, age, mens].join('|'));
    if (!v) errors.push(`targets.csv: 行がありません(${(N[i] || [])[0]} ${sex} ${age}${mens ? ' 月経あり' : ''})`);
    return v || [null, null];
  };
  const out = { ids };
  for (const [k, sex] of REF_SEX) out[k] = REF_AGE.map(age => ids.map(i => get(i, sex, age, false)));
  const fe = N.findIndex(n => n[0] === 'fe');
  out.fe = REF_AGE.slice(0, 3).map(age => get(fe, '女', age, true)[0]);
  ids.forEach((i, j) => { if (!same(out.m[1][j], std[i])) errors.push(`targets.csv の男 30–49 と nutrients.csv の目標が違います(${N[i][0]})`); });
  return out;
}

/* ===== 性別と年齢ごとの推定エネルギー必要量(energy.csv。身体活動レベル 低い・ふつう・高い。無い区分は空欄) =====
   アプリには REF.kcal={m:年齢区分ごとの[低い,ふつう,高い], f:同じ} の形で入れる。見直すかを聞くときだけ使う */
function readEnergy(errors, file = path.join(path.dirname(FILES.targets), 'energy.csv')) {
  const at = new Map();
  for (const r of L.readTable(file).rows) {
    const where = `energy.csv ${r.line}行目(${r['性別']} ${r['年齢']})`;
    if (!REF_SEX.some(s => s[1] === r['性別']) || !REF_AGE.includes(r['年齢'])) errors.push(`${where}: 性別か年齢の区分が違います`);
    const key = `${r['性別']}|${r['年齢']}`;
    if (at.has(key)) errors.push(`${where}: 同じ行が2つあります`);
    at.set(key, ['低い', 'ふつう', '高い'].map(h => {
      const s = r[h].trim(), x = Number(s);
      if (s === '') return null;
      if (!Number.isInteger(x) || x < 800 || x > 5000) errors.push(`${where}: ${h}は800〜5000の整数か空欄です「${s}」`);
      return x;
    }));
  }
  const out = {};
  for (const [k, sex] of REF_SEX) out[k] = REF_AGE.map(age => at.get(`${sex}|${age}`) || (errors.push(`energy.csv: 行がありません(${sex} ${age})`), [null, null, null]));
  return out;
}

/* ===== 食事ごとの候補(starters.csv。記録が無い人にも、はじめに出す食品。番号で指す) ===== */
/* ===== 画面の言葉(ui.csv) =====
   鍵,日本語,英語,メモ。栄養素の名前だけは nutrients.csv が元で、鍵 nut.記号 として WORDS に足す。
   < と " は、HTML にそのまま入れるので使えない */
function readWords(N, errors, file = FILES.ui) {
  const table = L.readTable(file), words = new Map();
  for (const h of ['key', 'ja', 'en', 'メモ']) if (!table.head.includes(h)) errors.push(`ui.csv: 列「${h}」がありません`);
  const put = (key, ja, en, at) => {
    if (!/^[a-z]+(\.[A-Za-z0-9_]+)+$/.test(key)) errors.push(`${at}: 鍵は 場所.部品.意味 の形(英数字と . _)です`);
    else if (words.has(key)) errors.push(`${at}: 鍵が重なっています`);
    if (!ja) errors.push(`${at}: 日本語がありません`);
    if (/[<"]/.test(ja + en)) errors.push(`${at}: < と " は使えません`);
    words.set(key, [ja, en]);
  };
  for (const r of table.rows) {
    const at = `ui.csv ${r.line}行目(${r.key})`;
    if (r.key.startsWith('nut.')) errors.push(`${at}: 栄養素の名前は nutrients.csv に書きます`);
    put(r.key, r.ja, r.en, at);
  }
  const nut = new Map(L.readTable(FILES.nutrients).rows.map(r => [r['記号'], r]));
  for (const [k, ja] of N) put('nut.' + k, ja, (nut.get(k) || {})['名前(英語)'] || '', `nutrients.csv(${k})`);
  return words;
}

/* 食事の名前(朝食・昼食・夕食・間食)は ui.csv の term.meal.0〜3 */
const uiRows = new Map(L.readTable(FILES.ui).rows.map(r => [r.key, r.ja]));
const MEALNAMES = [0, 1, 2, 3].map(i => uiRows.get('term.meal.' + i)), STARTMAX = 12;

/* ===== 食品の分類の記号(categories.csv) =====
   foods.csv の「分類」に書く言葉 → アプリが見分けに使う記号。画面に出す名前は ui.csv の cat.記号 */
function readCategories(foodRows, words, errors, file = FILES.categories) {
  const map = new Map();
  for (const r of L.readTable(file).rows) {
    const at = `categories.csv ${r.line}行目(${r['記号']})`;
    if (!words.has('cat.' + r['記号'])) errors.push(`${at}: ui.csv に cat.${r['記号']} がありません`);
    if (map.has(r['表の分類'])) errors.push(`${at}: 分類が重なっています`);
    map.set(r['表の分類'], r['記号']);
  }
  for (const c of new Set(foodRows.filter(r => r['状態'] !== '廃止').map(r => r['分類']))) if (c && !map.has(c)) errors.push(`categories.csv: foods.csv の分類「${c}」の記号がありません`);
  return map;
}
function readStarters(foodRows, errors, file = FILES.starters) {
  const names = new Map(foodRows.filter(r => r['状態'] !== '廃止' && !r['会社']).map(r => [r['番号'], r['名前']]));
  const out = MEALNAMES.map(() => []);
  for (const r of L.readTable(file).rows) {
    const where = `starters.csv ${r.line}行目(${r['食事']} ${r['番号']})`;
    const m = MEALNAMES.indexOf(r['食事']), name = names.get(r['番号']);
    if (m < 0) errors.push(`${where}: 食事は ${MEALNAMES.join('・')} のどれかです`);
    else if (!name) errors.push(`${where}: その番号の食品がありません(廃止と、会社の商品は使えません)`);
    else if (out[m].includes(r['番号'])) errors.push(`${where}: 同じ食品が2回あります`);
    else out[m].push(r['番号']); // アプリには番号で渡す(名前を直しても切れない)
  }
  out.forEach((a, m) => { if (!a.length || a.length > STARTMAX) errors.push(`starters.csv: ${MEALNAMES[m]}の候補は1〜${STARTMAX}個です`); });
  return out;
}

/* ===== 具のある料理(builds.csv と parts.csv) =====
   おでん・鍋・みそ汁のように、食べた具を選んで入れる料理。builds.csv は料理1つが1行、parts.csv は「その料理で選べる具1つと、1つぶんの量」が1行で、並びがそのまま画面の並び。
   栄養は持たない(食品の番号で foods.csv を読む)。1つの量が空なら、foods.csv の「1食の量」を使う。もち巾着のように食品が2つなら、番号と量を | で並べる。いつも=1 は、押さなくても入る物(みそ汁のだしと味噌)。
   同じ具・同じ量を2つの料理で使うなら、料理に「mala|hinabe」と並べて、1行で書く。見出しの並びを行の順と変えたい料理は、builds.csv の「見出しの順」に書く。
   見出しは、具が多い料理だけに書く(麻辣湯・火鍋の「野菜」「肉」)。書く時は全部の具に書き、同じ見出しの具を続けて並べる(いつも=1 の物は画面に出ないので空欄) */
function readBuilds(region, foodRows, unit, errors, files = L.regionFiles(region)) {
  if (!L.fs.existsSync(files.builds)) return []; // その地域に、まだ表が無い
  const order = new Map(); // 料理ごとの、見出しの順(builds.csv)
  const live = new Set(foodRows.filter(r => r['状態'] !== '廃止' && !r['会社']).map(r => r['番号'])), out = new Map(), words = new Map();
  for (const r of L.readTable(files.builds).rows) {
    const at = `builds.csv ${r.line}行目(${r['名前']})`, ws = list(r['打つ言葉']);
    if (!/^[a-z]+$/.test(r['記号']) || out.has(r['記号'])) errors.push(`${at}: 記号は英小文字で、重ならないようにします`);
    if (!r['名前'] || !ws.length) errors.push(`${at}: 名前と打つ言葉が要ります`);
    for (const w of ws) if (words.has(w)) errors.push(`${at}: 打つ言葉「${w}」が ${words.get(w)} と重なっています`); else words.set(w, r['名前']);
    if (r['丸ごとの食品'] && !live.has(r['丸ごとの食品'])) errors.push(`${at}: 丸ごとの食品 ${r['丸ごとの食品']} が、ふつうの食品にありません(会社の商品は使えません)`);
    out.set(r['記号'], [r['記号'], r['名前'], ws, r['丸ごとの食品'], []]);
    if (r['見出しの順']) order.set(r['記号'], list(r['見出しの順']));
  }
  for (const r of L.readTable(files.parts).rows) for (const dish of list(r['料理']).length ? list(r['料理']) : ['']) {
    const at = `parts.csv ${r.line}行目(${dish} ${r['呼び名']})`, b = out.get(dish), ids = list(r['番号']);
    if (!b) { errors.push(`${at}: その料理が builds.csv にありません`); continue; }
    if (!r['呼び名'] || r['呼び名'].length > 8) errors.push(`${at}: 呼び名は1〜8字です(ボタンに入る長さ)`);
    if (b[4].some(p => p[0] === r['呼び名'])) errors.push(`${at}: 同じ料理に、同じ呼び名があります`);
    if (!ids.length || ids.some(id => !live.has(id))) { errors.push(`${at}: 番号の食品がありません(会社の商品は使えません)`); continue; }
    if (!['', '1', '2'].includes(r['いつも'])) errors.push(`${at}: いつもは空欄か、1(かならず入る)か、2(はじめは1つ入っていて、減らせる)です`);
    const m = r['1つの量'].match(/^([^=]+)=([\d.]+(?:\|[\d.]+)*)$/), u = r['1つの量'] ? m && [m[1], m[2].split('|').map(Number)] : ids.length === 1 && unit[ids[0]] && [unit[ids[0]][0], [unit[ids[0]][1]]];
    if (!u || u[1].length !== ids.length || u[1].some(g => !(g > 0 && g <= 500))) { errors.push(`${at}: 1つの量は「1個=80」の形で、番号と同じ数だけ書きます`); continue; }
    const hd = r['見出し'] || '', last = b[4][b[4].length - 1];
    if (hd && !order.has(dish) && (!last || last[4] !== hd) && b[4].some(p => p[4] === hd)) errors.push(`${at}: 見出し「${hd}」が、離れた所にもあります。続けて並べます`);
    b[4].push([r['呼び名'], u[0], ids.map((id, i) => [id, u[1][i]]), +r['いつも'] || 0, ...(hd ? [hd] : [])]);
  }
  for (const [id, o] of order) { // 同じ具の行を使い回しても、見出しの並びは料理ごとに変えられる(火鍋は肉が先、麺は後)
    const b = out.get(id), has = new Set(b[4].map(p => p[4]).filter(Boolean)), pos = p => p[4] ? o.indexOf(p[4]) : -1;
    if (new Set(o).size !== o.length || o.length !== has.size || o.some(h => !has.has(h))) errors.push(`builds.csv: ${b[1]}の「見出しの順」が、parts.csv の見出し(${[...has].join('|')})と合いません`);
    b[4].sort((x, y) => pos(x) - pos(y));
  }
  for (const b of out.values()) if (b[4].some(p => p[4]) && b[4].some(p => p[3] === 1 ? p[4] : !p[4])) errors.push(`parts.csv: ${b[1]}の見出しは、選べる具の全部に書くか、1つも書かないかにします`);
  for (const b of out.values()) if (b[4].filter(p => p[3] !== 1).length < 3) errors.push(`builds.csv: ${b[1]}の具が3つより少ないです`);
  return [...out.values()];
}

/* ===== 出した番号の控え(データ/元/ids.lock) =====
   番号は記録とセットがおぼえるので、消えたり、別の食品に変わったりしてはいけない。1行は「番号<タブ>名前」。
   名前を直すときは、表の「前の名前」に今までの名前を足す(足さないと、ここでエラーになる)。
   控えは全部の地域で1つのファイル。番号の頭(jp-、us-)で分けて、その地域の表と比べる */
function checkLock(region, rows, text, errors) {
  const byId = new Map(rows.map(r => [r['番号'], r]));
  const locked = new Map((text || '').split('\n').filter(l => l.startsWith(region + '-')).map(l => l.split('\t')));
  for (const [id, name] of locked) {
    const r = byId.get(id);
    if (!r) errors.push(`ids.lock: ${id}「${name}」が表から消えています(行は消さず、状態を「廃止」にします)`);
    else if (r['状態'] !== '廃止' && r['名前'] !== name && !list(r['前の名前']).includes(name))
      errors.push(`ids.lock: ${id} の名前が「${name}」から「${r['名前']}」に変わりました。同じ食品なら「前の名前」に「${name}」を足します。別の食品は新しい番号にします`);
    if (r && r['状態'] === '廃止') byId.set(id, { ...r, '名前': name }); // 廃止した番号は、控えの名前のまま
  }
  return [...byId.keys()].sort().map(id => `${id}\t${byId.get(id)['名前']}\n`).join('');
}
const readLock = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';

/* ===== 1つの地域の食品の表を読んで点検する。どの地域も同じ形で、同じ決まり ===== */
const list = s => s ? s.split('|').map(x => x.trim()).filter(Boolean) : [];
function readFoods(region, N, errors, warns, foodsFile = L.regionFiles(region).foods) {
  const table = L.readTable(foodsFile);
  const file = `${region}/foods.csv`;
  const nutCol = N.map(n => table.head.find(h => h.split(':')[0] === n[0]));
  for (const h of L.FIXED) if (!table.head.includes(h)) errors.push(`${file}: 列「${h}」がありません`);
  N.forEach((n, i) => { if (!nutCol[i]) errors.push(`${file}: 栄養素 ${n[0]} の列がありません`); });
  for (const h of table.head) if (!L.FIXED.includes(h) && !nutCol.includes(h)) errors.push(`${file}: 知らない列「${h}」(nutrients.csv に無い栄養素?)`);

  // 会社・もとの食品は、どちらも番号でつなぐ(名前では、つながない)
  const makers = region === 'jp' ? new Map(L.readTable(L.path.join(L.SRC, region, 'makers.csv')).rows.map(m => [m['記号'], m])) : new Map();
  const byNo = new Map(table.rows.map(r => [r['番号'], r]));
  for (const r of table.rows) {
    if (r['状態'] === '廃止' || region !== 'jp') continue; // アメリカの表は、まだ付けていない(空欄)
    const at = `${file} ${r.line}行目(${r['番号']} ${r['名前']})`, k = r['種別'], m = makers.get(r['会社']), p = byNo.get(r['もとの食品']);
    if (!L.KINDS.includes(k)) errors.push(`${at}: 種別は ${L.KINDS.join('・')} のどれかです「${k}」`);
    if (r['売り場'] && !L.SHOPS.includes(r['売り場'])) errors.push(`${at}: 知らない売り場「${r['売り場']}」`);
    for (const x of list(r['素材'])) if (!L.MATERIALS.includes(x)) errors.push(`${at}: 知らない素材「${x}」`);
    if (r['加工'] && !L.FORMS.includes(r['加工'])) errors.push(`${at}: 知らない加工「${r['加工']}」`);
    if (r['味つけ'] && !L.TASTES.includes(r['味つけ'])) errors.push(`${at}: 知らない味つけ「${r['味つけ']}」`);
    if (r['会社'] && !m) errors.push(`${at}: 会社「${r['会社']}」が makers.csv にありません`);
    if (!r['会社'] && r['公式ページ']) errors.push(`${at}: 公式ページがあるのに、会社がありません`);
    if (m && k !== (m['種類'] === '外食' ? '外食' : '加工食品')) errors.push(`${at}: 会社の種類「${m['種類']}」と、種別「${k}」が合いません`);
    if (r['もとの食品'] && (!p || p['状態'] === '廃止' || p['会社'] || !r['会社'])) errors.push(`${at}: もとの食品は、会社の品から、会社の無いふつうの食品の番号へつなぎます「${r['もとの食品']}」`);
  }
  // 会社の商品は、アプリでは別のファイル(foods-jp-co.js)。後ろに集めておき、cutAt で切り分ける
  const place = r => r['会社'] ? 2 : r['種別'] === '郷土料理' ? 1 : 0; // 並び: ふつうの食品 → 郷土料理 → 会社の商品
  const coAlias = [], coNames = new Set(table.rows.filter(r => r['会社'] && r['状態'] !== '廃止').map(r => r['名前'])), order = [...table.rows].sort((a, b) => place(a) - place(b));
  const ids = new Map(), seen = new Map(), foods = [], unit = {}, alias = [], readings = [], fids = [], oldNames = [], reps = new Map(), tops = {}, groups = [], shows = [], noWeight = [], guess = [], soup = {}, waste = {}, sizes = {};
  for (const r of order) {
    const id = r['番号'], name = r['名前'], at = `${file} ${r.line}行目(${id} ${name})`;
    if (!new RegExp(`^${region}-\\d{4,}$`).test(id)) errors.push(`${at}: 番号の形が ${region}-0001 ではありません`);
    if (ids.has(id)) errors.push(`${at}: 番号が ${ids.get(id)}行目と重なっています`);
    ids.set(id, r.line);
    if (r['状態'] === '廃止') continue;
    if (r['状態']) errors.push(`${at}: 状態は空欄か「廃止」です`);
    if (!name || name !== name.trim()) errors.push(`${at}: 名前が空か、前後に空白があります`);
    const key = String(name).toLowerCase();
    if (seen.has(key)) errors.push(`${at}: 名前が ${seen.get(key)}行目と重なっています`);
    seen.set(key, r.line);
    if (!r['分類']) errors.push(`${at}: 分類がありません`);
    // 読みが2通り以上ある食品は「しろざけ|しろさけ」のように | で区切る
    if (r['読み'] && !/^[\u3041-\u3096ー]+(\|[\u3041-\u3096ー]+)*$/.test(r['読み'])) errors.push(`${at}: 読みはひらがなと「ー」だけで書き、2つ以上は「|」で区切ります(かっこ・記号・空白は書きません)`);
    const v = N.map((n, j) => {
      const s = (r[nutCol[j]] ?? '').trim();
      if (s === '') return null;
      const x = Number(s);
      if (!Number.isFinite(x)) errors.push(`${at}: ${n[1]}が数ではありません「${s}」`);
      else if (x < 0) errors.push(`${at}: ${n[1]}がマイナスです`);
      return x;
    });
    if (v[N.findIndex(n => n[0] === 'kcal')] == null) errors.push(`${at}: カロリーがありません`);
    // 会社の商品の糖質は公式の数字だけ。炭水化物より多いのは、読みちがい(成分表の食品は、求め方が違うので見ない)
    const [sug, carb] = ['sug', 'c'].map(k => v[N.findIndex(n => n[0] === k)]);
    if (r['会社'] && sug != null && carb != null && sug > carb) errors.push(`${at}: 糖質(${sug})が炭水化物(${carb})より多いです`);
    foods.push([name, r['分類'], ...v]);
    readings.push(r['読み']);
    fids.push(id);
    for (const o of list(r['前の名前'])) oldNames.push([o, id, at]);
    const ps = list(r['1食の量']).map(p => {
      const m = p.match(/^([^=]+)=([0-9]+(?:\.[0-9]+)?)$/);
      if (!m || !(Number(m[2]) > 0)) { errors.push(`${at}: 1食の量は「1個=80」の形で書きます「${p}」`); return null; }
      return [m[1], Number(m[2])];
    }).filter(Boolean);
    if (ps.length) unit[id] = ps[0]; // ふだんの1食の量は、最初のもの。2つめからは、ほかの大きさ(UNIT2)
    if (ps.length > 1) sizes[id] = ps.slice(1);
    if (r['会社'] && r['確認'] === '未確認') guess.push(id); // 会社の商品で、公式の数字と照らせていない品 = 目安。アプリで「目安」の札を出す
    // 重さ = ふつうは空欄。「不明」は、会社が重さを公表していない品。1食分の値をそのまま 100 として持ち、アプリは g を出さずに個数で数える
    if (r['会社'] && r['状態'] !== '廃止' && !r['重さ'] && r['メモ'].includes('重さが公表されていない')) errors.push(`${at}: メモに「重さが公表されていない」とあるので、重さを「不明」にします`);
    if (r['重さ'] === '不明') {
      if (ps.length !== 1 || !/^[1-9]\d*(個|本|枚|袋|缶|食|杯|皿|人前|パック|貫)$/.test(ps[0][0]) || ps[0][1] !== 100) errors.push(`${at}: 重さが「不明」の食品は、1食の量を「1個=100」の形(個数=100 を1つだけ)で書きます`);
      noWeight.push(id);
    } else if (r['重さ']) errors.push(`${at}: 重さは空欄か「不明」です`);
    // 食べない所 = 「さや=50」の形。栄養の値は食べる所だけなので、さや・殻・皮・骨ごと量ったときに引く割合(%)。成分表の廃棄率
    if (r['食材例'] && (r['食材例'] !== 'はい' || r['会社'] || !r['1食の量'])) errors.push(`${at}: 食材例は「はい」か空欄。付けられるのは、会社の商品でなく、1食の量がある食品だけです`);
    if (r['食べない所']) {
      const m = r['食べない所'].match(/^([^=|]{1,6})=([1-9]\d?)$/);
      if (!m || r['重さ']) errors.push(`${at}: 食べない所は「さや=50」の形(1〜99%)で書きます。重さが「不明」の食品には書けません「${r['食べない所']}」`);
      else waste[id] = [m[1], Number(m[2])];
    }
    // 汁の塩分 = その品の塩分のうち、汁(スープ)に入っている割合(%)。汁を残した時に、塩分をその分だけ引く。即席めん325品は、会社が出している「めん・かやく」と「スープ」の食塩相当量から(43〜94%)。内訳の無い即席めんは、その真ん中の67。外食・冷凍・手作りは目安(ラーメン50・うどんそば60)
    if (r['汁の塩分']) {
      if (!/^[1-9]\d?$/.test(r['汁の塩分']) || !((r[nutCol[N.findIndex(n => n[0] === 'salt')]] ?? '').trim() > 0)) errors.push(`${at}: 汁の塩分は 1〜99 の数(%)で、塩分の値がある行にだけ書きます「${r['汁の塩分']}」`);
      else soup[id] = Number(r['汁の塩分']);
    }
    for (const a of list(r['言いかえ'])) (r['会社'] ? coAlias : alias).push([a, name, 1]);
    // グループ = 仲間の言葉(味噌汁・ラーメンなど。| で区切って、いくつでも)。代表 = その言葉だけを言われたときに出す食品。
    // 「豆腐」のように書くと、その食品に決める(グループごとに1品まで)。「豚肉=1」のように番号を付けると、決めずに、番号の順で先に見せて確かめてもらう
    const gs = list(r['グループ']); groups.push(gs);
    // 見せる栄養素 = 記録の行で出す順に3つまで(記号を | で区切る)。空欄と「-」は、その人がいつも見る栄養素
    const sh = r['見せる栄養素'] === '-' ? [] : list(r['見せる栄養素'] || ''); shows.push(sh);
    if (sh.length > 3 || new Set(sh).size !== sh.length) errors.push(`${at}: 見せる栄養素は、ちがう物を3つまでです「${r['見せる栄養素']}」`);
    for (const k of sh) {
      const j = N.findIndex(n => n[0] === k);
      if (j < 1) errors.push(`${at}: 見せる栄養素「${k}」は nutrients.csv にありません`);
      else if (k !== 'sug' && !((r[nutCol[j]] ?? '').trim() > 0)) errors.push(`${at}: 見せる栄養素「${k}」の値が、この行にありません`);
    }
    for (const cell of list(r['代表'])) {
      const [g, no] = cell.split('=');
      if (!gs.includes(g)) errors.push(`${at}: 代表「${g}」が、この行のグループにありません`);
      else if (no !== undefined) {
        const o = tops[g] || (tops[g] = []);
        if (!/^[1-9]$/.test(no)) errors.push(`${at}: 代表の番号は「豚肉=1」の形(1〜9)で書きます「${cell}」`);
        else if (o[no]) errors.push(`${at}: グループ「${g}」の ${no} 番が2つあります(もう1つは ${o[no]})`);
        else o[no] = id;
      } else if (reps.has(g)) errors.push(`${at}: グループ「${g}」の代表が2つあります(もう1つは ${reps.get(g)})`);
      else { reps.set(g, name); if (g !== name) (r['会社'] ? coAlias : alias).push([g, name, 1]); }
    }
  }
  for (const g of Object.keys(tops)) {
    if (reps.has(g)) errors.push(`${region}/foods.csv: グループ「${g}」に、決める代表(${reps.get(g)})と、番号の付いた代表の両方があります。どちらかにします`);
    tops[g] = tops[g].filter(Boolean);
  }
  const spell = [];
  for (const r of L.readTable(L.regionFiles(region).words).rows) {
    if (!r['打つ言葉'] || !r['言いかえ先']) errors.push(`${region}/words.csv ${r.line}行目: 空欄があります`);
    else if (r['役目'] === 'この食品') { // その言葉だけを言われたときに、この食品にする(ほかの言葉の途中では使わない)
      if (!foods.some(f => f[0] === r['言いかえ先'])) errors.push(`${region}/words.csv ${r.line}行目: 役目が「この食品」なのに、言いかえ先「${r['言いかえ先']}」が食品の名前ではありません`);
      (coNames.has(r['言いかえ先']) ? coAlias : alias).push([r['打つ言葉'], r['言いかえ先'], 1]);
    } else if (r['役目'] === 'グループ') { // その言葉だけを言われたときに、グループの食品を全部出す
      if (!groups.some(g => g.includes(r['言いかえ先']))) errors.push(`${region}/words.csv ${r.line}行目: 役目が「グループ」なのに、言いかえ先「${r['言いかえ先']}」というグループが食品の表にありません`);
      alias.push([r['打つ言葉'], r['言いかえ先'], 2]);
    } else if (r['役目'] === 'いっしょに出る') { // 「とんかつ定食」の「定食」。前の言葉の食品に、この食品も足す(行の順に並ぶ)
      if (!foods.some(f => f[0] === r['言いかえ先'])) errors.push(`${region}/words.csv ${r.line}行目: 役目が「いっしょに出る」なのに、言いかえ先「${r['言いかえ先']}」が食品の名前ではありません`);
      (coNames.has(r['言いかえ先']) ? coAlias : alias).push([r['打つ言葉'], r['言いかえ先'], 4]);
    } else if (r['役目'] === '書き方') spell.push(r); // 同じ言葉の字ちがい(鮪 → まぐろ)。はじめに置きかえて、もとの字は残さない
    else if (r['役目'] === '名前の一部') alias.push([r['打つ言葉'], r['言いかえ先']]); // 言葉の途中でも置きかえて、名前にその言葉が入る食品に広げる
    else errors.push(`${region}/words.csv ${r.line}行目: 役目は「書き方」「この食品」「グループ」「名前の一部」「いっしょに出る」のどれかです`);
  }
  // 書き方は、もとの字を消して置きかえる。もとの字でしか当たらない物があると、当たらなくなるので止める
  const parts = [...foods.map(f => ['食品の名前', f[0]]), ...groups.flat().map(g => ['グループ', g]), ...alias.filter(a => !a[2]).map(a => ['名前の一部', a[0]])]; // coAlias には「名前の一部」が無い
  for (const r of spell) {
    const at = `${region}/words.csv ${r.line}行目: 役目が「書き方」の「${r['打つ言葉']}」`, w = r['打つ言葉'], hit = parts.find(([, x]) => x.includes(w));
    if (!/[\u4e00-\u9fff]/.test(w)) errors.push(`${at}は、漢字が入っていません。かなは、ほかの言葉の途中にも出てくるので、置きかえられません`);
    if (hit) errors.push(`${at}が、${hit[0]}「${hit[1]}」に入っています。「名前の一部」にします`);
    if (spell.some(o => o !== r && (o['打つ言葉'].includes(w) || o['言いかえ先'].includes(w)))) errors.push(`${at}が、ほかの「書き方」の行に入っています`);
    alias.push([w, r['言いかえ先'], 3]);
  }
  // 前の名前は、番号の無い古い記録を引くためのもの。いまの名前や、ほかの食品の前の名前と重なると、どちらか分からなくなる
  const current = new Set(foods.map(f => f[0])), oldName = {};
  for (const [o, id, at] of oldNames) {
    if (current.has(o)) errors.push(`${at}: 前の名前「${o}」は、いまの食品の名前と重なっています`);
    else if (Object.hasOwn(oldName, o)) errors.push(`${at}: 前の名前「${o}」が2つの食品にあります`);
    else oldName[o] = id;
  }
  const live = order.filter(r => r['状態'] !== '廃止').map(place), from = [live.filter(x => x < 1).length, live.filter(x => x < 2).length]; // 郷土料理・会社の商品が始まる位置
  const cutAt = { foods: foods.length - coNames.size, alias: coAlias.length };
  return { table, foods, unit, alias: coAlias.concat(alias), readings, fids, oldName, groups, shows, tops, noWeight, guess, waste, soup, sizes, cutAt, from };
}
/* ふつうの食品(co=false)か、会社の商品(co=true)だけを取り出す。形は readFoods のまま */
function half(d, co) {
  const part = (a, n) => co ? a.slice(n) : a.slice(0, n), fids = part(d.fids, d.cutAt.foods), has = new Set(fids), pick = o => Object.fromEntries(Object.entries(o).filter(([id]) => has.has(id)));
  return { ...d, fids, foods: part(d.foods, d.cutAt.foods), readings: part(d.readings, d.cutAt.foods), groups: part(d.groups, d.cutAt.foods), shows: part(d.shows, d.cutAt.foods), alias: co ? d.alias.slice(0, d.cutAt.alias) : d.alias.slice(d.cutAt.alias), // 言いかえは先の物が勝つので、会社の商品が前
   
    unit: pick(d.unit), waste: pick(d.waste), soup: pick(d.soup), sizes: pick(d.sizes), noWeight: d.noWeight.filter(id => has.has(id)), guess: d.guess.filter(id => has.has(id)), tops: co ? {} : d.tops };
}

/* ===== 数値の目安の点検(知らせるだけで、エラーにはしない) =====
   熱量: kcal と 4×たんぱく質+9×脂質+4×炭水化物+7×アルコール が、20kcal と 20% の両方より大きく違う
   重さ: たんぱく質+脂質+炭水化物+アルコール が 100g あたり 105g を超える */
function sanity(N, foods) {
  const at = k => N.findIndex(n => n[0] === k) + 2;
  const [kcal, p, f, c, alc] = ['kcal', 'p', 'f', 'c', 'alc'].map(at);
  const energy = [], mass = [];
  let checked = 0;
  for (const x of foods) {
    if ([kcal, p, f, c].some(i => x[i] == null)) continue;
    checked++;
    const est = 4 * x[p] + 9 * x[f] + 4 * x[c] + 7 * (x[alc] || 0), diff = Math.abs(est - x[kcal]);
    if (diff > 20 && diff > 0.2 * Math.max(x[kcal], est)) energy.push({ name: x[0], kcal: x[kcal], est: Math.round(est) });
    const sum = x[p] + x[f] + x[c] + (x[alc] || 0);
    if (sum > 105) mass.push({ name: x[0], sum: Math.round(sum * 10) / 10 });
  }
  energy.sort((a, b) => Math.abs(b.est - b.kcal) - Math.abs(a.est - a.kcal));
  return { checked, energy, mass };
}

/* ===== アプリに入れる形の JS(どの地域も同じ形) ===== */
const str = x => `'${String(x).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const num = x => x == null ? '_' : String(x);
function foodBlocks({ foods, unit, alias, readings, groups, shows, tops, noWeight, guess, waste, soup, sizes }, kana, cat = x => x) {
  return {
    FOODS: `const FOODS=[\n${foods.map(f => `[${str(f[0])},${str(cat(f[1]))},${f.slice(2).map(num).join(',')}]`).join(',\n')}\n];`,
    UNIT: `const UNIT={${Object.entries(unit).map(([k, u]) => `${str(k)}:[${str(u[0])},${u[1]}]`).join(',')}};\nconst UNIT2=${JSON.stringify(sizes)}; // ほかの大きさ(500ml缶など。元は foods.csv の「1食の量」の2つめから)\nconst NOWT=[${noWeight.map(str).join(',')}]; // 重さが公表されていない食品の番号(元は foods.csv の「重さ」が「不明」)。100 が1食分\nconst GUESS=[${guess.map(str).join(',')}]; // 数字が目安の商品の番号(元は foods.csv の「会社」があって「確認」が「未確認」)。「目安」の札を出す\nconst WASTE={${Object.entries(waste).map(([k, w]) => `${str(k)}:[${str(w[0])},${w[1]}]`).join(',')}}; // 食べない所と、その割合%(元は foods.csv の「食べない所」)。読むのは amountBox だけ\nconst SOUP=${JSON.stringify(soup)}; // 汁の塩分:その品の塩分のうち、汁に入っている割合%(元は foods.csv の「汁の塩分」)。読むのは soupOf だけ`,
    ALIAS: `const ALIAS=[${alias.map(([a, b, one]) => `[${str(a)},${str(b)}${one ? ',' + one : ''}]`).join(',')}];`,
    // FOODS と同じ並び。食品の区切りは |、1つの食品の読みの区切りは /(表では |)。
    // 名前をかなにそろえたものと同じ読みは、検索の役に立たないので入れない(大きさを減らす)
    YOMI: `const YOMI=${str(readings.map((y, i) => list(y).filter(x => kana(x) !== kana(foods[i][0])).join('/')).join('|'))}.split('|');\nconst GRP=${str(groups.map(g => g.join('/')).join('|'))}.split('|'); // 食品ごとのグループ(FOODS と同じ並び。元は foods.csv の「グループ」)\nconst SHOW=${str(shows.map(s => s.join('/')).join('|'))}.split('|'); // 記録の行で見せる栄養素(FOODS と同じ並び。元は foods.csv の「見せる栄養素」)\nconst GTOP={${Object.entries(tops).map(([g, ids]) => `${str(kana(g))}:[${ids.map(str).join(',')}]`).join(',')}}; // グループの中で先に見せる食品の番号(元は foods.csv の「代表」の「豚肉=1」)`,
  };
}

const suppIds = rows => rows.filter(r => r['状態'] !== '廃止' && list(r['グループ']).includes('サプリメント')).map(r => r['番号']);
const motoIds = rows => rows.filter(r => r['状態'] !== '廃止' && list(r['グループ']).includes('料理の素')).map(r => r['番号']);
const exampleIds = rows => rows.filter(r => r['状態'] !== '廃止' && r['食材例'] === 'はい').map(r => r['番号']);
/* 野菜・果物・豆・いも・種・きのこ・海藻・お茶(成分表番号の頭2けた)。ここの食品のビタミンAは、体の中で必要な分だけ変わるカロテンなので、上限に数えない */
const vegIds = rows => rows.filter(r => r['状態'] !== '廃止' && /^(02|04|05|06|07|08|09|16)\d{3}$/.test(r['成分表番号'] || '')).map(r => r['番号']);
const idBlocks = ({ fids, oldName, starters, builds, motos, supps, examples, vegs }) => ({
  FID: `const FID=[${fids.map(str).join(',')}];`,
  OLDNAME: `const OLDNAME={${Object.entries(oldName).map(([k, id]) => `${str(k)}:${str(id)}`).join(',')}};`,
  START: `const START=[${starters.map(a => `[${a.map(str).join(',')}]`).join(',')}]; // ${MEALNAMES.join('・')}の順`,
  BUILDS: `const BUILDS=[${builds.map(b => JSON.stringify(b)).join(',\n')}];\nconst MOTO=[${motos.map(str).join(',')}]; // 料理の素(foods.csv の「グループ」が「料理の素」)。さがしたとき後ろに出す\nconst SUPPL=[${supps.map(str).join(',')}]; // サプリメント(foods.csv の「グループ」)。並べ替えでも、100gでなく飲む量で見せる\nconst EXFOOD=new Set([${examples.map(str).join(',')}]); // 足りない栄養素の下と「とるとよいもの」に出す、身近な食材(foods.csv の「食材例」)\nconst VEGA=new Set([${vegs.map(str).join(',')}]); // ビタミンAの上限に数えない、植物の食品(成分表番号の頭2けたから)`,
});
/* 会社の商品のファイル(foods-jp-co.js)。index.html の「CO」の所が、番号と合えば、ふつうの食品の後ろにつなぐ。番号は中身から作る短い字なので、中身が変われば変わる */
const COFILE = path.join(ROOT, `foods-${L.APP_REGION}-co.js`), COTAG = /<script src="foods-jp-co\.js\?v=\w*"><\/script>/;
const COKEYS = ['FOODS', 'FID', 'UNIT', 'UNIT2', 'NOWT', 'GUESS', 'WASTE', 'SOUP', 'ALIAS', 'YOMI', 'GRP', 'SHOW'];
function coFile(d, kana, cat) {
  const body = Object.values(foodBlocks(d, kana, cat)).join('\n') + `\nconst FID=[${d.fids.map(str).join(',')}];`;
  const v = require('crypto').createHash('sha256').update(body + COKEYS).digest('hex').slice(0, 10);
  return { v, text: `/* 会社の商品。自動で作る。手で直さない。直すのは データ/元/jp/foods.csv。直したら node tools/build_foods.js --write */\nvar FOODSCO=(()=>{const _=null;\n${body}\nreturn{v:'${v}',${COKEYS}}})();\n` };
}
/* AI の受け口(server/mcp.ts)が読む食品の表(foods-ai.json)。受け口は、動く時にこのリポジトリを読めないので、公開したサイトのこのファイルを取りに行く。アプリは読まない。
   形(データの決まり.md の「AI の受け口が読む食品の表」): {v:1, k:栄養素の記号の並び, co:会社の商品が始まる位置(f の中で。その前が、ふつうの食品と郷土料理), w:[打つ言葉,言いかえ先] の並び(words.csv の「書き方」と「名前の一部」),
   f:食品1つが1行 [番号, 名前, 読み(/ で区切る), 言いかえ(| で区切る), 1食の量(「1枚=60」を | で区切る。1つめが、ふだんの量), 100g あたりの値(k の順に , で区切る。空は値なし。後ろの空は詰める), 重さが公表されていない食品だけ 1]}。廃止の食品は入らない */
const AIFILE = path.join(ROOT, 'foods-ai.json'); // 地域は、まず jp だけ
function aiFile(d, N) {
  const names = new Map(d.foods.map((f, i) => [f[0], i])), al = d.foods.map(() => []), nw = new Set(d.noWeight);
  for (const [a, b, k] of d.alias) if (k === 1 && names.has(b) && !al[names.get(b)].includes(a)) al[names.get(b)].push(a);
  const rows = d.foods.map((f, i) => { const id = d.fids[i], u = d.unit[id] ? [d.unit[id], ...(d.sizes[id] || [])].map(x => `${x[0]}=${x[1]}`).join('|') : '';
    return JSON.stringify([id, f[0], list(d.readings[i]).join('/'), al[i].join('|'), u, f.slice(2).map(x => x == null ? '' : x).join(',').replace(/,+$/, ''), ...(nw.has(id) ? [1] : [])]); });
  const words = d.alias.filter(a => !a[2] || a[2] === 3).map(a => [a[0], a[1]]);
  return { count: rows.length, text: `{"v":1,"k":${JSON.stringify(N.map(n => n[0]))},"co":${d.cutAt.foods},"w":${JSON.stringify(words)},"f":[\n${rows.join(',\n')}\n]}\n` };
}
/* 地域の食品のファイル(foods-us.js)。<地域>.html が開くときに読み、index.html の同じ印の間と入れかえる */
const regionFile = region => path.join(ROOT, `foods-${region}.js`);
const regionText = (region, blocks) => `/* 自動で作る。手で直さない。直すのは データ/元/${region}/ の表。直したら node tools/build_foods.js --write */\n` +
  Object.entries(blocks).map(([k, body]) => `// ▼${k}\n${body}\n// ▲${k}\n`).join('');

/* ===== アプリに入っていない地域(いまは us)の表を点検し、JS を作る ===== */
function generateRegion(region, foodsFile) {
  const errors = [], warns = [];
  const { N } = readNutrients(errors);
  const d = readFoods(region, N, errors, warns, foodsFile);
  const names = d.foods.map(f => `${f[0]} ${f[1]}`.toLowerCase());
  for (const [a, b, one] of d.alias) if (one !== 2 && !names.some(n => n.includes(b.toLowerCase()))) errors.push(`言いかえの行き先に食品がありません: ${a} → ${b}`);
  const coverage = Object.fromEntries(N.map((n, j) => [n[0], d.foods.filter(f => f[j + 2] != null).length]));
  const rows = d.table.rows.filter(r => r['状態'] !== '廃止');
  // 食品のほかに、番号・前の名前・はじめの候補も作る。分類は、アプリの記号にまとめる
  const cats = readCategories(d.table.rows, readWords(N, errors), errors, L.regionFiles(region).categories), starters = foodsFile ? [] : readStarters(d.table.rows, errors, L.regionFiles(region).starters); // foodsFile は、試験で別の表を読むとき
  // ほかの大きさは、まだ渡さない(3000件をこえるので、使う形を決めてから)。会社の商品のファイルは無い(CO が空)
  const blocks = errors.length ? {} : addFrom(d, { CO: `const COV='';`, ...foodBlocks({ ...d, sizes: {} }, x => x.toLowerCase(), c => cats.get(c) || c), ...idBlocks({ ...d, starters, builds: foodsFile ? [] : readBuilds(region, d.table.rows, d.unit, errors), motos: motoIds(d.table.rows), supps: suppIds(d.table.rows), examples: exampleIds(d.table.rows), vegs: vegIds(d.table.rows) }) });
  return { errors, warns, N, ...d, rows, coverage, sanity: sanity(N, d.foods), blocks };
}

const addFrom = (d, b) => ({ ...b, FID: `${b.FID}\nconst FROM=[${d.from}]; // FOODS の中で、郷土料理が始まる位置と、会社の商品が始まる位置` });

/* ===== 表を読んで点検し、index.html に入れる中身を作る(何も書きこまない) ===== */
/* files は、試験で別の表と控えを読ませるため(ふつうは指定しない) */
function generate(files = {}) {
const errors = [], warns = [], stale = [];
const lockFile = files.lock || FILES.lock;

/* ===== 表を読む ===== */
const { N, extras: nutrients } = readNutrients(errors);
const d = readFoods(L.APP_REGION, N, errors, warns, files.foods);
const { table, foods, unit, alias, fids, oldName } = d;
// 控えは全部の地域の分をまとめて作る。アプリに入っていない地域でも、番号のまちがいがあれば書きこまない
const oldLock = readLock(lockFile);
for (const l of oldLock.split('\n').filter(Boolean)) if (!L.regions().some(id => l.startsWith(id + '-'))) errors.push(`ids.lock: 「${l.split('\t').join(' ')}」の地域の表がありません`);
const lockText = L.regions().map(id => checkLock(id, id === L.APP_REGION ? table.rows : readFoods(id, N, [], []).table.rows, oldLock, errors)).join('');
const ref = readTargets(N, nutrients.std, errors);
ref.kcal = readEnergy(errors);
const starters = readStarters(table.rows, errors), builds = files.foods ? [] : readBuilds(L.APP_REGION, table.rows, unit, errors);
const words = readWords(N, errors);
const cats = readCategories(table.rows, words, errors);
const catOf = c => cats.get(c) || c;

const app = L.loadApp();
const pairs = new Set();
// アプリの検索は名前と分類の両方に当てる(「くだもの」→「果物」は分類に当たる)
const kn = foods.map(f => app.kana(f[0] + ' ' + f[1]));
for (const [a, b, one] of alias) {
  const key = JSON.stringify([a, b]);
  if (pairs.has(key)) warns.push(`言いかえが重なっています: ${a} → ${b}`);
  pairs.add(key);
  if (one !== 2 && !app.forms(alias, b).every(f => kn.some(n => f.some(x => n.includes(x))))) errors.push(`言いかえの行き先に食品がありません: ${a} → ${b}`);
}

/* ===== 料理: 表の材料で計算し直して、表の料理の行と比べる ===== */
let dishSummary = '';
if (!errors.length) try {
  const made = dishes.compute(N, foods);
  const byName = new Map(foods.map(f => [f[0], f]));
  const marked = new Set(table.rows.filter(r => r['作り方'] === 'dishes.js' && !r['状態']).map(r => r['名前']));
  for (const d of made) {
    const f = byName.get(d.name), why = [];
    if (!f) why.push('表に行がありません');
    else {
      if (!marked.has(d.name)) why.push('「作り方」が dishes.js になっていません');
      if (f[1] !== d.cat) why.push('分類');
      N.forEach((n, j) => { if ((d.v[j] ?? null) !== f[j + 2]) why.push(`${n[1]} 表=${f[j + 2] ?? '空欄'} 計算=${d.v[j] ?? '空欄'}`); });
      if (!same(unit[fids[foods.indexOf(f)]], [d.unit, d.g])) why.push('1食の量');
    }
    marked.delete(d.name);
    if (why.length) stale.push(`料理「${d.name}」が dishes.js の計算と違います: ${why.slice(0, 4).join('、')}`);
  }
  for (const n of marked) stale.push(`「${n}」は作り方が dishes.js ですが、dishes.js の表にありません`);
  dishSummary = `料理: dishes.js の ${made.length} 品を表の材料で計算し直し、違い ${stale.length} 品`;
} catch (e) { errors.push('料理の計算ができません: ' + e.message); }

/* ===== 栄養素の並び ===== */
const nApp = same(N, app.N);
const nServer = serverDiff(N, readServerNutrients());
warns.push(...nServer);
const word = x => x ? '同じ' : '違う';

/* ===== JS を作る ===== */
const pair = a => `[${a.map(x => x == null ? '_' : x).join(',')}]`;
const nutRow = n => `[${n.map(str).join(',')}]`;
const co = coFile(half(d, true), app.kana, catOf);
const ai = aiFile(d, N);
const neta = require('./neta.js').build({ N, foods, fids, unit, std: nutrients.std, ...require('./neta.js').readMets(fs.readFileSync(INDEX, 'utf8')) });
errors.push(...neta.errors);
const fixed = {
  ZN: `const ZN={\n${Object.entries(neta.app).map(([k, l]) => `${str(k)}:[\n${l.map(x => Array.isArray(x) ? `[${x.map(str)}]` : str(x)).join(',\n')}]`).join(',\n')}};`,
  WORDS: `const WORDS={\n${[...words].map(([k, [ja, en]]) => `${str(k)}:[${str(ja)},${str(en)}]`).join(',\n')}};`,
  N: [`const N=[${N.map(nutRow).join(',\n  ')}];`,
    '/* 画面に出す順(配列の並びは変えない。記録やAIの受け口が位置で値を持つため、増やすときは末尾に足す) */',
    `const GROUPS=[${nutrients.groups.map(([g, ids]) => `[${str(g)},[${ids}]]`).join(',')}];`,
    `const KEYN=[${nutrients.keyn}]; // 重点`,
    '/* いつも見る項目(今日の画面の上に出す栄養素の番号)のはじめの選び方 */',
    `const PINS=[${nutrients.pins}];`].join('\n'),
  STD: `const STD=[${nutrients.std.map(pair).join(',')}];`,
  REF: `const REF={ids:[${ref.ids}],\n  ${REF_SEX.map(([k]) => `${k}:[\n    ${ref[k].map(a => `[${a.map(pair).join(',')}]`).join(',\n    ')}]`).join(',\n  ')},\n  fe:${pair(ref.fe)},\n  kcal:${JSON.stringify(ref.kcal)}};`,
};
const made = x => addFrom(d, { ...foodBlocks(x, app.kana, catOf), ...idBlocks({ fids: x.fids, oldName, starters, builds, motos: motoIds(table.rows), supps: suppIds(table.rows), examples: exampleIds(table.rows), vegs: vegIds(table.rows) }) });
const full = { ...fixed, ...made(d) }, blocks = { ...fixed, ...made(half(d, false)), CO: `const COV='${co.v}';` }; // full = 全部をつないだ形(点検と一覧用)。blocks = index.html に入れる分
const summary = [
  `表: 食品 ${foods.length}(廃止をのぞく)、栄養素 ${N.length}、1食の量 ${Object.keys(unit).length}、言いかえ ${alias.length}`,
  `栄養素の並び: index.html と${word(nApp)}、server/mcp.ts と${word(!nServer.length)}`,
  dishSummary,
].filter(Boolean);
return { errors, warns, stale, summary, blocks, full, co, ai, lockText, lockFile, N, words, catOf, foods, unit, alias, rows: table.rows.filter(r => r['状態'] !== '廃止') };
}

/* ===== index.html の印の間を入れかえる ===== */
function apply(html, blocks) {
  const lines = html.split('\n');
  for (const [tag, body] of Object.entries(blocks)) {
    const find = mark => {
      const hit = lines.flatMap((l, i) => l.startsWith(`// ${mark}表から作る:${tag} `) || l === `// ${mark}表から作る:${tag}` ? [i] : []);
      if (hit.length !== 1) throw new Error(`index.html の印「// ${mark}表から作る:${tag}」が ${hit.length} 個あります(1個のはず)`);
      return hit[0];
    };
    const a = find('▼'), b = find('▲');
    if (b < a) throw new Error(`index.html の印の順が逆です: ${tag}`);
    lines.splice(a + 1, b - a - 1, ...body.split('\n'));
  }
  const out = lines.join('\n'), v = (blocks.CO || '').match(/'(\w*)'/);
  if (v && !COTAG.test(out)) throw new Error('index.html に、会社の商品を読む <script> がありません');
  return v ? out.replace(COTAG, `<script src="foods-jp-co.js?v=${v[1]}"></script>`) : out;
}

/* ===== 往復の確認: 作った「JS の文字」を読み直して、index.html の中身と1件ずつ比べる ===== */
function compare(blocks) {
  const app = L.loadApp();
  const ctx = vm.createContext({});
  vm.runInContext('var _=null;' + Object.values(blocks).join('\n').replace(/^const /gm, 'var '), ctx);
  const g = JSON.parse(vm.runInContext('JSON.stringify({ZN,WORDS,FOODS,FID,OLDNAME,UNIT,UNIT2,START,BUILDS,ALIAS,N,GROUPS,KEYN,PINS,STD,REF})', ctx));
  const bad = [];
  if (g.FOODS.length !== app.FOODS.length) bad.push(`食品の数: 表 ${g.FOODS.length} / index.html ${app.FOODS.length}`);
  let cells = 0, blanks = 0;
  app.FOODS.forEach((f, i) => {
    const h = g.FOODS[i] || [];
    if (h[0] !== f[0] || h[1] !== f[1]) bad.push(`${i + 1}番目: 名前か分類が違う ${f[0]} / ${h[0]}`);
    app.N.forEach((n, j) => { cells++; const v = f[j + 2] ?? null; if (v == null) blanks++; if ((h[j + 2] ?? null) !== v) bad.push(`${f[0]} ${n[1]}: 表 ${h[j + 2]} / index.html ${v}`); });
  });
  const keys = new Set([...Object.keys(app.UNIT), ...Object.keys(g.UNIT)]);
  for (const k of keys) if (!same(app.UNIT[k], g.UNIT[k])) bad.push(`1食の量 ${k}: 表 ${JSON.stringify(g.UNIT[k])} / index.html ${JSON.stringify(app.UNIT[k])}`);
  const sorted = a => a.map(x => JSON.stringify(x)).sort();
  const A = sorted(app.ALIAS), B = sorted(g.ALIAS);
  if (!same(A, B)) bad.push(`言いかえ: 表 ${B.length} / index.html ${A.length}、表に無い ${A.filter(x => !B.includes(x)).slice(0, 5)}、余分 ${B.filter(x => !A.includes(x)).slice(0, 5)}`);
  for (const k of ['ZN', 'WORDS', 'N', 'GROUPS', 'KEYN', 'PINS', 'STD', 'REF', 'FID', 'OLDNAME', 'START', 'BUILDS', 'UNIT2']) if (!same(g[k], app[k])) bad.push(`${k}: 表と index.html が違います`);
  console.log(`比べた数: 食品 ${app.FOODS.length}、栄養素のマス ${cells}(うち空欄 ${blanks})、1食の量 ${keys.size}、言いかえ ${app.ALIAS.length}`);
  return bad;
}

module.exports = { MEALNAMES, checkLock, readLock, readWords, generate, readStarters, readTargets, generateRegion, sanity, apply, compare, COFILE, AIFILE, COKEYS, readServerNutrients, serverDiff, INDEX };

/* ===== アプリに入っていない地域の点検の表示 ===== */
function printSanity(s, label) {
  console.log(`${label}: 熱量の目安と大きく違う ${s.energy.length} 品、三大栄養素の合計が105gを超える ${s.mass.length} 品(点検できた ${s.checked} 品。知らせるだけ)`);
  for (const x of s.energy.slice(0, 10)) console.log(`  ${x.name}: 表 ${x.kcal}kcal / 目安 ${x.est}kcal`);
}
function printRegion(region, r) {
  console.log(`[${region}] 表: 食品 ${r.foods.length}(廃止をのぞく)、1食の量 ${Object.keys(r.unit).length}、言いかえ ${r.alias.length}`);
  console.log(`[${region}] 値のある数: ${r.N.map(n => `${n[0]} ${r.coverage[n[0]]}`).join(', ')}`);
  printSanity(r.sanity, `[${region}]`);
  for (const w of r.warns) console.log(`[${region}] 警告: ${w}`);
  if (r.errors.length) { console.error(`[${region}] エラー ${r.errors.length} 件\n  ${r.errors.slice(0, 30).join('\n  ')}`); process.exitCode = 1; }
  else console.log(`[${region}] 点検: エラーなし`);
}
function printBlocks(region, blocks) {
  const file = path.join(__dirname, 'out', region + '.js');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = ['FOODS', 'UNIT', 'ALIAS', 'YOMI'].map(k => blocks[k]).join('\n') + '\n';
  fs.writeFileSync(file, `/* ${region} の表から作った塊(確認用。index.html には入っていない)。null は const _=null */\n${body}`);
  console.log(`${path.relative(ROOT, file)}: ${Buffer.byteLength(body)} バイト(gzip ${require('zlib').gzipSync(body, { level: 9 }).length})`);
}

/* ===== 直接動かしたとき ===== */
if (require.main === module) {
  const argv = process.argv.slice(2);
  let only = null;
  const at = argv.indexOf('--region');
  if (at >= 0) {
    only = argv[at + 1];
    argv.splice(at, 2);
    if (!L.regions().includes(only)) { console.error(`知らない地域です: ${only}(あるもの: ${L.regions().join(' ')})`); process.exit(1); }
  }
  const unknown = argv.filter(a => a !== '--check' && a !== '--write' && a !== '--print' && a !== '--no-table');
  if (unknown.length) { console.error('知らない指定です: ' + unknown.join(' ')); process.exit(1); }
  const write = argv.includes('--write'), print = argv.includes('--print');
  if (only && only !== L.APP_REGION) {
    if (write) { console.error(`--write は index.html に入る地域(${L.APP_REGION})だけです`); process.exit(1); }
    const o = generateRegion(only);
    checkLock(only, o.table.rows, readLock(FILES.lock), o.errors);
    printRegion(only, o);
    if (print && !o.errors.length) printBlocks(only, o.blocks);
    process.exit(process.exitCode || 0);
  }
  const r = generate();
  r.summary.forEach(x => console.log(x));
  for (const w of [...r.warns, ...r.stale].slice(0, 20)) console.log('警告: ' + w);
  if (r.warns.length + r.stale.length > 20) console.log(`警告: ほか ${r.warns.length + r.stale.length - 20} 件`);
  if (r.errors.length) { console.error(`エラー ${r.errors.length} 件\n  ${r.errors.slice(0, 30).join('\n  ')}`); process.exit(1); }
  console.log('点検: エラーなし');
  printSanity(sanity(r.N, r.foods), `[${L.APP_REGION}]`);
  if (print) printBlocks(L.APP_REGION, r.blocks);
  if (write) {
    if (r.stale.length) { console.error('書きこみません。料理の行は node tools/dishes.js --write で作り直してから、もう一度動かします。'); process.exit(1); }
    const html = fs.readFileSync(INDEX, 'utf8'), next = apply(html, r.blocks);
    if (next === html) console.log('index.html は変わりません');
    else { fs.writeFileSync(INDEX, next); console.log(`index.html の印の間を書きかえました(${Buffer.byteLength(html)} → ${Buffer.byteLength(next)} バイト)`); }
    if (readLock(COFILE) !== r.co.text) { fs.writeFileSync(COFILE, r.co.text); console.log(`foods-jp-co.js を書きました(${Buffer.byteLength(r.co.text)} バイト)`); }
    if (readLock(AIFILE) !== r.ai.text) { fs.writeFileSync(AIFILE, r.ai.text); console.log(`foods-ai.json を書きました(食品 ${r.ai.count}、${Buffer.byteLength(r.ai.text)} バイト)`); }
    if (!fs.existsSync(r.lockFile) || fs.readFileSync(r.lockFile, 'utf8') !== r.lockText) { fs.writeFileSync(r.lockFile, r.lockText); console.log('出した番号の控え(ids.lock)を書きました'); }
    // 一覧表(データ/)は2分ほどかかる。--no-table なら作らない(言葉だけ直した時など。食品を直した時は、後で node tools/table.js)
    if (!argv.includes('--no-table')) require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'table.js')], { stdio: 'inherit' });
  }
  if (argv.includes('--check')) {
    const html = fs.readFileSync(INDEX, 'utf8');
    const bad = compare(r.full);
    if (readLock(COFILE) !== r.co.text) bad.push('foods-jp-co.js(会社の商品)が表と違います。node tools/build_foods.js --write で作り直します');
    if (readLock(AIFILE) !== r.ai.text) bad.push('foods-ai.json(AI の受け口が読む食品の表)が表と違います。node tools/build_foods.js --write で作り直します');
    if (apply(html, r.blocks) !== html) bad.push('index.html の印の間の文字が、表から作る中身と違います');
    if (!fs.existsSync(r.lockFile) || fs.readFileSync(r.lockFile, 'utf8') !== r.lockText) bad.push('ids.lock(出した番号の控え)が表と違います。node tools/build_foods.js --write で作り直します');
    if (bad.length || r.stale.length) { console.log(`不一致(FAIL): ${bad.length + r.stale.length} 件\n  ${[...bad, ...r.stale].slice(0, 20).join('\n  ')}`); process.exitCode = 1; }
    else console.log('一致(PASS): index.html の中身は、表から作ったものと同じです');
  }
  // ほかの地域も同じ決まりで点検する(--region jp のときは日本だけ)
  if (!only && !print) for (const id of L.regions()) if (id !== L.APP_REGION) {
    const o = generateRegion(id), file = regionFile(id), text = regionText(id, o.blocks), now = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    printRegion(id, o);
    if (o.errors.length || now === text) continue;
    if (write) { fs.writeFileSync(file, text); console.log(`foods-${id}.js を書きました(${Buffer.byteLength(text)} バイト)`); }
    else if (argv.includes('--check')) { console.error(`不一致(FAIL): foods-${id}.js が表と違います。node tools/build_foods.js --write で作り直します`); process.exitCode = 1; }
  }
}
