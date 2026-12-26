/* 敵キャラクター「F軍団」の絵(形の元はここ1か所。short.html が読む)。
   人の形で、頭と胸に F のマーク。いつも何か食べている。実在の店の印や、ほかの作品の制服・マークは使わない。
   FG.guy(番号, 足もとの x, y, 大きさ, 動き)。番号:0 ポテト・チョコ / 1 親玉 コーラ・バーガー / 2 ラーメン / 3 女の人 白い服 アイス
   動き:sq しゃがむ 0〜1、by 体の上下、fl・fr 足のずれ [x,y]、hl・hr 手のずれ [x,y]、tilt かたむき、jig お腹のゆれ、slip メガネのずれ、food=false で手ぶら */
'use strict';
const FG = (() => {
const SK='#f2c096',SD='#d99a6c',ln=(d,c,w)=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const ramen=(x,y,k)=>`<g transform="translate(${x} ${y}) scale(${k})"><path d="M-52 -4Q-40 -62 0 -66Q40 -62 52 -4Z" fill="#f3e6b0"/>${[-34,-20,-6,8,22,36].map((a,i)=>ln(`M${a} ${-8-i%2*4}q${6-i*2} -18 ${-a*.35} -34`,'#d9c57c',4)).join('')}<ellipse cx="-24" cy="-24" rx="21" ry="13" fill="#b5653a"/><ellipse cx="-24" cy="-26" rx="12" ry="6" fill="#e2a67c"/><g fill="#fffdf0"><circle cx="16" cy="-50" r="6"/><circle cx="26" cy="-42" r="6"/><circle cx="8" cy="-42" r="6"/><circle cx="20" cy="-34" r="5"/></g><path d="M-66 -6H66Q60 44 26 48H-26Q-60 44 -66 -6Z" fill="#c8322b"/><path d="M-66 -6H66" stroke="#f0d9c8" stroke-width="8" stroke-linecap="round"/>${ln('M-22 -84q-9 -12 0 -24t0 -22M14 -86q-9 -12 0 -24t0 -22','#8d968f',4)}</g>`;
const mark=(x,y,r,bg,fg)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${bg}"/><path d="M${x-r*.3} ${y+r*.52}V${y-r*.48}H${x+r*.42}M${x-r*.3} ${y+r*.02}H${x+r*.28}" fill="none" stroke="${fg}" stroke-width="${r*.27}" stroke-linejoin="round"/>`;
const bandana=c=>`<path d="M80 -380L122 -396L112 -372L128 -352L84 -364Z" fill="${c}"/><path d="M-87 -362Q-86 -430 0 -430Q86 -430 87 -362Q0 -390 -87 -362Z" fill="${c}"/>`;
const hachi=c=>`<path d="M-82 -372Q-78 -428 0 -428Q78 -428 82 -372Z" fill="#241c18"/>${ln('M-70 -412l-10 -10M-30 -426l-4 -13M14 -428l5 -12M58 -416l10 -10','#241c18',9)}${ln('M84 -374L122 -388M84 -372L120 -352',c,12)}<path d="M-87 -386Q0 -410 87 -386L86 -360Q0 -384 -86 -360Z" fill="${c}"/>`;
const shades=`<path d="M-88 -354H88" stroke="#0c0d0f" stroke-width="7"/><path d="M-66 -362H-8Q-6 -326 -36 -326Q-66 -328 -66 -362ZM66 -362H8Q6 -326 36 -326Q66 -328 66 -362Z" fill="#0c0d0f"/>${ln('M-52 -354l-8 14M22 -354l-8 14','#5b626b',5)}`;
const glass=`<g fill="#e9f4f8" stroke="#1b1d20" stroke-width="7"><circle cx="-36" cy="-346" r="25"/><circle cx="36" cy="-346" r="25"/></g>${ln('M-11 -348H11','#1b1d20',7)}<circle cx="-30" cy="-344" r="6" fill="#1b1d20"/><circle cx="30" cy="-344" r="6" fill="#1b1d20"/>${ln('M-50 -354l8 -9M22 -354l8 -9','#fff',4)}`;
const cola=(x,y)=>`<g transform="translate(${x} ${y})">${ln('M4 -62L14 -112L34 -118','#e8433a',7)}<path d="M-32 -56H32L24 44H-24Z" fill="#f4f1ea"/><path d="M-30 -30H30L26 14H-26Z" fill="#c8322b"/><rect x="-37" y="-67" width="74" height="13" rx="6" fill="#dfe3e2"/>${mark(0,-8,14,'#f0bd4a','#17181b')}</g>`;
const burger=(x,y,k=1)=>`<g transform="translate(${x} ${y}) scale(${k})"><path d="M-46 -8Q-46 -46 0 -46Q46 -46 46 -8Z" fill="#dc9a45"/><g fill="#fbe6b8"><circle cx="-18" cy="-30" r="3"/><circle cx="2" cy="-37" r="3"/><circle cx="20" cy="-28" r="3"/></g><path d="M-50 -8H50L40 2L28 -4L14 4L0 -4L-14 4L-28 -4L-40 2Z" fill="#7fbf4d"/><rect x="-47" y="0" width="94" height="13" rx="6" fill="#6b3a1f"/><path d="M-46 2H46L30 14L16 3Z" fill="#f5c542"/><path d="M-46 15H46Q46 34 30 34H-30Q-46 34 -46 15Z" fill="#dc9a45"/></g>`;
const fries=(x,y)=>`<g transform="translate(${x} ${y})">${[-26,-16,-6,5,15,25].map((a,i)=>`<rect x="${a-5}" y="${-66-i*7%17}" width="10" height="70" rx="2" fill="${i%2?'#f7d25c':'#eebf3e'}" transform="rotate(${a*.5} ${a} 0)"/>`).join('')}<path d="M-34 -24Q0 -4 34 -24L26 44H-26Z" fill="#c8322b"/>${mark(0,16,13,'#f0bd4a','#17181b')}</g>`;
const choco=(x,y)=>`<g transform="translate(${x} ${y}) rotate(-14)"><rect x="-26" y="-66" width="52" height="74" rx="5" fill="#5e3420"/>${ln('M0 -62V0M-22 -42H22M-22 -18H22','#7d4a30',4)}<path d="M-29 -10L-18 -18L-8 -9L3 -18L14 -9L29 -17V46H-29Z" fill="#e3e6ea"/><rect x="-29" y="10" width="58" height="26" fill="#8d2230"/></g>`;
const ice=(x,y)=>`<g transform="translate(${x} ${y})"><path d="M-25 -20H25L0 54Z" fill="#dca257"/>${ln('M-15 -14L8 28M14 -14L-8 28','#b97f3c',3)}<circle cx="0" cy="-32" r="29" fill="#f7a8bd"/><circle cx="-3" cy="-66" r="24" fill="#fff3df"/><circle cx="4" cy="-93" r="8" fill="#d93a3a"/></g>`;
const sticks=ln('M-158 -262L-206 -340M-150 -264L-190 -346','#d9a35c',6),em=y=>mark(0,y,15,'#f0bd4a','#17181b');
const U={shirt:'#26282e',fold:'#4b4f59',mb:'#f0bd4a',mf:'#17181b'};
const HB='#6b3a24',hair=`<g fill="${HB}"><circle cx="-74" cy="-424" r="33"/><circle cx="74" cy="-424" r="33"/><path d="M-94 -360Q-94 -436 0 -436Q94 -436 94 -360L104 -286Q70 -268 0 -270Q-70 -268 -104 -286Z"/></g>${ln('M-60 -404l-12 -10M60 -404l12 -10','#d9487a',11)}`;
const bangs=`<path d="M-88 -340Q-96 -432 0 -432Q96 -432 88 -340Q78 -372 52 -384Q14 -366 -30 -384Q-74 -378 -88 -340Z" fill="${HB}"/>`+mark(0,-404,15,'#d9487a','#fff');
const lashes=`<g fill="#fff" stroke="#d9487a" stroke-width="7"><circle cx="-36" cy="-346" r="25"/><circle cx="36" cy="-346" r="25"/></g>${ln('M-11 -348H11','#d9487a',7)}<circle cx="-31" cy="-344" r="7" fill="#1b1d20"/><circle cx="31" cy="-344" r="7" fill="#1b1d20"/>${ln('M-40 -352l-9 -7M-33 -355l-3 -9M40 -352l9 -7M33 -355l3 -9','#1b1d20',4)}`;
const CREW=[
 {...U,head:hachi('#f0bd4a')+mark(0,-387,14,'#17181b','#f0bd4a'),eyes:glass,l:fries(-172,-282),r:choco(178,-278)},
 {...U,head:bandana('#8d2230')+em(-403),eyes:shades,l:cola(-176,-284),r:burger(178,-284,1.05)},
 {...U,head:bandana('#3b3f47')+em(-403),eyes:shades,l:sticks,r:ramen(190,-300,.95)},
 {...U,shirt:'#f1f1ec',fold:'#c3c6c0',mb:'#d9487a',mf:'#fff',lip:['#d42c58','#e64a72','#8f1739'],cover:true,back:hair,head:bangs,eyes:lashes,l:ice(-174,-284),r:ice(180,-284)}];
const FOOD=[burger(0,0),fries(0,10),cola(0,20),choco(0,10),ice(0,20)];   // 投げる物(まん中が 0,0)
const LIP=['#e06a55','#ec7f69','#a93f33'],n1=v=>(+v).toFixed(1);
function guy(i,x,y,k,m={}){
  const o=CREW[i],z=[0,0],{sq=0,by=0,fl=z,fr=z,hl=z,hr=z,tilt=0,jig=0,slip=0,food=true}=m,dy=46*sq+by,kn=34*sq;
  const leg=(s,f)=>`<ellipse cx="${n1(s*50+f[0])}" cy="${n1(-11+f[1])}" rx="38" ry="15" fill="#e9ebe6"/>`+ln(`M${s*42} ${n1(-92+dy)}L${n1(s*(46+kn)+f[0]*.5)} ${n1(-64+dy*.5+f[1]*.6)}L${n1(s*46+f[0])} ${n1(-34+f[1])}`,'#3f6ea8',66);
  const hand=(s,h,it)=>`<g transform="translate(${n1(h[0])} ${n1(h[1])})">${food?it:''}<circle cx="${s<0?-162:166}" cy="-252" r="22" fill="${SK}"/></g>`;
  const arm=(s,h)=>ln(`M${s*116} -232L${n1(s*151+h[0]*.35)} ${n1(-202+h[1]*.2)}L${n1((s<0?-160:166)+h[0])} ${n1(-252+h[1])}`,SK,42);
  return `<g transform="translate(${n1(x)} ${n1(y)}) scale(${k.toFixed(3)}) rotate(${n1(tilt)})">${leg(-1,fl)}${leg(1,fr)}<g transform="translate(0 ${n1(dy)})">
<ellipse cy="-106" rx="98" ry="42" fill="#3f6ea8"/>${sq<.2?ln('M0 -88V-66','#2c5080',4):''}
<g transform="translate(0 ${n1(10*jig)}) translate(0 -168) scale(${(1+.05*jig).toFixed(3)} ${(1-.05*jig).toFixed(3)}) translate(0 168)"><ellipse cy="-168" rx="128" ry="80" fill="${o.cover?o.shirt:SK}"/>${o.cover?'':ln('M-7 -121q7 7 14 0','#a8683f',5)}${ln('M-104 -138q14 24 40 36M104 -138q-14 24 -40 36',o.cover?o.fold:SD,4)}</g>
${arm(-1,hl)}${arm(1,hr)}<path d="M-70 -286Q-122 -262 -130 -184Q-66 -160 0 -160Q66 -160 130 -184Q122 -262 70 -286Z" fill="${o.shirt}"/>${ln('M-82 -258L-116 -232M82 -258L116 -232',o.shirt,64)}
${ln('M-112 -196q18 7 40 10M112 -196q-18 7 -40 10M-52 -252q-14 14 -18 34M52 -252q14 14 18 34',o.fold,4)}${mark(0,-216,31,o.mb,o.mf)}
<g transform="translate(0 ${n1(-6*jig)})">${o.back||''}<ellipse cy="-292" rx="66" ry="24" fill="${SD}"/><ellipse cy="-348" rx="84" ry="70" fill="${SK}"/><circle cx="-60" cy="-318" r="37" fill="${SK}"/><circle cx="60" cy="-318" r="37" fill="${SK}"/><ellipse cy="-302" rx="58" ry="26" fill="${SK}"/>
${ln('M-83 -352V-332M83 -352V-332','#241c18',11)}<g fill="#ef9a86" opacity=".7"><circle cx="-66" cy="-312" r="14"/><circle cx="66" cy="-312" r="14"/></g>${slip>2?'<circle cx="-32" cy="-346" r="7" fill="#1b1d20"/><circle cx="32" cy="-346" r="7" fill="#1b1d20"/>':''}${o.head}
<ellipse cy="-326" rx="12" ry="9" fill="${SD}"/><path d="M-32 -298Q-18 -316 0 -306Q18 -316 32 -298Q0 -290 -32 -298Z" fill="${(o.lip||LIP)[0]}"/><path d="M-32 -298Q0 -290 32 -298Q22 -272 0 -272Q-22 -272 -32 -298Z" fill="${(o.lip||LIP)[1]}"/>${ln('M-27 -297Q0 -290 27 -297',(o.lip||LIP)[2],3.5)}<g transform="translate(0 ${n1(slip)})">${o.eyes}</g></g>
${hand(-1,hl,o.l)}${hand(1,hr,o.r)}</g></g>`;
}
return {guy,FOOD};
})();
