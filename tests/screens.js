/* 画面の見本:おもな画面と確認の窓を開いて、出る文字(と、読み上げや欄に出る属性の文字)を1つの文章にする。
   言葉を辞書へ移すとき、「画面が前と同じ」かを tests/fixtures/screens.txt と比べるために使う(tests/run.js)。
   画面の言葉や並びをわざと変えたときは UPDATE_SCREENS=1 node tests/run.js で作り直し、差を確かめてからコミットする。
   長い食品の一覧は、先頭だけを入れる(食品の表を直すたびに見本が変わらないように)。 */
'use strict';

const LISTMAX = 600; // 食品の一覧・運動の一覧は、先頭のこの字数まで

const plainText = h => String(h)
  .replace(/<svg[\s\S]*?<\/svg>/g, ' ')
  .replace(/<[^>]*>/g, t => ' ' + [...t.matchAll(/\b(?:aria-label|placeholder|title|alt)="([^"]*)"/g)].map(m => `[${m[1]}]`).join('') + ' ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

const STATE = `
S.guide=1;
food(0,vec({kcal:321,p:10,f:5,c:40}),{m:0,n:'納豆ごはん',g:100}); food(0,vec({kcal:500}),{m:1,n:'外食',rough:true});
food(0,vec({kcal:200,p:8}),{m:0,n:'卵',g:50,id:'ai9'}); food(1,ideal(),{m:0}); food(1,ideal(),{m:2,n:'夕の品'}); food(2,ideal(),{m:1});
food(3,vec({kcal:100}),{m:3}); for(let k=4;k<16;k++)food(k,ideal().map(x=>x*(0.6+(k%5)*0.2)),{m:k%4,n:'品'+(k%3)});
exr(0,234,{n:'ジョギング',min:30,mets:7}); exr(1,100,{n:'散歩'});
for(let k=0;k<20;k+=2)(S.weights||(S.weights={}))[day(k)]=67+k*0.1;
note(0,{id:'post-'+day(0)+'-m0',text:'朝\\n足した',post:'m0',at:'08:00',ats:['08:00','09:00'],ph:true});
note(0,{id:'chat-'+day(0)+'-0',text:'雑の話',chat:true,at:'10:00'}); note(0,{id:'c1',text:'AIの言葉',re:'m0',ai:true,at:'08:30'});
note(0,{id:'c2',text:'一日の言葉',re:'day',ai:true,at:'21:00'}); note(0,{id:'memo1',text:'ふつうのメモ'}); rest(5); plan(-2,500); plan(8,300);
S.myFoods=[['じぶんの食品',...vec({kcal:120,p:5}),45]];
S.sets=[{n:'朝のセット',items:[{n:'卵',g:50,v:vec({kcal:140,p:12})},{n:'外食',g:100,v:vec({kcal:300}),rough:true}]}];
S.exSets=[{n:'筋トレの日',items:[{n:'ストレッチ',mets:2.3,min:10,kcal:14},{n:'自由',mets:null,min:null,kcal:80}]}];
S.goalW=62; giveIds(S);
S.hk={[day(0)]:{steps:8234,kcal:412},[day(1)]:{steps:5000,kcal:200},[day(2)]:{steps:7000,kcal:300}};
`;

/* ===== いろいろな状態(言葉を辞書へ移すとき、見落としが無いように)=====
   状態を1つずつ新しく読み込み、操作のあとに中身が入った入れ物を全部書き出す */
function extra(load, all, text) {
  const out = [], seen = new Set();
  const world = (name, setup, acts) => {
    const a = load();
    a.run(STATE + (setup || ''));
    for (const [label, code] of acts) {
      Object.values(a.els).forEach(e => { e.innerHTML = ''; e.textContent = ''; e.value = ''; });
      a.alerts.length = 0; a.lastCreated = null;
      try { a.run(code); } catch (e) { out.push(`== ${name}/${label}\nerror: ${e.message}`); continue; }
      const got = Object.entries(a.els).map(([q, e]) => [q, [e.innerHTML, e.textContent].filter(Boolean).join(' ')]).filter(x => x[1]).sort((x, y) => (x[0] < y[0] ? -1 : 1));
      for (const [q, h] of got) out.push(`== ${name}/${label} ${q}\n${text(h)}`);
      if (a.run("tab==='settings'&&!document.body.classList.contains('open')")) { a.run("tab='goals'"); out.push(`== ${name}/${label} 目標の画面\n${text(a.view())}`); a.run("tab='settings';render()"); } // 設定を見る所では、目標の画面も控える
      if (a.lastCreated && a.lastCreated.innerHTML) out.push(`== ${name}/${label} new\n${text(a.lastCreated.innerHTML)}`);
      if (a.alerts.length) out.push(`== ${name}/${label} alert\n${a.alerts.join('\n')}`);
    }
  };
  const V = 'render()', H = "tab='history';render()", ST = "tab='settings';render()";
  const EMPTYDAYS = 'S.days={};S.weights={};S.hk={};';
  // 目安・繰り越し・運動
  const over = (n, x) => `S.days={};for(let k=1;k<=${n};k++)food(k,ideal().map(v=>v*${x}),{m:0});food(0,ideal(),{m:0});`;
  for (const x of [1.6, 0.6, 1]) world('繰り越し' + x, over(10, x), [
    ['今日', V], ['計算', 'whySheet()'], ['隠す', 'S.hideK=true;render()'], ['隠す計算', 'whySheet()'], ['3日', 'S.hideK=false;S.span=3;render()'], ['前の日', 'cur=day(1);render()']]);
  world('間があく', 'S.days={};for(let k=40;k<=48;k++)food(k,ideal().map(v=>v*1.6),{m:0});food(1,ideal().map(v=>v*1.3),{m:0});food(0,ideal(),{m:0});S.span=7', [['計算', 'whySheet()'], ['隠す', 'S.hideK=true;whySheet()']]);
  world('間があく2', 'S.days={};for(let k=40;k<=48;k++)food(k,ideal().map(v=>v*1.6),{m:0});food(0,ideal(),{m:0});S.span=7', [['計算', 'whySheet()'], ['今日', V], ['隠す', 'S.hideK=true;whySheet()']]);
  world('予定', 'S.days={};plan(0,500);plan(3,800);for(let k=1;k<4;k++)food(k,ideal().map(v=>v*1.5),{m:0});food(0,ideal(),{m:0});S.span=3', [
    ['今日', V], ['計算', 'whySheet()'], ['予定の欄', 'planSheet()'], ['隠す', 'S.hideK=true;render()'], ['隠す計算', 'whySheet()'], ['隠す予定の欄', 'planSheet()']]);
  world('予定の日が無い', EMPTYDAYS + 'S.span=3', [['計算', 'whySheet()']]);
  for (const [n, k] of [['多い', 900], ['目安内', 2100], ['少ない', 100]]) world('今日の量' + n, `S.days={};food(0,vec({kcal:${k}}),{m:0});food(1,vec({kcal:${k}}),{m:0});S.span=2;plan(2,800);`, [
    ['今日', V], ['隠す', 'S.hideK=true;render()']]);
  for (const ex of [0, 100, 450, 700, 1500]) world('運動の目安' + ex, `S.days={};for(let k=0;k<3;k++)food(k,ideal(),{m:0});${ex ? `exr(0,${ex},{min:30});exr(1,100,{});` : 'exr(1,50,{});'}S.exGoal=300;S.span=3;`, [
    ['3日', V], ['今日だけ', 'S.span=1;render()'], ['隠す', 'S.span=3;S.hideK=true;render()'], ['隠す今日', 'S.span=1;render()'], ['半分', 'S.hideK=false;S.exRate=50;render()'], ['0', 'S.exRate=0;S.exGoal=0;S.span=2;render()']]);
  for (const [n, now] of [['多い', 500], ['少ない', 20], ['同じ', 100]]) world('運動の傾き' + n, `S.days={};for(let k=0;k<35;k++){food(k,ideal(),{m:0});exr(k,k<7?${now}:100,{min:20});}`, [['今日', V], ['隠す', 'S.hideK=true;render()'], ['前の日', 'S.hideK=false;cur=day(1);render()']]);
  world('ヘルスケア', `S.days={};food(0,ideal(),{m:0});S.hk={[day(0)]:{steps:100},[day(1)]:{steps:200,kcal:300},[day(2)]:{kcal:300},[day(3)]:{steps:5,kcal:9}};
    exr(1,300,{id:'hkauto-'+day(1),n:'ヘルスケアの消費'});exr(2,250,{id:'hkauto-'+day(2),n:'ヘルスケアの消費'});exr(2,100,{});exr(3,100,{});`, [
    ['0', V], ['1', 'cur=day(1);render()'], ['2', 'cur=day(2);render()'], ['3', 'cur=day(3);render()'], ['2隠す', 'cur=day(2);S.hideK=true;render()'], ['3隠す', 'cur=day(3);render()']]);
  world('何もない', EMPTYDAYS + 'S.guide=0;S.myFoods=[];S.sets=[];S.pins=[];', [['今日', V], ['履歴', H], ['目標', ST], ['流れ', "hview='flow';tab='history';render()"], ['よいもの', 'tab="today";render()']]);
  world('はじめに', EMPTYDAYS + 'S.guide=0;S.weights={};S.type=cleanType({});', [['1歩目', V], ['2歩目', 'wstep=2;render()'], ['3歩目', 'wstep=3;render()'], ['飛ばした今日', 'wstep=1;S.guide=4;render()']]);
  world('数値なし', "S.days={};for(let k=0;k<4;k++){food(k,vec({kcal:600}),{m:0,rough:true,n:'ざっくり'});}S.pins=[];S.span=3", [['今日', V], ['栄養', 'nutSheet(IX.fe)'], ['栄養3', 'nutSheet(IX.fe,3)'], ['ならし', H]]);
  world('日記なし記録', "S.days={};note(0,{id:'post-'+day(0)+'-m1',text:'a',post:'m1',at:'12:00'});note(0,{id:'post-'+day(0)+'-x:zz',text:'b',post:'x:zz',at:'13:00'});note(0,{id:'post-'+day(0)+'-m2',text:'c',post:'m2',at:'19:00'});note(0,{id:'r',text:'d',re:'day',ai:true,gb:1,em:'love'});note(0,{id:'r2',text:'e',re:'m2',ai:true,gb:-1,by:'Claude',em:'sad'});food(0,vec({kcal:100}),{m:2,rough:true});", [
    ['今日', V], ['流れ', "tab='history';hview='flow';render()"], ['前', 'flowN=1;render()'], ['目標', "hview='sum';tab='settings';render()"], ['雑談2', "tab='today';note(0,{id:'chat-'+day(0)+'-1',text:'x',chat:true,at:'11:00'});note(0,{id:'chat-'+day(0)+'-0',text:'y',chat:true,at:'12:00'});render()"],
    ['隠す', 'S.hideK=true;render()']]);
  world('日記の欄', "S.days={};food(0,ideal(),{m:0});note(0,{id:'post-'+day(0)+'-m0',text:'朝',post:'m0',at:'08:00',ats:['08:00'],ph:true});", [
    ['新しい', "postSheet('m1')"], ['直す', "postSheet('m0')"], ['長い', "$('#ptx').value='';lenGuide(500)"], ['長さ', "$('#pmsg').textContent=lenGuide(500)+'|'+lenGuide(3)"],
    ['満', "getDay(TODAY()).notes[0].ats=Array(LINEMAX).fill('08:00');getDay(TODAY()).notes[0].text=Array(LINEMAX).fill('a').join('\\n');postSheet('m0')"],
    ['字数満', "getDay(TODAY()).notes[0].ats=['08:00'];getDay(TODAY()).notes[0].text='a'.repeat(TEXTMAX);postSheet('m0')"],
    ['空の保存', "postSheet('m1');savePost()"], ['準備中', "postSheet('m1');pd.busy=true;savePost()"],
    ['足す満', "getDay(TODAY()).notes[0].ats=null;getDay(TODAY()).notes[0].text=Array(LINEMAX).fill('a').join('\\n');postSheet('m0');pd.add=true;$('#padd').value='x';$('#ptx').value=getDay(TODAY()).notes[0].text;savePost()"],
    ['長文', "getDay(TODAY()).notes[0].text='a'.repeat(TEXTMAX-1);postSheet('m0');pd.add=true;$('#padd').value='xx';$('#ptx').value=getDay(TODAY()).notes[0].text;savePost()"],
    ['写真変更', "postSheet('m1');pd.url='blob:x';pd.nw={};phBox()"], ['写真外す', "postSheet('m0');pd.nw=null;phBox()"], ['拡大', "zoomSheet('post-'+day(0)+'-m0')"],
    ['雑談', 'chatSheet()'], ['雑談保存', "chatSheet();$('#ctx').value='';saveChat()"], ['雑談満', "chatSheet();note(0,{id:'chat-'+day(0)+'-1',text:'x',chat:true});note(0,{id:'chat-'+day(0)+'-0',text:'y',chat:true});$('#ctx').value='z';saveChat()"],
    ['雑談満の欄', "render()"]]);
  world('元に戻す', '', [['1件', "delRecs(day(0),[{key:'foods',id:getDay(TODAY()).foods[0].id}])"], ['複数', "delRecs(day(0),getDay(TODAY()).foods.map(e=>({key:'foods',id:e.id})))"]]);
  world('保存できない', '', [['今日', 'unsaved=true;render()'], ['履歴', "unsaved=true;tab='history';render()"]]);
  world('超過', "S.days={};food(0,ideal().map(v=>v*3),{m:0});exr(0,100,{});", [['今日', V], ['栄養', 'nutSheet(IX.p)'], ['栄養脂質', 'nutSheet(IX.f)'], ['カロリー', 'nutSheet(IX.kcal)'], ['隠す', 'S.hideK=true;nutSheet(IX.kcal)'], ['隠す今日', V]]);
  // 栄養の内訳
  world('内訳', "S.days={};for(let k=0;k<10;k++){food(k,ideal().map(v=>v*0.5),{m:k%4,n:'品'+(k%9),id:'z'+k});if(k<3)for(let j=0;j<9;j++)food(k,vec({kcal:20,p:1}),{m:0,n:'小'+j});}exr(0,200,{});exr(1,200,{});plan(1,300);S.myFoods=[];", [
    ['p', 'nutSheet(IX.p)'], ['p3', 'nutSheet(IX.p,3)'], ['p30', 'nutSheet(IX.p,30)'], ['c7', 'nutSheet(IX.kcal,7)'], ['c3半', 'S.exRate=50;nutSheet(IX.kcal,3)'], ['c3零', 'S.exRate=0;nutSheet(IX.kcal,3)'],
    ['隠す', 'S.hideK=true;nutSheet(IX.kcal,7)'], ['sug', 'S.hideK=false;nutSheet(IX.sug)'], ['mo', 'nutSheet(IX.mo,7)'], ['salt', 'nutSheet(IX.salt,7)']]);
  world('内訳なし', 'S.days={};', [['p', 'nutSheet(IX.p)'], ['p7', 'nutSheet(IX.p,7)'], ['kcal', 'nutSheet(IX.kcal)']]);
  // 体重
  const wt = (f, g) => EMPTYDAYS + `for(let k=0;k<40;k++){food(k,ideal(),{m:0});S.weights[day(k)]=Math.round((${f})*10)/10;}S.goalW=${g};`;
  for (const [n, f, g] of [['速い', '60+k*0.3', 50], ['ゆっくり', '60+k*0.03', 50], ['増える', '70-k*0.1', 50], ['横ばい', '60', 50], ['達成', '50-k*0.001', 55], ['近い', '60+k*0.01', 59.8], ['遠い', '90+k*0.02', 40], ['大変化', '60+k*3', 40]])
    world('体重' + n, wt(f, g), [['今日', V], ['履歴', H], ['隠す', 'S.hideW=true;render()'], ['隠すK', 'S.hideW=false;S.hideK=true;render()']]);
  world('体重少', EMPTYDAYS + "S.goalW=55;food(0,ideal(),{m:0});S.weights={[day(0)]:60};", [['今日', V], ['履歴', H], ['2件', 'S.weights[day(1)]=60.5;cur=day(1);render()'], ['記録なし', 'S.weights={};cur=TODAY();render()']]);
  world('体重古い', EMPTYDAYS + "for(let k=20;k<60;k++){food(k,ideal(),{m:0});S.weights[day(k)]=60+k*0.05;}", [['履歴', H], ['隠す', 'S.hideW=true;render()']]);
  world('燃焼不足', EMPTYDAYS + "for(let k=0;k<5;k++)food(k,ideal(),{m:0});", [['履歴', H]]);
  for (const [n, k] of [['多め', 1.5], ['少なめ', 0.6], ['同じ', 1]]) world('燃焼' + n, EMPTYDAYS + `for(let k=0;k<30;k++){food(k,ideal().map(v=>v*${k}),{m:0});S.weights[day(k)]=60;exr(k,200,{});}`, [['履歴', H], ['隠す', 'S.hideK=true;render()'], ['体重隠す', 'S.hideK=false;S.hideW=true;render()']]);
  // ふり返りのことば
  for (const [n, setup] of [
    ['範囲内', 'for(let k=0;k<14;k++)food(k,ideal(),{m:0});'],
    ['多い', 'for(let k=0;k<14;k++)food(k,ideal().map(v=>v*1.7),{m:0});'],
    ['脂質多い', 'for(let k=0;k<14;k++){const v=ideal();v[IX.f]*=3;food(k,v,{m:0});}'],
    ['たんぱく少', 'for(let k=0;k<14;k++){const v=ideal();v[IX.p]*=0.3;food(k,v,{m:0});}S.pins=[IX.p];'],
    ['少ない', 'for(let k=0;k<14;k++)food(k,ideal().map(v=>v*0.7),{m:0});S.pins=[];'],
    ['運動不足', 'for(let k=0;k<14;k++)food(k,ideal(),{m:0});exr(3,900,{});S.exGoal=300;S.pins=[];'],
    ['運動少し', 'for(let k=0;k<14;k++)food(k,ideal(),{m:0});for(let k=0;k<7;k++)exr(k,250,{});S.exGoal=300;S.pins=[];'],
    ['食事なし運動', 'exr(1,50,{});S.exGoal=300;'],
    ['目安なし運動', 'exr(1,50,{});S.exGoal=0;'],
    ['付け忘れ', 'for(let k=0;k<7;k++)food(k,vec({kcal:100}),{m:0});'],
  ]) world('ふり返り' + n, EMPTYDAYS + setup, [['履歴', H], ['隠す', 'S.hideK=true;render()']]);
  world('履歴いろいろ', "S.weights={};S.exRate=50;plan(2,300);rest(3);exr(4,100,{});S.days[day(8)]={foods:[],ex:[]};exr(9,120,{});note(10,{id:'post-'+day(10)+'-m0',text:'a',post:'m0'});", [['履歴', H], ['隠す', 'S.hideK=true;render()'], ['AI開', "openG.add('ailist');S.hideK=false;tab='settings';render()"]]);
  world('AIなし', EMPTYDAYS, [['目標', "openG.add('ailist');tab='settings';render()"]]);
  // 目標・設定
  world('設定', "S.ref={sex:'f',age:'30',iron:'yes'};S.type={goal:'gain',pace:'fast',tags:['veg','night']};S.my={0:[1800,null],1:[null,null],2:[10,20]};S.typeText='x';", [
    ['目標', "openG.add('type');openG.add('ref');tab='settings';render()"], ['隠す', 'S.hideW=true;S.hideK=true;render()'], ['クラウドoff', "S.hideW=false;C={token:'t'.repeat(48),known:{},queue:[],ai:true};cstat='off';C.aik='k';render()"],
    ['URLなし', "delete C.aik;render()"], ['やめる', "stopSheet()"], ['やめる残り', "C.queue=[1,2];stopSheet()"], ['つなぐ', "joinSheet('a'.repeat(48))"], ['リンク', "joinSheet('a'.repeat(48),true)"], ['切りかえ', "switchSheet('b'.repeat(48))"], ['ヘルスケア', "S.hk={};render()"], ['ヘルスURL', "C.aik='k';S.hkAuto=true;render()"], ['AI文', "$('#ait').value=aiText()"], ['md', "$('#ait').value=mdText(30)"], ['AI失敗', "aiSheet();$('#ait').value='zzz';aiPreview()"]]);
  world('設定なし', EMPTYDAYS + "S.ref={};S.type={};", [['目標', "openG.add('type');openG.add('ref');tab='settings';render()"], ['AI文', "$('#ait').value=aiText()+mdText(90)"]]);
  // 食事を足す・量・セット
  world('食事', "S.days={};food(1,vec({kcal:100}),{m:0,n:'卵',g:50});food(2,vec({kcal:100}),{m:0,n:'卵',g:50});food(1,vec({kcal:100}),{m:2,n:'納豆',g:40});S.myFoods=[];S.sets=[];", [
    ['朝', 'foodSheet(0)'], ['昼', 'foodSheet(1)'], ['前の食事', 'foodSheet(2)'], ['マイ空', "foodSheet(0);fs.cat=CAT.mine;foodList()"], ['記録', "foodSheet(0);fs.cat=CAT.log;foodList()"],
    ['量', 'foodSheet(0);foodDetail(0)'], ['足した', "foodSheet(0);addCopies([{n:'x',g:1,v:vec({kcal:1})}],0,'x')"], ['足して戻す', "foodSheet(0);addCopies([{n:'x',g:1,v:vec({kcal:1})}],0,'x');unadd(0)"],
    ['セット無い', "foodSheet(0);setOpen(null);setSave()"], ['セット名', "foodSheet(0);setOpen(null);$('#sname').value='x';fs.set.n='x';setSave()"], ['セット量', "foodSheet(0);setOpen(null);fs.set.n='x';fs.set.items=[{n:'卵',g:'',v:vec({kcal:1})}];setSave()"],
    ['セットさがす', "foodSheet(0);setOpen(null);setPick();fs.sq='zzzz';setRows()"], ['運動セット', 'exSheet();exsOpen(null);exsSave()'], ['運動セット名', "exSheet();exsOpen(null);xs.set.n='x';exsSave()"],
    ['運動セット満', "exSheet();exsOpen(null);xs.set.n='x';xs.set.items=Array(SETITEMS).fill({n:'a',mets:2,min:1,kcal:1});exsTake('met',0)"],
    ['運動セット時間', "exSheet();exsOpen(null);xs.set.n='x';xs.set.items=[{n:'a',mets:2,min:'',kcal:null}];exsSave()"], ['運動セット名無', "exSheet();exsOpen(null);xs.set.n='x';xs.set.items=[{n:'',mets:null,min:null,kcal:1}];exsSave()"],
    ['運動セット消費', "exSheet();exsOpen(null);xs.set.n='x';xs.set.items=[{n:'a',mets:null,min:null,kcal:''}];exsSave()"], ['運動記録', 'exSheet()'],
    ['量が空', 'foodSheet(0);foodDetail(0);$("#amt").value="";prevFood()'], ['カロリーだけ名無', "foodSheet(0);roughForm('ラーメン')"], ['登録名', "foodSheet(0);newFoodForm(undefined,'ラーメン')"],
    ['登録重複', "foodSheet(0);newFoodForm(undefined,'卵');$('#nfn').value='卵';saveFood()"], ['登録空', "foodSheet(0);newFoodForm();saveFood()"], ['隠すK', 'S.hideK=true;foodSheet(0);foodDetail(0)'], ['隠すK一覧', 'foodSheet(0)'], ['隠すKカロリー', 'foodSheet(0);roughForm()'], ['隠すK登録', 'foodSheet(0);newFoodForm()'], ['隠すK運動', 'exSheet();exDetail(0)']]);
  for (const txt of ['ごはん', '卵2個、ごはん茶碗1杯、牛乳コップ1杯、すし3貫、納豆1パック', 'むね肉100g、牡蠣3個、食パン半分、味噌汁大さじ2、肉大盛り、鮭少なめ、豆腐1丁、ビール2缶', 'バナナ3尾、りんごジュース200ml、ごはん3本、味噌汁2袋、カレー2つ、刺身5枚、うどん1食、おにぎり大盛り', '', 'ああああ'])
    world('まとめて' + txt.slice(0, 6), "S.days={};", [['読む', `foodSheet(0);fs.bulk={text:'${txt}',lines:null};bulkDraw();$('#bulk').value=fs.bulk.text;bulkAct('bulkread',{})`], ['開く', `if(fs.bulk.lines&&fs.bulk.lines[0])bulkAct('bulkalt',{i:0})`], ['隠す', `S.hideK=true;bulkList()`]]);
  world('まとめて直す', 'S.days={};', [['違う', "foodSheet(0);fs.bulk={text:'さけ、zzz',lines:null};bulkDraw();$('#bulk').value=fs.bulk.text;bulkAct('bulkread',{})"], ['開く', "bulkAct('bulkalt',{i:0})"], ['カロリー', "bulkAct('bulknfr',{i:1})"], ['登録', "bulkAct('bulknfn',{i:1})"], ['外す', "bulkAct('bulkdel',{i:0})"], ['入れる', "bulkDraw();$('#bulk').value='卵、みしらぬ';bulkAct('bulkread',{});bulkAct('bulkadd',{})"], ['読めない', "bulkDraw();$('#bulk').value='、、';bulkAct('bulkread',{})"]]);
  world('気持ち', "note(0,{id:'r9',text:'e',re:'day',ai:true,em:'love'});", [['開く', "feelOpen='r9';render()"], ['閉じる', "feelOpen='';render()"]]);
  world('傾き', EMPTYDAYS + 'for(let k=0;k<35;k++){food(k,ideal(),{m:0});exr(k,100,{min:30,mets:k%2?5:2});}S.exGoal=300;', [['履歴', H], ['目標', ST]]);
  world('栄養の割合', EMPTYDAYS + 'for(let k=0;k<8;k++)food(k,ideal().map(v=>v*0.9),{m:0});exr(0,100,{});', [['半分', 'S.exRate=50;nutSheet(IX.kcal)'], ['零', 'S.exRate=0;nutSheet(IX.kcal)'], ['全部', 'S.exRate=100;nutSheet(IX.kcal)'], ['目標なし', 'S.my={1:[null,null]};nutSheet(IX.p)'], ['完了', "foodSheet(0);addCopies([{n:'x',g:1,v:vec({kcal:1})}],0,'x');addCopies([{n:'y',g:1,v:vec({kcal:1})}],0,'y');detailAdded()"], ['食品のまとめ', "foodSheet(0);fs.q='卵';foodRows()"]]);
  world('探す', 'S.days={};', [['すし', "foodSheet(0);fs.q='すし';foodRows()"], ['分類で無い', "foodSheet(0);fs.cat='fish';fs.q='納豆';foodList()"]]);
  // 画像
  world('画像', 'S.days={};', [['空', "cardSheet(TODAY())"], ['あり', "food(0,ideal(),{m:0});cardSheet(TODAY())"], ['失敗', "food(0,ideal(),{m:0});cardSheet(TODAY());cardFail()"], ['保存', "food(0,ideal(),{m:0});cardSheet(TODAY());cs.url='blob:x';cs.file={name:'a.png'};cardActions()"],
    ['中身', "food(0,ideal(),{m:0});exr(0,100,{n:'a',min:3});rest(0);$('#x').textContent=JSON.stringify(cardLayout(cardData(TODAY(),{weight:true,nums:false,words:false,photo:true}),(t,s)=>Array.from(t).length*s,3).ops.filter(o=>o.t!=null).map(o=>o.t))"]]);
  if (text === String) return all.push(...out); // そのままの HTML で比べるときは、全部
  for (const s of out) {
    const i = s.indexOf('\n'), fresh = s.slice(i + 1).split(/(?<=。)| (?=\[)|\n/).filter(x => { const key = x.replace(/[\d.,]+/g, '0'); return !seen.has(key) && seen.add(key); });
    if (fresh.length) all.push(s.slice(0, i) + '\n' + fresh.join('\n'));
  }
}

function snapshot(load, raw) {
  const text = raw ? String : plainText;
  const out = [];
  const a = load();
  a.run(STATE);
  const add = (name, html) => out.push(`== ${name}\n${text(html)}`);
  const view = name => { a.run('popId=null'); add(name, a.view()); };
  // 一覧の入れ物だけは先頭まで
  const sheet = (name, code, parts = ['#sheet'], cap) => {
    Object.values(a.els).forEach(e => { e.innerHTML = ''; e.textContent = ''; e.value = ''; });
    a.run(code);
    for (const p of parts) { const h = a.$(p).innerHTML || a.$(p).textContent; if (h) out.push(`== ${name} ${p}\n${cap ? text(h).slice(0, cap) : text(h)}`); }
    a.run('closeSheet()');
  };
  view('今日');
  a.run('cur=day(1)'); view('昨日'); a.run('cur=day(-2)'); view('2日後(予定)'); a.run('cur=day(5)'); view('おやすみの日'); a.run('cur=TODAY()');
  a.run('S.hideK=true; S.hideW=true'); view('今日・数字を隠す'); a.run("tab='history'"); view('履歴・数字を隠す'); a.run("tab='today'; S.hideK=false; S.hideW=false");
  a.run("tab='history'; S.span=7"); view('履歴'); a.run('calShift(-1)'); view('履歴・先月'); a.run("calShift(1); hview='diary'"); view('履歴・日記'); a.run("hview='sum'; tab='settings'"); view('設定'); a.run("tab='goals'"); view('目標');
  a.run("S.ref={sex:'f',age:'30',iron:'yes'}; S.type={goal:'lose',pace:'easy',tags:['veg']}; S.my={1:[90,150]}; C={token:'t'.repeat(48),known:{},queue:[],ai:false}"); view('目標(選んだあと)'); a.run("tab='settings'"); view('設定(クラウド)');
  a.run("C=null; S.my={}; S.ref={}; tab='today'");
  const empty = load(); add('はじめ', empty.view()); empty.run("tab='history'"); add('はじめ・履歴', empty.view());
  for (let m = 0; m < 4; m++) sheet('食事を足す' + m, `foodSheet(${m})`, ['#sheet', '#fbody', '#flist'], LISTMAX * 3);
  sheet('食事を足す・さがす', "foodSheet(0); fs.q='卵'; foodRows()", ['#flist'], LISTMAX);
  sheet('食事を足す・見つからない', "foodSheet(0); fs.q='zzzz'; foodRows()", ['#flist']);
  sheet('食事を足す・料理', "foodSheet(0); fs.cat=CAT.dish; foodList()", ['#flist'], LISTMAX);
  sheet('食事を足す・マイ食品', "foodSheet(0); fs.cat=CATS[CATS.length-1]; foodList()", ['#flist']);
  sheet('食事を足す・並べ替え', "foodSheet(0); fs.sort=SORTS[1][0]; foodList()", ['#flist'], LISTMAX);
  sheet('入れた分', "foodSheet(0); addCopies(S.sets[0].items,0,'まとめ')", ['#fadd']);
  a.run('getDay(TODAY()).foods.splice(-2)');
  sheet('確認の画面', 'foodSheet(0); mealOpen()', ['#fbody', '#fbar']);
  sheet('量(料理)', 'foodSheet(0); foodDetail(FOODS.findIndex((f,i)=>f[1]===CAT.dish&&unitOf(f)))', ['#fbody']);
  sheet('量(ふつう)', 'foodSheet(0); foodDetail(0)', ['#fbody', '#prev']);
  sheet('量(自分の食品)', 'foodSheet(0); foodDetail(allFoods().length-1)', ['#fbody']);
  sheet('カロリーだけ', 'foodSheet(0); roughForm()', ['#fbody']);
  sheet('食品の登録', 'foodSheet(0); newFoodForm()', ['#fbody']);
  sheet('食品を直す', 'foodSheet(0); newFoodForm(0)', ['#fbody']);
  sheet('まとめて入れる', "foodSheet(0); fs.bulk={text:'卵2個、ごはん茶碗1杯、みしらぬのもの',lines:null}; bulkDraw(); fs.bulk.lines=null; bulkAct('bulkread',{})", ['#fbody', '#blist'], 2000);
  sheet('セットを作る', 'foodSheet(0); setOpen(null)', ['#fbody']);
  sheet('セットを直す', 'foodSheet(0); setOpen(S.sets[0])', ['#fbody']);
  sheet('セットに足す', 'foodSheet(0); setOpen(null); setPick()', ['#fbody', '#slist'], LISTMAX);
  sheet('運動', 'exSheet()', ['#sheet', '#xbody'], LISTMAX * 4);
  sheet('運動の時間', 'exSheet(); exDetail(0)', ['#xbody']);
  sheet('運動のセット', 'exSheet(); exsOpen(S.exSets[0])', ['#xbody']);
  sheet('運動のセットに足す', 'exSheet(); exsOpen(null); exsPick()', ['#xbody'], LISTMAX * 4);
  sheet('食事を直す', 'editFood(getDay(TODAY()).foods[0].id)');
  sheet('ざっくりを直す', 'editFood(getDay(TODAY()).foods[1].id)');
  sheet('運動を直す', 'editEx(getDay(TODAY()).ex[0].id)');
  sheet('日記を書く', "postSheet('m0')");
  sheet('雑談', "chatSheet('chat-'+day(0)+'-0')");
  sheet('予定', 'planSheet()');
  sheet('栄養素', 'nutSheet(IX.p)', ['#sheet'], 1500);
  sheet('栄養素(カロリー)', 'nutSheet(IX.kcal,7)', ['#sheet'], 1500);
  sheet('なぜこの目安', 'whySheet()');
  sheet('AIの取り込み', 'aiSheet()');
  sheet('AIの確認', `aiSheet(); $('#ait').value='{"date":"2025-03-14","foods":[{"name":"そば","kcal":300,"meal":"昼食"}],"ex":[{"name":"散歩","kcal":80,"min":20}]}'; aiPreview()`, ['#aires']);
  sheet('画像', 'cardSheet(TODAY())');
  out.push('== 画像の中身\n' + a.json("cardLayout(cardData(TODAY(),Object.assign(cardDefault(),{weight:true})),(t,s)=>Array.from(t).length*s,0).ops.filter(o=>o.t!=null).map(o=>o.t)").join(' | '));
  out.push('== AIに渡す文\n' + a.run('aiText()'));
  a.files.length = 0;
  a.run("download('x',csvText(0),'text/csv'); download('x',mdText(0),'text/markdown')");
  out.push('== 書き出し\n' + a.files.join('\n'));
  dialogs(a, out);
  extra(load, out, text);
  return out.join('\n') + '\n';
}

/* alert・confirm・prompt に出る文。confirm は「いいえ」で返し、何も変えない */
function dialogs(a, out) {
  a.run(`var __d=[]; var __ok=false; alert=m=>__d.push('alert: '+m); confirm=m=>{__d.push('confirm: '+m);return __ok};
    prompt=(m,d)=>{__d.push('prompt: '+m+' / '+(d??''));return ''}; setTimeout=f=>{f();return 0}`);
  const run = (code) => { try { a.run(code); } catch (e) { a.run(`__d.push(${JSON.stringify('error: ' + code + ' ' + e.message)})`); } };
  run("S.pins=N.map((_,i)=>i).slice(0,PINMAX); togglePin(PINMAX,{classList:{toggle(){}},setAttribute(){}})");
  run("cur=TODAY(); chatSheet('chat-'+day(0)+'-0'); delChat(); closeSheet()");
  run("postSheet('m0'); delPost(); closeSheet()");
  run("giveIds(S);putSet('sets',null,{n:S.sets[0].n,items:[]},()=>{})");
  run("{const was=S.sets;S.sets=Array.from({length:SETMAX},(_,i)=>({n:'s'+i,items:[]}));giveIds(S);putSet('sets',null,{n:'new',items:[]},()=>{});S.sets=was}");
  run("foodSheet(0); setOpen(S.sets[0]); setDel(); closeSheet()");
  run("setDrop('exSets',S.exSets.find(x=>x.n==='筋トレの日').id,()=>{})");
  run("foodSheet(0); fs.bulk={text:'卵',lines:null}; userClose(); closeSheet()");
  run("foodSheet(0); newFoodForm(0); delMyFood(); closeSheet()");
  a.click('delset', { id: a.run('giveIds(S);S.sets.find(x=>x.n==="朝のセット").id') });
  run("for(let i=0;i<13;i++)food(0,vec({kcal:10}),{m:3})");
  a.click('saveset', { m: '3' }); out.push('== セットに保存\n' + plainText(a.$('#fbody').innerHTML));
  a.input({ id: 'sn', value: '新しいセット' }); a.click('setsave');
  run("foodSheet(3); fs.cat=CAT.set; foodList()"); out.push('== 食事を足す・セットの札\n' + plainText(a.$('#flist').innerHTML)); run('closeSheet()');
  a.click('cstart');
  run("prompt=(m,d)=>{__d.push('prompt: '+m);return ''}"); a.click('cjoin');
  run("prompt=()=>'xyz'"); a.click('cjoin');
  run("C={token:'t',known:{},queue:[],ai:true}"); a.click('aimake'); a.click('aioff'); run('C=null');
  run("food(1,vec({kcal:10}),{id:'aiz'})"); a.click('aidelday', { k: a.run('day(1)') });
  a.click('myreset');
  run("xDays=()=>[]; exportRead('csv')");
  out.push('== 確認の窓\n' + a.json('__d').join('\n'));
}

module.exports = { snapshot , STATE };
