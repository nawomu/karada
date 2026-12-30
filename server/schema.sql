-- EatMoveZ(karada)の本番データベースの定義の控え。2026-12-28 17時ごろ、読むだけで取った(何も変えていない)。
-- 取り方:pg_get_functiondef、pg_indexes、pg_constraint、information_schema.routine_privileges。
-- この紙は控え。元は本番。本番を変えた時は、同じ変更をこの紙にも入れる(阿部さん「任せます」2026-12-28 で、ここに置いた)。鍵・ID・記録の中身は入っていない。

-- ===== 表(どれも RLS 有効・ポリシー0個=直接はさわれない。入口は下の関数だけ)=====
create table public.kr_space (            -- 1行=保存先1つ(引き継ぎ用のID 1つぶん)
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,        -- ID(48けたの16進)の sha256。ID そのものは持たない
  ai_hash text unique,                    -- AI用の鍵の sha256。無ければ null
  settings jsonb not null default '{}',   -- 設定のまとめ(80KBまで)
  rev bigint not null default 0,          -- 何か変わるたびに +1
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.kr_entry (            -- 1行=記録1件(食事・運動・体重・メモ)
  space uuid not null references public.kr_space(id) on delete cascade,
  id text not null,                       -- 端末が付ける番号(^[A-Za-z0-9_-]{1,40}$)
  day date not null,
  kind text not null check (kind in ('food','ex','weight','note')),
  data jsonb not null,                    -- 3000バイトまで
  src text not null default 'app' check (src in ('app','ai')),
  created_at timestamptz not null default now(),
  primary key (space, id)
);
create index kr_entry_day on public.kr_entry (space, day);
create table public.kr_master (           -- 運営の人(リポジトリの server/admin.sql にある)
  uid uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
-- 無い物:kr_entry の「変わった時刻」「通し番号」「消した印」。トリガーは1つも無い。
-- data の中の鍵(形だけ見た):food= ai,fid,g,m,n,rough,soup,v / ex= hk,kcal,mets,min,n,steps / weight= kg
--   note= ai,ask,at,by,chat,done,post,re,text,undo(日記1件は kind='note' で data.post=欄。1件ずつの行)
-- settings の鍵:aiBox,aiEdit,course,courseName,exGoal,exRate,exSets,goalW,kcal,miss,my,myFoods,myIds,nick,pid,pins,ref,sets,span,targets,type,typeText,weight

-- ===== 中だけで使う関数(anon には許していない)=====
create or replace function public._kr_h(t text) returns text language sql immutable set search_path to ''
as $$ select encode(sha256(convert_to(t,'utf8')),'hex') $$;

create or replace function public._kr_sid(p_token text) returns uuid language plpgsql stable security definer set search_path to '' as $$
declare s uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then raise exception 'bad_token'; end if;
  select id into s from public.kr_space where token_hash=public._kr_h(p_token);
  if s is null then raise exception 'no_space'; end if;
  return s;
end $$;

create or replace function public._kr_ai_sid(p_key text) returns uuid language plpgsql stable security definer set search_path to '' as $$
declare s uuid;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{48}$' then return null; end if;
  select id into s from public.kr_space where ai_hash=public._kr_h(p_key);
  return s;
end $$;

create or replace function public._kr_state(s uuid, p_rev bigint) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare r bigint; st jsonb; ai boolean;
begin
  select rev, settings, ai_hash is not null into r, st, ai from public.kr_space where id=s;
  if p_rev is not null and p_rev=r then return jsonb_build_object('rev',r,'same',true); end if;
  return jsonb_build_object('rev',r,'settings',st,'ai',ai,'entries',
    coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'day',e.day,'kind',e.kind,'data',e.data,'src',e.src) order by e.created_at)
      from public.kr_entry e where e.space=s and e.day > current_date - 400),'[]'::jsonb));
end $$;

