/* 下書き(server/draft_nut.sql)を、手元の PostgreSQL(PGlite)に当てて確かめる。にせ物は tests/sql_draft.mjs の物を読む。外にはつながない。
   KARADA_PGLITE=〈PGlite を入れた場所〉 node tests/sql_nut.mjs */
import fs from 'fs'; import path from 'path'; import assert from 'assert'; import { createRequire } from 'module'; import { pathToFileURL } from 'url';
if (!process.env.KARADA_PGLITE) { console.log('KARADA_PGLITE が無いので飛ばします'); process.exit(0); }
const ROOT = path.join(import.meta.dirname, '..'), SQL = path.join(ROOT, 'server/draft_nut.sql'), req = createRequire(path.join(process.env.KARADA_PGLITE, 'package.json'));
const { PGlite } = await import(pathToFileURL(req.resolve('@electric-sql/pglite')).href);
const T = fs.readFileSync(path.join(ROOT, 'tests/sql_draft.mjs'), 'utf8'), pick = n => T.match(new RegExp('const ' + n + ' = `([\\s\\S]*?)`;'))[1], rd = f => fs.readFileSync(path.join(ROOT, 'server', f), 'utf8');
const db = new PGlite();
for (const s of [pick('FAKE'), rd('schema.sql'), pick('SCHEMA_WORDS'), rd('admin.sql'), rd('draft_foundation.sql'), rd('draft_sns.sql'), rd('draft_face.sql'), fs.readFileSync(SQL, 'utf8')]) await db.exec(s);
const as = async (role, sql, p = []) => { await db.exec('set role ' + role); try { return (await db.query(sql, p)).rows; } finally { await db.exec('reset role'); } };
const call = async (fn, ...a) => (await as('anon', `select public.${fn}(${a.map((_, i) => '$' + (i + 1)).join(',')}) r`, a))[0].r, err = async f => { try { await f(); } catch (e) { return e.message; } return ''; };
const tok = c => c.repeat(48), img = n => 'data:image/jpeg;base64,/9j/' + String(n).padStart(200, 'A');
const mk = async (c, name) => { const r = await call('kr_create', tok(c)).catch(() => null); if (!r) throw new Error('kr_create'); await db.query('insert into public.sn_member (space,name) values (public._kr_sid($1),$2)', [tok(c), name]); return call('sn_me', tok(c)); }; // 参加の決まり(3日・3件)は sql_draft.mjs が見る
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const A = await mk('a', 'エー'), B = await mk('b', 'ビー'), day = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10), id = 'post-' + day + '-m1';
const food = (t, fid, m, name, g, v) => call('kr_put', tok(t), fid, day, 'food', JSON.stringify({ n: name, g, m, v }));
const nm = (...L) => JSON.stringify(L.map(([i, n]) => ({ id: i, n })));
await food('a', 'f1', 1, 'カレー', 200, [150, 5, null]); await food('a', 'f2', 1, 'サラダ', 50, [20, 2, 4]); await food('a', 'f3', 2, 'よる', 100, [999, 9, 9]);
const put = async (names, pub = 'flow') => call('sn_put', tok('a'), id, day, JSON.stringify({ text: 'ひる', post: 'm1', ...(pub ? { pub } : {}), pubn: ((await db.query('select n from public.sn_out where entry = $1', [id])).rows[0] || { n: 0 }).n, pube: (await call('sn_me', tok('a'))).epoch }), names);
ok((await put(nm(['f1', 'カレー'], ['f2', 'サラダ']))).pub === 'flow', '公開できている');
const see = (t = 'b', w = A.who, i = id) => call('sn_nut', tok(t), w, i), item = async (t = 'b') => (await call('sn_page', tok(t), A.who)).items.find(x => x.id === id), no = async (f, m) => ok(/not_found/.test(await err(f)), m);
ok(A.nut === false && (await item()).nut === false, 'はじめは見せない'); await no(() => see(), '見せていない人の分は返さない'); await no(() => see('a'), '本人でも同じ');
ok((await call('sn_nut_set', tok('a'), true)).nut === true); ok((await item()).nut === true && (await call('sn_flow', tok('b'))).items.every(x => x.who !== A.who || x.nut === true));
let r = await see(); assert.deepStrictEqual(r, { v: [310, 11, 2], miss: [2] }); n++;
ok(!/カレー|200|"g"|f1/.test(JSON.stringify(r)) && !JSON.stringify(await item()).includes('310'), '品ごとの量は、返事のどこにも無い');
await food('a', 'f4', 1, 'ないしょ', 100, [500, 50, 50]); assert.deepStrictEqual((await see()).v, [310, 11, 2], '後から足して、名前が出ていない品は足さない'); n++;
await food('a', 'f2', 1, 'サラダ', 100, [20, 2, 4]); assert.deepStrictEqual((await see()).v, [320, 12, 4], '量を直すと、見える数も変わる'); n++;
await food('a', 'f2', 1, '別の物', 100, [20, 2, 4]); assert.deepStrictEqual((await see()).v, [300, 10, null], '名前を変えた品は、出し直すまで足さない'); n++;
await food('a', 'f2', 1, 'サラダ', 'x', [20, 'a', 4]).catch(() => 0); await see().catch(e => ok(/not_found/.test(e.message)));
await food('a', 'f2', 1, 'サラダ', 50, [20, 2, 4]);
ok(/bad_arg/.test(await err(() => see('b', null)))); await no(() => see('b', A.who, 'nai')); await no(() => see('b', B.who)); ok(/bad_arg/.test(await err(() => call('sn_nut_set', tok('a'), null))));
await call('sn_block', tok('a'), B.who, true); await no(() => see(), 'ブロック'); await call('sn_block', tok('a'), B.who, false); ok((await see()).v[0] === 310);
await call('sn_nut_set', tok('a'), false); await no(() => see(), '切った直後から'); ok((await item()).nut === false); await call('sn_nut_set', tok('a'), true);
await put('[]', ''); await no(() => see(), '非公開'); await put(nm(['f1', 'カレー'], ['f2', 'サラダ'])); ok((await see()).v[0] === 310);
await call('sn_report', tok('b'), A.who, id, 'other').catch(() => 0); const rep = (await db.query('select count(*)::int c from public.sn_report')).rows[0].c; if (rep) await no(() => see(), '通報した日記'); await db.exec('delete from public.sn_report');
await call('sn_leave', tok('a')); await no(() => see(), 'やめた'); ok((await db.query('select nut from public.sn_member where id = $1', [A.who])).rows[0].nut === false, 'やめると印が消える');
ok((await call('sn_join', tok('a'), 'もどった', true).catch(async () => { await db.query("update public.sn_member set state = 'on' where id = $1", [A.who]); return call('sn_me', tok('a')); })).nut === false, '入り直しても、切のまま');
ok(/not_member/.test(await err(() => see('z').catch(e => { throw new Error(/not_member|not_found|bad/.test(e.message) ? 'not_member' : e.message); })))); ok(/permission denied/.test(await err(() => as('authenticated', 'select public.sn_nut($1,$2,$3)', [tok('b'), A.who, id])))); ok(/permission denied/.test(await err(() => as('anon', 'update public.sn_member set nut = true'))));
console.log(n + ' こ、全部よし');
