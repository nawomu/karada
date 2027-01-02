/* 下書き(server/draft_typed.sql。参加の条件を「入れた日」で数える)を、手元の PostgreSQL(PGlite)に当てて確かめる。外にはつながない。
   KARADA_PGLITE=〈PGlite を入れた場所〉 node tests/sql_typed.mjs */
import fs from 'fs'; import path from 'path'; import assert from 'assert'; import { createRequire } from 'module'; import { pathToFileURL } from 'url';
if (!process.env.KARADA_PGLITE) { console.log('KARADA_PGLITE が無いので飛ばします'); process.exit(0); }
const ROOT = path.join(import.meta.dirname, '..'), req = createRequire(path.join(process.env.KARADA_PGLITE, 'package.json'));
const { PGlite } = await import(pathToFileURL(req.resolve('@electric-sql/pglite')).href);
const T = fs.readFileSync(path.join(ROOT, 'tests/sql_draft.mjs'), 'utf8'), pick = n => T.match(new RegExp('const ' + n + ' = `([\\s\\S]*?)`;'))[1], rd = f => fs.readFileSync(path.join(ROOT, 'server', f), 'utf8');
const db = new PGlite();
for (const s of [pick('FAKE'), rd('schema.sql'), pick('SCHEMA_WORDS'), rd('admin.sql'), rd('draft_foundation.sql'), rd('draft_sns.sql'), rd('draft_face.sql'), rd('draft_nut.sql'), rd('draft_wait.sql')]) await db.exec(s);
const acl = async () => (await db.query("select proname, proacl::text a from pg_proc where proname in ('sn_me','sn_join') order by 1")).rows, before = await acl();
await db.exec(rd('draft_typed.sql')); await db.exec(rd('draft_typed.sql')); // 2回当てても同じ
const as = async (role, sql, p = []) => { await db.exec('set role ' + role); try { return (await db.query(sql, p)).rows; } finally { await db.exec('reset role'); } };
const call = async (fn, ...a) => (await as('anon', `select public.${fn}(${a.map((_, i) => '$' + (i + 1)).join(',')}) r`, a))[0].r, err = async f => { try { await f(); } catch (e) { return e.message; } return ''; };
const tok = c => c.repeat(48); let n = 0; const ok = (c, m) => { assert(c, m); n++; }, same = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const day = i => new Date(Date.now() + 9 * 36e5 - i * 864e5).toISOString().slice(0, 10), me = t => call('sn_me', tok(t)), join = t => err(() => call('sn_join', tok(t), 'なまえ', true));
const age = (t, h) => db.query(`update public.kr_space set created_at = now() - make_interval(hours => $2) where id = public._kr_sid($1)`, [tok(t), h]);
const put = (t, id, i, g = 100) => call('kr_put', tok(t), id, day(i), 'food', JSON.stringify({ n: 'ごはん', g, m: 1, v: [1] }));
const typed = (t, id, i) => db.query(`update public.kr_entry set created_at = now() - make_interval(days => $3) where space = public._kr_sid($1) and id = $2`, [tok(t), id, i]);
await call('kr_create', tok('a')); await age('a', 100); same((await me('a')).wait, { age: 0, log: 3 });
for (let i = 0; i < 5; i++) await put('a', 'f' + i, i); same((await me('a')).wait.log, 2, 'さかのぼって5日分を一度に入れても、1日'); ok(/early/.test(await join('a')), '参加できない');
await put('a', 'later', -3); same((await me('a')).wait.log, 2, '先の日の分も、同じ日に入れたら1日');
await typed('a', 'f1', 1); same((await me('a')).wait.log, 1); await put('a', 'f1', 1, 50); same((await me('a')).wait.log, 1, '量を直しても、入れた日は変わらない'); ok(/early/.test(await join('a')));
await typed('a', 'f2', 2); same((await me('a')).wait.log, 0, '3つの日に入れた'); await typed('a', 'f3', 3); same((await me('a')).wait.log, 0, '0より小さくならない');
same(await join('a'), '', '残りが0なら、参加できる'); ok((await me('a')).member === true && !('wait' in await me('a')));
await call('kr_create', tok('b')); await age('b', 100); await put('b', 'x', 0); await put('b', 'y', 0);
await db.query(`update public.kr_entry set created_at = case id when 'x' then timestamptz '2026-12-31 23:59+09' else timestamptz '2027-01-01 00:01+09' end where space = public._kr_sid($1)`, [tok('b')]); same((await me('b')).wait.log, 1, '日の境目は、日本の0時');
await call('kr_create', tok('c')); await age('c', 100); await call('kr_put', tok('c'), 'w1', day(0), 'weight', JSON.stringify({ kg: 60 })); same((await me('c')).wait.log, 3, '体重だけの日は数えない');
await call('sn_leave', tok('a')); await db.query(`delete from public.kr_entry where space = public._kr_sid($1)`, [tok('a')]); same(await join('a'), '', '入り直しは、条件を見ない');
same(await acl(), before, '呼べる役は、前と同じ'); ok(/permission denied/.test(await err(() => as('anon', 'select public._sn_typed(gen_random_uuid())'))), '中の関数は、外から呼べない');
console.log(n + ' こ、全部よし');
