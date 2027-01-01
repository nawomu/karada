-- ★★ 2026-12-30 夜に本番へ当てた(sns_1_tables_and_inner・sns_2_functions。阿部さんの許可「よい」)。下の「当てていない」は、当てる前の話。
--    同時に送る項目(参加の2回・絵とグー・やめると同時の公開)も、本番で仮の人を使って通した。速さは、人が増えた時の分はまだ。
-- ★★ 2026-12-31 に、_kr_put・_sn_entry_gone・_sn_item・sn_leave の4つを本番で入れかえた(sns_keep_reactions_while_private。非公開の間、反応を残す。阿部さんの許可)。
-- EatMoveZ(karada)「みんなの日記」(SNS)のデータベースの【下書き】。2026-12-28。
-- ★ 下書き。本番に当てていない。手元の PostgreSQL(PGlite。メモリの中)には当てて、終わりの「確かめ」と「点検」を流した(2026-12-29。node tests/sql_draft.mjs)。
--   本物(Supabase)では動かしていない。2つの接続から同時に送る項目(13b・18c)と、速さ(22)は、まだ確かめていない。
-- ★ 当てるのは、毎回、阿部さんの許可をもらってから。当てる前に、試験用の場所で、終わりの「確かめ」を通す。
-- 前提:server/draft_foundation.sql(その1・その2)が、先に当たっている(_kr_lim・kr_entry.seq・kr_gone・kr_delete を使う)。
-- 設計:調査/SNS_最初の版の設計.md の 0・2・2b・4・5・6・9・10章。
-- 当てた後は、同じ中身を server/schema.sql に入れて、このファイルを消す(元は1か所)。
-- 足すだけ。今ある関数の名前と呼び方は変えない。変えるのは _kr_lim(数を足す)と _kr_put(出し方の列を決める)の中身だけ。
-- 2026-12-29:調査/SNS_土台の設計_1229.md の段2を足した(名前の同意・版の番号・通報と見回り・消えた人・参加の条件)。
-- 参加していない人は、sn_ で始まる関数を1つも呼ばない。記録の読み書きの返事の形は、当てる前と同じ。
--
-- ============================================================
-- 返事の形(JSON の鍵)。★元はここ1か所。アプリの見本の裏側(snsApi)も、この形で返す。
-- ============================================================
-- 人の番号 who は、サーバーが出した番号(uuid)。引き継ぎ用のIDと、保存先の番号は、どの返事にも入れない。
--
-- 【出す】 sn_put(p_token, p_id, p_day, p_data, p_names) → {pub, pubn, pube, kept}。日記(kind='note')を書く。参加していなくても保存はする。
--   p_names  本人が画面で見た名前の並び [{id: 記録の番号, n: 名前}](20件まで)。サーバーは変換値にして data.pubf に入れる(名前は写さない)。
--   出すには data に pub と、pubn(持っていなければ 0)・pube(sn_me の epoch)が要る。pubn・pube は、返事の値を端末の日記に入れる。
--   pub が null なら「自分だけ」で保存した。pubn がちがって断った時は、返事の pubn でもう一度押せば出る。
--   kept true=出ている日記を古い版から直したので、文・時刻・名前・出し方は、サーバーの物を残した。
--
-- 【自分】 sn_me(p_token) / sn_join(p_token, p_name, p_agree) / sn_rename(p_token, p_name) / sn_bio(p_token, p_bio) / sn_face(p_token, p_face) が返す
--   参加していない(やめた後もふくむ): {member:false, closed}        closed=新しい参加を止めているか
--   参加中・止められた              : {member:true, who, name, bio, face, state, joined_at, epoch, cleared, type}
--     bio     自己紹介(本人が書く短い文。無ければ '')。sn_bio で書く。空を送ると消える。行は sn_bio_lines まで(こえた改行は、最後の行に続ける)
--     epoch   参加の回(入り直すと変わる)。出す日記の data.pube に、そのまま入れる
--     state   'on'=参加中 / 'stopped'=運営が止めた(この時、下の関数は stopped で断る)
--     cleared 運営が問題なしとした日記が3件たまったか(false の間、自分の日記は流れに出ない。ページには出る)
--     type    {goal, pace, tags:[…]}  保存先の設定 type を読んだ物(写しは持たない。言い方 tone は出さない)
--
-- 【日記1件】(流れ・人のページ・運営の一覧で同じ形)
--   {who, name, type, id, day, slot, at, text, ats, names, photo, pub, out_at, nth, mark, mine, …}
--     id     日記の番号(その人の中で1つ。日記を指す時は who と id の組)
--     day    'YYYY-MM-DD'    slot 'm0'〜'm3'(朝・昼・夕・間食)/ 'x'(運動)/ 'chat'(雑談)
--     at     'HH:MM' か null(はじめて書いた時刻)   ats 継ぎ足しの時刻の並びか null(アプリの ats と同じ)
--     text   ひとこと     names 食べた物の名前の並び(量は無い)。運動の時は運動の名前1つ。雑談は []
--            names は、本人が出す時に見た名前で、今も同じ物だけ(後から足した物・書きかえた物は出ない)
--     photo  写真の置き場所か null(30日をすぎたら null)。★写真の送り方・見せ方は未決定
--     pub    'flow'=公開 / 'page'=前の版の「ページだけ」 / null=非公開(本人の sn_page にだけ出る。out_at も null)     out_at はじめて出した時刻(直しても変わらない)
--     nth    記録◯日目(その日までに、その人が食事を記録した日の数。休んでも減らない。「連続」は数えない)
--     mark   その日の星。朝・昼・夕の3字('101' は、朝と夕に星。アプリの dayStars と同じ決まり。列で持たずに、記録から数える)。運動と間食は、星にしない
--            カロリー・量・点数・順位は、どの返事にも入れない
--     mine   自分の日記か
--     自分の日記だけ: state 'private'=非公開 / 'out'=出ている / 'wait'=運営が見るのを待っている(流れに出ていない)/ 'hidden'=今ほかの人に見えていない
--                     got   {気持ちの鍵: 数}(自分に届いた気持ちの絵。だれからかは、最初の版では返さない。非公開の間は {})
--     人の日記だけ  : my    {gb, em}  自分が付けた反応。gb=1(グー)/-1(ブー)/null、em=気持ちの鍵か null
--   グー・ブーの数と、押した人は、だれにも返さない。
--
-- 【流れ】 sn_flow(p_token, p_tab, p_same, p_next) → {items:[日記1件…], next, today}
--   today 今日、食事を記録した参加中の人の数(出したかどうかは見ない。だれかは返さない。順位は作らない)。★日の境目(どの時刻で「今日」が変わるか)は未決定。今は日本の時刻
--   p_tab 'all'=みんな / 'follow'=フォロー中    p_same true=同じタイプだけ(type.goal が自分と同じ人。自分の goal が空なら、自分の日記だけ)
--   next  続きの印(そのまま次の p_next に渡す。中身は見ない)。null なら終わり。1回20件、新しく出した順
-- 【人のページ】 sn_page(p_token, p_who, p_next) → {person:{who, name, face, bio, type, me, following, muted}, items:[…], next}
--   bio は、ブロックしている間は返事ごと not_found。その人の日記を通報した人には ''(自由な文なので)。流れ(sn_flow)の返事には入れない
--   p_who が null なら自分。日の新しい順。ブーした日記も出る(my.gb=-1。外せるように)
-- 【人の一覧】 sn_people(p_token) → {follows:[{who,name}], blocks:[{who,name}], mutes:[{who,name}]}(ブロックを外す入口)
-- 【フォロー】 sn_follow(p_token, p_who, p_on) → {ok:true, following}     p_on false=外す
-- 【ブロック】 sn_block(p_token, p_who, p_on)  → {ok:true, blocked}       付けると、たがいのフォローも消える
-- 【ミュート】 sn_mute(p_token, p_who, p_on)   → {ok:true, muted}
-- 【反応】     sn_react(p_token, p_who, p_id, p_gb, p_em) → {ok:true, gb, em}
--   p_gb 1/-1 で付ける、0 で外す、null なら変えない。p_em 鍵で付ける、'' で外す、null なら変えない(同じ依頼を2回送っても同じ結果)
-- 【通報】     sn_report(p_token, p_who, p_id, p_why) → {ok:true}   p_why 理由の鍵(今は harass / starve / ad / other)
-- 【やめる】   sn_leave(p_token) → {ok:true}
-- 【運営】(ログインした運営の人だけ。ほかの人には {ok:false})
--   sn_admin_list() → {ok:true, gate:{closed, why, at}, counts:{on, stopped, out, reported, first}, stopped:[{who,name}],
--                      renamed:[{who,name,at}], wait:[日記1件 + {hidden, first, ruled, edited, reports:[{why,n}], reporters:[…]}…]}
--       reporters [{who, name, joined_at, rejected, counted}] 通報した人。rejected=その人の通報の後に「問題なし」になった日記の数、counted=「先に隠す」に数えているか
--       renamed   公開用の名前か自己紹介を変えて、まだ運営が見ていない人 [{who, name, bio, at}](sn_admin_seen_name(p_who) で消える)
--       確かめ待ち・直された日記は、1人 srv_wait_per 件まで(通報の付いた日記は全部)
--       hidden=今隠れているか  first=最初の3件の確かめ待ちの人か  ruled=前の判断('ok'/'hide')か null
--       edited=「問題なし」の後に、文が直されたか(アプリの見本は、いつも false)
--       wait の並び:今の判断より後に通報の付いた日記が先(その中は古い順)。次に、確かめ待ちと、直された日記(古い順)。100件まで。
--       counts.reported=通報の付いた日記の数 / counts.first=そのほかの待ちの数(100件で切る前の数。一覧に入りきっていないかが分かる)
--   sn_admin_rule(p_who, p_id, p_verdict, p_note) → {ok:true}
--       p_verdict 'ok'=問題なし / 'hide'=隠す(どちらも日記1件。p_id が要る)/ 'stop'=その人を止める / 'restore'=戻す(p_id は null)
--   sn_admin_gate(p_closed, p_why) → {ok:true, closed}
--
-- 断る時の言葉(今ある bad_token・no_space・gone などに足す):
--   not_member = 参加していない(やめた後もふくむ)    stopped  = 運営が止めている
--   closed     = 今は新しい参加を止めている          bad_name = 名前が空・長い
--   bad_bio    = 自己紹介が長い
--   bad_face   = 一覧に無い顔の絵
--   bad_agree  = 決まりと16歳以上の印が無い           bad_arg  = 渡した値の形がちがう
--   cannot     = 今はできない(相手がいない・ブロックされている・自分自身。理由は分けない)
--   not_found  = その人・その日記は見えない(無い・ブロック・隠れている、を分けない)
--   busy       = 回数の上限(フォローの数、1日の通報の数、名前の変更の間、1日に参加できる数、書きこみの回数)
--   early      = 参加の条件(保存先を作って3日・記録3日)に足りない
--
-- 決めた事(下書きを書く時に引いた線。阿部さんの確かめ待ちは、返事の notes にも書いた):
--   ・「同じタイプ」は、設定 type の goal(目的)が同じ人。pace と tags は、くらべない。
--   ・出した時刻(pub_at)は、はじめて出した時に1回だけ付く。直しても、出し方を変えても、いったん外して出し直しても、上げ直さない
--     (外して出し直すと上に上がる、という抜け道を作らない)。日記を消して、同じ番号(同じ日・同じ欄)で書き直した時も、前の時刻のまま
--     (時刻は、日記の番号に付く。置き場は sn_out。通報・判断と同じ考え)。
--   ・日記の番号は、サーバーも形を見る:食事は post-日-m0〜m3、運動は post-日-x-…、雑談は chat-日-0 か 1。同じ日・同じ欄で出せるのは1件。
--     ほかの番号で送った日記は、保存はできるが、出ない。1人が1日に新しく出せるのは sn_out_day 件まで(こえた分は、出ない)。
--   ・data.pub と、表の列 pub は、いつも同じ。出せない時(参加していない・止められている・AIが直した・長い・番号がちがう・1日の数をこえた)は、
--     サーバーが data.pub も落として保存する。端末は、次に受け取った時に「自分だけ」に戻った形を知る(印だけ残って、出ていない、を作らない)。
--   ・ブーは、押した人の好みの印。持ち主が、日記を消して書き直しても、ブーの行は残す(気持ちの絵とグーは消す)。非公開の間は、どの反応も消さずに、だれにも返さない。
--   ・「最初の3件」は、人ごとの門。問題なしが3件になるまで、その人の日記は1件も流れに出ない。3件になったら、全部出る。
--   ・自分の日記は、待ち・隠れの時も、自分の流れとページには出る(state で見分ける)。
--   ・ミュートとブーは、流れにだけ効く。その人のページを開けば見える。通報した日記は、自分にはどこにも出ない。
--   ・通報と運営の判断は、日記を消しても残る(日記の番号は日と欄で決まるので、消して書き直しても、通報が付いたまま)。
--     保存先をまとめて消しても、人の行は残り(名前は空・保存先とは切れる)、通報と判断は残る。その人の通報を数えるのは、消えてから14日まで。
--     判断の後に来た通報だけを、次の「2人」に数える。
--   ・「先に隠す」に数える通報は、参加7日以上・最初の3件が済んだ・却下(通報の後に「問題なし」)が3件未満の、止められていない人の物だけ。
--   ・IDを作り直すと、参加中の人は「止めた」状態になる(戻すのは運営の restore)。
--   ・止められた人の通報は数えない。通報した人の「参加7日以上」は、通報した時点で見る。
--   ・やめても、ブロックの行は残す(やめて入り直して、ブロックをすり抜けるのを防ぐ)。人の番号も同じまま。
--   ・AI(受け口)が書いた・直したメモは、出ない(出し方は、アプリから書いた日記だけ)。AIのコメントには、反応も通報も付かない。
--   ・気持ちの絵の鍵と、通報の理由の鍵は、サーバーでは形(小文字の英字1〜12字)だけを見る。一覧の元は、アプリの定義1か所。
-- 未決定(この下書きに入っていない):
--   ・写真の送り方と見せ方(ストレージの置き場、だれが置くか、URLの作り方、30日で本体を消す係)。表と期限だけ書いた。
--   ・出さない言葉(名前とひとことのふるい)の表。今は、名前の長さと制御文字だけを見る。
--   ・運動の「1日4件目からページだけ」は、アプリが決める(本人が変えられるので、サーバーでは止めていない)。
--   ・1回のひとこと80字は、サーバーも1回ぶんで数える(_sn_fits)。切れ目は、継ぎ足しの時刻 data.ats(アプリの piecesOf と同じ読み方)。
--     ats が無ければ、全部で1回ぶん(改行で分けても80字)。回数は5回まで。こえた日記は、保存はできるが、出ない。
--   ・1人が保存先をいくつも作って、2人ぶん・3人ぶんになる事(通報2人、止められた後の入り直し、ブロックのすり抜け)は、この下書きでは防げない。
--     保存先は名前なしで作れるため。阿部さんに決めてもらう(確認事項.md)。
--   ・カロリーを出す切りかえ(本人が選んだ時だけ)。届いた気持ちの絵に、名前を付けるか。古い写真の行を消す係(_sn_sweep)を、いつ呼ぶか。
--   ・数(80字・30日・3件・7日・2人・20件)は、アプリの LIMITS と、ここの _kr_lim の2か所にある。当てる時に、
--     テストで食い違いを見つけられるようにして、データの決まり.md に書く(CLAUDE.md の決まり1)。

