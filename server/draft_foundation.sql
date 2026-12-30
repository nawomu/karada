-- ★★ 2026-12-30 夜に本番へ当てた(移しかえの名前 foundation_id_and_changes。阿部さんの許可「よい」)。下の「まだ当てていない」は、当てる前の話。
--    手元の確かめ(tests/sql_draft.mjs)が、schema.sql(当てる前の形)→この紙→draft_sns.sql の順に使うので、schema.sql への移しは別の作業で行う。
-- EatMoveZ(karada)土台の変更の文の【下書き】。2026-12-28。
-- ★ まだ本番に当てていません。当てるのは、毎回、阿部さんの許可をもらってからです。
-- ★ 手元の PostgreSQL(PGlite。メモリの中)には当てて、下の「確かめ」の 1〜10 を流しました(2026-12-29。node tests/sql_draft.mjs)。
--   本物(Supabase)では、まだ1回も動かしていません。当てる前に、試験用の場所で下の「確かめ」を通します。
-- 元にした物:server/schema.sql(本番の定義の控え、2026-12-28)。設計は 調査/人に配る前の宿題.md の1章・4章・5章。
-- 当てた後は、同じ中身を server/schema.sql に入れて、このファイルを消します(元は1か所)。
--
-- 2つに分かれています。どちらも、足すだけです。今の関数の名前と呼び方は変えません。
-- 公開ずみのアプリと受け口(server/mcp.ts)は、当てた後も、今のまま動きます。受け口の出し直しは要りません。
--   その1:IDの土台(新しく作る/まとめて消す/IDの作り直し/作る数の上限)
--   その2:変わった分だけ受け取る同期(通し番号/消した知らせ)
-- 順番は その1 → その2。その1だけを先に当てても動きます。
--
-- 断る時の言葉(アプリが見分ける。今あるのは bad_token・no_space・bad_id・bad_day・bad_data・full):
--   gone   = そのIDは、消されたか、作り直されて、もう使えない
--   exists = そのIDは、もうある(新しく作れない)
--   busy   = 今は新しく作れない(作る数の上限)/書きこみが多すぎる(保存先ごと)。アプリは圏外と同じに扱い、送り待ちに残す

-- ============================================================
-- その1:IDの土台
-- ============================================================
begin;

-- 上限の数は、ここ1か所。
create or replace function public._kr_lim(k text) returns int language sql immutable set search_path to '' as $$
  select case k
    when 'create_hour' then 200      -- 1時間に新しく作れる保存先の数(全体で)
    when 'create_day'  then 1000     -- 1日に新しく作れる保存先の数(全体で)
    when 'rotate_min'  then 10       -- IDの作り直しは、保存先1つで、この分数に1回まで
    when 'gone_days'   then 90       -- 消した知らせを残す日数(その2)
    when 'gone_max'    then 30000    -- 保存先1つの、消した知らせの上限(その2)
    when 'page'        then 500      -- 変わった分を1回で返す件数(その2)
    when 'write_10min' then 5000     -- 保存先1つが、10分で書きこめる回数(その2)
  end $$;
revoke all on function public._kr_lim(text) from public, anon, authenticated;

-- 1行=使えなくなったID 1つ。IDそのものは持たない(変換した値だけ)。
-- 立つ時:まとめて消した時(deleted)、IDを作り直した時の前のID(rotated)。
-- 見る所:_kr_dead_check の1か所(_kr_sid・kr_join・kr_create・kr_rotate が呼ぶ)。
-- 消える時:消さない。古い端末が、同じIDで保存先を作り直すのを防ぐため。中身は変換した値と日付だけ。
create table public.kr_dead (
  token_hash text primary key,
  why text not null check (why in ('deleted','rotated')),
  at timestamptz not null default now()
);
alter table public.kr_dead enable row level security;
revoke all on table public.kr_dead from public, anon, authenticated;

create or replace function public._kr_dead_check(p_hash text) returns void language plpgsql stable security definer set search_path to '' as $$
begin
  if exists (select 1 from public.kr_dead where token_hash=p_hash) then raise exception 'gone'; end if;
