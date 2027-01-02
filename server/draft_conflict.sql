-- 本番に当てた(2027-01-02。migration conflict_save_drop_0102)。2台で同じ記録を直した時に、だまって上書きしない。
-- 足すのは関数3つだけ。表・列・今ある関数は変えない。古い版のアプリとAIの受け口(kr_put・sn_put・kr_del・_kr_ai_put)は、今のまま動く。
-- p_base = 端末が、その記録を最後に見た時の番号。「最後に受け取った rev」と「その後に自分が書いた時に返った seq」の、大きい方。
begin;

-- 見くらべる所(ここ1か所)。先に保存先の行に鍵をかけるので、同時に2台が来ても、1つずつ順に見る。
-- 返す物:null=そのまま書いてよい/{c:'changed',now:{…}}=ほかで変わった/{c:'gone'}=ほかで消えた/{c:'pull'}=端末の番号が古すぎて分からない(受け取ってから、もう一度)
create function public._kr_clash(s uuid, p_id text, p_base bigint) returns jsonb language plpgsql security definer set search_path to '' as $$
declare rv bigint; gf bigint; e public.kr_entry%rowtype;
begin
  select rev, gone_floor into rv, gf from public.kr_space where id = s for update;
  if p_base is null or p_base < 0 or p_base > rv then return jsonb_build_object('c', 'pull', 'rev', rv); end if;
  select * into e from public.kr_entry where space = s and id = p_id;
  if e.id is not null then
    if e.seq > p_base then
      return jsonb_build_object('c', 'changed', 'now', jsonb_build_object('id', e.id, 'day', e.day, 'kind', e.kind, 'data', e.data, 'src', e.src, 'seq', e.seq));
    end if;
    return null;
  end if;
  if exists (select 1 from public.kr_gone g where g.space = s and g.id = p_id and g.seq > p_base) then return jsonb_build_object('c', 'gone', 'seq', (select g.seq from public.kr_gone g where g.space = s and g.id = p_id)); end if;
  if p_base < gf then return jsonb_build_object('c', 'pull', 'rev', rv); end if;   -- 消した知らせを、もう捨てた
  return null;
end $$;

-- 書く。日記も、ほかの記録も、この1つ。中は今の sn_put・kr_put を通る(出し方を決める所は、増やさない)。
create function public.kr_save(p_token text, p_id text, p_day date, p_kind text, p_data jsonb, p_base bigint, p_names jsonb default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); x jsonb := public._kr_clash(s, p_id, p_base); r jsonb := '{}'::jsonb;
begin
  if x is not null then return x; end if;
  if p_names is not null and p_kind = 'note' then r := public.sn_put(p_token, p_id, p_day, p_data, p_names);
  else perform public._kr_put(s, p_id, p_day, p_kind, p_data, 'app'); end if;
  return r || jsonb_build_object('seq', (select seq from public.kr_entry where space = s and id = p_id));
end $$;

-- 消す。
create function public.kr_drop(p_token text, p_id text, p_base bigint) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); x jsonb := public._kr_clash(s, p_id, p_base);
begin
  if x is not null and x->>'c' <> 'gone' then return x; end if;   -- もう消えていれば、それでよい
  perform public.kr_del(p_token, p_id);
  return jsonb_build_object('seq', (select rev from public.kr_space where id = s));
end $$;

revoke all on function public._kr_clash(uuid, text, bigint) from public, anon, authenticated;
revoke all on function public.kr_save(text, text, date, text, jsonb, bigint, jsonb), public.kr_drop(text, text, bigint) from public, authenticated;
grant execute on function public.kr_save(text, text, date, text, jsonb, bigint, jsonb), public.kr_drop(text, text, bigint) to anon;
commit;

-- 戻し方:
-- drop function public.kr_save(text,text,date,text,jsonb,bigint,jsonb); drop function public.kr_drop(text,text,bigint); drop function public._kr_clash(uuid,text,bigint);