begin;

-- ============================================================
-- 1. 上限の数(元はここ1か所。draft_foundation.sql の _kr_lim に、sn_ の行を足した形)
-- ============================================================
create or replace function public._kr_lim(k text) returns int language sql immutable set search_path to '' as $$
  select case k
    when 'create_hour' then 200      -- (土台)1時間に新しく作れる保存先の数
    when 'create_day'  then 1000     -- (土台)1日に新しく作れる保存先の数
    when 'rotate_min'  then 10       -- (土台)IDの作り直しの間の分数
    when 'gone_days'   then 90       -- (土台)消した知らせを残す日数
    when 'gone_max'    then 30000    -- (土台)消した知らせの上限
    when 'page'        then 500      -- (土台)変わった分を1回で返す件数
    when 'write_10min' then 5000     -- (土台)保存先1つが、10分で書きこめる回数
    -- ↓ srv_ は、サーバーだけが持つ数(アプリの LIMITS には無い)。値は 調査/SNS_土台の設計_1229.md のおすすめ。アプリにも置く時は、テストの対応表に足す
    when 'srv_join_age'  then 3      -- 参加:保存先を作ってからの日数
    when 'srv_join_log'  then 3      -- 参加:食事を記録した日の数
    when 'srv_join_day'  then 50     -- 1日に新しく参加できる人の数(全体で。安全弁)
    when 'srv_out_new'   then 3      -- 最初の3件が済む前の人が、1日に新しく出せる日記の数
    when 'srv_wait_per'  then 3      -- 運営の一覧に並べる、通報の無い待ちの日記の数(1人あたり)
    when 'srv_rej_n'     then 3      -- この数の日記が「問題なし」になった通報者は、「先に隠す」に数えない
    when 'srv_gone_rep'  then 14     -- 保存先を消した人の通報を数える日数(消えてから)
    when 'srv_rename'    then 7      -- 公開用の名前を変えられる間かく(日)
    when 'sn_page'       then 20     -- 流れ・ページを1回で返す件数
    when 'sn_say'        then 80     -- 出す日記の1行の字数(暫定。阿部さん 2026-12-28)
    when 'sn_lines'      then 5      -- 出す日記の継ぎ足しの回数(全部の字数の線に使う)
    when 'sn_name'       then 20     -- 公開用の名前の字数
    when 'sn_names'      then 20     -- 1件に添える、食べた物の名前の数
    when 'sn_bio'        then 80     -- 自己紹介の字数
    when 'sn_bio_lines'  then 5      -- 自己紹介の行の数(こえた改行は、最後の行に続ける)
    when 'sn_photo_days' then 30     -- サーバーの写真を出す日数
    when 'sn_review'     then 0      -- はじめの日記の「確かめ待ち」を使うか(0=使わない。出したらすぐ流れに出る。1=使う)。アプリの LIMITS.snsReview と同じ(阿部さん 2026-12-30)
    when 'sn_first'      then 3      -- sn_review が 1 の時:新しい人が流れに出るまでに要る、問題なしの日記の数
    when 'sn_rep_days'   then 7      -- 通報が「先に隠す」に数えられるまでの、参加からの日数
    when 'sn_rep_n'      then 2      -- 先に隠すのに要る、ちがう人の数
    when 'sn_follow_max' then 2000   -- 1人がフォローできる数
    when 'sn_report_day' then 30     -- 1人が1日に通報できる数
    when 'sn_admin'      then 100    -- 運営の一覧を1回で返す件数
    when 'sn_chat'       then 2      -- 1日に出せる雑談の数(アプリの雑談の上限と同じ。番号 chat-日-0 と 1)
    when 'sn_out_day'    then 30     -- 1人が1日に、新しく出せる日記の数(1人の日記で流れを埋めるのを防ぐ)
    when 'sn_hide_max'   then 2000   -- 1人がブロック・ミュートできる人の数(それぞれ)
    when 'sn_suggest'    then 10     -- 「人をさがす」で、1回にすすめる人の数
    when 'sn_sug_days'   then 30     -- すすめに出す人:この日数の間に、流れへ日記を出した人
    when 'sn_sug_start'  then 14     -- 「同じころに始めた」と言う、記録を始めた日の差(日)
    when 'sn_ties'       then 200    -- つながりの一覧の、フォロワー・気持ちをくれた人を返す人数(それぞれ。新しい順)
  end $$;
revoke all on function public._kr_lim(text) from public, anon, authenticated;

-- ============================================================
-- 2. 表(どれも RLS 有効・ポリシー0個=直接はさわれない。入口は下の関数だけ)
-- ============================================================

-- 1行=SNSに参加した1人。番号はサーバーが出す。保存先1つに1人。タイプは持たない(保存先の設定を読む)。
-- 状態:on=参加中 / left=やめた / stopped=運営が止めた。
-- 立つ時:sn_join。変わる時:sn_leave(left)、sn_admin_rule(stopped・戻す)、IDの作り直し(stopped)、保存先をまとめて消した時。
-- 消える時:消さない(止めた人・通報した人の行が消えると、通報がまた数えられたり、隠れた日記が戻ったりする)。
create table public.sn_member (
  id uuid primary key default gen_random_uuid(),
  space uuid unique references public.kr_space(id) on delete set null,   -- 保存先をまとめて消した人は null(人の行は残す)
  name text not null,                                  -- 公開用の名前(呼び名 nick とは別)。保存先を消した人は空
  bio text not null default '',                        -- 自己紹介(本人が書く短い文)。やめた人・保存先を消した人は空
  face text not null default '',                       -- 顔の絵の番号(_sn_faces の1つ。'' は名前の1字)。やめた人・保存先を消した人は空
  bio_at timestamptz,                                  -- 自己紹介を最後に変えた時(運営の一覧 renamed に出すため。名前の 7日に1回とは別に数える)
  state text not null default 'on' check (state in ('on','left','stopped')),
  agreed_at timestamptz not null default now(),        -- 決まりと「16歳以上」に印を付けた時
  joined_at timestamptz not null default now(),        -- はじめて参加した時(入り直しても変えない)
  left_at timestamptz,                                 -- やめた時・保存先を消した時。入り直したら null
  renamed_at timestamptz,                              -- 公開用の名前を最後に変えた時(参加の時は入れない)
  name_seen_at timestamptz,                            -- 運営が、変えた名前・自己紹介を見た時
  fol_seen_at timestamptz                              -- フォロワーの一覧を最後に開いた時(sn_seen)。空=まだ開いていない。これより後のフォローが「新しいフォロワー」(数えるのは _sn_me_json の1か所)。消さない(上書き)
);
alter table public.sn_member enable row level security;
revoke all on table public.sn_member from public, anon, authenticated;

-- 日記1件の性質:出し方と、はじめて出した時刻。値を決めるのは _kr_put の1か所(端末は直接さわれない)。
-- pub:flow=流れとページ / page=ページだけ / null=自分だけ。元は data.pub。出せない時(参加していない・AIが書いた・長すぎる)は null。
-- pub_at:はじめて pub が付いた時に1回だけ入る。その後は変えない。
alter table public.kr_entry add column pub text check (pub in ('flow','page'));
alter table public.kr_entry add column pub_at timestamptz;
alter table public.kr_entry add column pub_edit timestamptz;   -- 出している文が、最後に変わった時(運営の「問題なし」の後に直されたかを見る。sn_admin_list)
create index kr_entry_flow on public.kr_entry (pub_at desc) where pub = 'flow';
create index kr_entry_out on public.kr_entry (space, day desc) where pub is not null;

-- 1行=日記の番号(保存先+番号)の、はじめて出た時刻と、版の番号。日記を消しても残す(同じ番号で書き直しても、上に上げ直さない・古い端末が出せない)。
-- at:はじめて出た時刻。一度入れたら変えない。まだ一度も出ていない番号(消しただけ)は null。
-- n :版の番号。公開の中身(文・時刻・名前・出し方)が変わる・出なくなる・日記を消す、のたびに +1。端末の data.pubn がこれと同じ時だけ、出せる・直せる。
-- 立つ時:_kr_put(公開の中身が変わった時)、_sn_entry_gone(日記を消した時)。見る所:_kr_put、_sn_pub(1日に新しく出せる数)。
-- 消える時:保存先をまとめて消した時。
create table public.sn_out (
  space uuid not null references public.kr_space(id) on delete cascade,
  entry text not null,
  at timestamptz default now(),
  n int not null default 0,
  primary key (space, entry)
);
create index sn_out_at on public.sn_out (space, at);
alter table public.sn_out enable row level security;
revoke all on table public.sn_out from public, anon, authenticated;

-- 1行=出した日記1件の写真1枚の置き場所。日記1件に1枚。
-- 立つ時:★未決定(写真の送り方が決まった時に、置く関数を足す)。
-- 見る所:_sn_item(30日をすぎた行は返さない)。消える時:日記を消した時・出し方を外した時・やめた時・_sn_sweep。
create table public.sn_photo (
  space uuid not null,
  entry text not null,
  path text not null,                                  -- 置き場所(長辺960px。320pxの置き場所は、同じ名前から決める。★未決定)
  at timestamptz not null default now(),
  primary key (space, entry),
  foreign key (space, entry) references public.kr_entry(space, id) on delete cascade
);
create index sn_photo_at on public.sn_photo (at);
alter table public.sn_photo enable row level security;
revoke all on table public.sn_photo from public, anon, authenticated;

