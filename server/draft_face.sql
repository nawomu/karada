-- みんなの日記のアイコンを増やす(下書き。2026-12-31 阿部さん「好きな画像は選べないの？」「他のキャラクターも入れたら」)。
-- 当てる前:server/draft_sns.sql まで当ててあること。足すだけで、今ある行・関数の返事の形は変えない(face に入る値が増えるだけ)。
-- 1. キャラクター9人を、選べる一覧(_sn_faces)に足す。並びと鍵は、アプリの SNSFACES と同じ(tests/run.js が合わせる)
-- 2. 自分の写真。本人の端末で正方形の128pxに小さくした JPEG を、人1人に1枚だけ持つ。sn_member.face は 'p:'+中身から作った8字(絵が変わると変わるので、端末は写しを使い回せる)
-- 呼び方:
--   sn_face_put(p_token, p_img) → 自分の今の状態(sn_me と同じ形)。p_img は 'data:image/jpeg;base64,…'
--   sn_face_imgs(p_token, p_whos uuid[]) → [{who, face, img}]。40人まで。参加中の人の、今の写真だけ。ブロックした・された人は返さない
--   sn_face_report(p_token, p_who, p_face) → {ok:true}。通報した人には、その写真がすぐ見えなくなる。数える通報(_sn_counts)がちがう人 sn_rep_n 人から来たら、写真を自動で外す(名前の1字に戻る)。外れた写真と同じ物は、もう入れられない
--   sn_admin_faces() → {ok, faces:[{who, name, at, img}]}(運営だけ)/ sn_admin_face_off(p_who) → {ok}(運営が消す。名前の1字に戻る)
-- 断り方:bad_face(形がちがう・大きすぎる・通報で外れた物と同じ)/ busy(20秒に1回まで)/ not_member / stopped
begin;

create or replace function public._sn_faces() returns text[] language sql immutable set search_path to '' as $$
  select array['','z:green','c:mi','c:mash','c:kari','c:mf','c:shuga','c:baby','c:candy','c:fgun','c:robo','z:pink','z:purple','z:orange','z:blue','e:1','e:2','e:3','e:4','e:5','e:6','e:7','e:8','e:9','e:10']
$$;
revoke all on function public._sn_faces() from public, anon, authenticated;

-- 1行=1人の、今のアイコンの写真1枚。立つ時:sn_face_put。消える時:ほかのアイコンを選んだ・やめた・運営が消した・人の行が消えた(下の引き金)。
create table public.sn_face_img (
  who uuid primary key references public.sn_member(id) on delete cascade,
  img text not null check (char_length(img) between 100 and 40000 and img ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$'),
  at timestamptz not null default now()                -- 最後に変えた時(20秒の間かくと、運営の一覧の並び)
);
alter table public.sn_face_img enable row level security;
revoke all on table public.sn_face_img from public, anon, authenticated;

-- 1行=1人が、ある人の写真1枚(face の印)を通報した事。足すだけ。だれが見るか:sn_face_imgs(自分が通報した物は返さない)・_sn_face_bad。
-- 阿部さんが1枚ずつ見回らなくてよいように、通報だけで外れる(12-31)。日記の通報(sn_report)は日記の番号が要るので、別の表にした
create table public.sn_face_report (
  who uuid not null references public.sn_member(id) on delete cascade,
  owner uuid not null references public.sn_member(id) on delete cascade,
  face text not null check (face ~ '^p:[0-9a-f]{8}$'),
  at timestamptz not null default now(),
  primary key (who, owner, face)
);
create index sn_face_report_target on public.sn_face_report (owner, face);
create index sn_face_report_at on public.sn_face_report (who, at);
alter table public.sn_face_report enable row level security;
revoke all on table public.sn_face_report from public, anon, authenticated;

-- この人のこの写真は、通報で外れるか。列で持たず、通報から決める(数え方は、日記の通報と同じ _sn_counts・sn_rep_n)
create or replace function public._sn_face_bad(p_owner uuid, p_face text) returns boolean language sql stable security definer set search_path to '' as $$
  select (select count(*) from public.sn_face_report r where r.owner = p_owner and r.face = p_face and public._sn_counts(r.who, r.at)) >= public._kr_lim('sn_rep_n')
$$;
revoke all on function public._sn_face_bad(uuid, text) from public, anon, authenticated;

-- 写真でないアイコンになったら、写真の行を消す。face を変える所(選ぶ・やめる・保存先を消す・止める)が何か所あっても、ここ1か所で足りる
create or replace function public._sn_face_clean() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.face not like 'p:%' then delete from public.sn_face_img where who = new.id; end if;
  return null;
end $$;
revoke all on function public._sn_face_clean() from public, anon, authenticated;
create trigger sn_face_clean after update of face on public.sn_member for each row when (old.face is distinct from new.face) execute function public._sn_face_clean();

create or replace function public.sn_face_put(p_token text, p_img text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); k text;
begin
  if p_img is null or char_length(p_img) not between 100 and 40000 or p_img !~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$' then raise exception 'bad_face'; end if;
  k := 'p:' || left(encode(sha256(convert_to(p_img, 'utf8')), 'hex'), 8);
  perform 1 from public.sn_member where id = me for update;   -- 同時に2回送っても、1つずつ
  if public._sn_face_bad(me, k) then raise exception 'bad_face'; end if;
  if exists (select 1 from public.sn_face_img f where f.who = me and f.img <> p_img and f.at > now() - interval '20 seconds') then raise exception 'busy'; end if;
  insert into public.sn_face_img (who, img) values (me, p_img) on conflict (who) do update set img = excluded.img, at = case when public.sn_face_img.img = excluded.img then public.sn_face_img.at else now() end;
  update public.sn_member set face = k where id = me;
  return public._sn_me_json(public._kr_sid(p_token));
end $$;

create or replace function public.sn_face_imgs(p_token text, p_whos uuid[]) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('who', m.id, 'face', m.face, 'img', f.img))
    from (select distinct u from unnest(p_whos[1:40]) u) w
      join public.sn_member m on m.id = w.u and m.state = 'on' and m.face like 'p:%'
      join public.sn_face_img f on f.who = m.id
    where not public._sn_blocked(me, m.id)
      and not exists (select 1 from public.sn_face_report r where r.who = me and r.owner = m.id and r.face = m.face)), '[]'::jsonb);
