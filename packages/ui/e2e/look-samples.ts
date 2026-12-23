/**
 * Scenes for checking what AI is told of a picture (`look-issues.spec.ts`): ones that look as they
 * should, of which nothing at all may be said, and ones with something wrong. The good ones are the
 * kind people and AI write: text that comes in letter by letter, charts, paths, particles on a
 * canvas, cards.
 */

/** Pages with nothing but themselves, 1920×1080. */
export const GOOD_PLAIN: Readonly<Record<string, string>> = {
  title: `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;height:100vh;display:grid;place-items:center;background:radial-gradient(circle at 30% 20%,#1b2b5e,#070b1c 70%);color:#fff;font-family:"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif}
.box{text-align:center}
h1{font-size:150px;margin:0;font-weight:900;letter-spacing:.04em}
h1 span{display:inline-block;opacity:0;animation:in .7s cubic-bezier(.2,.9,.3,1.3) both;animation-delay:calc(var(--i)*70ms + .2s)}
@keyframes in{from{opacity:0;transform:translateY(80px) rotate(8deg)}to{opacity:1;transform:none}}
p{font-size:44px;color:#9fb4ff;opacity:0;animation:fade .8s 1.1s both}
@keyframes fade{from{opacity:0;letter-spacing:.5em}to{opacity:1;letter-spacing:.1em}}
.line{height:6px;width:0;margin:30px auto;background:linear-gradient(90deg,#5b8cff,#b06bff);border-radius:3px;animation:grow .8s .8s both}
@keyframes grow{to{width:520px}}
</style></head><body><div class="box"><h1 id="t"></h1><div class="line"></div><p>一分钟看懂瑞利散射</p></div>
<script>document.getElementById("t").innerHTML=[..."为什么天是蓝的？"].map((c,i)=>'<span style="--i:'+i+'">'+c+'</span>').join("");</script></body></html>`,
  chart: `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;height:100vh;background:#f6f4ef;color:#1d2433;font-family:"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif;padding:90px 120px;box-sizing:border-box}
h2{font-size:64px;margin:0 0 8px} .sub{font-size:30px;color:#7a8194}
svg{width:100%;height:680px;margin-top:40px;overflow:visible} text{font-size:30px;fill:#1d2433} .v{font-weight:700;font-size:38px}
</style></head><body><h2>各类能源发电量占比</h2><div class="sub">2024 年，单位：%</div><svg id="s" viewBox="0 0 1680 680"></svg>
<script>
const data=[["煤炭",54.8,"#5b6478"],["水电",13.5,"#2f7de1"],["风电",9.9,"#26b3a6"],["太阳能",8.3,"#f4a62a"],["核电",4.4,"#8d63e6"],["天然气",3.2,"#e2607a"]];
const s=document.getElementById("s");const NS="http://www.w3.org/2000/svg";
const el=(n,a)=>{const e=document.createElementNS(NS,n);for(const k in a)e.setAttribute(k,a[k]);s.append(e);return e;};
const bw=160,gap=(1680-6*bw)/6;
const items=data.map(([n,v,c],i)=>{const x=gap/2+i*(bw+gap);
 return {v,r:el("rect",{x,width:bw,rx:14,fill:c}),t:el("text",{x:x+bw/2,"text-anchor":"middle",class:"v"}),l:Object.assign(el("text",{x:x+bw/2,y:660,"text-anchor":"middle"}),{textContent:n})};});
el("line",{x1:0,x2:1680,y1:600,y2:600,stroke:"#c9c5ba","stroke-width":3});
const ease=t=>1-Math.pow(1-t,3);
aq.frame(sec=>{items.forEach((d,i)=>{const p=ease(Math.min(1,Math.max(0,(sec-.3-i*.12)/.9)));const h=d.v/54.8*520*p;
 d.r.setAttribute("y",600-h);d.r.setAttribute("height",h);d.t.setAttribute("y",600-h-20);d.t.textContent=(d.v*p).toFixed(1);d.t.style.opacity=p;});});
</script></body></html>`,
  path: `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;height:100vh;background:#0d1117;font-family:"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif} svg{width:100vw;height:100vh}
text{fill:#e6edf3;font-size:36px}
</style></head><body><svg viewBox="0 0 1920 1080">
<path id="bg" d="M200 800 C500 200 800 200 960 540 S1500 900 1720 280" fill="none" stroke="#22304a" stroke-width="10"/>
<path id="p" d="M200 800 C500 200 800 200 960 540 S1500 900 1720 280" fill="none" stroke="#4cc2ff" stroke-width="10" stroke-linecap="round"/>
<g id="ship"><path d="M-30 -22 L36 0 L-30 22 L-16 0 Z" fill="#ffd166"/></g>
<text x="160" y="880">地球</text><text x="1690" y="240">火星</text><text x="200" y="140" style="font-size:64px;font-weight:700">霍曼转移轨道</text></svg>
<script>
const p=document.getElementById("p"),L=p.getTotalLength(),ship=document.getElementById("ship");p.style.strokeDasharray=L;
const e=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
aq.frame(s=>{const k=e(Math.min(1,Math.max(0,(s-.4)/3)));p.style.strokeDashoffset=L*(1-k);
const a=p.getPointAtLength(L*k),b=p.getPointAtLength(Math.min(L,L*k+1)),c=p.getPointAtLength(Math.max(0,L*k-1));
ship.setAttribute("transform","translate("+a.x+","+a.y+") rotate("+Math.atan2(b.y-c.y,b.x-c.x)*180/Math.PI+")");});
</script></body></html>`,
  particles: `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;height:100vh;background:#05060f;overflow:hidden;font-family:"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif} canvas{position:absolute;inset:0;width:100%;height:100%;z-index:0}
.card{position:absolute;z-index:2;left:50%;top:50%;transform:translate(-50%,-50%);background:#fff;color:#111;padding:50px 90px;border-radius:32px;font-size:96px;font-weight:800}
</style></head><body><canvas id="c" width="1920" height="1080"></canvas><div class="card">粒子的海洋</div>
<script>
const c=document.getElementById("c").getContext("2d");const ps=Array.from({length:400},()=>({x:Math.random()*1920,y:Math.random()*1080,vx:(Math.random()-.5)*4,vy:(Math.random()-.5)*4,r:Math.random()*8+3,h:200+Math.random()*120}));
function tick(){c.clearRect(0,0,1920,1080);for(const p of ps){p.x=(p.x+p.vx+1920)%1920;p.y=(p.y+p.vy+1080)%1080;c.fillStyle="hsl("+p.h+" 90% 65%)";c.beginPath();c.arc(p.x,p.y,p.r,0,7);c.fill();}requestAnimationFrame(tick);}tick();
</script></body></html>`,
  multi: `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;height:100vh;background:linear-gradient(135deg,#fff7ec,#ffe3d1);font-family:"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif;color:#2b1a12;padding:100px;box-sizing:border-box}
h2{font-size:84px;margin:0 0 60px}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:40px}
.c{background:#fff;border-radius:36px;padding:50px;box-shadow:0 20px 60px #c7703a33}.i{width:110px;height:110px;border-radius:30px;display:grid;place-items:center;font-size:64px;color:#fff}
h3{font-size:50px;margin:34px 0 14px}.c p{font-size:32px;line-height:1.6;margin:0;color:#7c5a4a}
</style></head><body><h2 class="a">高效学习的三个关键步骤</h2><div class="g">
<div class="c a"><div class="i" style="background:#ff7a45">1</div><h3>主动回忆</h3><p>合上书本，试着把刚刚学到的内容用自己的话讲出来。</p></div>
<div class="c a"><div class="i" style="background:#2f9e8f">2</div><h3>间隔重复</h3><p>第 1、3、7、15 天各复习一次，让记忆在快要忘掉时被唤醒。</p></div>
<div class="c a"><div class="i" style="background:#5a6cf0">3</div><h3>交叉练习</h3><p>把不同类型的题目混在一起练，效果比刷同一类题更好。</p></div></div>
<script>document.querySelectorAll(".a").forEach((e,i)=>e.animate([{opacity:0,transform:"translateY(70px) scale(.94)"},{opacity:1,transform:"none"}],{duration:700,delay:200+i*160,easing:"cubic-bezier(.16,1,.3,1)",fill:"both"}));</script></body></html>`,
  route: `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;overflow:hidden;background:#0f1530}
</style></head><body><svg id="s" viewBox="0 0 1920 1080" width="100%" height="100%"><path id="p" d="M200 760 C 600 100, 1000 1050, 1660 420" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="6" stroke-dasharray="4 18" stroke-linecap="round"/><rect id="box" x="-60" y="-60" width="120" height="120" rx="28" fill="#ffc55c"/></svg>
<script>const p=document.getElementById("p"),b=document.getElementById("box"),L=p.getTotalLength();
aq.frame((t)=>{const k=Math.min(1,t/3),e=k<.5?4*k**3:1-(-2*k+2)**3/2;let q=p.getPointAtLength(e*L),x=q.x,y=q.y;
if(t>3){const d=t-3,w=Math.sin(d*14)*Math.exp(-d*4)*60;x+=w;y-=w*.7}b.setAttribute("transform",\`translate(\${x} \${y})\`)});</script></body></html>`,
};

