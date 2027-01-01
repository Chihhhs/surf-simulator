// 姿勢數值檢查：node tools/pose-check.js 遊戲目錄 [log情境] ；每個情境印出手的上下行程（去掉身體、以板面座標）、每幀最大跳動、腿長
const {chromium}=require('playwright');
const pump=h=>`(t)=>t<2?{}:((t-2)%${2*h}<${h}?{ArrowUp:1}:{ArrowDown:1})`;
const SC={
 pump30s:['short','point',pump(.3),9],pump45s:['short','point',pump(.45),9],pump60s:['short','point',pump(.6),9],pump45f:['fish','beach',pump(.45),9],pump45m:['mid','point',pump(.45),9],pump60m:['mid','point',pump(.6),9],
 trim:['mid','point',`(t,m)=>{if(!m.__f){m.__f=1;Object.defineProperty(m,'hand',{get:()=>0,set(){}})} return {}}`,8],crouchN:['mid','point',`(t,m)=>{if(!m.__f){m.__f=1;Object.defineProperty(m,'hand',{get:()=>0,set(){}})} return t>2.2&&t<2.9?{Space:1}:{}}`,5],tube:['short','point',`(t,m)=>{if(t>2&&!m.__f){m.__f=1;Object.defineProperty(m,'inTube',{get:()=>true,set(){}})}return {}}`,5],front:['long','point',`(t,m)=>{return t>.4&&t<.5||t>1.5&&t<1.6?{KeyE:1}:t<3.2?{}:t<4?{ArrowUp:1}:{ArrowDown:1}}`,5],
 idle:['mid','point','()=>({})',8],idleS:['short','beach','()=>({})',8],
 bottom:['short','point','(t)=>t<1?{}:t<1.9?{ArrowDown:1}:{ArrowUp:1}',5],
 top:['short','point','(t)=>t<1?{}:t<1.9?{ArrowDown:1}:t<2.9?{ArrowUp:1}:t<3.3?{ArrowDown:1}:{}',6],
 cutback:['mid','point','(t,m)=>{if(t<3)return {ArrowLeft:1};return t<4.6?{ArrowDown:1,ArrowRight:1}:{ArrowUp:1}}',7],
 crouch:['mid','point','(t)=>t>2.2&&t<2.9?{Space:1}:{}',5],crouchS:['short','point','(t)=>t%1.4<.7?{Space:1}:{}',6],
 speed:['mid','point','(t)=>t>1.5?{ArrowLeft:1}:{}',6],stall:['mid','point','(t)=>t>1.5?{ArrowRight:1}:{}',6],
 walk:['long','beach','(t)=>t>2&&t%1.2<.1?(t<7.5?{KeyE:1}:{KeyQ:1}):{}',14],
 mash:['short','reef','(t)=>[{ArrowUp:1},{ArrowDown:1,Space:1},{ArrowLeft:1},{ArrowDown:1,ArrowRight:1},{Space:1,ArrowUp:1}][Math.floor(t*2.7)%5]',10]};