end $$;
revoke all on function public._kr_dead_check(text) from public, anon, authenticated;

-- IDから保存先を引く所(全部の関数がここを通る)。使えないIDは、空を返さずに gone で断る。
-- 空を返すと、ほかの端末が「全部消えた」と受け取って、端末の記録まで消すため。
create or replace function public._kr_sid(p_token text) returns uuid language plpgsql stable security definer set search_path to '' as $$
declare s uuid; h text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then raise exception 'bad_token'; end if;
  h := public._kr_h(p_token);
  select id into s from public.kr_space where token_hash=h;
  if s is null then
    perform public._kr_dead_check(h);
    raise exception 'no_space';
  end if;
  return s;
end $$;

-- 新しく作る所は、ここ1か所(kr_create と、古い版のための kr_join が呼ぶ)。作る数の上限もここ。
create or replace function public._kr_new(p_hash text) returns void language plpgsql security definer set search_path to '' as $$
begin
  perform public._kr_dead_check(p_hash);
  -- 作ってすぐ消す、のくり返しも数える(消した保存先は kr_dead に残っている)
  if (select count(*) from public.kr_space where created_at > now() - interval '1 hour')
       + (select count(*) from public.kr_dead where why='deleted' and at > now() - interval '1 hour') >= public._kr_lim('create_hour')
     or (select count(*) from public.kr_space where created_at > now() - interval '1 day')
       + (select count(*) from public.kr_dead where why='deleted' and at > now() - interval '1 day') >= public._kr_lim('create_day')
  then raise exception 'busy'; end if;
  insert into public.kr_space(token_hash) values (p_hash);   -- もうあれば unique で失敗する(呼ぶ側で exists にする)
end $$;
revoke all on function public._kr_new(text) from public, anon, authenticated;
create index kr_space_created on public.kr_space (created_at);
create index kr_dead_at on public.kr_dead (at);

-- 新しく作る。もうあれば exists。同じ依頼が2回届いた時(返事が届かずに送り直した時)は、
-- 2回目が exists になる。アプリは、exists の時に kr_pull で開けるかを見て、開ければ成功とする。
create or replace function public.kr_create(p_token text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare h text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then raise exception 'bad_token'; end if;
  h := public._kr_h(p_token);
  if exists (select 1 from public.kr_space where token_hash=h) then raise exception 'exists'; end if;
  begin perform public._kr_new(h); exception when unique_violation then raise exception 'exists'; end;
  return public._kr_state(public._kr_sid(p_token), null);
end $$;

-- 「つなぐ」は、新しい関数を足さない。読むだけの kr_pull(p_token, null) が、もう同じ事をする
-- (無いIDは no_space、使えないIDは gone で断り、保存先を作らない)。

-- 古い版のアプリのために残す。動きは今と同じ(無ければ作る)。ちがいは、使えないIDを断る事と、作る数の上限。
-- 古い版がいなくなった頃に、「作らない」に変える(その時も、別に許可をもらう)。
create or replace function public.kr_join(p_token text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare h text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then raise exception 'bad_token'; end if;
  h := public._kr_h(p_token);
  if not exists (select 1 from public.kr_space where token_hash=h) then
    begin perform public._kr_new(h); exception when unique_violation then null; end;   -- 同時に2回来た時は、先に作られた方を使う
  end if;
  return public._kr_state(public._kr_sid(p_token), null);
end $$;

-- まとめて消す。保存先の1行を消すと、記録・設定・AI用の鍵も一緒に消える(on delete cascade)。
-- 2回届いた時:2回目は _kr_sid が gone で断る。アプリは、消す時の gone を「消えた」として扱う。
create or replace function public.kr_delete(p_token text) returns void language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token);
begin
  insert into public.kr_dead(token_hash, why) values (public._kr_h(p_token), 'deleted') on conflict do nothing;   -- 同時に2回来ても、どちらも成功
  delete from public.kr_space where id=s;
end $$;

-- 保存先の性質:IDを最後に作り直した時刻(続けて何回も作り直して、kr_dead を増やすのを防ぐ)。
alter table public.kr_space add column rotated_at timestamptz;

-- 保存先の変わらない印(秘密でない。権限には使わない)。IDを作り直しても同じ。
-- 端末が「新しいIDを入れる」時に、同じ保存先かを見分けて、別の保存先の記録と混ざるのを防ぐ(設計の H14)。返すのは その2 の _kr_state と kr_changes。
alter table public.kr_space add column mark text not null default replace(gen_random_uuid()::text,'-','');

-- IDの作り直し。記録はそのまま。前のIDと、AI用の鍵は使えなくなる。
-- 新しいIDは端末が作り、送る前に端末に控える。返事が届かなかった時は、次に開いた時に
-- 新しいIDで kr_pull を呼び、開ければ「済んでいた」、前のIDで開ければ「まだ」と分かる。
create or replace function public.kr_rotate(p_token text, p_new text) returns void language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); h text;
begin
  if (select rotated_at from public.kr_space where id=s) > now() - make_interval(mins => public._kr_lim('rotate_min')) then raise exception 'busy'; end if;
  if p_new is null or p_new !~ '^[0-9a-f]{48}$' or p_new = p_token then raise exception 'bad_token'; end if;
  h := public._kr_h(p_new);
  perform public._kr_dead_check(h);
  begin
    update public.kr_space set token_hash=h, ai_hash=null, rev=rev+1, updated_at=now(), rotated_at=now()
      where id=s and token_hash=public._kr_h(p_token);
    if not found then raise exception 'gone'; end if;   -- 同時に2回来た時。先の方が済ませたので、前のIDはもう使えない
  exception when unique_violation then raise exception 'exists'; end;
  insert into public.kr_dead(token_hash, why) values (public._kr_h(p_token), 'rotated') on conflict do nothing;
