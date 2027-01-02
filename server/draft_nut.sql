-- 相手の日記で、その食事の栄養素を見る(下書き。2027-01-02 阿部さん「お互い参考になるよね」→ 本人が選んだ時だけ見せる形で「作って」)。本番に当てた(2027-01-02、sns_meal_nutrients_opt_in_0102)。
-- 当てる前:server/draft_sns.sql・draft_face.sql まで当ててあること。足すだけで、今ある行は変えない。返事には鍵 nut が1つ増える(古いアプリは読まないだけ)。
-- 1. sn_member.nut=見せる印(はじめは false)。立つ時:sn_nut_set。消える時:sn_nut_set で切った・やめた・止められた(下の引き金)。見る所:_sn_item(ボタンを出すか)・sn_nut(返すか)・_sn_me_json(本人の設定の窓)
-- 2. 栄養素の写しは持たない。見るたびに、食事の記録(kr_entry の food)から足す。足すのは、日記に名前が出ている品だけ
-- 呼び方:
--   sn_nut_set(p_token, p_on) → 自分の今の状態(sn_me と同じ形)
--   sn_nut(p_token, p_who, p_id) → {v:[栄養素ごとの合計。全部の品に値が無ければ null], miss:[値の無い品がある栄養素の番号(0から)]}。品ごとの量・カロリー・品の数は返さない
-- 断り方:not_found(見えない・見せていない・食事でない、を分けない)/ bad_arg / not_member / stopped
-- _sn_me_json と _sn_item は、draft_sns.sql の物に nut の1か所ずつを足しただけ(ちがいが増えたら tests/run.js が止める)。
begin;

alter table public.sn_member add column nut boolean not null default false;

create or replace function public._sn_nut_off() returns trigger language plpgsql set search_path to '' as $$
begin new.nut := false; return new; end $$;
revoke all on function public._sn_nut_off() from public, anon, authenticated;
create trigger sn_nut_off before update of state on public.sn_member for each row when (new.state <> 'on') execute function public._sn_nut_off();

