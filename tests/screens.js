/* 画面の見本:おもな画面と確認の窓を開いて、出る文字(と、読み上げや欄に出る属性の文字)を1つの文章にする。
   言葉を辞書へ移すとき、「画面が前と同じ」かを tests/fixtures/screens.txt と比べるために使う(tests/run.js)。
   画面の言葉や並びをわざと変えたときは UPDATE_SCREENS=1 node tests/run.js で作り直し、差を確かめてからコミットする。
   長い食品の一覧は、先頭だけを入れる(食品の表を直すたびに見本が変わらないように)。 */
'use strict';

const LISTMAX = 600; // 食品の一覧・運動の一覧は、先頭のこの字数まで

const text = h => String(h)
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
S.goalW=62;
S.hk={[day(0)]:{steps:8234,kcal:412},[day(1)]:{steps:5000,kcal:200},[day(2)]:{steps:7000,kcal:300}};
`;

function snapshot(load) {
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
  a.run("tab='history'; S.span=7"); view('履歴'); a.run('calShift(-1)'); view('履歴・先月'); a.run("calShift(1); hview='diary'"); view('履歴・日記'); a.run("hview='sum'; tab='settings'"); view('目標・設定');
  a.run("S.ref={sex:'f',age:'30',iron:'yes'}; S.type={goal:'lose',pace:'easy',tags:['veg']}; S.my={1:[90,150]}; C={token:'t'.repeat(48),known:{},queue:[],ai:false}"); view('目標・設定(クラウド)');
  a.run("C=null; S.my={}; S.ref={}; tab='today'");
  const empty = load(); add('はじめ', empty.view()); empty.run("tab='history'"); add('はじめ・履歴', empty.view());
  for (let m = 0; m < 4; m++) sheet('食事を足す' + m, `foodSheet(${m})`, ['#sheet', '#fbody', '#flist'], LISTMAX * 3);
  sheet('食事を足す・さがす', "foodSheet(0); fs.q='卵'; foodRows()", ['#flist'], LISTMAX);
  sheet('食事を足す・見つからない', "foodSheet(0); fs.q='zzzz'; foodRows()", ['#flist']);
  sheet('食事を足す・料理', "foodSheet(0); fs.cat=CATS[1]; foodList()", ['#flist'], LISTMAX);
  sheet('食事を足す・マイ食品', "foodSheet(0); fs.cat=CATS[CATS.length-1]; foodList()", ['#flist']);
  sheet('食事を足す・並べ替え', "foodSheet(0); fs.sort=SORTS[1][0]; foodList()", ['#flist'], LISTMAX);
  sheet('入れた分', "foodSheet(0); addCopies(S.sets[0].items,0,'まとめ')", ['#fadd']);
  a.run('getDay(TODAY()).foods.splice(-2)');
  sheet('量(料理)', 'foodSheet(0); foodDetail(FOODS.findIndex((f,i)=>f[1]===CAT.dish&&UNIT[f[0]]))', ['#fbody']);
  sheet('量(ふつう)', 'foodSheet(0); foodDetail(0)', ['#fbody', '#prev']);
  sheet('量(自分の食品)', 'foodSheet(0); foodDetail(allFoods().length-1)', ['#fbody']);
  sheet('カロリーだけ', 'foodSheet(0); roughForm()', ['#fbody']);
  sheet('食品の登録', 'foodSheet(0); newFoodForm()', ['#fbody']);
  sheet('食品を直す', 'foodSheet(0); newFoodForm(0)', ['#fbody']);
  sheet('まとめて入れる', "foodSheet(0); fs.bulk={text:'卵2個、ごはん茶碗1杯、なぞのもの',lines:null}; bulkDraw(); fs.bulk.lines=null; bulkAct('bulkread',{})", ['#fbody', '#blist'], 2000);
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
  run("putSet(S.sets,null,{n:S.sets[0].n,items:[]})");
  run("putSet(Array.from({length:SETMAX},(_,i)=>({n:'s'+i,items:[]})),null,{n:'new',items:[]})");
  run("foodSheet(0); setOpen(S.sets[0]); setDel(); closeSheet()");
  run("exsDrop('筋トレの日')");
  run("foodSheet(0); fs.bulk={text:'卵',lines:null}; userClose(); closeSheet()");
  run("foodSheet(0); newFoodForm(0); delMyFood(); closeSheet()");
  a.click('delset', { n: '朝のセット' });
  run("for(let i=0;i<13;i++)food(0,vec({kcal:10}),{m:3})");
  a.click('saveset', { m: '3' });
  a.click('saveset', { m: '0' });
  run("prompt=(m,d)=>'新しいセット'");
  a.click('saveset', { m: '0' });
  a.click('cstart');
  run("prompt=(m,d)=>{__d.push('prompt: '+m);return ''}"); a.click('cjoin');
  run("prompt=()=>'xyz'"); a.click('cjoin');
  run("C={token:'t',known:{},queue:[],ai:true}"); a.click('aimake'); a.click('aioff'); run('C=null');
  run("food(1,vec({kcal:10}),{id:'aiz'})"); a.click('aidelday', { k: a.run('day(1)') });
  a.click('myreset');
  run("xDays=()=>[]; exportRead('csv')");
  out.push('== 確認の窓\n' + a.json('__d').join('\n'));
}

module.exports = { snapshot };