/** A short film of three scenes that share a stylesheet, 1920×1080. */
export const GOOD_SKY: Readonly<Record<string, string>> = {
  intro: `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="../../code/theme.css"><style>
main{position:absolute;left:160px;top:380px}
h1{font-size:150px;font-weight:800;letter-spacing:4px}
h1 em{font-style:normal;color:var(--blue)}
p{font-size:48px;color:var(--sub);margin-top:32px}
.sun{position:absolute;right:220px;top:180px;width:300px;height:300px;border-radius:50%;background:radial-gradient(circle,#fff6d8,var(--warm) 60%);box-shadow:0 0 140px 40px #ffc55c66;animation:sun 1.4s cubic-bezier(.2,.8,.2,1) both}
@keyframes sun{from{translate:0 300px;scale:.6;opacity:0}to{translate:0 0;scale:1;opacity:1}}
</style></head><body><div class="sun"></div><main><h1 class="up" id="title">天为什么是<em>蓝</em>的？</h1><p class="up" id="sub" style="animation-delay:.35s">一束阳光，穿过大气层的故事</p></main></body></html>`,
  scatter: `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="../../code/theme.css"><style>
canvas{position:absolute;inset:0}
h2{position:absolute;left:160px;top:110px;font-size:76px}
.cap{position:absolute;left:160px;bottom:110px;font-size:46px;color:var(--sub)}
.cap b{color:var(--blue)}
</style></head><body><canvas id="c" width="1920" height="1080"></canvas><h2 class="up" id="head">蓝光更容易被散射</h2><p class="cap up" id="cap" style="animation-delay:.5s">空气分子会把波长短的<b>蓝光</b>弹向四面八方，红光则直直穿过</p>
<script>
const c=document.getElementById("c"),g=c.getContext("2d");
const mols=[...Array(26)].map((_,i)=>({x:520+((i*397)%1240),y:290+((i*211)%520)}));
aq.frame((t)=>{
  g.clearRect(0,0,1920,1080);
  const head=Math.min(1,t/1.2)*1920;
  const cols=["#ff6b5e","#ffb14a","#ffe36e","#6fe08a","#4aa8ff"];
  cols.forEach((col,i)=>{g.strokeStyle=col;g.lineWidth=10;g.globalAlpha=.85;g.beginPath();g.moveTo(0,460+i*36);g.lineTo(i===4?Math.min(head,900):head,460+i*36);g.stroke();});
  g.globalAlpha=1;
  for(const m of mols){g.fillStyle="#a9c6ea55";g.beginPath();g.arc(m.x,m.y,16,0,7);g.fill();}
  mols.forEach((m,i)=>{const s=t-1.2-i*.12;if(s<0)return;const p=(s%1.6)/1.6;g.strokeStyle="#4aa8ff";g.globalAlpha=1-p;g.lineWidth=6;for(let k=0;k<6;k++){const a=k*Math.PI/3+i;g.beginPath();g.moveTo(m.x+Math.cos(a)*(20+p*90),m.y+Math.sin(a)*(20+p*90));g.lineTo(m.x+Math.cos(a)*(40+p*120),m.y+Math.sin(a)*(40+p*120));g.stroke();}});
  g.globalAlpha=1;
});
</script></body></html>`,
  ending: `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="../../code/theme.css"><style>
body{background:linear-gradient(#1c6fd0,#8cc8ff)}
main{position:absolute;inset:0;display:grid;place-content:center;text-align:center}
h2{font-size:104px;font-weight:800}
p{font-size:48px;margin-top:36px}
</style></head><body><main><h2 class="up" id="end">所以，天空是蓝色的</h2><p class="up" id="endsub" style="animation-delay:.4s">被散射的蓝光从四面八方进入眼睛</p></main></body></html>`,
};