-- 1行=a が b をフォローしている。組で1行。
create table public.sn_follow (
  a uuid not null references public.sn_member(id) on delete cascade,
  b uuid not null references public.sn_member(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (a, b), check (a <> b)
);
create index sn_follow_b on public.sn_follow (b);
alter table public.sn_follow enable row level security;
revoke all on table public.sn_follow from public, anon, authenticated;

-- 1行=a が b を見えなくしている。効き目は両方向(a も b も、たがいの日記とページが見えない)。
create table public.sn_block (
  a uuid not null references public.sn_member(id) on delete cascade,
  b uuid not null references public.sn_member(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (a, b), check (a <> b)
);
create index sn_block_b on public.sn_block (b);
alter table public.sn_block enable row level security;
revoke all on table public.sn_block from public, anon, authenticated;

-- 1行=a が b を、自分の流れから消している(相手には知られない。ブロックより軽い)。
create table public.sn_mute (
  a uuid not null references public.sn_member(id) on delete cascade,
  b uuid not null references public.sn_member(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (a, b), check (a <> b)
);
alter table public.sn_mute enable row level security;
revoke all on table public.sn_mute from public, anon, authenticated;

-- 1行=ある人が、ある日記に付けた反応(状態)。人と日記の組で1行。両方とも無しになったら、行を消す。
-- gb:1=グー / -1=ブー(自分の好みの印。だれにも見せない)。em:気持ちの絵の鍵(相手に届く)。
-- 日記の行にはつながない(保存先にだけつなぐ)。持ち主が非公開にした間は、行を残して、だれにも返さない(2026-12-31。公開に戻すと、また出る)。
-- 日記を消した時だけ、_sn_unreact が、気持ちの絵とグーを消して、ブーだけ残す
-- (ブーした日記が、外して出し直すと、また流れに出てくる、を防ぐ)。
create table public.sn_react (
  who uuid not null references public.sn_member(id) on delete cascade,
  space uuid not null,                                 -- 日記の持ち主の保存先(返事には出さない)
  entry text not null,
  gb smallint check (gb in (1, -1)),
  em text check (em ~ '^[a-z]{1,12}$'),
  at timestamptz not null default now(),
  primary key (who, space, entry),
  foreign key (space) references public.kr_space(id) on delete cascade,
  check (gb is not null or em is not null)
);
create index sn_react_entry on public.sn_react (space, entry);
alter table public.sn_react enable row level security;
revoke all on table public.sn_react from public, anon, authenticated;

-- 1行=ある人が、ある日記を、ある理由で通報した(起きた事。足すだけで、書きかえない)。人と日記の組で1行。
-- 日記の行にはつながない(日記を消して書き直しても、通報が残るように)。
create table public.sn_report (
  who uuid not null references public.sn_member(id) on delete cascade,
  owner uuid not null references public.sn_member(id) on delete cascade,
  entry text not null,
  why text not null check (why ~ '^[a-z]{1,12}$'),
  at timestamptz not null default now(),
  primary key (who, owner, entry)
);
create index sn_report_target on public.sn_report (owner, entry);
create index sn_report_at on public.sn_report (who, at);
alter table public.sn_report enable row level security;
revoke all on table public.sn_report from public, anon, authenticated;

-- 1行=運営が、ある日記(entry あり)か、ある人(entry 無し)について下した判断(起きた事。足すだけ)。
-- ok=問題なし / hide=その1件を隠す / stop=その人を止める / restore=止めたのを戻す。新しい行が、今の判断。
create table public.sn_ruling (
  id bigint generated always as identity primary key,
  member uuid not null references public.sn_member(id) on delete cascade,
  entry text,
  verdict text not null check (verdict in ('ok','hide','stop','restore')),
  note text not null default '',
  by uuid,                                             -- 判断した運営の人(auth.uid())
  at timestamptz not null default now(),
  check ((verdict in ('ok','hide')) = (entry is not null))
);
create index sn_ruling_target on public.sn_ruling (member, entry, id);
alter table public.sn_ruling enable row level security;
revoke all on table public.sn_ruling from public, anon, authenticated;

-- 全体で1行。「新しい参加を止めているか」と、その理由と日時。立てる・戻すのは sn_admin_gate。見る所は sn_join。
create table public.sn_gate (
  one boolean primary key default true check (one),
  closed boolean not null default false,
  why text not null default '',
  at timestamptz not null default now()
);
insert into public.sn_gate (one) values (true);
alter table public.sn_gate enable row level security;
revoke all on table public.sn_gate from public, anon, authenticated;

-- ============================================================
-- 3. 中だけで使う関数(anon には許さない)
-- ============================================================

-- 出せる長さか(ここ1か所)。1回ぶんのひとこと(改行もふくめて)が sn_say 字まで、回数は sn_lines 回まで。
-- 1回ぶんの切れ目は、継ぎ足しの時刻 data.ats(行と同じ数だけ並び、1つ目が空でない時だけ使う。空でない所が、1回ぶんの始まり)。
-- ats が無い・形が合わない時は、全部で1回ぶん(改行で分けても、80字をぬけられない)。アプリの snsFits と同じ線。
create or replace function public._sn_fits(p_data jsonb) returns boolean language sql immutable set search_path to '' as $$
  with l as (select x.v, x.i from regexp_split_to_table(coalesce(p_data->>'text',''), E'\n') with ordinality as x(v, i)),
       a as (select (y.v #>> '{}') as v, y.i from jsonb_array_elements(case when jsonb_typeof(p_data->'ats') = 'array' then p_data->'ats' else '[]'::jsonb end) with ordinality as y(v, i)),
       ok as (select (select count(*) from a) = (select count(*) from l) and coalesce((select a.v <> '' from a where a.i = 1), false) as v),
       p as (select l.v, case when (select ok.v from ok) then (select count(*) from a where a.i <= l.i and a.v <> '') else 1 end as piece from l)
  select coalesce((select max(q.n) from (select sum(char_length(p.v)) + count(*) - 1 as n from p group by p.piece) q), 0) <= public._kr_lim('sn_say')
     and (select count(distinct p.piece) from p) <= public._kr_lim('sn_lines')
$$;
revoke all on function public._sn_fits(jsonb) from public, anon, authenticated;

-- 「見てから出す」も列で持たない。今の判断が ok の日記が、3件あるか(ここ1か所)。
-- スイッチ sn_review が 0 の時は、だれでも通った扱い(確かめ待ちを作らない)。この1か所を通るので、流れ・state・運営の一覧・1日に出せる数・通報の数え方が、そろって切りかわる。
create or replace function public._sn_cleared(p_member uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select public._kr_lim('sn_review') = 0 or (select count(*) from (
      select distinct on (g.entry) g.verdict from public.sn_ruling g
      where g.member = p_member and g.entry is not null order by g.entry, g.id desc) x
    where x.verdict = 'ok') >= public._kr_lim('sn_first')
$$;
revoke all on function public._sn_cleared(uuid) from public, anon, authenticated;

-- 参加の回(端末の data.pube とくらべる)。参加・入り直しの時刻 agreed_at から作る(列を足さない)。
create or replace function public._sn_epoch(p_agreed timestamptz) returns bigint language sql immutable set search_path to ''
as $$ select (extract(epoch from p_agreed) * 1000000)::bigint $$;
revoke all on function public._sn_epoch(timestamptz) from public, anon, authenticated;

-- 名前の変換値(data.pubf に入れる。名前の写しは持たない)。
create or replace function public._sn_nh(p_name text) returns text language sql immutable set search_path to ''
as $$ select left(encode(sha256(convert_to(p_name, 'utf8')), 'hex'), 16) $$;
revoke all on function public._sn_nh(text) from public, anon, authenticated;

-- 日記1件の出し方を決める所(ここ1か所。_kr_put が呼ぶ)。出せない時は null。
-- 見る事:アプリから書いた日記か/番号が、日と欄で決まる形か(食事 post-日-m0〜m3、運動 post-日-x-…、雑談 chat-日-0〜)/
--   同じ日・同じ欄に、出している日記がほかに無いか/長さ/参加中か/1日に新しく出せる数(もう出した事のある番号は数えない)。
-- 版の番号と参加の回(data.pubn・pube)は、呼ぶ側の _kr_put が先に見る。
-- 番号を端末が自由に決められると、隠された日記を別の番号で出し直したり、1人の日記で流れを埋めたりできるため、サーバーでも形を見る。
create or replace function public._sn_pub(s uuid, p_id text, p_day date, p_kind text, p_data jsonb, p_src text) returns text language sql stable security definer set search_path to '' as $$
  select case when p_kind = 'note' and p_src = 'app'
      and p_data->>'pub' in ('flow','page')
      and not (p_data ? 're') and not (p_data ? 'ai') and not (p_data ? 'ask') and not (p_data ? 'undo')   -- AIのコメント・AI待ち・控えは出ない
      and (   (coalesce(p_data->>'post','') ~ '^m[0-3]$' and p_id = 'post-' || to_char(p_day, 'YYYY-MM-DD') || '-' || (p_data->>'post'))
           or (coalesce(p_data->>'post','') ~ '^x:[A-Za-z0-9_-]{1,40}$' and p_id ~ ('^post-' || to_char(p_day, 'YYYY-MM-DD') || '-x-[A-Za-z0-9_-]{1,40}$'))
           or (p_data->'chat' = 'true'::jsonb and not (p_data ? 'post')
               and p_id ~ ('^chat-' || to_char(p_day, 'YYYY-MM-DD') || '-[0-' || (public._kr_lim('sn_chat') - 1)::text || ']$')))
      and not exists (select 1 from public.kr_entry o where o.space = s and o.day = p_day and o.kind = 'note' and o.pub is not null
                      and o.id <> p_id and o.data->>'post' = p_data->>'post')                           -- 同じ日・同じ欄で出せるのは1件
      and public._sn_fits(p_data)
      and exists (select 1 from public.sn_member m where m.space = s and m.state = 'on'
          and (exists (select 1 from public.sn_out o where o.space = s and o.entry = p_id and o.at is not null)
               or (select count(*) from public.sn_out o where o.space = s and o.at > now() - interval '1 day')
                  < case when public._sn_cleared(m.id) then public._kr_lim('sn_out_day') else public._kr_lim('srv_out_new') end))
    then p_data->>'pub' end
$$;
revoke all on function public._sn_pub(uuid, text, date, text, jsonb, text) from public, anon, authenticated;

-- 日記を消した時に、付いていた反応を片づける(ここ1か所。非公開・やめるでは呼ばない=かくすだけ)。気持ちの絵とグーは消す。ブーの行だけ残す。
create or replace function public._sn_unreact(s uuid, p_entry text) returns void language sql security definer set search_path to '' as $$
  delete from public.sn_react where space = s and entry = p_entry and gb is distinct from -1;
  update public.sn_react set em = null where space = s and entry = p_entry and em is not null;
$$;
revoke all on function public._sn_unreact(uuid, text) from public, anon, authenticated;

-- 書きこむ所(アプリも AI もここを通る)。draft_foundation.sql その2の形に、出し方の列を足した。呼び方と返事は同じ。
-- はじめの update(保存先の行の鍵)で、同じ保存先の書きこみと sn_leave が、1つずつ順に動く。
-- 出す時の決まり(上から順。調査/SNS_土台の設計_1229.md 2章):
--   1. pub が無い(外す)→ いつでも通す。
--   2. pubn か pube が無い、pube が今の回とちがう → pub を落として保存(自分だけ)。
--   3. 今は出ていない日記 → pubn が版の番号と同じ時だけ出す。
--   4. 出ている日記で版が同じ → 直しを通す。公開の中身が変われば、版を +1。
--   5. 出ている日記で版が古い → 出たまま。文・時刻・名前・出し方は今の物を残す(「ページだけ」に狭くするのは通す)。
-- data.pubf(同意した名前の変換値)は、サーバーだけが作る。端末の送った物は捨てる。作り直すのは sn_put だけ(karada.pubf で受け取る)。
create or replace function public._kr_put(s uuid, p_id text, p_day date, p_kind text, p_data jsonb, p_src text) returns void language plpgsql security definer set search_path to '' as $$
declare r bigint; v_pub text; v_at timestamptz; d jsonb; o public.kr_entry%rowtype; m public.sn_member%rowtype;
  v_n int := 0; v_epoch bigint; v_diary boolean; v_names jsonb; v_pubf jsonb; v_ok boolean := false; v_stale boolean := false; v_chg boolean;
begin
  v_names := nullif(current_setting('karada.pubf', true), '')::jsonb;   -- sn_put が渡す、同意した名前。1回使ったら消す
  perform set_config('karada.pubf', '', true);
  perform set_config('karada.kept', '', true);
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'bad_id'; end if;
  if p_day is null or p_day < date '2020-01-01' or p_day > current_date + 7 then raise exception 'bad_day'; end if;
  if p_data is null or jsonb_typeof(p_data)<>'object' then raise exception 'bad_data'; end if;
  d := p_data - 'pubf';                                -- 長さは、サーバーが足す分を除いて数える
  if octet_length(d::text) > 3000 then raise exception 'bad_data'; end if;
  update public.kr_space set rev=rev+1, updated_at=now() where id=s returning rev into r;
  perform public._kr_busy(s);
  select * into o from public.kr_entry where space=s and id=p_id;
  if o.id is null and (select count(*) from public.kr_entry where space=s) >= 30000 then raise exception 'full'; end if;   -- 新しい番号の時だけ(外すは通す)
  v_diary := p_kind = 'note' and p_id ~ '^(post|chat)-';
  select * into m from public.sn_member where space = s;
  if m.id is not null and v_diary then
    v_n := coalesce((select x.n from public.sn_out x where x.space = s and x.entry = p_id), 0);
    v_epoch := public._sn_epoch(m.agreed_at);
  end if;
  if m.state = 'on' and v_diary and p_src = 'app' and d->>'pub' in ('flow','page') and d->'pubn' is not null and d->'pube' = to_jsonb(v_epoch) then
    if o.pub is null then
      v_ok := d->'pubn' = to_jsonb(v_n);
    else
      v_ok := true;
      if d->'pubn' <> to_jsonb(v_n) then               -- 版が古い:公開の中身は、今の物を残す
        v_stale := true;
        d := (d - '{text,at,ats,post,chat}'::text[])
          || coalesce((select jsonb_object_agg(k.key, k.value) from jsonb_each(o.data) k where k.key in ('text','at','ats','post','chat')), '{}'::jsonb)
          || jsonb_build_object('pub', case when d->>'pub' = 'page' then 'page' else o.pub end);
      end if;
    end if;
  end if;
  if v_ok then v_pub := public._sn_pub(s, p_id, p_day, p_kind, d, p_src); end if;
  if v_pub is null then
    d := d - 'pub';                                    -- 出せない時は、data.pub も落とす(data.pub と、列 pub は、いつも同じ)
  else
    v_pubf := case when v_names is not null and not v_stale then v_names when o.pub is not null then o.data->'pubf' end;
    if v_pubf <> '{}'::jsonb then d := d || jsonb_build_object('pubf', v_pubf); end if;
  end if;
  v_chg := o.pub is distinct from v_pub or (v_pub is not null and ((o.data->>'text') is distinct from (d->>'text')
    or (o.data->'at') is distinct from (d->'at') or (o.data->'ats') is distinct from (d->'ats') or (o.data->'pubf') is distinct from (d->'pubf')));
  if v_stale and v_pub is not null and ((p_data->>'text') is distinct from (d->>'text') or (p_data->'at') is distinct from (d->'at')
     or (p_data->'ats') is distinct from (d->'ats') or (p_data->>'pub') is distinct from v_pub
     or (v_names is not null and v_names is distinct from coalesce(d->'pubf', '{}'::jsonb))) then
    perform set_config('karada.kept', 'true', true);
  end if;
  if m.id is not null and v_diary then
    if v_chg then
      v_n := v_n + 1;
      insert into public.sn_out (space, entry, at, n) values (s, p_id, case when v_pub is not null then now() end, v_n)
        on conflict (space, entry) do update set n = excluded.n, at = coalesce(public.sn_out.at, excluded.at);   -- はじめて出した時刻は変えない
    end if;
    -- 端末が知る版と回は、断った時も、今の値で上書きする
    d := (d - 'pubn' - 'pube') || jsonb_build_object('pubn', v_n)
      || case when m.state <> 'left' then jsonb_build_object('pube', v_epoch) else '{}'::jsonb end;
  end if;
  if v_pub is not null then select x.at into v_at from public.sn_out x where x.space = s and x.entry = p_id; end if;
  insert into public.kr_entry as t (space,id,day,kind,data,src,seq,pub,pub_at,pub_edit)
    values (s,p_id,p_day,p_kind,d,p_src,r,v_pub,v_at, case when v_pub is not null then now() end)
    on conflict (space,id) do update set day=excluded.day, kind=excluded.kind, data=excluded.data, seq=excluded.seq,
      pub=excluded.pub, pub_at=coalesce(excluded.pub_at, t.pub_at),   -- 出した時刻は、はじめの1回だけ。直しても上げ直さない
      pub_edit=case when excluded.pub is null then t.pub_edit         -- 文・時刻・名前が変わった時(運営の「問題なし」の後の直しを見る)
                    when t.pub is null or (t.data->>'text') is distinct from (excluded.data->>'text')
                      or (t.data->'at') is distinct from (excluded.data->'at') or (t.data->'ats') is distinct from (excluded.data->'ats')
                      or (t.data->'pubf') is distinct from (excluded.data->'pubf') then now()
                    else t.pub_edit end;
  delete from public.kr_gone where space=s and id=p_id;
  if v_pub is null and p_kind = 'note' then            -- 出し方を外した時:写真を消す。反応(気持ちの絵・グー・ブー)・通報・判断は残す。非公開の間は、だれにも返らない
    delete from public.sn_photo where space=s and entry=p_id;
  end if;
end $$;
-- 日記を消した時(kr_del):写真は一緒に消える(on delete cascade)。反応は、下のトリガーが片づける(ブーだけ残す)。
-- 版の番号を +1 する(一度も出していない日記も。消す前に「出す」を押した端末が、後から出せないように)。
create or replace function public._sn_entry_gone() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform public._sn_unreact(old.space, old.id);         -- 非公開のまま消した日記にも、かくしていた反応がある
  if old.id ~ '^(post|chat)-' and exists (select 1 from public.kr_space k where k.id = old.space)   -- 保存先ごと消える時は、足さない
     and exists (select 1 from public.sn_member m where m.space = old.space) then
    insert into public.sn_out (space, entry, at, n) values (old.space, old.id, null, 1)
      on conflict (space, entry) do update set n = public.sn_out.n + 1;
  end if;
  return null;
end $$;
revoke all on function public._sn_entry_gone() from public, anon, authenticated;
create trigger sn_entry_gone after delete on public.kr_entry
  for each row when (old.kind = 'note') execute function public._sn_entry_gone();

-- 保存先をまとめて消した時(kr_delete):人の行は残す。名前を空にし、つながりは外し(space は null になる)、フォロー・ブロック・ミュート・反応を消す。
-- 通報と判断は残る(消すと、隠れた日記が戻る)。止められた人は、止められたまま残る(その人の通報は数えない)。
create or replace function public._sn_space_gone() returns trigger language plpgsql security definer set search_path to '' as $$
declare me uuid;
begin
  select id into me from public.sn_member where space = old.id for update;
  if me is not null then
    delete from public.sn_follow where a = me or b = me;
    delete from public.sn_block where a = me or b = me;
    delete from public.sn_mute where a = me or b = me;
    delete from public.sn_react where who = me;
    update public.sn_member set name = '', bio = '', face = '', state = case when state = 'stopped' then 'stopped' else 'left' end, left_at = now() where id = me;
  end if;
  return old;
end $$;
revoke all on function public._sn_space_gone() from public, anon, authenticated;
create trigger sn_space_gone before delete on public.kr_space for each row execute function public._sn_space_gone();

-- IDを作り直した時(kr_rotate):参加中の人は止める。もれたIDで作り直されると、本人の名前と日記が公開されたまま、本人が締め出されるため。
-- 戻すのは運営だけ(sn_admin_rule の restore)。
create or replace function public._sn_rotated() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  with x as (update public.sn_member set state = 'stopped' where space = new.id and state = 'on' returning id)
    insert into public.sn_ruling (member, entry, verdict, note) select x.id, null, 'stop', 'IDの作り直し' from x;
  return null;
end $$;
revoke all on function public._sn_rotated() from public, anon, authenticated;
create trigger sn_rotated after update of token_hash on public.kr_space
  for each row when (old.token_hash is distinct from new.token_hash) execute function public._sn_rotated();

-- IDから、参加中の人の番号を引く所(sn_ の関数は、ほぼ全部ここを通る)。
create or replace function public._sn_me(p_token text) returns uuid language plpgsql stable security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); me uuid; st text;
begin
  select id, state into me, st from public.sn_member where space = s;
  if me is null or st = 'left' then raise exception 'not_member'; end if;
  if st = 'stopped' then raise exception 'stopped'; end if;
  return me;
end $$;
revoke all on function public._sn_me(text) from public, anon, authenticated;

-- 公開用の名前をそろえる(制御文字を落とす、空白をまとめる、1〜20字)。★出さない言葉のふるいは未決定。
create or replace function public._sn_name(p text) returns text language plpgsql immutable set search_path to '' as $$
declare n text := btrim(regexp_replace(regexp_replace(coalesce(p,''), '[[:cntrl:]]', '', 'g'), '\s+', ' ', 'g'));
begin
  if char_length(n) < 1 or char_length(n) > public._kr_lim('sn_name') then raise exception 'bad_name'; end if;
  return n;
end $$;
revoke all on function public._sn_name(text) from public, anon, authenticated;

-- 自己紹介をそろえる。行ごとに、制御文字を落として空白をまとめる。空の行は持たない。sn_bio_lines 行をこえた分は、最後の行に続ける。
-- 空は通す(消すため)。長さの線と、ふるいが無い事は、名前(_sn_name)と同じ。アプリの見本の bioOf と同じ決まり。
create or replace function public._sn_bio(p text) returns text language plpgsql immutable set search_path to '' as $$
declare a text[]; n text; k int := public._kr_lim('sn_bio_lines');
begin
  n := translate(replace(replace(coalesce(p,''), E'\r\n', E'\n'), E'\r', E'\n'), U&'\2028\2029', E'\n\n');
  a := array(select q.x from (
      select btrim(regexp_replace(regexp_replace(u.l, '[[:cntrl:]]', '', 'g'), '\s+', ' ', 'g')) as x, u.i
      from unnest(string_to_array(n, E'\n')) with ordinality as u(l, i)) q
    where q.x <> '' order by q.i);
  if cardinality(a) > k then a := a[1:k-1] || array_to_string(a[k:], ' '); end if;
  n := array_to_string(a, E'\n');
  if char_length(n) > public._kr_lim('sn_bio') then raise exception 'bad_bio'; end if;
  return n;
end $$;
revoke all on function public._sn_bio(text) from public, anon, authenticated;

-- 顔の絵の番号の一覧(下書きでは、ここ1か所。元は index.html の SNSFACES。食い違いはテストが見つける)。'' は名前の1字。
create or replace function public._sn_faces() returns text[] language sql immutable set search_path to '' as $$
  select array['','z:green','z:pink','z:purple','z:orange','z:blue','e:1','e:2','e:3','e:4','e:5','e:6','e:7','e:8','e:9','e:10']
$$;
revoke all on function public._sn_faces() from public, anon, authenticated;

-- 一覧に無い値(null も)は断る。
create or replace function public._sn_face(p text) returns text language plpgsql immutable set search_path to '' as $$
begin
  if p is null or not (p = any (public._sn_faces())) then raise exception 'bad_face'; end if;
  return p;
end $$;
revoke all on function public._sn_face(text) from public, anon, authenticated;

-- 人のタイプ。保存先の設定 type を読んで、決まった形だけを返す(設定は端末が自由に書けるので、形の合わない物は落とす)。
create or replace function public._sn_type(s uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'goal', case when z.t->>'goal' ~ '^[a-z]{1,20}$' then z.t->>'goal' else '' end,
    'pace', case when z.t->>'pace' ~ '^[a-z]{1,20}$' then z.t->>'pace' else '' end,
    'tags', coalesce((select jsonb_agg(q.v) from (
        select x.v from jsonb_array_elements_text(case when jsonb_typeof(z.t->'tags') = 'array' then z.t->'tags' else '[]'::jsonb end) as x(v)
        where x.v ~ '^[a-z]{1,20}$' limit 10) q), '[]'::jsonb))
  from (select (select k.settings->'type' from public.kr_space k where k.id = s) as t) z
$$;
revoke all on function public._sn_type(uuid) from public, anon, authenticated;

-- 記録を始めた日(はじめて食べた物を入れた日)。すすめる人の「同じころに始めた」に使う。持たずに数える。
create or replace function public._sn_start(s uuid) returns date language sql stable security definer set search_path to '' as $$
  select min(e.day) from public.kr_entry e where e.space = s and e.kind = 'food'
$$;
revoke all on function public._sn_start(uuid) from public, anon, authenticated;

-- 自分の今の状態(sn_me・sn_join・sn_rename・sn_seen の返事。形はここ1か所)。
-- n   :自分だけに返す数(人のページには出さない。順位にしない)。follows=フォロー中 / followers=フォロワー / got=今出している日記に届いた気持ちの絵の数。どれも持たずに数える。
-- news:fol=まだ見ていないフォロワーの数(fol_seen_at より後のフォロー。見る所はここ1つ) / name=その中でいちばん新しい人の名前(1人の時に、帯に出す)。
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
  return jsonb_build_object('member', true, 'who', m.id, 'name', m.name, 'bio', m.bio, 'face', m.face, 'state', m.state, 'joined_at', m.joined_at,
    'epoch', public._sn_epoch(m.agreed_at), 'cleared', public._sn_cleared(m.id), 'type', public._sn_type(s),
    'n', jsonb_build_object(
      'follows', (select count(*)::int from public.sn_follow f join public.sn_member p on p.id = f.b and p.state = 'on' where f.a = m.id and not public._sn_blocked(m.id, p.id)),
      'followers', (select count(*)::int from public.sn_follow f join public.sn_member p on p.id = f.a and p.state = 'on' where f.b = m.id and not public._sn_blocked(m.id, p.id)),
      'got', (select count(*)::int from public.sn_react c join public.kr_entry e on e.space = c.space and e.id = c.entry and e.pub is not null
              where c.space = s and c.em is not null)),
    'news', jsonb_build_object('fol', nf, 'name', coalesce(nn, '')));
end $$;
revoke all on function public._sn_me_json(uuid) from public, anon, authenticated;

create or replace function public._sn_blocked(p_a uuid, p_b uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.sn_block k where (k.a = p_a and k.b = p_b) or (k.a = p_b and k.b = p_a))
$$;
revoke all on function public._sn_blocked(uuid, uuid) from public, anon, authenticated;

-- その人の通報のうち、後で運営が「問題なし」にした日記の数(却下された数)。列で持たず、通報と判断から数える。
create or replace function public._sn_rejected(p_member uuid) returns int language sql stable security definer set search_path to '' as $$
  select count(*)::int from public.sn_report r
  where r.who = p_member and exists (
    select 1 from (select g.verdict, g.at from public.sn_ruling g where g.member = r.owner and g.entry = r.entry order by g.id desc limit 1) l
    where l.verdict = 'ok' and l.at > r.at)
$$;
revoke all on function public._sn_rejected(uuid) from public, anon, authenticated;

-- この通報は「先に隠す」に数えるか(ここ1か所。_sn_hidden と運営の一覧が使う)。
-- 数える:止められていない/参加7日以上で通報した/最初の3件が済んだ/却下が srv_rej_n 件未満/保存先を消した人は、消えてから srv_gone_rep 日まで。
create or replace function public._sn_counts(p_who uuid, p_at timestamptz) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.sn_member w where w.id = p_who and w.state <> 'stopped'
    and p_at >= w.joined_at + make_interval(days => public._kr_lim('sn_rep_days'))
    and (w.space is not null or w.left_at > now() - make_interval(days => public._kr_lim('srv_gone_rep')))
    and public._sn_cleared(w.id)
    and public._sn_rejected(w.id) < public._kr_lim('srv_rej_n'))
$$;
revoke all on function public._sn_counts(uuid, timestamptz) from public, anon, authenticated;

-- 「隠れているか」は列で持たない。ここで、通報と判断から決める(ここ1か所)。
-- 隠れる時:今の判断が hide/または、今の判断より後に、数える通報(_sn_counts)が、ちがう2人から来ていて、判断がまだ。
create or replace function public._sn_hidden(p_owner uuid, p_entry text) returns boolean language sql stable security definer set search_path to '' as $$
  with lastr as (select g.verdict, g.at from public.sn_ruling g where g.member = p_owner and g.entry = p_entry order by g.id desc limit 1)
  select coalesce((select l.verdict = 'hide' from lastr l), false)
      or (select count(*) from public.sn_report r
          where r.owner = p_owner and r.entry = p_entry
            and r.at > coalesce((select l.at from lastr l), '-infinity'::timestamptz)
            and public._sn_counts(r.who, r.at)) >= public._kr_lim('sn_rep_n')
$$;
revoke all on function public._sn_hidden(uuid, text) from public, anon, authenticated;

-- ★「見てよいか」を決める所は、ここ1か所(流れ・ページ・反応・通報の全部が通る)。
-- 呼ぶ側が先に見る事:日記に出し方が付いている(流れは flow だけ)、持ち主が参加中(止められた人・やめた人は出ない)。
-- p_flow=true(流れ)の時だけ足す線:ミュート、自分のブー、最初の3件。
create or replace function public._sn_can_see(p_me uuid, p_owner uuid, p_entry text, p_flow boolean) returns boolean language sql stable security definer set search_path to '' as $$
  select p_me = p_owner or (
        not public._sn_blocked(p_me, p_owner)                                                      -- ブロックは両方から見えない
    and not exists (select 1 from public.sn_report r where r.who = p_me and r.owner = p_owner and r.entry = p_entry)   -- 自分が通報した日記
    and not public._sn_hidden(p_owner, p_entry)
    and (not p_flow or (
          not exists (select 1 from public.sn_mute u where u.a = p_me and u.b = p_owner)
      and not exists (select 1 from public.sn_react c join public.sn_member o on o.space = c.space
                      where c.who = p_me and o.id = p_owner and c.entry = p_entry and c.gb = -1)   -- 自分がブーした日記
      and public._sn_cleared(p_owner))))
$$;
revoke all on function public._sn_can_see(uuid, uuid, text, boolean) from public, anon, authenticated;

-- 反応・通報の相手の日記を確かめて、持ち主の保存先を返す。見えない時は、理由を分けずに not_found。
create or replace function public._sn_target(p_me uuid, p_who uuid, p_id text) returns uuid language plpgsql stable security definer set search_path to '' as $$
declare sp uuid;
begin
  if p_who is null or p_id is null then raise exception 'bad_arg'; end if;
  select m.space into sp from public.sn_member m join public.kr_entry e on e.space = m.space and e.id = p_id
    where m.id = p_who and m.state = 'on' and e.pub is not null and e.kind = 'note';
  if sp is null or not public._sn_can_see(p_me, p_who, p_id, false) then raise exception 'not_found'; end if;
  return sp;
end $$;
revoke all on function public._sn_target(uuid, uuid, text) from public, anon, authenticated;

-- その日の星(朝・昼・夕の3字。'101' は、朝と夕に星)。アプリの dayStars(mealsIn)と同じ決まりを、記録から数える。列で持たない。
--   星が付く食事 = その欄に食べ物がある。または、その欄が「食べなかった」(note の skip)。間食(m=3)と運動は、星にしない。
create or replace function public._sn_mark(p_space uuid, p_day date) returns text language sql stable security definer set search_path to '' as $$
  with f as (select distinct e.data->>'m' as m from public.kr_entry e where e.space = p_space and e.day = p_day and e.kind = 'food'
             union
             select distinct e.data->>'skip' from public.kr_entry e where e.space = p_space and e.day = p_day and e.kind = 'note' and e.data ? 'skip')
  select string_agg(case when exists (select 1 from f where f.m = x.m) then '1' else '0' end, '' order by x.m) from (values ('0'), ('1'), ('2')) x(m)
$$;
revoke all on function public._sn_mark(uuid, date) from public, anon, authenticated;
-- 食事を記録した日か(アプリの logged と同じ決まり)。食べ物が1つでもある(間食だけでもよい)。または、朝・昼・夕が「食べ物」か「食べなかった」でそろっている。
--   星が3つそろっていて食べ物が1つも無い日は、3つとも「食べなかった」の日なので、星(_sn_mark)を見れば足りる。
create or replace function public._sn_logged(p_space uuid, p_day date) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.kr_entry e where e.space = p_space and e.day = p_day and e.kind = 'food') or public._sn_mark(p_space, p_day) = '111'
$$;
revoke all on function public._sn_logged(uuid, date) from public, anon, authenticated;
-- 記録◯日目:その日までに、食事を記録した日の数(アプリの recNth と同じ)。減るのは、記録を消した時だけ。
-- ★人数と日数が増えたら重い(日記1件ごとに、その人の全部の日を数える)。当てる前に、日ごとの数を持つか、試験用の場所で速さを測る。
create or replace function public._sn_nth(p_space uuid, p_day date) returns int language sql stable security definer set search_path to '' as $$
  select count(*)::int from (select distinct e.day from public.kr_entry e
    where e.space = p_space and e.day <= p_day and e.kind in ('food','note')) d
  where public._sn_logged(p_space, d.day)
$$;
revoke all on function public._sn_nth(uuid, date) from public, anon, authenticated;

-- 日記1件を、返事の形にする所(ここ1か所。流れ・ページ・運営の一覧が使う)。p_me が null なら、運営が見る形。
-- 出す物は、ここで選んだ鍵だけ。data をそのまま渡さない。保存先の番号は入れない。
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

-- 30日をすぎた写真の行を消す。★いつ・だれが呼ぶか、ストレージの本体をどう消すかは未決定。呼ばなくても、古い写真は返事に出ない。
create or replace function public._sn_sweep() returns int language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  delete from public.sn_photo where at < now() - make_interval(days => public._kr_lim('sn_photo_days'));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._sn_sweep() from public, anon, authenticated;

-- ============================================================
-- 4. アプリが呼ぶ関数(anon に許す)
-- ============================================================

-- 自分の今の状態。「みんな」を開いた時に呼ぶ。
create or replace function public.sn_me(p_token text) returns jsonb language sql stable security definer set search_path to ''
as $$ select public._sn_me_json(public._kr_sid(p_token)) $$;

-- 参加する。同じ依頼が2回届いても、2台から同時に来ても、人は1人(保存先に unique)。2回目は、今の状態をそのまま返す。
-- はじめての参加だけ:保存先を作って srv_join_age 日以上・食事を記録した日が srv_join_log 日以上(足りなければ early)。その後に1日の人数(busy)。
create or replace function public.sn_join(p_token text, p_name text, p_agree boolean) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); m public.sn_member%rowtype; n text;
begin
  select * into m from public.sn_member where space = s for update;
  if m.state = 'on' then return public._sn_me_json(s); end if;       -- もう参加ずみ(名前は変えない)
  if m.state = 'stopped' then raise exception 'stopped'; end if;
  if p_agree is not true then raise exception 'bad_agree'; end if;
  n := public._sn_name(p_name);
  if (select closed from public.sn_gate) then raise exception 'closed'; end if;   -- 新しい参加を止めている間(入り直しも待ってもらう)
  if m.state = 'left' then
    -- 入り直しで名前を変えるのも、名前の変更に数える(やめて入り直して、間かくをすり抜けないように)
    if m.name <> n and m.renamed_at > now() - make_interval(days => public._kr_lim('srv_rename')) then raise exception 'busy'; end if;
    update public.sn_member set state = 'on', name = n, agreed_at = now(), left_at = null,
      renamed_at = case when m.name <> n then now() else m.renamed_at end where space = s;
  else
    if (select created_at from public.kr_space where id = s) > now() - make_interval(days => public._kr_lim('srv_join_age'))
       or public._sn_nth(s, current_date + 7) < public._kr_lim('srv_join_log') then raise exception 'early'; end if;
    if (select count(*) from public.sn_member where joined_at > now() - interval '1 day') >= public._kr_lim('srv_join_day') then raise exception 'busy'; end if;
    insert into public.sn_member (space, name) values (s, n) on conflict (space) do nothing;
  end if;
  return public._sn_me_json(s);
end $$;

-- 名前を変える。srv_rename 日に1回。変えた人は、運営の一覧の renamed に出る。
create or replace function public.sn_rename(p_token text, p_name text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); n text := public._sn_name(p_name); m public.sn_member%rowtype;
begin
  select * into m from public.sn_member where id = me for update;
  if m.name <> n then
    if m.renamed_at > now() - make_interval(days => public._kr_lim('srv_rename')) then raise exception 'busy'; end if;
    update public.sn_member set name = n, renamed_at = now() where id = me;
  end if;
  return public._sn_me_json(public._kr_sid(p_token));
end $$;

-- 自己紹介を書く。空を送ると消える。守りは名前と同じ(長さ・参加中の人だけ・止められた人は stopped・運営の一覧の renamed に出る)。
-- 名前とちがい、日の間かくは置かない(書き直せるように)。同じ文を送り直しても、bio_at は変わらない。
create or replace function public.sn_bio(p_token text, p_bio text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); b text := public._sn_bio(p_bio);
begin
  update public.sn_member set bio = b, bio_at = now() where id = me and bio <> b;
  return public._sn_me_json(public._kr_sid(p_token));
end $$;

-- 顔の絵を選ぶ。一覧に無い値は bad_face。守りは名前・自己紹介と同じ(参加中の人だけ・止められた人は stopped)。
-- 一覧から選ぶだけなので、日の間かくは置かず、運営の一覧にも出さない。
create or replace function public.sn_face(p_token text, p_face text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); f text := public._sn_face(p_face);
begin
  update public.sn_member set face = f where id = me;
  return public._sn_me_json(public._kr_sid(p_token));
end $$;

-- 日記を書く(出す時はここ)。中で _kr_put を通る(決める所は1か所)。ちがいは、本人が見た名前を渡す事と、返事がある事。
create or replace function public.sn_put(p_token text, p_id text, p_day date, p_data jsonb, p_names jsonb default '[]') returns jsonb language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); d jsonb;
begin
  perform set_config('karada.pubf', coalesce((select jsonb_object_agg(q.id, public._sn_nh(q.n)) from (
      select x.v->>'id' as id, x.v->>'n' as n from jsonb_array_elements(case when jsonb_typeof(p_names) = 'array' then p_names else '[]'::jsonb end) with ordinality as x(v, i)
      where x.v->>'id' ~ '^[A-Za-z0-9_-]{1,40}$' and coalesce(x.v->>'n','') <> '' order by x.i limit public._kr_lim('sn_names')) q), '{}'::jsonb)::text, true);
  perform public._kr_put(s, p_id, p_day, 'note', p_data, 'app');
  select data into d from public.kr_entry where space = s and id = p_id;
  return jsonb_build_object('pub', d->>'pub', 'pubn', d->'pubn', 'pube', d->'pube', 'kept', coalesce(current_setting('karada.kept', true), '') = 'true');
end $$;

-- やめる。フォロー・自分が付けた反応・写真を消し、出し方の印を全部外す。自分の日記に付いた反応は残す(非公開になるだけ)。日記そのものは残る。2回届いても同じ。
-- 印を外した日記は、通し番号を上げるので、ほかの端末にも「自分だけ」に戻った形が届く。
create or replace function public.sn_leave(p_token text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s uuid := public._kr_sid(p_token); me uuid; st text; r bigint;
begin
  perform 1 from public.kr_space where id = s for update;   -- 先に、保存先の行に鍵。同時に走っている書きこみ(_kr_put)が終わるのを待ってから、印を外す
  select id, state into me, st from public.sn_member where space = s for update;
  if me is null or st = 'left' then return jsonb_build_object('ok', true); end if;
  delete from public.sn_follow where a = me or b = me;
  delete from public.sn_mute where a = me;
  delete from public.sn_react where who = me;
  -- 自分の日記に付いていた反応は消さない(非公開になるだけ。2026-12-31)
  delete from public.sn_photo where space = s;
  if exists (select 1 from public.kr_entry where space = s and (pub is not null or data ? 'pub')) then
    update public.kr_space set rev = rev + 1, updated_at = now() where id = s returning rev into r;
    update public.sn_out o set n = o.n + 1 where o.space = s   -- 出なくなるので、版の番号も上げる
      and exists (select 1 from public.kr_entry e where e.space = s and e.id = o.entry and (e.pub is not null or e.data ? 'pub'));
    update public.kr_entry e set pub = null, seq = r, data = (e.data - 'pub' - 'pubf' - 'pube')
        || coalesce((select jsonb_build_object('pubn', o.n) from public.sn_out o where o.space = s and o.entry = e.id), '{}'::jsonb)
      where e.space = s and (e.pub is not null or e.data ? 'pub');
  end if;
  update public.sn_member set state = case when st = 'stopped' then 'stopped' else 'left' end, bio = '', face = '', left_at = now() where id = me;   -- 止められた人は、やめても入り直せない
  return jsonb_build_object('ok', true);
end $$;

-- 流れを20件ずつ読む。新しく出した順。p_next は、前の返事の next をそのまま渡す。
create or replace function public.sn_flow(p_token text, p_tab text default 'all', p_same boolean default false, p_next jsonb default null) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); lim int := public._kr_lim('sn_page'); goal text;
  c_at timestamptz; c_who uuid; c_id text; r record; n int := 0; items jsonb := '[]'::jsonb; nx jsonb;
begin
  if p_tab is null or p_tab not in ('all','follow') then raise exception 'bad_arg'; end if;
  if p_next is not null and jsonb_typeof(p_next) <> 'null' then
    begin
      c_at := (p_next->>'at')::timestamptz; c_who := (p_next->>'who')::uuid; c_id := p_next->>'id';
    exception when others then raise exception 'bad_arg'; end;
    if c_at is null or c_who is null or c_id is null then raise exception 'bad_arg'; end if;
  end if;
  select coalesce(public._sn_type(m.space)->>'goal', '') into goal from public.sn_member m where m.id = me;
  for r in
    select e.space, e.id, e.day, e.data, e.pub, e.pub_at, m.id as who, m.name
    from public.kr_entry e join public.sn_member m on m.space = e.space and m.state = 'on'   -- 止められた人・やめた人は出ない
    where e.pub = 'flow' and e.kind = 'note'                                                 -- page と、印の無い日記は出ない
      and (c_at is null or (e.pub_at, m.id, e.id) < (c_at, c_who, c_id))
      and (p_tab = 'all' or m.id = me or exists (select 1 from public.sn_follow f where f.a = me and f.b = m.id))
      and (not coalesce(p_same, false) or m.id = me or (goal <> '' and public._sn_type(m.space)->>'goal' = goal))
      and public._sn_can_see(me, m.id, e.id, true)
    order by e.pub_at desc, m.id desc, e.id desc
    limit lim + 1
  loop
    n := n + 1;
    exit when n > lim;
    items := items || jsonb_build_array(public._sn_item(me, r.who, r.space, r.name, r.id, r.day, r.data, r.pub, r.pub_at));
    nx := jsonb_build_object('at', r.pub_at, 'who', r.who, 'id', r.id);
  end loop;
  return jsonb_build_object('items', items, 'next', case when n > lim then nx end,
    -- 今日、食事を記録した参加中の人の数(出したかどうかは見ない)。★日の境目は未決定(今は日本の時刻)。人が増えたら、数を別に持つ
    'today', (select count(*) from public.sn_member m where m.state = 'on'
              and public._sn_logged(m.space, (now() at time zone 'Asia/Tokyo')::date)));
end $$;

-- 人のページ(日ごと)。flow も page も出る。p_who が null なら自分。
create or replace function public.sn_page(p_token text, p_who uuid default null, p_next jsonb default null) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); who uuid := coalesce(p_who, me); lim int := public._kr_lim('sn_page');
  m public.sn_member%rowtype; c_day date; c_at timestamptz; c_id text; r record; n int := 0; items jsonb := '[]'::jsonb; nx jsonb;
