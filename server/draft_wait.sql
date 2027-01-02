-- みんなの日記に参加できるまでの残り(版260。阿部さん 2027-01-02「足してよい」)。本番に当てるのは、この1つの関数だけ。表・記録は変えない。
--   sn_me の返事に、まだ1度も参加していない人だけ 'wait':{'age':あと何日,'log':食事の記録があと何日分} を足す。断る決まりは sn_join(draft_sns.sql)で、数え方も同じ。
--   1度やめた人は、sn_join が条件を見ないので付けない。参加中・止められた人にも付けない。前の版のアプリは、知らない鍵を読まない。
--   食事の日数は、足りるかどうかだけ分かればよいので、要る日数で数えるのをやめる(記録が多い人でも重くしない)。
create or replace function public.sn_me(p_token text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); j jsonb := public._sn_me_json(s); made timestamptz; lim int := public._kr_lim('srv_join_log'); have int;
begin
  if (j->>'member')::boolean or exists (select 1 from public.sn_member where space = s) then return j; end if;
  select created_at into made from public.kr_space where id = s;
  if made is null then return j; end if;
  select count(*)::int into have from (
    select 1 from (select distinct e.day from public.kr_entry e where e.space = s and e.day <= current_date + 7 and e.kind in ('food','note')) d
    where public._sn_logged(s, d.day) limit lim) x;
  return j || jsonb_build_object('wait', jsonb_build_object(
    'age', greatest(0, ceil(extract(epoch from made + make_interval(days => public._kr_lim('srv_join_age')) - now()) / 86400))::int,
    'log', lim - have));
end $$;

-- 戻し方:create or replace function public.sn_me(p_token text) returns jsonb language sql stable security definer set search_path to '' as $f$ select public._sn_me_json(public._kr_sid(p_token)) $f$;