/** The same film, laid out for 1080×1920. */
export const GOOD_SKY_PORTRAIT: Readonly<Record<string, string>> = {
  intro: `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="../../code/theme.css"><style>
main{position:absolute;left:100px;right:100px;top:820px}
h1{font-size:150px;font-weight:800;letter-spacing:4px}
h1 em{font-style:normal;color:var(--blue)}
p{font-size:48px;color:var(--sub);margin-top:32px}
.sun{position:absolute;right:320px;top:300px;width:440px;height:440px;border-radius:50%;background:radial-gradient(circle,#fff6d8,var(--warm) 60%);box-shadow:0 0 140px 40px #ffc55c66;animation:sun 1.4s cubic-bezier(.2,.8,.2,1) both}
@keyframes sun{from{translate:0 300px;scale:.6;opacity:0}to{translate:0 0;scale:1;opacity:1}}
</style></head><body><div class="sun"></div><main><h1 class="up" id="title">天为什么是<em>蓝</em>的？</h1><p class="up" id="sub" style="animation-delay:.35s">一束阳光，穿过大气层的故事</p></main></body></html>`,
  scatter: `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="../../code/theme.css"><style>
canvas{position:absolute;inset:0}
h2{position:absolute;left:100px;right:100px;top:260px;font-size:104px}
.cap{position:absolute;left:100px;right:100px;bottom:420px;font-size:54px;line-height:1.5;color:var(--sub)}
.cap b{color:var(--blue)}
</style></head><body><canvas id="c" width="1080" height="1920"></canvas><h2 class="up" id="head">蓝光更容易被散射</h2><p class="cap up" id="cap" style="animation-delay:.5s">空气分子会把波长短的<b>蓝光</b>弹向四面八方，红光则直直穿过</p>
<script>
const c=document.getElementById("c"),g=c.getContext("2d");
const mols=[...Array(26)].map((_,i)=>({x:80+((i*397)%920),y:520+((i*211)%760)}));
aq.frame((t)=>{
  g.clearRect(0,0,1080,1920);
  const head=Math.min(1,t/1.2)*1080;
  const cols=["#ff6b5e","#ffb14a","#ffe36e","#6fe08a","#4aa8ff"];
  cols.forEach((col,i)=>{g.strokeStyle=col;g.lineWidth=10;g.globalAlpha=.85;g.beginPath();g.moveTo(0,810+i*48);g.lineTo(i===4?Math.min(head,560):head,810+i*48);g.stroke();});
  g.globalAlpha=1;
  for(const m of mols){g.fillStyle="#a9c6ea55";g.beginPath();g.arc(m.x,m.y,16,0,7);g.fill();}
  mols.forEach((m,i)=>{const s=t-1.2-i*.12;if(s<0)return;const p=(s%1.6)/1.6;g.strokeStyle="#4aa8ff";g.globalAlpha=1-p;g.lineWidth=6;for(let k=0;k<6;k++){const a=k*Math.PI/3+i;g.beginPath();g.moveTo(m.x+Math.cos(a)*(20+p*90),m.y+Math.sin(a)*(20+p*90));g.lineTo(m.x+Math.cos(a)*(40+p*120),m.y+Math.sin(a)*(40+p*120));g.stroke();}});
  g.globalAlpha=1;
});
</script></body></html>`,
  ending: `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="../../code/theme.css"><style>
body{background:linear-gradient(#1c6fd0,#8cc8ff)}
main{position:absolute;inset:0;display:grid;place-content:center;text-align:center}
h2{font-size:100px;font-weight:800}
p{font-size:48px;margin-top:36px}
</style></head><body><main><h2 class="up" id="end">所以，天空是蓝色的</h2><p class="up" id="endsub" style="animation-delay:.4s">被散射的蓝光从四面八方进入眼睛</p></main></body></html>`,
};