(async()=>{const [,,D,log]=process.argv,hz=+process.env.HZ||60,b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:200,height:200}});p.on('pageerror',e=>console.log('ERR',e.message));await p.route(/^https/,r=>r.abort());await p.goto('file://'+D+'/index.html',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__surf);
for(const id of (log?[log]:Object.keys(SC))){const r=await p.evaluate(([[bd,wv,ks,T],log,hz,id])=>{const S=__surf;S.opt.events=false;S.opt.tip=false;S.opt.board=bd;S.opt.wave=wv;S.start(true);S.pause(true);const m=S.sim,K=S.keys,f=eval(ks);m.seed=3;m.dbgPose={};S.renderer.render=()=>{};
 const d=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]),o={F:0,B:0,Fat:'',Bat:'',hip:0,leg:0,sole:0,torso:9,tat:''},rows=[],ys=[];let pv=null;
 const seg=(p,a,b)=>{const e=[0,1,2].map(i=>b[i]-a[i]),q=[0,1,2].map(i=>p[i]-a[i]),t=Math.max(0,Math.min(1,(e[0]*q[0]+e[1]*q[1]+e[2]*q[2])/(e[0]**2+e[1]**2+e[2]**2)));return d(p,a.map((v,i)=>v+e[i]*t))};
 for(let i=0;i<6000&&!m.end;i++){for(const k in K)K[k]=false;if(m.state==='stand'){if(m.stats.time>T)break;Object.assign(K,f(m.stats.time,m))}else K.Space=m.state==='prone'&&!(m.readyT>.3);
  S.frame(1/hz);const P=m.dbgPose;if(!P.m)continue;const M=P.m,t=m.stats.time||0,w=`${m.state} ${t.toFixed(2)}`;
  if(pv){let x=d(M.hF,pv.hF);if(x>o.F)o.F=x,o.Fat=w;x=d(M.hB,pv.hB);if(x>o.B)o.B=x,o.Bat=w;o.hip=Math.max(o.hip,d(M.hip,pv.hip),d(M.ch,pv.ch),d(M.head,pv.head))}
  pv=structuredClone(M);if(m.state==='stand'){o.leg=Math.max(o.leg,d(P.hf,M.fF),d(P.hb,M.fB));o.sole=Math.max(o.sole,d(P.fF,M.fF),d(P.fB,M.fB));if(!(t>.6))continue;
   for(const k of ['hF','hB']){const x=Math.min(seg(M[k],M.hip,M.ch),d(M[k],M.head)+.02);if(x<o.torso)o.torso=x,o.tat=k+w}
   const a=m.f,n=m.n,D=(x,y)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2],r=[a[1]*n[2]-a[2]*n[1],a[2]*n[0]-a[0]*n[2],a[0]*n[1]-a[1]*n[0]],uq=[D(m.up,a)*.6,Math.max(.35,D(m.up,n)),D(m.up,r)],ul=Math.hypot(...uq),Y=v=>D(v,uq)/ul;ys.push([t,Y(M.hF)-Y(M.ch),Y(M.hB)-Y(M.ch),Y(M.ch),m.pumping&&m.flips>1?1:0,d(M.hF,pv.ch)]);if(log&&i%3===0)rows.push([t,m.flex,m.push,m.lean,m.om,m.whip||0,m.h,m.g,m.Vr,m.flips,D(m.v,m.w.frame(m.u,m.p[2]).Tu),Y(M.hF)-Y(M.ch),Y(M.hB)-Y(M.ch),M.hip[1],M.ch[1],...M.hF,...M.hB].map(x=>+(+x).toFixed(2)).join('\t'))}}
 // 每個 pump 週期（按鍵週期）內手的上下行程
 if(/^pump/.test(id)){const H=2*(+id.slice(4,6)/100),c=(j)=>{const a=[];for(let s=4;s+H<=T;s+=H){const y=ys.filter(q=>q[0]>=s&&q[0]<s+H).map(q=>q[j]);if(y.length>5)a.push(Math.max(...y)-Math.min(...y))}return a.length?(a.reduce((x,y)=>x+y)/a.length).toFixed(2):'-'};o.cyc=`F ${c(1)} B ${c(2)} ch ${c(3)}`}
 if(/^(idle|trim)/.test(id)){const g=j=>{const y=ys.filter(q=>q[0]>3).map(q=>q[j]);return (100*(Math.max(...y)-Math.min(...y))).toFixed(1)};o.cyc=`idle範圍cm F ${g(1)} B ${g(2)} ch ${g(3)}`}
 return {o,rows,end:m.end&&m.end.why,t:m.stats.time}},[SC[id],log,hz,id]);
 const o=r.o;if(log)console.log('t flex push lean om whip h g Vr flips ud dF dB hip ch hFx y z hBx y z\n'+r.rows.join('\n'));
 console.log(id.padEnd(8),`jumpF ${(o.F*100).toFixed(1)} @${o.Fat} | jumpB ${(o.B*100).toFixed(1)} @${o.Bat} | body ${(o.hip*100).toFixed(1)} | leg ${o.leg.toFixed(3)} sole ${o.sole.toFixed(4)} | torso ${o.torso.toFixed(2)} ${o.tat}`,o.cyc||'',r.end||'',(+r.t).toFixed(1))}
await b.close()})()
