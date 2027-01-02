-- みんなの日記の参加の条件「食事3日分」を、食べた日でなく「入れた日」で数える(阿部さん 2027-01-02「変える」)。さかのぼって一度に入れても、1日と数える。
--   数える所は _sn_typed の1か所。断る sn_join と、残りを言う sn_me が、同じ物を呼ぶ。「記録◯日目」の _sn_nth(食べた日で数える)は変えない。表・記録・条件の日数(_kr_lim)も変えない。
--   入れた日=kr_entry.created_at(日本の日付)。サーバーが付ける時刻で、直しても変わらず、端末からは書けない。IDを作る前の記録は、送った日に入れた事になる。
--   日記だけの日は、3食そろった日(_sn_mark)の分だけ数える(前と同じ見方)。もう参加した人・入り直す人には、ひびかない。
create or replace function public._sn_typed(p_space uuid) returns int language sql stable security definer set search_path to '' as $$
  select count(distinct (e.created_at at time zone 'Asia/Tokyo')::date)::int from public.kr_entry e
  where e.space = p_space and (e.kind = 'food' or (e.kind = 'note' and public._sn_mark(p_space, e.day) = '111'))
$$;
revoke all on function public._sn_typed(uuid) from public, anon, authenticated;

create or replace function public.sn_join(p_token text, p_name text, p_agree boolean) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); m public.sn_member%rowtype; n text;
begin
  select * into m from public.sn_member where space = s for update;
  if m.state = 'on' then return public._sn_me_json(s); end if;
  if m.state = 'stopped' then raise exception 'stopped'; end if;
  if p_agree is not true then raise exception 'bad_agree'; end if;
  n := public._sn_name(p_name);
  if (select closed from public.sn_gate) then raise exception 'closed'; end if;
  if m.state = 'left' then
    if m.name <> n and m.renamed_at > now() - make_interval(days => public._kr_lim('srv_rename')) then raise exception 'busy'; end if;
    update public.sn_member set state = 'on', name = n, agreed_at = now(), left_at = null,
      renamed_at = case when m.name <> n then now() else m.renamed_at end where space = s;
  else
    if (select created_at from public.kr_space where id = s) > now() - make_interval(days => public._kr_lim('srv_join_age'))
       or public._sn_typed(s) < public._kr_lim('srv_join_log') then raise exception 'early'; end if;
    if (select count(*) from public.sn_member where joined_at > now() - interval '1 day') >= public._kr_lim('srv_join_day') then raise exception 'busy'; end if;
    insert into public.sn_member (space, name) values (s, n) on conflict (space) do nothing;
  end if;
  return public._sn_me_json(s);
end $$;

create or replace function public.sn_me(p_token text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); j jsonb := public._sn_me_json(s); made timestamptz;
begin
  if (j->>'member')::boolean or exists (select 1 from public.sn_member where space = s) then return j; end if;
  select created_at into made from public.kr_space where id = s;
  if made is null then return j; end if;
  return j || jsonb_build_object('wait', jsonb_build_object(
    'age', greatest(0, ceil(extract(epoch from made + make_interval(days => public._kr_lim('srv_join_age')) - now()) / 86400))::int,
    'log', greatest(0, public._kr_lim('srv_join_log') - public._sn_typed(s))));
end $$;

-- 戻し方:draft_sns.sql の sn_join と、draft_wait.sql の sn_me をそのまま当て、drop function public._sn_typed(uuid)。