/** What `GOOD_SKY` shares. */
export const SKY_FILES: Readonly<Record<string, string>> = {
  "code/theme.css": `:root{--bg:#071a33;--bg2:#0f3d73;--ink:#f4f8ff;--sub:#a9c6ea;--blue:#4aa8ff;--warm:#ffc55c}
*{box-sizing:border-box;margin:0}
html,body{width:100%;height:100%;overflow:hidden}
body{background:radial-gradient(120% 120% at 70% 15%,var(--bg2),var(--bg) 70%);color:var(--ink);font-family:"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif}
@keyframes up{from{opacity:0;translate:0 40px}to{opacity:1;translate:0 0}}
.up{animation:up .7s cubic-bezier(.2,.8,.2,1) both}
`,
};

/** Scenes that lay themselves out for any shape, with a small kit of their own. */
export const GOOD_KIT: Readonly<Record<string, string>> = {
  k1: `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="../../code/kit.css"></head><body><main class="stage center"><p class="kicker" data-in="fade" data-at=".1">一分钟科普</p>
<h1 class="title" data-in="rise" data-at=".25" data-split="char">天为什么是<mark class="b">蓝</mark>的？</h1>
<p class="lead" data-in="fade" data-at="1.1">一束阳光，穿过大气层的故事</p></main><script type="module" src="../../code/kit.js"></script></body></html>`,
  k2: `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="../../code/kit.css"><style>.ball{fill:var(--card);stroke:var(--line);stroke-width:2}</style></head><body><main class="stage explain">
<header><p class="kicker" data-in="fade">瑞利散射</p><h2 class="head" data-in="rise" data-at=".15"><mark class="b">蓝光</mark>更容易被弹开</h2></header>
<svg class="figure" viewBox="0 0 1700 560"><g fill="none" stroke-width="12" stroke-linecap="round">
<path data-draw data-at=".6" data-for="1.2" d="M0 200H1700" stroke="#ff7a6b"/><path data-draw data-at=".7" data-for="1.2" d="M0 260H1700" stroke="#ffc857"/><path data-draw data-at=".8" data-for="1.2" d="M0 320H1700" stroke="#7bdc9a"/><path data-draw data-at=".9" data-for=".7" d="M0 380H820" stroke="#4da3ff"/>
<g stroke="#4da3ff" stroke-width="8"><path data-draw data-at="1.7" data-for=".5" d="M850 340L960 90"/><path data-draw data-at="1.75" data-for=".5" d="M880 370L1180 210"/><path data-draw data-at="1.8" data-for=".5" d="M880 400L1200 470"/><path data-draw data-at="1.85" data-for=".5" d="M850 430L950 550"/><path data-draw data-at="1.9" data-for=".5" d="M810 430L700 550"/><path data-draw data-at="1.95" data-for=".5" d="M800 340L700 80"/></g></g>
<circle class="ball" cx="840" cy="384" r="40"/><g data-in="pop" data-at="1.5" style="transform-box:fill-box;transform-origin:center"><circle cx="840" cy="384" r="26" fill="#f5f7ff"/></g></svg>
<p class="note card" data-in="rise" data-at="2.3">空气分子把波长短的<mark class="b">蓝光</mark>弹向四面八方，红光则直直穿过。</p></main><script type="module" src="../../code/kit.js"></script></body></html>`,
  k3: `<!doctype html><html data-theme="paper"><head><meta charset="utf-8"><link rel="stylesheet" href="../../code/kit.css"></head><body><main class="stage"><svg class="figure" viewBox="0 0 1700 880"><path id="p" data-draw data-for="1.2" d="M80 640 C 500 -40, 950 980, 1500 300" fill="none" stroke="var(--line)" stroke-width="10"/><g data-along="#p" data-at=".6" data-for="2.2" data-settle=".9"><rect x="-70" y="-70" width="140" height="140" rx="36" fill="var(--accent)"/></g></svg></main><script type="module" src="../../code/kit.js"></script></body></html>`,
};

