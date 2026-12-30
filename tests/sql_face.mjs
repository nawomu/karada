/* 本番に当てた下書き(server/draft_face.sql)を、手元の PostgreSQL(PGlite)に当てて確かめる。にせ物は tests/sql_draft.mjs の物を読む。外にはつながない。
   KARADA_PGLITE=〈PGlite を入れた場所〉 node tests/sql_face.mjs */
import fs from 'fs'; import path from 'path'; import assert from 'assert'; import { createRequire } from 'module'; import { pathToFileURL } from 'url';
if (!process.env.KARADA_PGLITE) { console.log('KARADA_PGLITE が無いので飛ばします'); process.exit(0); }
const ROOT = path.join(import.meta.dirname, '..'), SQL = path.join(ROOT, 'server/draft_face.sql'), req = createRequire(path.join(process.env.KARADA_PGLITE, 'package.json'));
const { PGlite } = await import(pathToFileURL(req.resolve('@electric-sql/pglite')).href);
const T = fs.readFileSync(path.join(ROOT, 'tests/sql_draft.mjs'), 'utf8'), pick = n => T.match(new RegExp('const ' + n + ' = `([\\s\\S]*?)`;'))[1], rd = f => fs.readFileSync(path.join(ROOT, 'server', f), 'utf8');
const db = new PGlite();
for (const s of [pick('FAKE'), rd('schema.sql'), pick('SCHEMA_WORDS'), rd('admin.sql'), rd('draft_foundation.sql'), rd('draft_sns.sql'), fs.readFileSync(SQL, 'utf8')]) await db.exec(s);
const as = async (role, sql, p = []) => { await db.exec('set role ' + role); try { return (await db.query(sql, p)).rows; } finally { await db.exec('reset role'); } };
const call = async (fn, ...a) => (await as('anon', `select public.${fn}(${a.map((_, i) => '$' + (i + 1)).join(',')}) r`, a))[0].r, err = async f => { try { await f(); } catch (e) { return e.message; } return ''; };
const tok = c => c.repeat(48), img = n => 'data:image/jpeg;base64,/9j/' + String(n).padStart(200, 'A');
const mk = async (c, name) => { const r = await call('kr_create', tok(c)).catch(() => null); if (!r) throw new Error('kr_create'); await db.query('insert into public.sn_member (space,name) values (public._kr_sid($1),$2)', [tok(c), name]); return call('sn_me', tok(c)); }; // 参加の決まり(3日・3件)は sql_draft.mjs が見る
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const A = await mk('a', 'エー'), B = await mk('b', 'ビー');
for (const k of ['c:mf', 'c:shuga', 'z:green', 'e:3', '']) ok((await call('sn_face', tok('a'), k)).face === k, k);
ok(/bad_face/.test(await err(() => call('sn_face', tok('a'), 'c:nai')))); ok(/bad_face/.test(await err(() => call('sn_face', tok('a'), 'p:12345678'))), '写真の印は、選ぶ口からは入れられない');
const p1 = await call('sn_face_put', tok('a'), img(1)); ok(/^p:[0-9a-f]{8}$/.test(p1.face)); ok((await call('sn_face_put', tok('a'), img(1))).face === p1.face, '同じ物を2回送っても同じ');
ok(/busy/.test(await err(() => call('sn_face_put', tok('a'), img(2)))));
for (const bad of [null, '', 'x', 'data:image/svg+xml;base64,' + 'A'.repeat(200), 'data:image/jpeg;base64,/9j/"><script>' + 'A'.repeat(200), 'data:image/jpeg;base64,/9j/' + 'A'.repeat(40000)]) ok(/bad_face/.test(await err(() => call('sn_face_put', tok('a'), bad))), String(bad).slice(0, 30));
const get = async (t, who) => call('sn_face_imgs', tok(t), who); let g = await get('b', [A.who, B.who, A.who]); ok(g.length === 1 && g[0].who === A.who && g[0].img === img(1) && g[0].face === p1.face);
ok((await get('b', [])).length === 0); await call('sn_block', tok('b'), A.who, true); ok((await get('b', [A.who])).length === 0, 'ブロックした人の写真は返さない'); await call('sn_block', tok('b'), A.who, false);
const cnt = async () => (await db.query('select count(*)::int n from public.sn_face_img')).rows[0].n;
await call('sn_face', tok('a'), 'c:mi'); ok(await cnt() === 0, 'ほかを選ぶと、写真の行は消える');
await call('sn_face_put', tok('a'), img(3)); await call('sn_leave', tok('a')); ok(await cnt() === 0, 'やめると消える'); ok(/not_member/.test(await err(() => call('sn_face_put', tok('a'), img(3)))));
await call('sn_face_put', tok('b'), img(4)); ok(/permission denied/.test(await err(() => as('anon', 'select * from public.sn_face_img')))); ok(/permission denied/.test(await err(() => as('anon', 'select public.sn_admin_faces()'))));
const adm = await as('authenticated', 'select public.sn_admin_faces() r'); ok(adm[0].r.ok === false, '運営でない人には出さない'); ok((await as('authenticated', 'select public.sn_admin_face_off($1) r', [B.who]))[0].r.ok === false && await cnt() === 1);
await db.exec('create or replace function public._kr_is_master() returns boolean language sql as $$ select true $$'); ok((await as('authenticated', 'select public.sn_admin_faces() r'))[0].r.faces.length === 1);
await as('authenticated', 'select public.sn_admin_face_off($1) r', [B.who]); ok(await cnt() === 0 && (await call('sn_me', tok('b'))).face === '');
await call('sn_face_put', tok('b'), img(5)); await call('kr_delete', tok('b')); ok(await cnt() === 0, '保存先を消すと消える');
// 通報:数えるのは参加7日以上のちがう2人。通報した人にはすぐ見えない。外れた写真は入れ直せない
const O = await mk('c', 'もち'), X = await mk('d', 'つう1'), Y = await mk('e', 'つう2'), Z = await mk('f', 'しん');
await db.query("update public.sn_member set joined_at = now() - interval '9 days', agreed_at = now() - interval '9 days' where id = any($1::uuid[])", [[X.who, Y.who]]);
const f1 = (await call('sn_face_put', tok('c'), img(7))).face, rep = (t, f = f1, w = O.who) => call('sn_face_report', tok(t), w, f), face = async () => (await call('sn_me', tok('c'))).face;
ok(/cannot/.test(await err(() => rep('c')))); ok(/not_found/.test(await err(() => rep('d', 'p:00000000')))); ok(/not_found/.test(await err(() => rep('d', ''))));
await rep('d'); await rep('d'); ok((await get('d', [O.who])).length === 0 && (await get('e', [O.who])).length === 1, '通報した人にだけ見えない'); ok(await face() === f1);
await rep('f'); ok(await face() === f1, '参加したばかりの人の通報は数えない'); await rep('e'); ok(await face() === '' && await cnt() === 0, '2人目で外れる');
ok(/bad_face/.test(await err(() => call('sn_face_put', tok('c'), img(7)))), '同じ物は入れ直せない'); ok(/^p:/.test((await call('sn_face_put', tok('c'), img(8))).face), '別の写真は入れられる');
ok(/permission denied/.test(await err(() => as('anon', 'select * from public.sn_face_report'))));
console.log(n + ' こ、全部よし');