begin
  select * into m from public.sn_member where id = who and state = 'on';
  if m.id is null or (who <> me and public._sn_blocked(me, who)) then raise exception 'not_found'; end if;   -- 無い・止められた・ブロック、を分けない
  if p_next is not null and jsonb_typeof(p_next) <> 'null' then
    begin
      c_day := (p_next->>'day')::date; c_at := (p_next->>'at')::timestamptz; c_id := p_next->>'id';
    exception when others then raise exception 'bad_arg'; end;
    if c_day is null or c_at is null or c_id is null then raise exception 'bad_arg'; end if;
  end if;
  for r in
    select e.id, e.day, e.data, e.pub, e.pub_at, coalesce(e.pub_at, e.created_at) as at
    from public.kr_entry e
    where e.space = m.space and e.kind = 'note'
      and (e.pub is not null or (who = me and e.id ~ '^(post|chat)-' and not (e.data ? 're') and not (e.data ? 'ai')   -- 非公開の日記は、本人のページにだけ出る
                                 and not (e.data ? 'ask') and not (e.data ? 'undo')))
      and (c_day is null or (e.day, coalesce(e.pub_at, e.created_at), e.id) < (c_day, c_at, c_id))
      and public._sn_can_see(me, who, e.id, false)
    order by e.day desc, coalesce(e.pub_at, e.created_at) desc, e.id desc
    limit lim + 1
  loop
    n := n + 1;
    exit when n > lim;
    items := items || jsonb_build_array(public._sn_item(me, who, m.space, m.name, r.id, r.day, r.data, r.pub, r.pub_at));
    nx := jsonb_build_object('day', r.day, 'at', r.at, 'id', r.id);
  end loop;
  return jsonb_build_object(
    'person', jsonb_build_object('who', who, 'name', m.name, 'face', m.face,
      'bio', case when who <> me and exists (select 1 from public.sn_report q where q.who = me and q.owner = m.id) then '' else m.bio end, 'type', public._sn_type(m.space), 'me', who = me,
      'following', exists (select 1 from public.sn_follow f where f.a = me and f.b = who),
      'muted', exists (select 1 from public.sn_mute u where u.a = me and u.b = who)),
    'items', items, 'next', case when n > lim then nx end);