/** What `GOOD_KIT` shares. */
export const KIT_FILES: Readonly<Record<string, string>> = {
  "code/kit.css": `:root{--bg:#0b1020;--bg-2:#1a2550;--ink:#f5f7ff;--ink-2:#aeb8dc;--accent:#ffc857;--accent-2:#4da3ff;--line:#ffffff24;--card:#ffffff10;
 --font:"Source Han Sans SC","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif;
 --u:calc(min(var(--aq-width,100vw),var(--aq-height,100vh)) / 1080);
 --s1:calc(30*var(--u));--s2:calc(42*var(--u));--s3:calc(60*var(--u));--s4:calc(96*var(--u));--s5:calc(160*var(--u));--pad:calc(96*var(--u));--gap:calc(40*var(--u))}
[data-theme=paper]{--bg:#f6f1e7;--bg-2:#fffaf0;--ink:#1d2433;--ink-2:#5b6478;--accent:#e4572e;--accent-2:#2a6f97;--line:#1d243322;--card:#ffffffcc}
*{box-sizing:border-box;margin:0}
html,body{width:100%;height:100%;overflow:hidden}
body{color:var(--ink);font-family:var(--font);font-size:var(--s2);line-height:1.4}
.stage{position:absolute;inset:0;padding:var(--pad);display:grid;gap:var(--gap);background:radial-gradient(90% 120% at 78% 8%,var(--bg-2),var(--bg) 72%)}
.stage::before{content:"";position:absolute;inset:0;background-image:radial-gradient(var(--line) 1.5px,transparent 2px);background-size:calc(54*var(--u)) calc(54*var(--u));mask:linear-gradient(120deg,#000,transparent 60%);opacity:.6}
.stage>*{position:relative;min-width:0;min-height:0}
.stage.center{place-content:center;text-align:center;justify-items:center}
.stage.explain{grid-template-rows:auto 1fr auto}
.stage.split{grid-template-columns:1fr 1.15fr;align-items:center}
[data-format=portrait] .stage.split{grid-template-columns:1fr;grid-template-rows:auto 1fr}
[data-format=portrait] .stage{padding-block:calc(260*var(--u)) calc(420*var(--u))}
.kicker{font-size:var(--s1);font-weight:700;letter-spacing:.22em;color:var(--accent)}
.title{font-size:var(--s5);font-weight:900;line-height:1.12;letter-spacing:-.01em;text-wrap:balance}
.head{font-size:var(--s4);font-weight:800;line-height:1.15;text-wrap:balance}
.lead{font-size:var(--s3);color:var(--ink-2);text-wrap:pretty}
.note{font-size:var(--s2);color:var(--ink-2);text-wrap:pretty}
mark{background:none;color:var(--accent)} mark.b{color:var(--accent-2)}
.card{padding:calc(36*var(--u)) calc(44*var(--u));border-radius:calc(28*var(--u));background:var(--card);border:1.5px solid var(--line)}
.row{display:flex;gap:var(--gap);align-items:center}[data-format=portrait] .row{flex-wrap:wrap}
.figure{width:100%;height:100%;overflow:visible}
.ch{display:inline-block}
`,
  "code/kit.js": `// Prototype of the kit: entrances, exits, paths, counters said in attributes; everything a pure function of the scene's time.
const clamp=(x)=>Math.min(1,Math.max(0,x));
export const ease={out:(p)=>1-(1-p)**4,inOut:(p)=>p<.5?8*p**4:1-(-2*p+2)**4/2,linear:(p)=>p,
  spring:(p,wobble=.45)=>p>=1?1:1-Math.exp(-6.5*p*(1.1-wobble))*Math.cos(p*Math.PI*2*(1+wobble*2.2))};
export const at=(t,start,duration=.6,curve=ease.out)=>curve(clamp((t-start)/duration));
const FROM={rise:(k)=>({translate:\`0 \${(1-k)*1.1}em\`,opacity:k}),fade:(k)=>({opacity:k}),left:(k)=>({translate:\`\${(k-1)*2}em 0\`,opacity:k}),
  pop:(k)=>({scale:String(Math.max(0,k)),opacity:clamp(k*3)}),wipe:(k)=>({clipPath:\`inset(-20% \${(1-k)*100}% -20% 0)\`})};
const items=[];
for(const node of document.querySelectorAll("[data-in]")){
  const start=+(node.dataset.at??0),duration=+(node.dataset.for??.7),kind=node.dataset.in,curve=ease[node.dataset.ease??(kind==="pop"?"spring":"out")];
  let parts=[node];const step=+(node.dataset.stagger??(node.dataset.split?.05:.12));
  if(node.dataset.split){parts=[];const walk=(n)=>{for(const c of [...n.childNodes]){if(c.nodeType===3){const f=document.createDocumentFragment();for(const ch of c.data){const s=document.createElement("span");s.className="ch";s.textContent=ch;parts.push(s);f.append(s)}c.replaceWith(f)}else walk(c)}};walk(node)}
  else if(node.dataset.stagger)parts=[...node.children];
  parts.forEach((el,i)=>items.push({el,start:start+i*step,duration,from:FROM[kind],curve}));
}
for(const p of document.querySelectorAll("[data-draw]")){const n=p.getTotalLength();p.style.strokeDasharray=n;items.push({el:p,start:+(p.dataset.at??0),duration:+(p.dataset.for??1),curve:ease.inOut,from:(k)=>({strokeDashoffset:String(n*(1-k))})})}
const movers=[...document.querySelectorAll("[data-along]")].map((el)=>({el,path:document.querySelector(el.dataset.along),start:+(el.dataset.at??0),duration:+(el.dataset.for??2),settle:+(el.dataset.settle??0)}));
aq.frame((t)=>{
  for(const {el,start,duration,from,curve} of items)Object.assign(el.style,from(at(t,start,duration,curve)));
  for(const {el,path,start,duration,settle} of movers){
    const n=path.getTotalLength(),p=clamp((t-start)/duration),end=t-start-duration;
    const v=settle&&end>0?Math.sin(end*16)*Math.exp(-end*4.5)*settle:0;const s=ease.inOut(p)*n;
    const a=path.getPointAtLength(s),b=path.getPointAtLength(Math.max(0,n-1)),e=path.getPointAtLength(n);
    el.setAttribute("transform",\`translate(\${a.x+(e.x-b.x)*v} \${a.y+(e.y-b.y)*v})\`);}
});
`,
};

