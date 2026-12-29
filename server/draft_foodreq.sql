-- EatMoveZ(karada)「無かった食べ物を、知らせる」のデータベースの【下書き】。2026-12-30。
-- ★ 下書き。本番に当てていない。手元の PostgreSQL(PGlite。メモリの中)には当てて、確かめた(node tests/sql_draft.mjs)。
--   本物(Supabase)では動かしていない。
-- ★ 当てるのは、阿部さんの許可をもらってから。当てた後は、同じ中身を server/schema.sql に入れて、このファイルを消す(元は1か所)。
-- 前提:server/schema.sql と server/admin.sql(_kr_is_master)。SNS の下書きには頼らない。足すだけで、今ある表と関数は変えない。
-- アプリの見本の裏側(index.html の reqMock)も、同じ形にする。流れと表は 流れの図.md の 11。
--
-- 持つのは「言葉ごとの人数」だけ。だれが(保存先の番号・引き継ぎ用のID・人の番号)も、いつ(時刻・日付)も、列が無い。
-- 1人が同じ言葉を1回だけ数えるのは、アプリの側(送った印)でする。サーバーに人の目印を置かないため。
-- その代わり、わざと何度も呼べば、人数は増やせる(anon が呼べる)。運営は、一覧を読んで、人が確かめてから食品を足す。

create table if not exists public.kr_foodreq (
  key      text primary key,          -- 同じ言葉の見分け(かな・カナ、全角・半角、大文字・小文字をそろえた形)
  word     text not null,             -- はじめに届いた形
  people   int  not null default 0,   -- 何人が入れたか
  searched int  not null default 0,   -- うち「さがして見つからなかった」
  named    int  not null default 0    -- うち「名前だけで記録した」
);
alter table public.kr_foodreq enable row level security;
revoke all on table public.kr_foodreq from public, anon, authenticated;

-- 数の決まり。アプリの LIMITS(reqPeople・reqBatch・nameMax・reqRowsMax)と同じ(tests/run.js が比べる)
create or replace function public._kr_req_lim(p text) returns int language sql immutable set search_path to '' as $$
  select case p
    when 'req_people' then 3       -- 運営の一覧に出すのは、この人数以上
    when 'req_batch'  then 20      -- 1回に受ける言葉の数
    when 'req_len'    then 40      -- 言葉の字数
    when 'req_rows'   then 20000   -- 持つ言葉の数の上限
  end
$$;

-- 送れる形にそろえる。送れない物(短すぎる・メールや URL や電話番号らしい物)は null
create or replace function public._kr_req_word(p text) returns text language plpgsql immutable set search_path to '' as $$
declare w text; n text;
begin
  w := btrim(left(btrim(regexp_replace(coalesce(p, ''), '[[:cntrl:][:space:]　]+', ' ', 'g')), public._kr_req_lim('req_len')));
  n := normalize(w, NFKC);
  if char_length(w) < 2 or n ~* '@|https?:|www\.' or regexp_replace(n, '[-[:space:]()+.]', '', 'g') ~ '[0-9]{7,}' then return null; end if;
  return w;
end $$;

-- 同じ言葉の見分け。アプリの kana() と同じ(カタカナはひらがなに、小さい字は大きい字に)
create or replace function public._kr_req_key(p text) returns text language sql immutable set search_path to '' as $$
  select translate(
    translate(lower(normalize(p, NFKC)),
      (select string_agg(chr(i), '' order by i) from generate_series(12449, 12534) i),   -- ァ〜ヶ
      (select string_agg(chr(i), '' order by i) from generate_series(12353, 12438) i)),  -- ぁ〜ゖ
    'ぁぃぅぇぉっゃゅょ', 'あいうえおつやゆよ')
$$;

-- アプリが呼ぶ。p_items = [{word, kind:'search'|'name'}]。引き継ぎ用のIDは受け取らない(だれが送ったかを、残さないため)
create or replace function public.kr_foodreq_send(p_items jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare r record;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or octet_length(p_items::text) > 8000
     or jsonb_array_length(p_items) > public._kr_req_lim('req_batch') then raise exception 'bad_data'; end if;
  for r in
    select distinct on (public._kr_req_key(x.w)) public._kr_req_key(x.w) as k, x.w, x.kind
    from (select public._kr_req_word(e->>'word') as w, e->>'kind' as kind from jsonb_array_elements(p_items) e
          where jsonb_typeof(e) = 'object') x
    where x.w is not null
    order by public._kr_req_key(x.w)
  loop
    if not exists (select 1 from public.kr_foodreq f where f.key = r.k)
       and (select count(*) from public.kr_foodreq) >= public._kr_req_lim('req_rows') then continue; end if;
    insert into public.kr_foodreq as f (key, word, people, searched, named)
    values (r.k, r.w, 1, (r.kind is distinct from 'name')::int, (r.kind is not distinct from 'name')::int)
    on conflict (key) do update set people = f.people + 1, searched = f.searched + excluded.searched, named = f.named + excluded.named;
  end loop;
  return jsonb_build_object('ok', true);
end $$;

-- 運営が見る一覧。何人以上が入れた言葉だけ。管理の許可がある人だけ(admin.sql の kr_master)
create or replace function public.kr_foodreq_admin() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not public._kr_is_master() then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'items', (
    select coalesce(jsonb_agg(jsonb_build_object('word', word, 'people', people, 'searched', searched, 'named', named) order by people desc, key), '[]'::jsonb)
    from public.kr_foodreq where people >= public._kr_req_lim('req_people')));
end $$;

revoke all on function public._kr_req_lim(text), public._kr_req_word(text), public._kr_req_key(text) from public, anon, authenticated;
revoke all on function public.kr_foodreq_send(jsonb), public.kr_foodreq_admin() from public, anon, authenticated;
grant execute on function public.kr_foodreq_send(jsonb) to anon, authenticated;
grant execute on function public.kr_foodreq_admin() to authenticated;