create or replace function public._sn_me_json(s uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare m public.sn_member%rowtype; nf int; nn text;
begin
  select * into m from public.sn_member where space = s;
  if m.id is null or m.state = 'left' then
    return jsonb_build_object('member', false, 'closed', (select closed from public.sn_gate));
  end if;
  select count(*)::int, (array_agg(x.name order by x.at desc, x.id))[1] into nf, nn from (
    select p.id, p.name, f.at from public.sn_follow f join public.sn_member p on p.id = f.a and p.state = 'on'
    where f.b = m.id and (m.fol_seen_at is null or f.at > m.fol_seen_at) and not public._sn_blocked(m.id, p.id)) x;
  return jsonb_build_object('member', true, 'who', m.id, 'name', m.name, 'bio', m.bio, 'face', m.face, 'nut', m.nut, 'state', m.state, 'joined_at', m.joined_at,
    'epoch', public._sn_epoch(m.agreed_at), 'cleared', public._sn_cleared(m.id), 'type', public._sn_type(s),
    'n', jsonb_build_object(
      'follows', (select count(*)::int from public.sn_follow f join public.sn_member p on p.id = f.b and p.state = 'on' where f.a = m.id and not public._sn_blocked(m.id, p.id)),
      'followers', (select count(*)::int from public.sn_follow f join public.sn_member p on p.id = f.a and p.state = 'on' where f.b = m.id and not public._sn_blocked(m.id, p.id)),
      'got', (select count(*)::int from public.sn_react c join public.kr_entry e on e.space = c.space and e.id = c.entry and e.pub is not null
              where c.space = s and c.em is not null)),
    'news', jsonb_build_object('fol', nf, 'name', coalesce(nn, '')));
end $$;
revoke all on function public._sn_me_json(uuid) from public, anon, authenticated;

create or replace function public._sn_item(p_me uuid, p_who uuid, p_space uuid, p_name text, p_id text, p_day date, p_data jsonb, p_pub text, p_pub_at timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare post text := coalesce(p_data->>'post',''); slot text; names jsonb := '[]'::jsonb; j jsonb; g smallint; e text;
  mine boolean := p_me is not null and p_me = p_who;
begin
  if post ~ '^m[0-3]$' then
    slot := post;                                      -- 食事:同じ日・同じ欄の、食べた物の名前(量は出さない)
    select coalesce(jsonb_agg(q.n order by q.c, q.i), '[]'::jsonb) into names from (
      select left(f.data->>'n', 40) as n, f.created_at as c, f.id as i from public.kr_entry f
      where f.space = p_space and f.day = p_day and f.kind = 'food' and f.data->>'m' = substr(post, 2, 1) and coalesce(f.data->>'n','') <> ''
        and ((mine and p_pub is null) or p_data->'pubf'->>f.id = public._sn_nh(f.data->>'n'))   -- 出す時に見た名前のままの物だけ(非公開は本人しか見ないので、全部)
      order by f.created_at, f.id limit public._kr_lim('sn_names')) q;
  elsif post like 'x:%' then
    slot := 'x';                                       -- 運動:その運動の名前
    select coalesce(jsonb_agg(left(f.data->>'n', 40)), '[]'::jsonb) into names from public.kr_entry f
      where f.space = p_space and f.id = substr(post, 3) and f.kind = 'ex' and coalesce(f.data->>'n','') <> ''
        and ((mine and p_pub is null) or p_data->'pubf'->>f.id = public._sn_nh(f.data->>'n'));
  else
    slot := 'chat';
  end if;
  j := jsonb_build_object('who', p_who, 'name', p_name, 'face', (select f.face from public.sn_member f where f.id = p_who), 'type', public._sn_type(p_space),
    'id', p_id, 'day', p_day, 'slot', slot,
    'at', case when p_data->>'at' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then p_data->>'at' end,
    'text', coalesce(p_data->>'text',''),
    'ats', case when jsonb_typeof(p_data->'ats') = 'array' and not exists (
              select 1 from jsonb_array_elements(p_data->'ats') as a(v)
              where jsonb_typeof(a.v) <> 'string' or (a.v #>> '{}') !~ '^(([01][0-9]|2[0-3]):[0-5][0-9])?$')
            then p_data->'ats' end,
    'names', names,
    'nut', slot ~ '^m' and p_pub is not null and names <> '[]'::jsonb and (select n.nut from public.sn_member n where n.id = p_who),   -- 本人が見せている食事だけ true。中身は sn_nut で、押した時に
    'photo', (select p.path from public.sn_photo p where p.space = p_space and p.entry = p_id
              and p.at > now() - make_interval(days => public._kr_lim('sn_photo_days'))),
    'pub', p_pub, 'out_at', p_pub_at,
    'nth', public._sn_nth(p_space, p_day), 'mark', public._sn_mark(p_space, p_day), 'mine', mine);
  if mine then
    j := j || jsonb_build_object(
      'state', case when p_pub is null then 'private' when public._sn_hidden(p_who, p_id) then 'hidden'
                    when p_pub = 'flow' and not public._sn_cleared(p_who) then 'wait' else 'out' end,
      'got', coalesce((select jsonb_object_agg(x.em, x.n) from (
                select c.em, count(*) as n from public.sn_react c
                where c.space = p_space and c.entry = p_id and p_pub is not null and c.em is not null group by c.em) x), '{}'::jsonb));   -- 非公開の間は、持ち主にも数を返さない
  elsif p_me is not null then
    select c.gb, c.em into g, e from public.sn_react c where c.who = p_me and c.space = p_space and c.entry = p_id;
    j := j || jsonb_build_object('my', jsonb_build_object('gb', g, 'em', e));
  end if;
  return j;
end $$;
revoke all on function public._sn_item(uuid, uuid, uuid, text, text, date, jsonb, text, timestamptz) from public, anon, authenticated;

create or replace function public.sn_nut_set(p_token text, p_on boolean) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token);
begin
  if p_on is null then raise exception 'bad_arg'; end if;
  update public.sn_member set nut = p_on where id = me and nut <> p_on;
  return public._sn_me_json(public._kr_sid(p_token));
end $$;

create or replace function public.sn_nut(p_token text, p_who uuid, p_id text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); sp uuid := public._sn_target(me, p_who, p_id); d jsonb; dy date; post text; r jsonb;
begin
  select e.data, e.day into d, dy from public.kr_entry e where e.space = sp and e.id = p_id;
  post := coalesce(d->>'post', '');
  if post !~ '^m[0-3]$' or not exists (select 1 from public.sn_member m where m.id = p_who and m.nut) then raise exception 'not_found'; end if;
  with f as (                                          -- _sn_item の名前の並びと、同じ品・同じ上限
    select case when jsonb_typeof(f.data->'v') = 'array' then f.data->'v' else '[]'::jsonb end as v,
           case when jsonb_typeof(f.data->'g') = 'number' then (f.data->>'g')::numeric end as g
    from public.kr_entry f
    where f.space = sp and f.day = dy and f.kind = 'food' and f.data->>'m' = substr(post, 2, 1) and coalesce(f.data->>'n','') <> ''
      and d->'pubf'->>f.id = public._sn_nh(f.data->>'n')
    order by f.created_at, f.id limit public._kr_lim('sn_names')),
  x as (
    select i.i, sum(case when jsonb_typeof(f.v->i.i) = 'number' then (f.v->>i.i)::numeric * f.g / 100 end) as s,
           bool_or(jsonb_typeof(f.v->i.i) is distinct from 'number' or f.g is null) as miss
    from f cross join generate_series(0, least(coalesce((select max(jsonb_array_length(y.v)) from f y), 0), 60) - 1) as i(i) group by i.i)
  select jsonb_build_object('v', jsonb_agg(round(x.s, 3) order by x.i), 'miss', coalesce(jsonb_agg(x.i order by x.i) filter (where x.miss), '[]'::jsonb)) into r from x;
  if r->'v' is null or jsonb_typeof(r->'v') <> 'array' then raise exception 'not_found'; end if;
  return r;
end $$;

revoke all on function public.sn_nut_set(text, boolean), public.sn_nut(text, uuid, text) from public, authenticated;
grant execute on function public.sn_nut_set(text, boolean), public.sn_nut(text, uuid, text) to anon;

commit;
-- 戻し方:draft_sns.sql の _sn_me_json と _sn_item を当て直す → drop function sn_nut, sn_nut_set → drop trigger sn_nut_off → drop function _sn_nut_off → alter table sn_member drop column nut