end $$;

revoke all on function public.kr_create(text), public.kr_delete(text), public.kr_rotate(text, text) from public, authenticated;
grant execute on function public.kr_create(text), public.kr_delete(text), public.kr_rotate(text, text) to anon;

commit;

-- その1の戻し方(当てた後に、やめる時):
--   外すのは、ボタンの先の関数だけ。kr_dead の表・_kr_dead_check・_kr_sid と kr_join の中の確かめ・上限は、残す。
--   残さないと、消した人の別の端末が前のIDでつなぎ直し、消した記録がまた送られる(設計の H15)。
--   下の「戻し1」の間の文を流す(手元の試験 tests/sql_draft.mjs も、この文を流して、戻した後も gone になるかを見る)。
--   SNS(draft_sns.sql)を当てた後は、先に SNS を戻してから(後の段から順に)。
/* 戻し1
drop function public.kr_create(text);
drop function public.kr_delete(text);
drop function public.kr_rotate(text, text);
戻し1ここまで */

-- ============================================================
-- その2:変わった分だけ受け取る同期
-- ============================================================
begin;

-- 通し番号は、新しく作らない。保存先の rev(何か変わるたびに +1)を、そのまま使う。
-- 記録1件の seq = その記録を最後に書いた時の rev。今ある行は 0(全部を受け取った端末は、もう持っている)。
alter table public.kr_entry add column seq bigint not null default 0;
create index kr_entry_seq on public.kr_entry (space, seq);

-- 設定を最後に変えた時の rev。変わった分だけの受け取りで、設定を送るかを決める。
-- gone_floor:これより前の「消した知らせ」は、もう捨てた。これより古い番号で聞かれたら、全部を返す。
alter table public.kr_space add column set_rev bigint not null default 0;
alter table public.kr_space add column gone_floor bigint not null default 0;
-- 当てる前の番号では、変わった分を出せない(今ある行は seq=0 で、消した知らせも無い)。
-- 当てた時の rev を線にして、それより古い番号で聞かれたら、全部を返す。
update public.kr_space set gone_floor = rev;

