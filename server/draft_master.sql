-- アカウントの切りかえ(メイン・テスト1・テスト2・新しい人)を出す端末を決める印(2026-12-31 阿部さん「足して」)。形はバイメモZと同じ。
-- kr_space.master:この保存先(ID)が、持ち主のメインか。立つ・消える時:kr_admin_master だけ(運営のログインが要る)。見る所:kr_mine(端末が、切りかえを出すかを決める)だけ。
--   ほかの権限には使わない(見回り・管理は、今までどおり kr_master のログインで決める)。IDの作り直し(kr_rotate)では、同じ行なので残る。
-- 呼び方:kr_mine(p_token) → true/false(無いIDも false)。kr_admin_master(p_token, p_on) → {ok, n:印の付いているIDの数}。無いIDは no_space
begin;
alter table public.kr_space add column master boolean not null default false;
create or replace function public.kr_mine(p_token text) returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select s.master from public.kr_space s where s.token_hash = public._kr_h(p_token)), false)
$$;
create or replace function public.kr_admin_master(p_token text, p_on boolean) returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if not public._kr_is_master() then return jsonb_build_object('ok', false); end if;
  update public.kr_space set master = coalesce(p_on, false) where token_hash = public._kr_h(p_token);
  if not found then raise exception 'no_space'; end if;
  return jsonb_build_object('ok', true, 'n', (select count(*) from public.kr_space where master));
end $$;
revoke all on function public.kr_mine(text) from public, authenticated; grant execute on function public.kr_mine(text) to anon;
revoke all on function public.kr_admin_master(text, boolean) from public, anon; grant execute on function public.kr_admin_master(text, boolean) to authenticated;
commit;
-- 戻し方:drop function public.kr_mine(text), public.kr_admin_master(text, boolean); alter table public.kr_space drop column master;