end $$;

-- 自分がフォロー・ブロック・ミュートしている人の一覧(外す入口)と、つながりの一覧(フォロワー・気持ちをくれた人)。止められた人・やめた人の名前は出さない。
-- 人の行の形は1つ:who・name・face・following(こちらがフォロー中か)。followers には fresh(まだ見ていないか)、feels には em(いちばん新しい気持ちの絵)が付く。
-- feels:今出している日記に、気持ちの絵をくれた人(新しい順。1人1行)。グー・ブーは、だれにも見せない(ここにも出さない)。非公開の間の日記の分は出さない。
create or replace function public.sn_people(p_token text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); s uuid := public._kr_sid(p_token); lim int := public._kr_lim('sn_ties');
  seen timestamptz := (select fol_seen_at from public.sn_member where id = public._sn_me(p_token));
begin
  return jsonb_build_object(
    'follows', coalesce((select jsonb_agg(jsonb_build_object('who', m.id, 'name', m.name, 'face', m.face, 'following', true) order by f.at desc)
        from public.sn_follow f join public.sn_member m on m.id = f.b and m.state = 'on'
        where f.a = me and not public._sn_blocked(me, m.id)), '[]'::jsonb),
    'followers', coalesce((select jsonb_agg(jsonb_build_object('who', q.id, 'name', q.name, 'face', q.face,
          'following', exists (select 1 from public.sn_follow g where g.a = me and g.b = q.id),
          'fresh', seen is null or q.at > seen) order by q.at desc, q.id)
        from (select m.id, m.name, m.face, f.at from public.sn_follow f join public.sn_member m on m.id = f.a and m.state = 'on'
              where f.b = me and not public._sn_blocked(me, m.id) order by f.at desc, m.id limit lim) q), '[]'::jsonb),
    'feels', coalesce((select jsonb_agg(jsonb_build_object('who', q.id, 'name', q.name, 'face', q.face,
          'following', exists (select 1 from public.sn_follow g where g.a = me and g.b = q.id), 'em', q.em) order by q.at desc, q.id)
        from (select m.id, m.name, m.face, x.at, x.em
              from (select c.who, max(c.at) as at, (array_agg(c.em order by c.at desc))[1] as em
                    from public.sn_react c join public.kr_entry e on e.space = c.space and e.id = c.entry and e.pub is not null
                    where c.space = s and c.em is not null group by c.who) x
              join public.sn_member m on m.id = x.who and m.state = 'on'
              where not public._sn_blocked(me, m.id) order by x.at desc, m.id limit lim) q), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('who', m.id, 'name', case when m.state = 'on' then m.name else '' end) order by k.at desc)
        from public.sn_block k join public.sn_member m on m.id = k.b where k.a = me), '[]'::jsonb),
    'mutes', coalesce((select jsonb_agg(jsonb_build_object('who', m.id, 'name', case when m.state = 'on' then m.name else '' end) order by u.at desc)
        from public.sn_mute u join public.sn_member m on m.id = u.b where u.a = me), '[]'::jsonb));