-- 1行=消した記録1件の知らせ(ほかの端末に伝えるため)。記録の表に「消した印」は付けない
-- (印だと、記録を読む所の全部に条件が要り、1つ忘れると消した記録が出てくる)。
-- 立つ時:kr_del で、行が本当に消えた時。
-- 見る所:kr_changes の1か所。
-- 消える時:同じ番号の記録がまた書かれた時/90日たった時/保存先の上限をこえた時(その時は gone_floor を上げる)/保存先を消した時。
create table public.kr_gone (
  space uuid not null references public.kr_space(id) on delete cascade,
  id text not null,
  seq bigint not null,
  at timestamptz not null default now(),
  primary key (space, id)
);
create index kr_gone_seq on public.kr_gone (space, seq);
alter table public.kr_gone enable row level security;
revoke all on table public.kr_gone from public, anon, authenticated;

-- 書きこみの回数の上限(10分で write_10min 回。設計 1章)。数は保存先の行に持つ。こえたら busy(その書きこみは、丸ごと無かった事になる)。
alter table public.kr_space add column w_from timestamptz;
alter table public.kr_space add column w_n int not null default 0;
create or replace function public._kr_busy(s uuid) returns void language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  update public.kr_space set w_n = case when w_from > now() - interval '10 minutes' then w_n + 1 else 1 end,
    w_from = case when w_from > now() - interval '10 minutes' then w_from else now() end where id=s returning w_n into n;
  if n > public._kr_lim('write_10min') then raise exception 'busy'; end if;
end $$;
revoke all on function public._kr_busy(uuid) from public, anon, authenticated;

-- 保存先の中身を返す所(kr_join・kr_pull・受け口)。schema.sql の形に、保存先の印 mark を足しただけ。
create or replace function public._kr_state(s uuid, p_rev bigint) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare r bigint; st jsonb; ai boolean; mk text;
begin
  select rev, settings, ai_hash is not null, mark into r, st, ai, mk from public.kr_space where id=s;
  if p_rev is not null and p_rev=r then return jsonb_build_object('rev',r,'same',true); end if;
  return jsonb_build_object('rev',r,'settings',st,'ai',ai,'mark',mk,'entries',
    coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'day',e.day,'kind',e.kind,'data',e.data,'src',e.src) order by e.created_at)
      from public.kr_entry e where e.space=s and e.day > current_date - 400),'[]'::jsonb));
end $$;

-- 書きこむ所(アプリも AI もここを通る)。ちがいは、先に rev を上げて、その番号を記録に付ける事。
-- 先に保存先の行を更新するので、同じ保存先への書きこみは1つずつ順番になり、番号の順=確定の順になる。
create or replace function public._kr_put(s uuid, p_id text, p_day date, p_kind text, p_data jsonb, p_src text) returns void language plpgsql security definer set search_path to '' as $$
declare r bigint;
begin
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'bad_id'; end if;
  if p_day is null or p_day < date '2020-01-01' or p_day > current_date + 7 then raise exception 'bad_day'; end if;
  if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text) > 3000 then raise exception 'bad_data'; end if;
  update public.kr_space set rev=rev+1, updated_at=now() where id=s returning rev into r;
  perform public._kr_busy(s);
  -- 30,000件の数えは、新しい番号の時だけ(直し・「自分だけ」に戻す、は通す。断った時は、上の rev も元に戻る)
  if not exists (select 1 from public.kr_entry where space=s and id=p_id)
     and (select count(*) from public.kr_entry where space=s) >= 30000 then raise exception 'full'; end if;
  insert into public.kr_entry(space,id,day,kind,data,src,seq) values (s,p_id,p_day,p_kind,p_data,p_src,r)
    on conflict (space,id) do update set day=excluded.day, kind=excluded.kind, data=excluded.data, seq=excluded.seq;
  delete from public.kr_gone where space=s and id=p_id;
