/* 下書き(server/draft_wait.sql)を、手元の PostgreSQL(PGlite)に当てて確かめる。にせ物は tests/sql_draft.mjs の物を読む。外にはつながない。
   KARADA_PGLITE=〈PGlite を入れた場所〉 node tests/sql_wait.mjs */
import fs from 'fs'; import path from 'path'; import assert from 'assert'; import { createRequire } from 'module'; import { pathToFileURL } from 'url';
if (!process.env.KARADA_PGLITE) { console.log('KARADA_PGLITE が無いので飛ばします'); process.exit(0); }
const ROOT = path.join(import.meta.dirname, '..'), SQL = path.join(ROOT, 'server/draft_wait.sql'), req = createRequire(path.join(process.env.KARADA_PGLITE, 'package.json'));
const { PGlite } = await import(pathToFileURL(req.resolve('@electric-sql/pglite')).href);
const T = fs.readFileSync(path.join(ROOT, 'tests/sql_draft.mjs'), 'utf8'), pick = n => T.match(new RegExp('const ' + n + ' = `([\\s\\S]*?)`;'))[1], rd = f => fs.readFileSync(path.join(ROOT, 'server', f), 'utf8');
const db = new PGlite();
for (const s of [pick('FAKE'), rd('schema.sql'), pick('SCHEMA_WORDS'), rd('admin.sql'), rd('draft_foundation.sql'), rd('draft_sns.sql'), rd('draft_face.sql'), rd('draft_nut.sql'), fs.readFileSync(SQL, 'utf8')]) await db.exec(s);
const as = async (role, sql, p = []) => { await db.exec('set role ' + role); try { return (await db.query(sql, p)).rows; } finally { await db.exec('reset role'); } };
const call = async (fn, ...a) => (await as('anon', `select public.${fn}(${a.map((_, i) => '$' + (i + 1)).join(',')}) r`, a))[0].r, err = async f => { try { await f(); } catch (e) { return e.message; } return ''; };
const tok = c => c.repeat(48), img = n => 'data:image/jpeg;base64,/9j/' + String(n).padStart(200, 'A');
let n = 0; const ok = (c, m) => { assert(c, m); n++; }, same = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const day = i => new Date(Date.now() + 9 * 36e5 - i * 864e5).toISOString().slice(0, 10), me = t => call('sn_me', tok(t)), join = t => err(() => call('sn_join', tok(t), 'なまえ', true));
const age = (t, h) => db.query(`update public.kr_space set created_at = now() - make_interval(hours => $2) where id = public._kr_sid($1)`, [tok(t), h]);
const food = (t, i, k = 'f') => call('kr_put', tok(t), k + i, day(i), 'food', JSON.stringify({ n: 'ごはん', g: 100, m: 1, v: [1] }));
await call('kr_create', tok('a')); same((await me('a')).wait, { age: 3, log: 3 }, '作ったばかり');
await food('a', 0); await food('a', 0, 'g'); same((await me('a')).wait, { age: 3, log: 2 }, '同じ日の2品は、1日分');
await age('a', 25); same((await me('a')).wait.age, 2); await age('a', 71); same((await me('a')).wait.age, 1, '最後の1時間も、あと1日');
await food('a', 1); await food('a', 2); ok(/early/.test(await join('a')), '日数が足りない'); same((await me('a')).wait, { age: 1, log: 0 });
await age('a', 73); same((await me('a')).wait, { age: 0, log: 0 }); await food('a', 3); same((await me('a')).wait.log, 0, '多くても、0より小さくならない');
same(await join('a'), '', '残りが0と0なら、参加できる'); ok((await me('a')).member === true && !('wait' in await me('a')), '参加中には付けない');
await call('sn_leave', tok('a')); ok((await me('a')).member === false && !('wait' in await me('a')), 'やめた人には付けない(入り直しは条件を見ない)');
await call('kr_create', tok('b')); await age('b', 100); await food('b', 0); await food('b', 1); same((await me('b')).wait, { age: 0, log: 1 }); ok(/early/.test(await join('b')), '食事が足りない');
const bad = await err(() => me('z')); ok(!/null value|column/.test(bad), 'IDの無い人で、こわれない');
ok(/permission denied/.test(await err(() => as('authenticated', 'select public.sn_me($1)', [tok('a')]))), '呼べる役は、前と同じ');
ok((await db.query("select proacl::text a from pg_proc where proname='sn_me'")).rows[0].a.includes('anon=X'));
console.log(n + ' こ、全部よし');