end $$;

create or replace function public.sn_face_report(p_token text, p_who uuid, p_face text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token);
begin
  if p_who = me then raise exception 'cannot'; end if;
  if exists (select 1 from public.sn_face_report where who = me and owner = p_who and face = p_face) then return jsonb_build_object('ok', true); end if;   -- 2回目
  perform 1 from public.sn_member where id = p_who and state = 'on' and face = p_face and face like 'p:%' for update;   -- 今の写真だけ。同時に2人が通報しても、1人ずつ数える
  if not found or public._sn_blocked(me, p_who) then raise exception 'not_found'; end if;
  if (select count(*) from public.sn_face_report where who = me and at > now() - interval '1 day') >= public._kr_lim('sn_report_day') then raise exception 'busy'; end if;
  insert into public.sn_face_report (who, owner, face) values (me, p_who, p_face) on conflict do nothing;
  if public._sn_face_bad(p_who, p_face) then update public.sn_member set face = '' where id = p_who and face = p_face; end if;   -- 写真の行は、引き金が消す
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.sn_admin_faces() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not public._kr_is_master() then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'faces', coalesce((select jsonb_agg(jsonb_build_object('who', x.who, 'name', x.name, 'at', x.at, 'img', x.img) order by x.at desc)
    from (select f.who, m.name, f.at, f.img from public.sn_face_img f join public.sn_member m on m.id = f.who order by f.at desc limit 60) x), '[]'::jsonb));
end $$;
create or replace function public.sn_admin_face_off(p_who uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if not public._kr_is_master() then return jsonb_build_object('ok', false); end if;
  update public.sn_member set face = '' where id = p_who and face like 'p:%';   -- 写真の行は、引き金が消す
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.sn_face_put(text, text), public.sn_face_imgs(text, uuid[]), public.sn_face_report(text, uuid, text) from public, authenticated;
grant execute on function public.sn_face_put(text, text), public.sn_face_imgs(text, uuid[]), public.sn_face_report(text, uuid, text) to anon;
revoke all on function public.sn_admin_faces(), public.sn_admin_face_off(uuid) from public, anon;
grant execute on function public.sn_admin_faces(), public.sn_admin_face_off(uuid) to authenticated;
commit;

-- 戻し方:drop trigger sn_face_clean on public.sn_member; drop function(sn_face_put・sn_face_imgs・sn_face_report・_sn_face_bad・sn_admin_faces・sn_admin_face_off・_sn_face_clean);
--   update public.sn_member set face='' where face like 'p:%' or face like 'c:%'; drop table public.sn_face_img, public.sn_face_report; _sn_faces を draft_sns.sql の形に戻す。