end $$;

-- フォロワーの一覧を開いた(印を送る)。fol_seen_at を今にするだけ。2回届いても、2台から届いても同じ。返事は「自分」(news.fol が 0 になる)。
create or replace function public.sn_seen(p_token text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token);
begin
  update public.sn_member set fol_seen_at = now() where id = me;
  return public._sn_me_json(public._kr_sid(p_token));
end $$;

-- 人をさがす(すすめる人。sn_suggest 人まで)。読むだけ。写しを持たずに、毎回ここで作る(やめた人が残らない)。
-- 出さない人:自分・フォロー中・ブロック(どちら向きも)・非表示・参加中でない人・この sn_sug_days 日に、自分の流れに出る日記が1件も無い人。
-- 理由 why は1人に1つ(先に当たった物):type=目的が同じ → start=記録を始めた日が前後 sn_sug_start 日 → recent=最近書いた。
-- 並び:理由の順、その中は最後に出した時が新しい順。順位・人気では並べない。
create or replace function public.sn_suggest(p_token text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); s uuid := public._kr_sid(p_token);
  goal text := coalesce(public._sn_type(public._kr_sid(p_token))->>'goal', ''); d0 date := public._sn_start(public._kr_sid(p_token));
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  return jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object('who', q.id, 'name', q.name, 'face', q.face, 'type', public._sn_type(q.space), 'why', q.why,
             'nth', public._sn_nth(q.space, today), 'following', false) order by q.ord, q.last desc, q.id)
    from (
      select c.*, case c.why when 'type' then 1 when 'start' then 2 else 3 end as ord from (
        select m.id, m.name, m.face, m.space, x.last,
          case when goal <> '' and public._sn_type(m.space)->>'goal' = goal then 'type'
               when d0 is not null and abs(public._sn_start(m.space) - d0) <= public._kr_lim('sn_sug_start') then 'start'
               else 'recent' end as why
        from public.sn_member m
        cross join lateral (select max(e.pub_at) as last from public.kr_entry e
            where e.space = m.space and e.kind = 'note' and e.pub = 'flow'
              and e.pub_at > now() - make_interval(days => public._kr_lim('sn_sug_days'))
              and public._sn_can_see(me, m.id, e.id, true)) x
        where m.state = 'on' and m.id <> me and x.last is not null
          and not exists (select 1 from public.sn_follow f where f.a = me and f.b = m.id)
          and not exists (select 1 from public.sn_mute u where u.a = me and u.b = m.id)
          and not public._sn_blocked(me, m.id)) c
      order by (case c.why when 'type' then 1 when 'start' then 2 else 3 end), c.last desc, c.id limit public._kr_lim('sn_suggest')) q), '[]'::jsonb));
end $$;

-- フォローする・外す。組で1行なので、2回届いても1件。できない時は、理由を言わずに cannot。
create or replace function public.sn_follow(p_token text, p_who uuid, p_on boolean default true) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); v_on boolean := coalesce(p_on, true);
begin
  if p_who is null or p_who = me then raise exception 'cannot'; end if;
  if v_on then
    if not exists (select 1 from public.sn_member where id = p_who and state = 'on') or public._sn_blocked(me, p_who) then raise exception 'cannot'; end if;
    if not exists (select 1 from public.sn_follow where a = me and b = p_who)
       and (select count(*) from public.sn_follow where a = me) >= public._kr_lim('sn_follow_max') then raise exception 'busy'; end if;
    insert into public.sn_follow (a, b) values (me, p_who) on conflict do nothing;
  else
    delete from public.sn_follow where a = me and b = p_who;
  end if;
  return jsonb_build_object('ok', true, 'following', v_on);
end $$;

-- ブロックする・外す。付けると、たがいのフォローと、たがいに付けた気持ちの絵も消える。相手には何も知らせない。数の上限は sn_hide_max(こえたら busy)。
create or replace function public.sn_block(p_token text, p_who uuid, p_on boolean default true) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); v_on boolean := coalesce(p_on, true);
begin
  if p_who is null or p_who = me then raise exception 'cannot'; end if;
  if v_on then
    if not exists (select 1 from public.sn_member where id = p_who) then raise exception 'cannot'; end if;
    if not exists (select 1 from public.sn_block where a = me and b = p_who)
       and (select count(*) from public.sn_block where a = me) >= public._kr_lim('sn_hide_max') then raise exception 'busy'; end if;
    insert into public.sn_block (a, b) values (me, p_who) on conflict do nothing;
    delete from public.sn_follow where (a = me and b = p_who) or (a = p_who and b = me);
    -- たがいに付けた気持ちの絵とグーも消す(ブロックした相手の絵が、届いた数に残らないように)。ブーの行は残す
    delete from public.sn_react c using public.sn_member o
      where o.space = c.space and ((c.who = me and o.id = p_who) or (c.who = p_who and o.id = me)) and c.gb is distinct from -1;
    update public.sn_react c set em = null from public.sn_member o
      where o.space = c.space and ((c.who = me and o.id = p_who) or (c.who = p_who and o.id = me)) and c.em is not null;
  else
    delete from public.sn_block where a = me and b = p_who;
  end if;
  return jsonb_build_object('ok', true, 'blocked', v_on);
end $$;

-- ミュートする・外す。数の上限は sn_hide_max(こえたら busy)。
create or replace function public.sn_mute(p_token text, p_who uuid, p_on boolean default true) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); v_on boolean := coalesce(p_on, true);
begin
  if p_who is null or p_who = me then raise exception 'cannot'; end if;
  if v_on then
    if not exists (select 1 from public.sn_member where id = p_who) then raise exception 'cannot'; end if;
    if not exists (select 1 from public.sn_mute where a = me and b = p_who)
       and (select count(*) from public.sn_mute where a = me) >= public._kr_lim('sn_hide_max') then raise exception 'busy'; end if;
    insert into public.sn_mute (a, b) values (me, p_who) on conflict do nothing;
  else
    delete from public.sn_mute where a = me and b = p_who;
  end if;
  return jsonb_build_object('ok', true, 'muted', v_on);
end $$;

-- 反応を付ける・外す。「今の状態」を送る形なので、同じ依頼が2回届いても同じ結果(人と日記の組で1行)。
create or replace function public.sn_react(p_token text, p_who uuid, p_id text, p_gb int default null, p_em text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token); sp uuid; g smallint; e text;
begin
  if p_who = me then raise exception 'cannot'; end if;                       -- 自分の日記には付けない
  if p_gb is not null and p_gb not in (1, -1, 0) then raise exception 'bad_arg'; end if;
  if p_em is not null and p_em <> '' and p_em !~ '^[a-z]{1,12}$' then raise exception 'bad_arg'; end if;
  perform 1 from public.sn_member where id = me for update;   -- 同じ人の反応を、1つずつ順に(「読んでから書く」の間に、同じ人のもう1つの依頼が入って、片方が消えるのを防ぐ)
  sp := public._sn_target(me, p_who, p_id);
  select c.gb, c.em into g, e from public.sn_react c where c.who = me and c.space = sp and c.entry = p_id;
  if p_gb is not null then g := nullif(p_gb, 0); end if;
  if p_em is not null then e := nullif(p_em, ''); end if;
  if g is null and e is null then
    delete from public.sn_react where who = me and space = sp and entry = p_id;
  else
    begin
      insert into public.sn_react (who, space, entry, gb, em) values (me, sp, p_id, g, e)
        on conflict (who, space, entry) do update set gb = excluded.gb, em = excluded.em, at = now();
    exception when foreign_key_violation then
      raise exception 'not_found';   -- 確かめた後に、相手の保存先が消えた。元の失敗の説明(保存先の番号が入る)を、呼んだ人に返さない
    end;
  end if;
  return jsonb_build_object('ok', true, 'gb', g, 'em', e);
end $$;

