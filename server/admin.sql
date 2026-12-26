-- 管理画面(kanri.html)のログイン。メールとパスワードは Supabase Auth が持ち、ここには持たない。
-- kr_master = 1行が「管理画面を見てよい人」1人。人を足すのは SQL からだけ(画面からは足せない)。
-- 登録しただけの人は、許可の行が無いので何も見えない。
create table if not exists public.kr_master (
  uid uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.kr_master enable row level security;
revoke all on table public.kr_master from public, anon, authenticated;

create or replace function public._kr_is_master() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kr_master m join auth.users u on u.id = m.uid
    where m.uid = auth.uid() and u.email_confirmed_at is not null)
$$;
revoke all on function public._kr_is_master() from public, anon, authenticated;

-- 管理画面が開くときに呼ぶ。許可の無い人には ok:false だけ。
-- 返すのは数だけ。だれが・いつ・何を食べたかは、管理画面にも出さない。
create or replace function public.kr_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public._kr_is_master() then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true,
    'spaces', (select count(*) from public.kr_space),
    'spaces_ai', (select count(*) from public.kr_space where ai_hash is not null),
    'active7', (select count(*) from public.kr_space where updated_at > now() - interval '7 days'),
    'entries', (select count(*) from public.kr_entry),
    'kinds', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) n from public.kr_entry group by kind) k));
end $$;
revoke all on function public.kr_admin() from public, anon;
grant execute on function public.kr_admin() to authenticated;
