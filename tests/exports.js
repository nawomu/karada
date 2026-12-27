/* 書き出し(CSV・Markdown)、AIに渡す文、取り込みの画面の見本。1字も違わずに tests/fixtures/exports.txt と比べる(tests/run.js)。
   言葉を辞書へ移すとき、「人や AI に渡る中身が前と同じ」ことを確かめるため。わざと変えたときは UPDATE_EXPORTS=1 node tests/run.js で作り直す */
'use strict';
const { STATE } = require('./screens.js');

const MORE = `
S.type={goal:'lose',pace:'easy',tags:['veg','cook']}; S.ref={sex:'f',age:'30',iron:'yes'}; S.my={1:[90,150]}; S.course=['lowcarb'];
food(0,vec({kcal:200}),{m:2,n:'数値の欠けた品'}); food(6,vec({kcal:90}),{m:3,n:'=式に見える品',id:'aiz',ai:true}); exr(2,120,{n:'時間のある運動',min:20,ai:true});
note(1,{id:'post-'+day(1)+'-m1',text:'昼の文',post:'m1',ph:true}); note(0,{id:'c3',text:'別のAI',re:'m0',ai:true,by:'ChatGPT',at:'09:30'});
`;
const WORLDS = [
  ['ふつう', ''],
  ['いろいろ', MORE],
  ['タイプなし・目的が体型', "S.type={goal:'keep'}; S.goalW=null; S.exGoal=0;"],
  ['記録なし', 'S.days={};S.weights={};S.hk={};'],
  ['運動だけ', 'S.days={};S.weights={};S.hk={};exr(0,200,{n:"走る"});rest(1);plan(2,300);'],
];
const PASTES = [
  ['読めない', 'これは違います'],
  ['中身なし', '{"foods":[],"ex":[]}'],
  ['食事と運動', '{"date":"__TODAY__","foods":[{"meal":"昼食","name":"牛丼","g":350,"kcal":730},{"meal":"?","name":"何か","kcal":10}],"ex":[{"name":"Zwift","kcal":400,"min":45},{"name":"散歩","kcal":50}]}'],
  ['前の年の日付', '{"date":"2020-01-05","foods":[{"meal":"朝食","name":"パン","kcal":100}]}'],
];

module.exports = function exportsSnapshot(load) {
  const out = [];
  for (const [name, setup] of WORLDS) {
    const a = load();
    a.run(STATE + setup);
    for (const code of ['csvText(30)', 'csvText(90)', 'csvText(0)', 'mdText(30)', 'mdText(90)', 'mdText(0)', 'aiText()', 'JSON.stringify(settingsOut())'])
      out.push(`== ${name} ${code}\n${a.run(code)}`);
  }
  const a = load();
  a.run(STATE);
  a.run('aiSheet()'); out.push(`== 取り込みの窓\n${a.sheet()}`);
  for (const [name, text] of PASTES) {
    a.$('#ait').value = text.replace('__TODAY__', a.run('TODAY()'));
    a.run('aiPreview()'); out.push(`== 取り込み ${name}\n${a.$('#aires').innerHTML}`);
  }
  a.run('closeSheet(); aiCopy({})'); // このテストの環境には写し取りの道具が無いので、手で写す窓が出る
  out.push(`== 手で写す窓\n${a.sheet()}`);
  return out.join('\n') + '\n';
};