create or replace function public._kr_put(s uuid, p_id text, p_day date, p_kind text, p_data jsonb, p_src text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'bad_id'; end if;
  if p_day is null or p_day < date '2020-01-01' or p_day > current_date + 7 then raise exception 'bad_day'; end if;
  if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text) > 3000 then raise exception 'bad_data'; end if;
  if (select count(*) from public.kr_entry where space=s) >= 30000 then raise exception 'full'; end if;
  insert into public.kr_entry(space,id,day,kind,data,src) values (s,p_id,p_day,p_kind,p_data,p_src)
    on conflict (space,id) do update set day=excluded.day, kind=excluded.kind, data=excluded.data;
  update public.kr_space set rev=rev+1, updated_at=now() where id=s;
end $$;

create or replace function public._kr_ai_pull(p_key text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare s uuid := public._kr_ai_sid(p_key);
begin if s is null then return null; end if; return public._kr_state(s, null); end $$;

create or replace function public._kr_ai_put(p_key text, p_id text, p_day date, p_kind text, p_data jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_ai_sid(p_key);
begin
  if s is null then return null; end if;
  if (select count(*) from public.kr_entry where space=s and src='ai' and created_at > now() - interval '10 minutes') >= 100 then return jsonb_build_object('busy',true); end if;
  perform public._kr_put(s, p_id, p_day, p_kind, p_data, 'ai');
  return jsonb_build_object('ok',true);
end $$;

create or replace function public._kr_is_master() returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.kr_master m join auth.users u on u.id = m.uid
    where m.uid = auth.uid() and u.email_confirmed_at is not null)
$$;

-- ===== アプリが呼ぶ関数(anon に許している)=====
create or replace function public.kr_join(p_token text) returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then raise exception 'bad_token'; end if;
  insert into public.kr_space(token_hash) values (public._kr_h(p_token)) on conflict do nothing;   -- 無いIDでも、保存先を作る
  return public._kr_state(public._kr_sid(p_token), null);
end $$;

create or replace function public.kr_pull(p_token text, p_rev bigint default null) returns jsonb language sql stable security definer set search_path to ''
as $$ select public._kr_state(public._kr_sid(p_token), p_rev) $$;

create or replace function public.kr_put(p_token text, p_id text, p_day date, p_kind text, p_data jsonb) returns void language sql security definer set search_path to ''
as $$ select public._kr_put(public._kr_sid(p_token), p_id, p_day, p_kind, p_data, 'app') $$;

create or replace function public.kr_del(p_token text, p_id text) returns void language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token);
begin
  delete from public.kr_entry where space=s and id=p_id;        -- 本当に消す。消した印は残らない
  update public.kr_space set rev=rev+1, updated_at=now() where id=s;
end $$;

create or replace function public.kr_settings(p_token text, p_settings jsonb) returns void language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token);
begin
  if p_settings is null or jsonb_typeof(p_settings)<>'object' or octet_length(p_settings::text) > 80000 then raise exception 'bad_data'; end if;
  update public.kr_space set settings=p_settings, rev=rev+1, updated_at=now() where id=s;
end $$;

create or replace function public.kr_ai_make(p_token text) returns text language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); k text := left(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),48);
begin
  update public.kr_space set ai_hash=public._kr_h(k), rev=rev+1 where id=s;
  return k;
end $$;

create or replace function public.kr_ai_off(p_token text) returns void language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token);
begin update public.kr_space set ai_hash=null, rev=rev+1 where id=s; end $$;

-- ===== 運営(authenticated に許している。中で _kr_is_master を見る)=====
-- kr_admin():保存先の数、AIつきの数、7日以内に動いた数、記録の数、種類ごとの数を返す。中身は server/admin.sql と同じ形。

-- ===== 許し =====
-- anon:kr_join, kr_pull, kr_put, kr_del, kr_settings, kr_ai_make, kr_ai_off
-- authenticated:kr_admin
-- _kr_* は postgres と service_role だけ(受け口 server/mcp.ts は service_role で _kr_ai_pull・_kr_ai_put を呼ぶ)