end $$;
create or replace function public.kr_del(p_token text, p_id text) returns void language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); r bigint; n int; f bigint; g bigint;
begin
  update public.kr_space set rev=rev+1, updated_at=now() where id=s returning rev into r;
  perform public._kr_busy(s);
  delete from public.kr_entry where space=s and id=p_id;
  get diagnostics n = row_count;
  if n = 0 then return; end if;                       -- 無い記録を消した時は、知らせを残さない
  insert into public.kr_gone(space,id,seq) values (s,p_id,r)
    on conflict (space,id) do update set seq=excluded.seq, at=now();
  -- 古い知らせを捨てる:①日数をすぎた分 → ②まだ上限より多ければ、古い順に、こえた分だけ。
  -- 捨てた番号まで floor を上げる(それより前の番号で聞かれたら、全部を返す)。全部は捨てない(設計の H8)。
  with x as (delete from public.kr_gone where space=s and at < now() - make_interval(days => public._kr_lim('gone_days')) returning seq)
    select max(seq) into f from x;
  select count(*) - public._kr_lim('gone_max') into n from public.kr_gone where space=s;
  if n > 0 then
    with x as (delete from public.kr_gone where space=s and id in (select id from public.kr_gone where space=s order by seq limit n) returning seq)
      select max(seq) into g from x;
    f := greatest(f, g);                              -- greatest は null を飛ばす
  end if;
  if f is not null then update public.kr_space set gone_floor=greatest(gone_floor, f) where id=s; end if;
end $$;

create or replace function public.kr_settings(p_token text, p_settings jsonb) returns void language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token);
begin
  if p_settings is null or jsonb_typeof(p_settings)<>'object' or octet_length(p_settings::text) > 80000 then raise exception 'bad_data'; end if;
  update public.kr_space set settings=p_settings, rev=rev+1, set_rev=rev+1, updated_at=now() where id=s;
  perform public._kr_busy(s);
end $$;

-- 変わった分だけ返す。p_since=端末が最後に受け取った番号(upto)。
-- 返す形:
--   {rev, same:true}                                  … 変わっていない
--   {rev, full:true, settings, ai, entries}           … 全部(kr_pull と同じ中身)。端末は入れ直して、rev を控える
--   {rev, upto, more, ai, entries, gone, settings?}   … 変わった分。端末は entries を入れ、gone の番号を消し、upto を控える。
--                                                       more が true なら、upto を p_since にして、もう一度呼ぶ。
--                                                       同じ番号の記録は、page 件をこえても、まとめて1回で返す(設計の H5)。
--                                                       full と変わった分には、保存先の印 mark も入る。
-- 全部を返す時:p_since が無い/rev より大きい(別の保存先の番号)/gone_floor より小さい(捨てた知らせがある)。
-- stable なので、rev と記録は、同じ1つの時点の物を読む。
-- 端末の決まり:最後に受け取った番号は、IDと組で控える。別のIDにつなぎ直した時は、番号を捨てて、全部を受け取る
--   (番号は保存先ごとの物。サーバーは、別の保存先の番号かどうかを見分けられない)。IDの作り直しの時は、そのまま使える。
-- 未決定:400日より前の記録。全部の返事には入らないので、変わった分にも入れない。端末で400日より前をどう残すかは、アプリを直す時に決める(確認事項.md)。
create or replace function public.kr_changes(p_token text, p_since bigint) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); r bigint; sr bigint; gf bigint; st jsonb; ai boolean;
  lim int := public._kr_lim('page'); n int; up bigint; es jsonb; mk text;