/** A page 1920×1080 of a body and a style. */
export const doc = (body: string, style = "") =>
  `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;height:100vh;overflow:hidden;background:#101828;color:#fff;font-family:"Noto Sans SC",sans-serif}${style}</style></head><body>${body}</body></html>`;
/** A title that is fine wherever nothing else is. */
export const T = (s: string) =>
  `<h1 style="position:absolute;left:200px;top:400px;margin:0;font-size:96px">${s}</h1>`;

/**
 * More that is as it should be, and reads like a mistake: text that a box opens up over, faint
 * numbers behind a title, digits that roll through a window, and what waits outside to come in.
 */
export const GOOD_TRICKS: Readonly<Record<string, string>> = {
  photo: doc(
    `<div style="position:absolute;inset:0;background:linear-gradient(200deg,#f7b267,#3b6ea5 40%,#1d3557 70%,#e63946)"></div><h1 style="position:absolute;left:200px;top:380px;margin:0;font-size:180px;text-shadow:0 6px 30px #000c">大字压在图上</h1>`,
  ),
  typewriter: doc(
    `<div class="t">打字机效果一个一个出来的一句话</div>`,
    ".t{position:absolute;left:200px;top:480px;font-size:72px;white-space:nowrap;overflow:hidden;width:0;animation:type 5s linear both}@keyframes type{to{width:1100px}}",
  ),
  wipe: doc(
    `<div class="w"><div class="i">从左往右揭开的标题文字</div></div>`,
    ".w{position:absolute;left:200px;top:400px;overflow:hidden;width:0;animation:o 4s linear both}.i{white-space:nowrap;font-size:110px}@keyframes o{to{width:1300px}}",
  ),
  karaoke: doc(
    `<div class="k"><div class="a">跟着唱的一行歌词在这里</div><div class="b">跟着唱的一行歌词在这里</div></div>`,
    ".k{position:absolute;left:200px;top:800px;font-size:80px;white-space:nowrap}.a{color:#8090b0}.b{position:absolute;left:0;top:0;color:#ffd166;overflow:hidden;width:0;animation:s 5s linear both}@keyframes s{to{width:100%}}",
  ),
  watermark: doc(
    `<div style="position:absolute;left:150px;top:250px;font-size:240px;font-weight:900;color:rgba(255,255,255,.07)">01</div><h2 style="position:absolute;left:200px;top:360px;margin:0;font-size:96px">第一步：观察</h2>`,
  ),
  faintcorner: doc(
    `<div style="position:absolute;right:120px;bottom:80px;font-size:200px;font-weight:900;color:rgba(255,255,255,.06)">2024</div>${T("角落里的淡色大字")}`,
  ),
  fadeout: doc(
    `<h1 style="position:absolute;left:200px;top:400px;font-size:96px;animation:f 1s 2s both">淡出中途的文字</h1>`,
    "@keyframes f{to{opacity:0}}",
  ),
  corner: doc(
    `${T("角标小字")}<div style="position:absolute;left:60px;bottom:40px;font-size:22px;color:#8a94a8">数据来源：国家统计局</div><div style="position:absolute;right:60px;top:40px;font-size:18px;color:#8a94a8">示意图 · 非实际比例</div>`,
  ),
  gradtext: doc(
    `<h1 style="position:absolute;left:200px;top:400px;font-size:140px;background:linear-gradient(90deg,#5b8cff,#b06bff);-webkit-background-clip:text;color:transparent">渐变色大标题</h1>`,
  ),
  ticker: doc(
    `<div style="position:absolute;left:0;top:900px;width:100%;overflow:hidden;background:#c1121f;font-size:56px;white-space:nowrap;padding:20px 0"><div class="m">快讯：这是一条很长很长的滚动新闻条，从右向左不停地滚动，后面还有很多内容没有显示出来</div></div>`,
    ".m{display:inline-block;animation:m 8s linear infinite}@keyframes m{from{transform:translateX(1920px)}to{transform:translateX(-2400px)}}",
  ),
  counter: doc(
    `<div style="position:absolute;left:600px;top:400px;display:flex;font-size:200px;line-height:200px;height:200px;overflow:hidden">${[
      1, 2, 3,
    ]
      .map(
        (d) =>
          `<div style="transform:translateY(-${d * 200}px)">${"0123456789"
            .split("")
            .map((n) => `<div>${n}</div>`)
            .join("")}</div>`,
      )
      .join(
        "",
      )}</div><p style="position:absolute;left:600px;top:700px;font-size:48px">累计人数（万）</p>`,
  ),
  pill: doc(
    `<div style="position:absolute;left:50%;bottom:90px;transform:translateX(-50%);background:#000a;border-radius:16px;padding:14px 36px;font-size:46px;white-space:nowrap">这是底部的一行字幕，带半透明底</div>`,
  ),
  code: doc(`<pre style="position:absolute;left:200px;top:160px;background:#0b0f19;border:2px solid #2a3350;border-radius:20px;padding:40px;font:26px/1.7 monospace;color:#c9d1f0;width:900px"><span style="color:#ff7b72">function</span> <span style="color:#d2a8ff">scatter</span>(wave) {
  <span style="color:#8b949e">// 散射强度和波长的四次方成反比</span>
  <span style="color:#ff7b72">return</span> 1 / wave ** 4;
}</pre><h2 style="position:absolute;left:1200px;top:300px;font-size:72px">代码讲解</h2>`),
  vertical: doc(
    `<div style="position:absolute;right:200px;top:140px;writing-mode:vertical-rl;font-size:110px;letter-spacing:10px">床前明月光<br>疑是地上霜</div>`,
  ),
  mask: doc(
    `<div style="position:absolute;left:200px;top:400px;overflow:hidden;height:130px"><div class="s" style="font-size:96px">从下面升起的标题</div></div>`,
    ".s{animation:u 5s linear both}@keyframes u{from{transform:translateY(130px)}to{transform:translateY(0)}}",
  ),
  badge: doc(
    `<div style="position:absolute;left:16px;top:16px;background:#e63946;padding:8px 18px;font-size:30px;border-radius:8px">LIVE</div>${T("左上角贴边角标")}`,
  ),
  cards: doc(
    `<div style="position:absolute;left:200px;top:300px;width:600px;height:300px;background:#fff;color:#111;border-radius:30px;padding:40px;box-sizing:border-box;font-size:56px">卡片一：白底黑字</div><div style="position:absolute;left:500px;top:450px;width:700px;height:320px;background:#ffd166;color:#111;border-radius:30px;padding:60px;box-sizing:border-box;font-size:56px">卡片二盖在卡片一上</div>`,
  ),
  typesteps: doc(
    `<div class="t">按步子走的打字机一句话</div>`,
    ".t{position:absolute;left:200px;top:480px;font-size:72px;white-space:nowrap;overflow:hidden;width:0;animation:type 5s steps(11) both}@keyframes type{to{width:792px}}",
  ),
  typescript: doc(
    `<div id="t" style="position:absolute;left:200px;top:480px;font-size:72px;white-space:nowrap;overflow:hidden">代码写的揭开动画一句话</div><script>const e=document.getElementById("t");aq.frame((t)=>{e.style.width=Math.min(1,t/4.5)*792+"px"});</script>`,
  ),
  lower: doc(
    `${T("下三分之一条")}<div class="l">先在外面等，进来，再出去</div>`,
    ".l{position:absolute;left:120px;top:820px;font-size:56px;white-space:nowrap;animation:i 5s both}@keyframes i{0%,20%{transform:translateX(-900px)}30%,60%{transform:none}70%,100%{transform:translateX(-900px)}}",
  ),
  waits: doc(
    `${T("等着进场")}<div id="w" style="position:absolute;left:0;top:820px;font-size:56px;white-space:nowrap;transform:translateX(1920px)">第三秒才从右边进来</div><script>const w=document.getElementById("w");aq.frame((t)=>{const p=Math.min(1,Math.max(0,(t-3)/0.6));w.style.transform="translateX("+(1920-p*1700)+"px)"});</script>`,
  ),
  credits: doc(
    `<div id="c" style="position:absolute;left:600px;top:1100px;font-size:60px;line-height:150px">${Array.from({ length: 12 }, (_, i) => `<p style="margin:0">第 ${i + 1} 位制作人员</p>`).join("")}</div><script>const c=document.getElementById("c");aq.frame((t)=>{c.style.transform="translateY("+(-t*560)+"px)"});</script>`,
  ),
  oncanvas: doc(
    `<canvas id="c" width="1920" height="1080" style="position:absolute;left:0;top:0"></canvas><h1 style="position:absolute;left:200px;top:400px;margin:0;font-size:96px;z-index:2">画布透明的地方看得见字</h1><script>const g=document.getElementById("c").getContext("2d");aq.frame((t)=>{g.clearRect(0,0,1920,1080);g.fillStyle="#ffd166";g.beginPath();g.arc(300+t*200,200,40,0,7);g.fill();});</script>`,
  ),
  still: doc(
    `<h1 id="h" style="position:absolute;left:200px;top:400px;margin:0;font-size:96px"></h1><script>aq.frame((t)=>{document.getElementById("h").textContent=aq.param("title",t)});</script>`,
  ),
};
