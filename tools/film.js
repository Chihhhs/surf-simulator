// 動作連拍：node tools/film.js 遊戲目錄 輸出.png 情境 [板] [浪] [game|side|front] ；情境見 SC。每格 dt 秒
const {chromium}=require('playwright');
const SC={ // keys(t,m) 回傳 {ArrowUp:1..}；from=開始拍的秒數（站立後）；n 格、dt 間隔
 pump:{from:4.6,n:10,dt:.1,board:'short',k:'(t)=>t<2?{}:((t-2)%0.9<.45?{ArrowUp:1}:{ArrowDown:1})'},
 pump6:{from:5.8,n:15,dt:.1,board:'short',k:'(t)=>t<2?{}:((t-2)%1.2<.6?{ArrowUp:1}:{ArrowDown:1})'},
 pump3:{from:5.8,n:10,dt:1/15,board:'short',k:'(t)=>t<2?{}:((t-2)%0.6<.3?{ArrowUp:1}:{ArrowDown:1})'},
 walk:{from:2.3,n:20,dt:.25,board:'long',k:'(t)=>t>2&&t%1.2<.1?(t<7.5?{KeyE:1}:{KeyQ:1}):{}'},
 air:{from:0,n:15,dt:.1,board:'short',until:1,k:`(t,m)=>{const K={},H=m.u*m.w.kf;let h=m.__ph||0;m.seed=3;if(h===0){K.ArrowRight=m.p[2]>5;if(m.p[2]<5.5&&t>2)h=1}if(h===1){K.ArrowDown=K.Space=true;if(H>1.35)h=2}if(h===2){K.ArrowUp=true;K.Space=H>.5;K.ArrowLeft=H<.5;if(!m.contact)h=3}if(h===3&&m.contact&&!m.rev)h=4;m.__ph=h;return K}`},
 tube:{from:3,n:5,dt:.2,board:'short',k:`(t,m)=>{if(!m.__f){m.__f=1;Object.defineProperty(m,'inTube',{get:()=>true,set(){}})}return {}}`},
 nose:{from:2.2,n:10,dt:.17,board:'long',k:`(t,m)=>{if(!m.__f){m.__f=1;Object.defineProperty(m,'fp',{get(){return Math.min(1,Math.max(0,this.stats.time-1.5)*.5)},set(){}})}return {}}`},
 trim:{from:3,n:10,dt:.35,board:'mid',k:`(t,m)=>{if(!m.__f){m.__f=1;Object.defineProperty(m,'hand',{get:()=>0,set(){}})} return {}}`},
 trimS:{from:3,n:10,dt:.35,board:'short',k:`(t,m)=>{if(!m.__f){m.__f=1;Object.defineProperty(m,'hand',{get:()=>0,set(){}})} return {}}`},
 crouchN:{from:2,n:8,dt:.15,board:'mid',k:`(t,m)=>{if(!m.__f){m.__f=1;Object.defineProperty(m,'hand',{get:()=>0,set(){}})} return t>2.2&&t<2.9?{Space:1}:{}}`},
 front:{from:2.8,n:10,dt:.25,board:'long',k:`(t,m)=>{return t>.4&&t<.5||t>1.5&&t<1.6?{KeyE:1}:t<3.2?{}:t<4?{ArrowUp:1}:{ArrowDown:1}}`},
 idle:{from:3,n:10,dt:.4,board:'mid',k:'()=>({})'},
 bottom:{from:1.6,n:10,dt:.18,board:'short',k:'(t)=>t<1?{}:t<1.9?{ArrowDown:1}:{ArrowUp:1}'},
 top:{from:2.5,n:10,dt:.1,board:'short',k:'(t)=>t<1?{}:t<1.9?{ArrowDown:1}:t<2.9?{ArrowUp:1}:t<3.3?{ArrowDown:1}:{}'},
 cutback:{from:3.2,n:10,dt:.16,board:'mid',k:'(t,m)=>{if(t<3)return {ArrowLeft:1};return t<4.6?{ArrowDown:1,ArrowRight:1}:{ArrowUp:1}}'},
 popup:{from:-.05,n:10,dt:.1,board:'mid',k:'()=>({})'},
 paddle:{from:-9,n:6,dt:.3,board:'mid',k:'()=>({})'},
 crouch:{from:2,n:8,dt:.15,board:'mid',k:'(t)=>t>2.2&&t<2.9?{Space:1}:{}'},
 speed:{from:2,n:6,dt:.3,board:'mid',k:'(t)=>t>1.5?{ArrowLeft:1}:{}'},
 stall:{from:2,n:6,dt:.3,board:'mid',k:'(t)=>t>1.5?{ArrowRight:1}:{}'}};
(async()=>{const [,,D,out,sc='pump',bd,wv='point',view='side']=process.argv,c=SC[sc],b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:300,height:330}});p.on('pageerror',e=>console.log('ERR',e.message));await p.route(/^https/,r=>r.abort());await p.goto('file://'+D+'/index.html',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__surf);
await p.addStyleTag({content:'#hud,#menu,#help{display:none!important}'});
await p.evaluate(([bd,wv,ks,view,from,until])=>{const S=__surf;S.opt.events=false;S.opt.tip=false;S.opt.board=bd;S.opt.wave=wv;S.start(true);S.pause(true);const m=S.sim,K=S.keys,f=eval(ks),R=S.renderer.render;
 window.adv=dt=>{for(let i=0;i<Math.round(dt*60);i++){for(const k in K)K[k]=false;if(m.state==='stand')Object.assign(K,f(m.stats.time,m,K));else K.Space=m.state==='prone'&&!(m.readyT>.3);
  if(view!=='game'){const q=m.p;S.view([view==='front'?[q[0]+1.2,q[1]+1.3,q[2]+4]:view==='back'?[q[0]+1.5,q[1]+1.3,q[2]-3.6]:[q[0]+3.6,q[1]+1.1,q[2]-.6],[q[0],q[1]+.75,q[2]],36])}
  S.frame(1/60)}return m.stats.time};
 S.renderer.render=()=>{};let g=0;if(from>-5)while(!(m.state==='stand'||from<0&&m.state==='popup')||m.stats.time<from||until&&!(m.__ph>=2)){adv(1/60);if(++g>3000)break}else while(m.t<1.5)adv(1/60);S.renderer.render=R;S.frame(1/60)},[bd||c.board,wv,c.k,view,c.from,c.until]);
const fs=require('fs'),T=[];for(let i=0;i<c.n;i++){if(i)await p.evaluate(d=>adv(d),c.dt);T.push((await p.screenshot()).toString('base64'))}
const q=await b.newPage({viewport:{width:1500,height:330*Math.ceil(c.n/5)}});await q.setContent('<body style="margin:0;font-size:0">'+T.map(t=>`<img src="data:image/png;base64,${t}">`).join(''));await q.screenshot({path:out});await b.close()})()