begin
  select rev, set_rev, gone_floor, settings, ai_hash is not null, mark into r, sr, gf, st, ai, mk from public.kr_space where id=s;
  if p_since is null or p_since < 0 or p_since > r or p_since < gf then
    return public._kr_state(s, null) || jsonb_build_object('full', true);
  end if;
  if p_since = r then return jsonb_build_object('rev', r, 'same', true); end if;
  select count(*), max(x.seq), coalesce(jsonb_agg(jsonb_build_object('id',x.id,'day',x.day,'kind',x.kind,'data',x.data,'src',x.src) order by x.seq), '[]'::jsonb)
    into n, up, es
    from (select e.id, e.day, e.kind, e.data, e.src, e.seq from public.kr_entry e
          where e.space=s and e.seq > p_since and e.day > current_date - 400   -- 400日は _kr_state と同じ線
          order by e.seq fetch first (lim) rows with ties) x;   -- with ties:同じ番号(sn_leave がまとめて付ける)の途中で切らない
  if n < lim then up := r; end if;                    -- 最後まで読めた
  return jsonb_build_object('rev', r, 'upto', up, 'more', n >= lim and up < r, 'ai', ai, 'mark', mk, 'entries', es,
      'gone', coalesce((select jsonb_agg(g.id order by g.seq) from public.kr_gone g where g.space=s and g.seq > p_since and g.seq <= up), '[]'::jsonb))
    || case when sr > p_since then jsonb_build_object('settings', st) else '{}'::jsonb end;
end $$;
revoke all on function public.kr_changes(text, bigint) from public, authenticated;
grant execute on function public.kr_changes(text, bigint) to anon;

-- kr_pull・_kr_ai_pull・_kr_ai_put・kr_ai_make・kr_ai_off・kr_admin は、変えない。
-- (消した記録は、今までどおり本当に消えるので、どの読み出しにも出てこない。)

commit;

-- その2の戻し方(SNS を当てる前だけ。後の段から順にもどす。設計の H15):
--   SNS を当てた後にこれをすると、列 pub が更新されなくなり、「自分だけ」にしても流れに出続け、sn_leave が失敗する。
--   だから、SNS を当てた後は、データベースは変えずに、アプリだけを kr_pull に戻す。下の文は、SNS の表があると sns_applied で止まる。
--   手順:下の「戻し2」の間の文を流す → _kr_state・_kr_put・kr_del・kr_settings を server/schema.sql の形に戻す(同じまとまりの中で)。
--     kr_space.mark・w_from・w_n は残してよい。
/* 戻し2
do $$ begin if to_regclass('public.sn_member') is not null then raise exception 'sns_applied'; end if; end $$;
drop function public.kr_changes(text, bigint);
drop function public._kr_busy(uuid);
drop table public.kr_gone;
alter table public.kr_entry drop column seq;
alter table public.kr_space drop column set_rev, drop column gone_floor;
戻し2ここまで */

-- ============================================================
-- 確かめ(試験用の場所で。本番では、仮の保存先だけを使い、後で kr_delete で消す。阿部さんの保存先には触らない)
-- ============================================================
-- その1
--  1. kr_create(新) → 空の中身が返る。もう1回 → exists。
--  2. kr_pull(無いID, null) → no_space。保存先の数が増えていない。
--  3. kr_delete → kr_pull・kr_put・kr_join・kr_create が、どれも gone。記録の行が0件。AI用の鍵で _kr_ai_pull → null。
--  4. kr_rotate(前, 新) → 新で kr_pull が、前と同じ記録を返す。前のIDは gone。AI用の鍵は使えない。
--     もう1回 kr_rotate(前, 新) → gone。10分たたずに kr_rotate(新, 別の新) → busy。kr_rotate(新, 今ある別のID) → exists。
--  5. 1時間に200をこえて作る → busy。今ある保存先の読み書きは通る。
-- その2
--  6. 足す・直す・消すを、でたらめに1000回。途中の好きな番号から kr_changes をくり返して作った中身が、kr_pull の中身と同じ。
--  7. 消した記録を同じ番号でもう一度書く → gone に出ず、entries に出る。
--  8. 600件を一度に変える → more:true が1回、次で more:false。足して600件。
--  9. 知らせを捨てた後、古い番号で聞く → full:true。当てる前の番号(当てた時の rev より小さい)で聞く → full:true。
-- 10. 設定だけ変える → settings だけが返る。記録だけ変える → settings が無い。
-- 11. 古い呼び方(kr_join・kr_pull・kr_put・kr_del・kr_settings)と、受け口(_kr_ai_pull・_kr_ai_put)の返事の形が、当てる前と同じ。