-- 通報する。同じ人が同じ日記を何回通報しても1件。通報した日記は、自分の画面からすぐ消える(_sn_can_see)。
create or replace function public.sn_report(p_token text, p_who uuid, p_id text, p_why text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me uuid := public._sn_me(p_token);
begin
  if p_who = me then raise exception 'cannot'; end if;
  if p_why is null or p_why !~ '^[a-z]{1,12}$' then raise exception 'bad_arg'; end if;
  if exists (select 1 from public.sn_report where who = me and owner = p_who and entry = p_id) then
    return jsonb_build_object('ok', true);                                   -- 2回目(もう見えなくなっているので、先に見る)
  end if;
  perform public._sn_target(me, p_who, p_id);
  if (select count(*) from public.sn_report where who = me and at > now() - interval '1 day') >= public._kr_lim('sn_report_day') then raise exception 'busy'; end if;
  insert into public.sn_report (who, owner, entry, why) values (me, p_who, p_id, p_why) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.sn_me(text), public.sn_join(text, text, boolean), public.sn_rename(text, text), public.sn_bio(text, text), public.sn_face(text, text), public.sn_leave(text),
  public.sn_flow(text, text, boolean, jsonb), public.sn_page(text, uuid, jsonb), public.sn_people(text), public.sn_seen(text), public.sn_suggest(text),
  public.sn_follow(text, uuid, boolean), public.sn_block(text, uuid, boolean), public.sn_mute(text, uuid, boolean),
  public.sn_react(text, uuid, text, int, text), public.sn_report(text, uuid, text, text), public.sn_put(text, text, date, jsonb, jsonb) from public, authenticated;
grant execute on function public.sn_me(text), public.sn_join(text, text, boolean), public.sn_rename(text, text), public.sn_bio(text, text), public.sn_face(text, text), public.sn_leave(text),
  public.sn_flow(text, text, boolean, jsonb), public.sn_page(text, uuid, jsonb), public.sn_people(text), public.sn_seen(text), public.sn_suggest(text),
  public.sn_follow(text, uuid, boolean), public.sn_block(text, uuid, boolean), public.sn_mute(text, uuid, boolean),
  public.sn_react(text, uuid, text, int, text), public.sn_report(text, uuid, text, text), public.sn_put(text, text, date, jsonb, jsonb) to anon;

-- ============================================================
-- 5. 運営(authenticated に許す。中で _kr_is_master を見る。今ある kr_admin と同じ作り)
-- ============================================================

-- 見回りの一覧。出す物:①今の判断より後に通報が付いた日記 ②まだ3件たまっていない人の、判断の無い日記 ③「問題なし」の後に、文が直された日記。
-- 並び:①が先(その中は古い順)、次に②③(古い順)。100件まで。①を先にするのは、②が100件をこえても、通報が埋もれないように。
-- ②③は、1人 srv_wait_per 件まで(1人のごみで一覧が埋まらないように)。
-- counts.reported・counts.first は、100件で切る前の数(一覧に入りきっていないかが分かる)。
create or replace function public.sn_admin_list() returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_wait jsonb; v_rep bigint; v_rest bigint;
begin
  if not public._kr_is_master() then return jsonb_build_object('ok', false); end if;
  with c as (
    select e.id, e.day, e.data, e.pub, e.pub_at, m.id as who, m.space, m.name, l.verdict as ruled,
      exists (select 1 from public.sn_report r where r.owner = m.id and r.entry = e.id
              and r.at > coalesce(l.at, '-infinity'::timestamptz)) as rep,
      coalesce(l.verdict = 'ok' and e.pub_edit > l.at, false) as edited,
      not public._sn_cleared(m.id) as fst
    from public.kr_entry e join public.sn_member m on m.space = e.space and m.state = 'on'
      left join lateral (select g.verdict, g.at from public.sn_ruling g where g.member = m.id and g.entry = e.id order by g.id desc limit 1) l on true
    where e.pub is not null and e.kind = 'note'),
  w as (select c.*, row_number() over (partition by c.who, c.rep order by c.pub_at, c.id) as rn
        from c where c.rep or c.edited or (c.fst and c.ruled is null))
  select coalesce((select jsonb_agg(x.j order by x.rep desc, x.pub_at, x.id) from (
        select w.rep, w.pub_at, w.id,
          public._sn_item(null, w.who, w.space, w.name, w.id, w.day, w.data, w.pub, w.pub_at) || jsonb_build_object(
            'hidden', public._sn_hidden(w.who, w.id), 'first', w.fst, 'ruled', w.ruled, 'edited', w.edited,
            'reports', coalesce((select jsonb_agg(jsonb_build_object('why', q.why, 'n', q.n)) from (
                select r.why, count(*) as n from public.sn_report r where r.owner = w.who and r.entry = w.id group by r.why) q), '[]'::jsonb),
            'reporters', coalesce((select jsonb_agg(jsonb_build_object('who', p.id, 'name', p.name, 'joined_at', p.joined_at,
                  'rejected', public._sn_rejected(p.id), 'counted', public._sn_counts(p.id, r.at)) order by r.at)
                from public.sn_report r join public.sn_member p on p.id = r.who where r.owner = w.who and r.entry = w.id), '[]'::jsonb)) as j
        from w where w.rep or w.rn <= public._kr_lim('srv_wait_per')
        order by w.rep desc, w.pub_at, w.id limit public._kr_lim('sn_admin')) x), '[]'::jsonb),
      (select count(*) from w where w.rep), (select count(*) from w where not w.rep)
    into v_wait, v_rep, v_rest;
  return jsonb_build_object('ok', true,
    'gate', (select jsonb_build_object('closed', g.closed, 'why', g.why, 'at', g.at) from public.sn_gate g),
    'counts', jsonb_build_object(
      'on', (select count(*) from public.sn_member where state = 'on'),
      'stopped', (select count(*) from public.sn_member where state = 'stopped'),
      'out', (select count(*) from public.kr_entry where pub is not null),
      'reported', v_rep, 'first', v_rest),
    'stopped', coalesce((select jsonb_agg(jsonb_build_object('who', m.id, 'name', m.name)) from public.sn_member m where m.state = 'stopped'), '[]'::jsonb),
    'renamed', coalesce((select jsonb_agg(jsonb_build_object('who', q.id, 'name', q.name, 'bio', q.bio, 'at', q.at) order by q.at, q.id) from (
        select m.id, m.name, m.bio, greatest(m.renamed_at, m.bio_at) as at from public.sn_member m
        where m.state = 'on' and (m.renamed_at > coalesce(m.name_seen_at, '-infinity'::timestamptz)
          or (m.bio <> '' and m.bio_at > coalesce(m.name_seen_at, '-infinity'::timestamptz)))   -- 消しただけの自己紹介は、並べない
        order by at, m.id limit public._kr_lim('sn_admin')) q), '[]'::jsonb),
    'wait', v_wait);
end $$;

-- 運営の判断。足すだけ。同じ判断が2回届いても、行は1つ(今の判断と同じなら足さない)。
-- 足す時:判断が変わった時/今の判断の後に、新しい通報が来た時/今の判断の後に、出している文が直された時(pub_edit)。
create or replace function public.sn_admin_rule(p_who uuid, p_id text, p_verdict text, p_note text default '') returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_id text := p_id; v_last text; v_at timestamptz;
begin
  if not public._kr_is_master() then return jsonb_build_object('ok', false); end if;
  if not exists (select 1 from public.sn_member where id = p_who) then raise exception 'not_found'; end if;
  if p_verdict in ('ok','hide') then
    if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'bad_arg'; end if;
  elsif p_verdict in ('stop','restore') then
    v_id := null;
  else
    raise exception 'bad_arg';
  end if;
  select g.verdict, g.at into v_last, v_at from public.sn_ruling g where g.member = p_who and g.entry is not distinct from v_id order by g.id desc limit 1;
  -- 今の判断と同じなら足さない。ただし、その判断の後に新しい通報が来ていれば足す(足さないと、もう一度「問題なし」にしても戻らない。_sn_hidden は「今の判断より後の通報」を数える)
  -- その判断の後に文が直されていた時も足す(足さないと、直した文を見て「問題なし」にしても、一覧の edited が消えない。sn_admin_list は「今の判断より後の直し」を見る)
  if v_last is distinct from p_verdict
     or (v_id is not null and exists (select 1 from public.sn_report r where r.owner = p_who and r.entry = v_id and r.at > v_at))
     or (v_id is not null and exists (select 1 from public.kr_entry e join public.sn_member m on m.space = e.space
                                      where m.id = p_who and e.id = v_id and e.pub_edit > v_at)) then
    insert into public.sn_ruling (member, entry, verdict, note, by) values (p_who, v_id, p_verdict, left(coalesce(p_note,''), 200), auth.uid());
  end if;
  if p_verdict = 'stop' then
    update public.sn_member set state = 'stopped' where id = p_who and state <> 'stopped';
  elsif p_verdict = 'restore' then
    update public.sn_member set state = case when left_at is not null then 'left' else 'on' end where id = p_who and state = 'stopped';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- 新しい参加を止める・戻す。今いる人は、今までどおり使える(見る所は sn_join だけ)。
create or replace function public.sn_admin_gate(p_closed boolean, p_why text default '') returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if not public._kr_is_master() then return jsonb_build_object('ok', false); end if;
  if p_closed is null then raise exception 'bad_arg'; end if;
  update public.sn_gate set closed = p_closed, why = left(coalesce(p_why,''), 200), at = now() where closed is distinct from p_closed;
  return jsonb_build_object('ok', true, 'closed', p_closed);
end $$;

-- 変えた名前・自己紹介を見た(一覧の renamed から外す)。名前や自己紹介がまずい時は、sn_admin_rule の stop。
create or replace function public.sn_admin_seen_name(p_who uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if not public._kr_is_master() then return jsonb_build_object('ok', false); end if;
  update public.sn_member set name_seen_at = now() where id = p_who;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.sn_admin_list(), public.sn_admin_rule(uuid, text, text, text), public.sn_admin_gate(boolean, text), public.sn_admin_seen_name(uuid) from public, anon;
grant execute on function public.sn_admin_list(), public.sn_admin_rule(uuid, text, text, text), public.sn_admin_gate(boolean, text), public.sn_admin_seen_name(uuid) to authenticated;

commit;

-- ============================================================
-- 確かめ(試験用の場所で。本番では、仮の保存先だけを使い、後で kr_delete で消す。阿部さんの保存先には触らない)
-- 人は A・B・C・D(それぞれ別の保存先)。運営は、ログインした運営の人。
-- ============================================================
-- 参加・やめる
--  1. 参加していない保存先で、kr_pull・kr_put・kr_changes の返事の形が、当てる前と同じ。data.pub を付けて kr_put しても、pub の列は null のまま。
--  2. sn_me(参加前)→ {member:false, closed:false}。sn_join(A,'名前',true) → member:true・state:'on'・cleared:false。もう1回 → 同じ who、人の行は1つ。
--     sn_join(…, false) → bad_agree。名前が空・21字 → bad_name。無いID → no_space。
--  3. sn_admin_gate(true) の間:新しい人の sn_join → closed。参加ずみの A の sn_flow・sn_react は通る。sn_admin_gate(false) で戻る。2回送っても同じ。
--  4. sn_leave(A) → A の日記の pub の列と data.pub が全部無い。反応・フォロー・写真の行が無い。kr_changes で、その日記が「pub の無い形」で届く。
--     もう1回 → {ok:true}。その後 sn_flow(A) → not_member。入り直すと who は同じで、前のブロックが効いている。
-- 出し方
--  5. A が pub の無い日記・pub:'page' の日記・pub:'flow' の日記を書く → B の流れに出るのは flow だけ。B が見る A のページには page と flow。無い日記は、どこにも出ない。
--  6. flow の日記を直す(text を変えて kr_put)→ out_at が変わらず、流れの並びが上がらない。page→flow、外して付け直し、でも out_at は同じ。
--  7. data.pub を外して kr_put → 流れとページから消え、付いていた気持ちの絵・グーと、写真の行が消える(ブーの行は、em が無い形で残る)。kr_del でも同じ。
--  7b. A が B の日記にブー → B が出し方を外して付け直す/kr_del して同じ番号で kr_put → A の流れに戻らない。out_at も前のまま(上に上がらない)。
--  7c. 番号がちがう日記(p_id='a1' に post:'m0'・pub:'flow')→ 保存はできるが、pub の列は null で、返ってくる data に pub が無い。
--      同じ日・同じ欄で2件目 → 出ない。1日に sn_out_day 件をこえて新しく出す → こえた分は出ない(前に出した事のある番号は、数えない)。
--  7d. 止められている間・やめた後・受け口(src='ai')から、pub つきで kr_put → data.pub が落ちて保存される。kr_changes で、pub の無い形が届く。
--  8. AIのコメント(re・ai つき)に pub を付けても、受け口(src='ai')から pub つきで書いても、出ない。81字の日記は出ない(保存はできる)。
--     ats の無い日記は、改行で分けても、全部で80字まで(40字+改行+40字=81字は出ない)。ats つきは、1回ぶんごとに80字、5回まで。
-- もれない事
--  9. どの sn_ の返事を全部文字にしても、48けたのID・その sha256・保存先の番号(kr_space.id)が入っていない(仮の値で探す)。
--     日記1件の鍵が、頭の一覧の鍵だけ(data の undo・ask・by などが出ていない)。食べた物は名前だけで、量(g)と栄養の値(v)が無い。
-- 関係
-- 10. sn_follow(A→B) を2回 → 行は1つ。「フォロー中」に B の flow が出る。p_on=false で消える。自分自身・いない人 → cannot。
-- 11. sn_block(A→B) → A にも B にも、たがいの日記がどの切りかえ(みんな・フォロー中・同じタイプ・ページ)でも出ない。sn_page → not_found。
--     たがいのフォローが消える。B から A への sn_follow → cannot。C には両方見える。外すと戻る。
-- 12. sn_mute(A→B) → A の流れに B が出ない。B のページは開ける。B には何も変わらない。
-- 12b. ブロック・ミュートが sn_hide_max 人をこえる → busy。ブロックすると、相手が自分の日記に付けていた気持ちの絵が、got から消える。
-- 反応
-- 13. sn_react(gb=1) を2回 → 行は1つ。gb=-1 に変える → A の流れからその日記が消える。C の流れは変わらない。A が B のページを開くと my.gb=-1 で出て、gb=0 で流れに戻る。
-- 13b. 同じ人が、同じ日記に、気持ちの絵とグーを同時に送る(2つの接続から)→ 両方が残る。ブーと気持ちの絵でも同じ。
-- 14. em を付ける → 持ち主の got に数が出る。ほかの人の返事に、gb・em の数も、押した人も出ない。自分の日記に sn_react → cannot。
-- 通報・判断
-- 15. 参加7日以上の B・C が A の日記を通報 → D の流れとページから消える。A 自身には state:'hidden' で出る。
--     参加6日の人2人の通報では隠れない。同じ人が2回通報しても1件。通報した人の画面からは、1人目でもすぐ消える。
-- 16. sn_admin_rule(A, 日記, 'ok') → D に戻る。その後に B がもう1回通報しても(行は増えない)隠れない。新しい2人が通報すると、また隠れる。
--     'hide' → 直しても隠れたまま。同じ判断を2回送っても、sn_ruling の行は1つ。
-- 17. 新しい人 E の flow の日記 → だれの流れにも出ない(E 自身には state:'wait')。E のページには出る。運営の一覧の wait に first:true で出る。
--     運営が3件を 'ok' にする → E の flow が全部流れに出る。2件では出ない。
-- 18. sn_admin_rule(A, null, 'stop') → A の日記が、流れ・ページ・一覧のどこにも出ない。A の名前も出ない。A の sn_flow → stopped、sn_me → state:'stopped'。
--     A の通報は数えない。'restore' で戻る。止められたまま sn_leave → 入り直せない(stopped)。
-- 18b. 確かめ待ちの日記が100件をこえている時に、後から出た日記が通報される → sn_admin_list の wait の先頭に出る。counts.reported に数が出る。
--      「問題なし」の後に text を直す → wait に edited:true で出る。もう一度「問題なし」にすると、wait から外れる(判断の行が1つ足される)。
-- 18c. sn_leave と、pub つきの kr_put を同時に(2つの接続から)→ どちらが先でも、終わった時に、pub の付いた日記が1件も無い。
-- 19. 運営でない人(ログインしただけの人・メールを確かめていない人)の sn_admin_list・sn_admin_rule・sn_admin_gate → {ok:false} で、何も変わらない。
--     ログインしていない人(anon)は、関数を呼ぶ許しが無いので、permission denied で断られる(今ある kr_admin と同じ)。
-- 流れの続き
-- 20. flow の日記45件 → 20・20・5件。重なりも抜けも無い。next が null で終わる。途中で新しい日記が出ても、続きに重なりが出ない。
--     同じ時刻に出た日記が並んでも、抜けない。こわれた p_next → bad_arg。
-- 21. p_same=true → goal が自分と同じ人と、自分の日記だけ。自分の goal が空 → 自分の日記だけ。設定 type に変な値(長い文・配列でない tags)を入れても、返事の type は決まった形。
-- 22. 人が0人・1人・200人(仮のデータ、日記1万件)で、sn_flow が返る。かかった時間を測って書く(_sn_can_see を1行ごとに呼んでいるので、遅ければ作りを直す)。
-- 写真
-- 23. sn_photo に仮の行(at を31日前)→ 返事の photo が null。_sn_sweep で行が消える。文(text・names)は残る。
-- 消す
-- 24. kr_delete(保存先をまとめて消す)→ その人のフォロー・ブロック・ミュート・反応・時刻と記録が消える。人の行は名前が空で残り、通報と判断も残る。ほかの人の流れが、こわれずに返る。
-- 記録の日数と印
-- 25. 1食だけの日・3食の日・3食+運動の日・運動だけの日・「食べなかった」でそろった日に日記を出す → mark が '100'・'111'・'111'・'000'・'111'(運動は星にしない)。nth は、間の日があいても減らない。
--     アプリの dayStars・recNth と同じ答えになる(同じ記録を両方に入れて、くらべる)。sn_flow の today は、今日の食事を記録した参加中の人の数。

-- ============================================================
-- 戻し方(当てた後に、やめる時)
-- ============================================================
--  後の段から順に。先にこの SNS を戻してから、土台(その2 → その1)を戻す(設計の H15)。急ぐ時は、sn_ の関数の anon の許しを外すと見えなくなる。
--  0. トリガー sn_rotated・sn_space_gone(kr_space)と、関数 _sn_rotated・_sn_space_gone を drop。
--  1. _kr_put と _kr_lim を、draft_foundation.sql(当てた後なら server/schema.sql)の形に戻す。
--  2. sn_ と _sn_ で始まる関数を全部 drop(sn_me・sn_join・sn_rename・sn_leave・sn_flow・sn_page・sn_people・sn_seen・sn_suggest・sn_follow・sn_block・sn_mute・
--     sn_react・sn_report・sn_put・sn_admin_list・sn_admin_rule・sn_admin_gate・sn_admin_seen_name・sn_bio・sn_face、_sn_faces・_sn_face・_sn_bio・_sn_epoch・_sn_nh・_sn_rejected・_sn_counts・_sn_pub・_sn_fits・_sn_unreact・_sn_me・_sn_name・_sn_type・_sn_start・_sn_me_json・_sn_blocked・
--     _sn_hidden・_sn_cleared・_sn_can_see・_sn_target・_sn_mark・_sn_logged・_sn_nth・_sn_item・_sn_sweep)。その前に、トリガー sn_entry_gone(kr_entry)と、関数 _sn_entry_gone を drop。
--  3. 表を drop(sn_photo・sn_react・sn_report・sn_ruling・sn_follow・sn_block・sn_mute・sn_out → sn_member → sn_gate)。
--  4. kr_entry の索引 kr_entry_flow・kr_entry_out と、列 pub・pub_at・pub_edit を drop(無くても、今のアプリは動く)。
--  5. 日記の data.pub は残る(ただの鍵。古い版は、直した時に落とす)。消すなら update kr_entry set data = data - 'pub'。その時は seq も上げる。
--  写真をストレージに置いた後なら、その本体も消す(★置き方が未決定なので、決まった時にここへ足す)。

-- ============================================================
-- 並べて確かめる点検(読むだけ。阿部さん「データベースを Excel のようにきれいに並べて、抜け・重複を整理する。データベースが一番大事」)
-- ============================================================
-- ・下の3つの select は、何も書きかえない。当てた後に、運営の人が SQL の画面で、1つずつ流す(まとめの中に入れてあるので、このファイルを当てても動かない)。
-- ・10回公開するごとか7日ごと、表や列を足した後、まとめて直した後に流す。その1とその2の「知らせ」でない行が、全部 0 なら合格。
-- ・同じ点検を、見本の裏側に当てる道具が tests/sns_lineup.js(node tests/sns_lineup.js)。種類の名前(抜け・重複・相手なし・一覧に無い・食い違い・知らせ)は同じ。
--   列の対応表は 流れの図.md の 10-0b。
-- ・「同じ鍵の行が2つ」「自分あての行」「いない人との行」は、表の決まり(primary key・check・references)が止めるので、ここでは数えない。
--   数えるのは、決まりでは止まらない物(日記の行につないでいない sn_react・sn_report・sn_ruling・sn_out、列と data の食い違い、関数が片づけるはずの行)。
-- ・手元の PostgreSQL(PGlite)では、3つとも動かした(2026-12-29。node tests/sql_draft.mjs。わざと入れた誤りを見つける事も見た)。本物(Supabase)では、まだ動かしていない。
-- ・気持ちの絵と通報の理由の一覧は、アプリの定義(SNSFEELS・SNSWHYS)が元。その2に同じ並びを書いてあるので、2か所になる。
--   tests/run.js の「SNS 並べる」のテストが、食い違いを見つける。
/*
-- その1:抜け・重複・相手のいない行・食い違いを数える(1行=点検1つ。n が 0 なら合格。「知らせ」は、決まりどおり残る行の数)
with m as (select id, space, state, left_at from public.sn_member),
     lastp as (select distinct on (member) member, verdict from public.sn_ruling where entry is null order by member, id desc),   -- 人への、今の判断
     outp as (select space, id, day, kind, data, pub, pub_at from public.kr_entry where pub is not null)                          -- 出している日記
select * from (
            select 'sn_member' as tbl, '抜け' as kind, '名前が空' as what, count(*)::bigint as n from public.sn_member where btrim(name) = '' and space is not null
  union all select 'sn_member', '食い違い', '保存先を消した人なのに、参加中か、名前が残っている', count(*) from public.sn_member where space is null and (state = 'on' or name <> '')
  union all select 'sn_member', '食い違い', 'やめた・保存先を消した人の自己紹介が残っている', count(*) from public.sn_member where left_at is not null and bio <> ''
  union all select 'sn_member', '食い違い', 'やめた・保存先を消した人の顔の絵が残っている', count(*) from public.sn_member where left_at is not null and face <> ''
  union all select 'sn_member', '一覧に無い', '顔の絵の番号', count(*) from public.sn_member where not (face = any (public._sn_faces()))
  union all select 'sn_member', '抜け', 'やめたのに、やめた時 left_at が空', count(*) from m where state = 'left' and left_at is null
  union all select 'sn_member', '食い違い', '参加中なのに left_at が入っている', count(*) from m where state = 'on' and left_at is not null
  union all select 'sn_member', '食い違い', '止めた印(state)と、人への今の判断が合わない', count(*) from m left join lastp l on l.member = m.id
              where (m.state = 'stopped') <> (coalesce(l.verdict, '') = 'stop')
  union all select 'kr_entry', '抜け', '出しているのに、はじめて出した時刻 pub_at が空', count(*) from outp where pub_at is null
  union all select 'kr_entry', '食い違い', '列 pub と、日記の中の pub がちがう', count(*) from public.kr_entry where pub is distinct from (data->>'pub')
  union all select 'kr_entry', '食い違い', '日記でない記録に pub', count(*) from outp where kind <> 'note'
  union all select 'kr_entry', '食い違い', '出しているのに、長さの線(_sn_fits)に合わない', count(*) from outp where not public._sn_fits(data)
  union all select 'kr_entry', '相手なし', '人の行が無い・やめた人の保存先の日記に pub', count(*) from outp o
              where not exists (select 1 from m where m.space = o.space and m.state in ('on', 'stopped'))
  union all select 'kr_entry', '相手なし', '出しているのに sn_out の行が無い', count(*) from outp o
              where not exists (select 1 from public.sn_out x where x.space = o.space and x.entry = o.id)
  union all select 'kr_entry', '食い違い', 'pub_at が sn_out の時刻とちがう', count(*) from outp o join public.sn_out x on x.space = o.space and x.entry = o.id
              where o.pub_at is distinct from x.at
  union all select 'kr_entry', '重複', '同じ保存先・同じ日・同じ欄で、出している日記が2件', coalesce(sum(d.c - 1), 0)::bigint
              from (select count(*) as c from outp where data ? 'post' group by space, day, data->>'post' having count(*) > 1) d
  union all select 'sn_out', '相手なし', '人の行が無い保存先の時刻', count(*) from public.sn_out o where not exists (select 1 from m where m.space = o.space)
  union all select 'sn_out', '知らせ', '今は出していない日記の時刻(決まりどおり残す)', count(*) from public.sn_out o
              where o.at is not null and not exists (select 1 from outp e where e.space = o.space and e.id = o.entry)
  union all select 'sn_follow', '食い違い', 'やめた人の行が残っている', count(*) from public.sn_follow f
              where exists (select 1 from m where m.id in (f.a, f.b) and m.state = 'left')
  union all select 'sn_follow', '食い違い', 'ブロックした相手とのフォローが残っている', count(*) from public.sn_follow f
              where exists (select 1 from public.sn_block b where (b.a = f.a and b.b = f.b) or (b.a = f.b and b.b = f.a))
  union all select 'sn_mute', '食い違い', 'やめた人の行が残っている', count(*) from public.sn_mute f join m on m.id = f.a where m.state = 'left'
  union all select 'sn_react', '相手なし', '持ち主の保存先に、人の行が無い', count(*) from public.sn_react r where not exists (select 1 from m where m.space = r.space)
  union all select 'sn_react', '相手なし', '消した日記に、気持ちの絵かグーが残っている', count(*) from public.sn_react r
              where (r.gb = 1 or r.em is not null) and not exists (select 1 from public.kr_entry e where e.space = r.space and e.id = r.entry and e.kind = 'note')
  union all select 'sn_react', '知らせ', '非公開の日記の、かくしている反応(決まりどおり残す)', count(*) from public.sn_react r
              where (r.gb = 1 or r.em is not null) and not exists (select 1 from outp e where e.space = r.space and e.id = r.entry)
                and exists (select 1 from public.kr_entry e where e.space = r.space and e.id = r.entry and e.kind = 'note')
  union all select 'sn_react', '知らせ', '今は出していない日記へのブー(決まりどおり残す)', count(*) from public.sn_react r
              where r.gb = -1 and r.em is null and not exists (select 1 from outp e where e.space = r.space and e.id = r.entry)
  union all select 'sn_react', '食い違い', '自分の日記への反応', count(*) from public.sn_react r join m on m.id = r.who where m.space = r.space
  union all select 'sn_react', '食い違い', 'やめた人の反応が残っている', count(*) from public.sn_react r join m on m.id = r.who where m.state = 'left'
  union all select 'sn_react', '食い違い', 'ブロックした相手との、気持ちの絵かグーが残っている', count(*) from public.sn_react r join m o on o.space = r.space
              where (r.gb = 1 or r.em is not null)
                and exists (select 1 from public.sn_block b where (b.a = r.who and b.b = o.id) or (b.a = o.id and b.b = r.who))
  union all select 'sn_report', '食い違い', '自分の日記への通報', count(*) from public.sn_report where who = owner
  union all select 'sn_report', '知らせ', '今は出していない日記への通報(決まりどおり残す)', count(*) from public.sn_report r join m o on o.id = r.owner
              where not exists (select 1 from outp e where e.space = o.space and e.id = r.entry)
  union all select 'sn_ruling', '重複', '同じ判断が続けて2つ(間に新しい通報も、文の直しも無い)', count(*)
              from (select g.member, g.entry, g.verdict, lag(g.verdict) over w as pv, lag(g.at) over w as pat
                    from public.sn_ruling g window w as (partition by g.member, g.entry order by g.id)) g
              where g.verdict = g.pv
                and not (g.entry is not null and exists (select 1 from public.sn_report r where r.owner = g.member and r.entry = g.entry and r.at > g.pat))
                and (g.entry is null or exists (select 1 from public.kr_entry e join m o on o.space = e.space      -- 日記の判断は、日記の行がある時だけ数える
                                                where o.id = g.member and e.id = g.entry                            -- (消した日記は、直した時刻が残らないので、見分けられない)
                                                  and (e.pub_edit is null or e.pub_edit <= g.pat)))
  union all select 'sn_ruling', '知らせ', '今は出していない日記への判断(決まりどおり残す)', count(*) from public.sn_ruling g join m o on o.id = g.member
              where g.entry is not null and not exists (select 1 from outp e where e.space = o.space and e.id = g.entry)
  union all select 'sn_photo', '食い違い', '出していない日記の写真が残っている', count(*) from public.sn_photo p
              where not exists (select 1 from outp e where e.space = p.space and e.id = p.entry)
  union all select 'sn_photo', '知らせ', '期限をすぎた写真(_sn_sweep が、まだ消していない)', count(*) from public.sn_photo
              where at < now() - make_interval(days => public._kr_lim('sn_photo_days'))
  union all select 'sn_gate', '食い違い', '行が1つでない', abs(count(*) - 1) from public.sn_gate
) t order by (kind = '知らせ'), tbl, kind, what;

-- その2:一覧に無い鍵を数える(n が 0 なら合格)。気持ちの絵と理由の一覧は、アプリの SNSFEELS・SNSWHYS と同じ並び(テストがくらべる)。
--   状態・判断・出し方は、表の check が止めるので、数えない。
            select 'sn_react.em' as col, em as val, count(*) as n from public.sn_react
              where em is not null and em not in ('joy','love','sad','shock','good') group by em
  union all select 'sn_report.why', why, count(*) from public.sn_report
              where why not in ('harass','starve','ad','other') group by why
  order by 1, 2;

-- その3:Excel のように並べる時の、表ごとの行の数(行が急に増えた・0のまま、を見る)。
--   3列目 n_part は、表ごとの内わけ(人=参加中 / 日記=流れに出す / 反応=気持ちの絵つき / 判断=人への判断 / 弁=止めている)。
--   1つの表を全部の行と列で見る時は select * from public.sn_follow order by at; のように、表の名前を入れかえる。
--   人の番号と保存先の番号が出るので、画面の写しを、リポジトリや外に出さない。
            select 'sn_member' as tbl, count(*) as n_rows, count(*) filter (where state = 'on') as n_part from public.sn_member
  union all select 'kr_entry(出している日記)', count(*), count(*) filter (where pub = 'flow') from public.kr_entry where pub is not null
  union all select 'sn_out', count(*), null from public.sn_out
  union all select 'sn_follow', count(*), null from public.sn_follow
  union all select 'sn_block', count(*), null from public.sn_block
  union all select 'sn_mute', count(*), null from public.sn_mute
  union all select 'sn_react', count(*), count(*) filter (where em is not null) from public.sn_react
  union all select 'sn_report', count(*), null from public.sn_report
  union all select 'sn_ruling', count(*), count(*) filter (where entry is null) from public.sn_ruling
  union all select 'sn_photo', count(*), null from public.sn_photo
  union all select 'sn_gate', count(*), count(*) filter (where closed) from public.sn_gate;
*/
