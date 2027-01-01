/* 畫面、操作與流程。整個場景畫在「跟著崩潰點走」的參考系裡，與 physics.js 一致。 */
{
const $ = id => document.getElementById(id), { clamp, lerp, smooth, add, mul, norm, dot, cross } = Surf;
const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
// 高解析螢幕的像素已經夠細，不再疊 MSAA（省下約 4 倍的畫面記憶體）
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: (devicePixelRatio || 1) < 1.5 });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputEncoding = THREE.sRGBEncoding;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(58, 1, 0.08, 6000);
const SUN = new THREE.Vector3(-0.55, 0.36, 0.75).normalize();

const NOISE = `
float hash(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.13);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
vec3 sky(vec3 d,vec3 sun){float h=max(d.y,0.),s=max(dot(d,sun),0.);vec3 c=mix(vec3(.50,.74,.90),vec3(.13,.44,.84),pow(smoothstep(0.,.42,h),.7));
 c=mix(c,vec3(.06,.23,.52),smoothstep(.3,1.,h));c=mix(c,vec3(1.,.80,.56),(.10+.55*pow(s,4.))*exp(-h*9.));c+=vec3(1.,.70,.38)*(pow(s,10.)*.07+pow(s,70.)*.8);return c;}`;

// 雜訊預先算成一張可無縫拼接的貼圖：r = 高度，gb = 斜率。原本每個像素要現算 48 次 noise，現在只查 6 次貼圖；
// mipmap 也會自動把遠處的波紋平均掉，減少閃爍。
const noiseTex = (() => {
  const N = 512, P = 16, h = new Float32Array(N * N), px = new Uint8Array(N * N * 4);
  let a = 0.5; for (let o = 0; o < 4; o++, a *= 0.5) {
    const c = P << o, g = new Float32Array(c * c).map(() => Math.random()), s = c / N;
    for (let y = 0; y < N; y++) { const fy = y * s, j = fy | 0, v = fy - j, sv = v * v * (3 - 2 * v), r0 = j * c, r1 = ((j + 1) % c) * c;
      for (let x = 0; x < N; x++) { const fx = x * s, i = fx | 0, u = fx - i, su = u * u * (3 - 2 * u), i1 = (i + 1) % c; h[y * N + x] += a * lerp(lerp(g[r0 + i], g[r0 + i1], su), lerp(g[r1 + i], g[r1 + i1], su), sv); } } }
  // alpha：細胞狀網紋（真實浪面上泡沫散開後留下的蕾絲紋）
  const cl = new Float32Array(N * N), CX = [], CY = []; for (let i = 0; i < P * P; i++) { CX.push(Math.random()); CY.push(Math.random()); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const w = h[y * N + x] * 1.6, fx = x * P / N + w, fy = y * P / N - w, ix = Math.floor(fx), iy = Math.floor(fy); let a1 = 9, a2 = 9;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const q = ((iy + j + P * 4) % P) * P + (ix + i + P * 4) % P, d = Math.hypot(ix + i + CX[q] - fx, iy + j + CY[q] - fy); if (d < a1) { a2 = a1; a1 = d; } else if (d < a2) a2 = d; } cl[y * N + x] = 1 - smooth(0, 0.34, a2 - a1); }
  const k = N / P / 2, M = N - 1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, dx = (h[y * N + ((x + 1) & M)] - h[y * N + ((x - 1) & M)]) * k, dy = (h[((y + 1) & M) * N + x] - h[((y - 1) & M) * N + x]) * k;
    px[i * 4] = h[i] * 255; px[i * 4 + 1] = clamp(dx / 6 + 0.5, 0, 1) * 255; px[i * 4 + 2] = clamp(dy / 6 + 0.5, 0, 1) * 255; px[i * 4 + 3] = cl[i] * 255; }
  const t = new THREE.DataTexture(px, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 1; t.needsUpdate = true; return t;
})();
const TEX = `uniform sampler2D nt;float tf(vec2 p){return texture2D(nt,p*.0625).r;}float lace(vec2 p){return texture2D(nt,p*.0625).a;}vec2 grad(vec2 p){return (texture2D(nt,p*.0625).gb-.5)*6.;}`;
const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { sun: { value: SUN }, nt: { value: noiseTex } },
  vertexShader: `varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `varying vec3 d;uniform vec3 sun;${NOISE}${TEX}void main(){vec3 n=normalize(d);vec3 c=sky(n,sun);
   if(n.y>.015){vec2 p=n.xz/(n.y+.16)*1.15;float a=tf(p*vec2(.55,1.1)+3.),b=tf(p*vec2(1.7,2.9)+a*1.5),q=a*.68+b*.32,k=smoothstep(.54,.72,q);
    float lit=smoothstep(.0,.16,q-tf((p+sun.xz*.35)*vec2(.55,1.1)+3.)*.68-.17),s=max(dot(n,sun),0.);
    vec3 cl=mix(vec3(.60,.67,.75),vec3(1.12,1.04,.94),lit*.75+.25*(1.-k))+vec3(1.,.75,.45)*pow(s,10.)*.5;c=mix(c,cl,k*.88*smoothstep(.015,.16,n.y));}
   c+=vec3(1.,.9,.7)*smoothstep(.9994,.9998,dot(n,sun))*8.;c=max(mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.18),0.);gl_FragColor=vec4(c,1.);
   #include <tonemapping_fragment>
   #include <encodings_fragment>
  }` });
const dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 20), skyMat); scene.add(dome);
scene.add(new THREE.HemisphereLight(0xbfdcf0, 0x1d6570, 0.7));
const sunL = new THREE.DirectionalLight(0xffe2b8, 2.2); sunL.position.copy(SUN).multiplyScalar(50); scene.add(sunL);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; sunL.castShadow = true; sunL.shadow.mapSize.set(1024, 1024); Object.assign(sunL.shadow.camera, { left: -1.9, right: 1.9, top: 1.9, bottom: -1.9, near: 1, far: 20 }); sunL.shadow.bias = -0.0012; sunL.shadow.normalBias = 0.02; scene.add(sunL.target);
const rim = new THREE.DirectionalLight(0xfff1dc, 0.75); rim.position.set(14, 9, -16); scene.add(rim);   // 鏡頭側的補光，讓背光的人看得清楚
const fill = new THREE.DirectionalLight(0xcfe6ff, 0.35); fill.position.set(20, 15, -10); scene.add(fill);

const U = { nt: { value: noiseTex }, sun: { value: SUN }, off: { value: new THREE.Vector2() }, time: { value: 0 }, amp: { value: 1 }, pitch: { value: 0 }, warn: { value: 0 }, H: { value: 2 }, rider: { value: new THREE.Vector3(0, -99, 0) }, cue: { value: new THREE.Vector2() } };
const water = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: U, extensions: { derivatives: true, shaderTextureLOD: true },
  vertexShader: `attribute float hh;varying float Hh;attribute vec2 lab;attribute vec2 foam;attribute vec3 position1,normal1;attribute vec2 foam1;uniform vec2 off;uniform float time,amp,H,pitch,warn;varying vec3 P,N;varying vec2 L,F;${NOISE}
  void main(){vec3 p=mix(position,position1,pitch);Hh=hh;L=lab+off;F=mix(foam,foam1,pitch);N=normalize(mix(normal,normal1,pitch)+vec3(0.,1e-5,0.));
   // closeout 預警：前方浪唇開始冒白沫
   float cw=warn*smoothstep(.45,.9,p.y/H)*smoothstep(3.,6.,lab.y)*(1.-smoothstep(14.,19.,lab.y));F.x=max(F.x,cw*.72);p.y*=amp;
   if(F.y>.01){float a=vn(L*.75+vec2(time*.8,-time*.3)),b=vn(L*1.7-vec2(time*.5,time*.9));a=1.-abs(2.*a-1.);b=1.-abs(2.*b-1.);p+=normalize(N+vec3(.25,.5,0.))*F.y*(a*.62+b*.38-.40)*H*.46;}
   {float k=exp(-min(abs(hh),3.)*min(abs(hh),3.)*9.)*smoothstep(-2.,2.,lab.y)*smoothstep(60.,20.,lab.y)*(1.-F.y);p.y+=k*((vn(vec2(L.y*.9,time*.5))-.5)*.10+(vn(vec2(L.y*2.7,time*.9+7.))-.5)*.06)*H*.5;}
   P=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
  fragmentShader: `varying float Hh;uniform vec2 cue;uniform vec3 sun,rider;uniform vec2 off;uniform float time,amp,H;varying vec3 P,N;varying vec2 L,F;${NOISE}${TEX}
  float L0;vec4 tg(vec2 p,vec2 k){return texture2DLodEXT(nt,p*.0625,max(0.,L0+log2(max(k.x,k.y))));}   // 在 if 裡查貼圖，要自己指定用哪一層 mipmap
  void main(){L0=log2(max(length(dFdx(L)),length(dFdy(L)))*32.+1e-5);
   vec3 V=cameraPosition-P;float dist=length(V);V/=dist;vec3 n=normalize(N);if(dot(n,V)<0.)n=-n;
   vec3 t=normalize(vec3(n.y,-n.x,0.)+vec3(1e-4,0.,0.)),b=normalize(cross(t,n));
   float near=1./(1.+dist*.035),cal=mix(.52,1.,smoothstep(.04,.5,P.y/H))*mix(1.,.3,smoothstep(15.,160.,dist));
   // 三層波紋各查一次貼圖，法線和明暗共用
   vec2 ga=grad(L*vec2(2.1,3.)-time*vec2(.3,.5)),gb=grad(L*vec2(6.6,5.2)+time*vec2(1.1,-.4)),gc=grad(L*vec2(16.,12.)-time*vec2(.7,1.1));
   vec2 g=grad(L*vec2(.55,.8)+time*vec2(.25,.12))*.30*cal+ga*.13*near*cal+gb*.080*near+gc*.055*near*near;
   #ifdef HQ
   g+=grad(L*vec2(17.,21.)-time*1.3)*.035*near*near*near+grad(L*vec2(.16,.22)+time*.05)*.16*cal;
   #endif
   vec3 m=normalize(n-t*g.x-b*g.y*.9);if(dot(m,V)<.02)m=normalize(m+V*(.02-dot(m,V)));
   float fr=.02+.98*pow(1.-max(dot(m,V),0.),5.);fr=mix(fr,min(fr,.55),smoothstep(100.,900.,dist));
   vec3 r=reflect(-V,m);r.y=abs(r.y);
   float h=clamp(P.y/(H*max(amp,.2)),0.,1.);
   // 水色取自真實照片：浪壁是偏灰的瓶綠色，越接近浪頂水越薄、越透光；浪底深而帶藍
   float murk=tf(L*vec2(.18,.3)+7.),thin=pow(smoothstep(.45,1.02,h),1.6);
   vec3 body=mix(vec3(.006,.048,.082),vec3(.015,.108,.112),smoothstep(-.02,.55,h));body*=.70+.62*murk;
   float back=pow(max(dot(-V,normalize(sun*vec3(1.,.4,1.))),0.),2.);
   body+=vec3(.060,.32,.27)*thin*(.38+1.05*back)*(1.-.40*smoothstep(.3,.8,tf(L*vec2(.5,1.3))));
   body*=.72+.55*max(dot(m,sun),0.);
   // 細波紋朝天的一面亮、朝下的一面暗：正對鏡頭的浪壁幾乎不反射天空，紋理要靠這個才看得到
   #ifndef LQ
   {vec2 rp=ga*.40+gb*.38*near+gc*.36*near*near;float w=clamp(rp.x*.80+rp.y*.35,-.55,.9)*smoothstep(.03,.3,h);body*=1.+w;body+=vec3(.05,.085,.085)*max(w-.12,0.)*(.35+.65*h);}
   #endif
   vec3 c=mix(body,sky(normalize(r+vec3(0.,.12,0.)),sun)*.86,fr);
   float sp=max(dot(r,sun),0.);c+=vec3(1.,.82,.55)*(pow(sp,900.)*14.+pow(sp,90.)*.45)*(1.-F.x*.7);
   vec3 q=P-rider;float al=dot(q,sun);float sh=smoothstep(.8,.05,length(q-sun*al))*smoothstep(.6,-.2,al)*smoothstep(3.5,0.,-al)*.8;c*=1.-.5*sh;
   float f1=tf(L*vec2(.8,1.5)),f2=tf(L*vec2(3.2,4.6)+f1*2.),mS=0.,mO=0.,tipE=Hh>4999.?Hh-5000.:0.;
   // 泡沫的兩個遮罩：浪壁上被拉長的泡沫絲（靠近崩潰點最多）、浪前平水上一道浪留下的泡沫網
   #ifndef LQ
   if(dist<90.){float k=exp(-abs(L.y)*.05);mS=smoothstep(.40,.66,tg(L*vec2(.3,.42)+11.,vec2(.3,.42)).r)*exp(-abs(L.y-2.)*.085)*smoothstep(.03,.3,h)*smoothstep(90.,20.,dist);
    if(h<.4)mO=smoothstep(.45,.70,tg(L*vec2(.13,.20)+3.7,vec2(.13,.20)).r+.10*k)*(1.-smoothstep(.12,.40,h))*smoothstep(70.,15.,dist);}
   #endif
   float lk=smoothstep(.3,.6,F.x)*(1.-.8*smoothstep(.8,1.,F.x)),pat=f1*.55+f2*.45,st=0.,l2=0.;
   if(lk+mS+mO>.01){l2=tg(L*vec2(1.9,3.1)+f2*.6,vec2(1.9,3.1)).a;
    if(lk>.01)pat=mix(pat,f1*.42+f2*.26+(tg(L*vec2(.55,1.25)+f1*.8,vec2(.55,1.25)).a*.6+l2*.4)*.42,lk);
    if(mS>.01)st=smoothstep(.15,1.,tg(L*vec2(1.15,1.5)+f1*1.3,vec2(1.15,1.5)).a*.62+l2*.38)*mS;
    if(mO>.01)st=max(st,mO*smoothstep(.35,1.,tg(L*vec2(1.7,1.05)+f1*1.5,vec2(1.7,1.05)).a*.62+l2*.42)*1.15);}
   float fo=smoothstep(1.-F.x,1.-F.x+.28,pat+.22*F.x)*smoothstep(0.,.08,F.x)*(1.-smoothstep(300.,900.,dist));fo=max(fo,st*.42);
   // 拋出的浪唇：前緣被撕成一絲一絲，不是一刀切齊
   if(tipE>.5){float tn=tf(vec2(L.y*5.5,tipE*3.+time*1.7))*.6+f2*.4;if(tipE>1.01-.13*smoothstep(.58,.36,tn))discard;fo=max(fo,smoothstep(.70,.98,tipE+(tn-.5)*.55)*.85);}
   if(fo>.01){float hole=smoothstep(.9,.2,l2)*(1.-smoothstep(.75,1.,F.x)),bulk=smoothstep(.72,1.,F.x);
    // 白浪像花椰菜：大小兩層團塊各自受光，縫裡是帶藍綠的陰影
    vec4 q1=tg(L*vec2(1.15,1.5)+vec2(time*.7,time*.15),vec2(1.15,1.5)),q2=tg(L*vec2(3.1,3.7)+vec2(time*1.1,-time*.4),vec2(3.1,3.7)),q3=tg(L*vec2(6.5,7.5)+time*1.4,vec2(6.5,7.5));
    vec2 bg=((q1.gb-.5)*.55+(q2.gb-.5)*.42+(q3.gb-.5)*.42)*6.;float pit=smoothstep(.30,.62,q1.r*.6+q2.r*.4);
    vec3 fn=normalize(n-(t*bg.x+b*bg.y)*(.35+.65*bulk));
    float li=.40-.08*hole+.62*max(dot(fn,sun),0.)+.20*fn.y+mix(.30*(f2-.4),.30*(pit-.5)+.55*(q3.r-.47),bulk);
    c=mix(c,mix(vec3(.60,.76,.79),vec3(1.,.985,.95),smoothstep(.22,.78,li))*clamp(li*1.12+.15,.28,1.12)*(1.-.35*sh),clamp(fo,0.,.97));}
   // 浪唇線：浪壁和浪背的交界。浪背壓暗、邊緣留一道碎白沫，才看得出人在浪的哪一側；cue.x = 可以 top turn，cue.y = 快過浪了
   if(Hh<4.){float e=smoothstep(.12,.32,h)*smoothstep(46.,26.,P.z)*smoothstep(-3.,1.,P.z)*(1.-smoothstep(.75,1.,F.x)),fw=fwidth(Hh)*1.3,nr=exp(-pow((P.z-rider.z)/3.4,2.));
    c*=1.-.34*e*smoothstep(.03,-.12,Hh)*smoothstep(-7.,-1.,Hh);
    float cq=nr*max(cue.x,cue.y),wd=max(.05+.15*cq+.13*tf(vec2(L.y*1.9,time*.6))*(1.-cq),fw*1.6),ln=(1.-smoothstep(wd*.35,wd,abs(Hh+.02)))*e,br=smoothstep(.42,.60,tf(vec2(L.y*.55,3.+time*.12))*.65+f2*.45);
    c=mix(c,vec3(.93,.97,.97),ln*(.10+.80*br*smoothstep(.2,.55,f2+.04)));
    c=mix(c,mix(vec3(1.,.66,.08),vec3(1.,.13,.04),cue.y),min(1.,ln*1.5)*nr*max(cue.x,cue.y));}
   c=mix(c,sky(normalize(vec3(-V.x,.015,-V.z)),sun),1.-exp(-max(dist-60.,0.)*.0011));c=max(mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.18),0.);
   gl_FragColor=vec4(c,1.);
   #include <tonemapping_fragment>
   #include <encodings_fragment>
  }` });

// ---- 遠山與沙灘 ----
const land = new THREE.Group(); scene.add(land);
for (const [x, h, col] of [[900, 130, 0x7f9aa0], [640, 62, 0x5a7d78], [520, 5, 0xd9c6a0]]) {
  const N = 160, g = new THREE.BufferGeometry(), a = [], ix = [];
  for (let i = 0; i <= N; i++) { const z = (i / N - 0.4) * 4200, y = h * (h < 9 ? 1 : 0.45 + 0.3 * Math.sin(z * 0.004 + x) + 0.17 * Math.sin(z * 0.011 + 2) + 0.09 * Math.sin(z * 0.031));
    const bend = x - Math.max(0, z - 700) ** 2 * 0.00022; a.push(bend, -3, z, bend + 20, y, z); if (i < N) { const k = i * 2; ix.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
  g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.setIndex(ix);
  land.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })));
}

// ---- 浪的幾何：在這個參考系裡是靜止的，每種浪只算一次，重來時直接拿來用 ----
// 寫成 generator：要用時一口氣算完，選單閒著時每幀算一點（見 prebuild）
let waveMesh, lipMesh; const waves = {};
function* meshGrid(nu, ns, fn, normals) { const A = yield* gridArrays(nu, ns, fn, normals, 0), B = shapeK ? yield* gridArrays(nu, ns, fn, normals, 1) : A;
  const g = A.g; for (const k of ['position', 'normal', 'foam']) g.setAttribute(k + '1', B.g.attributes[k]);
  const m = new THREE.Mesh(g, water); m.frustumCulled = false; m.visible = false; scene.add(m); return m;
}
let shapeK = false;   // physics.js 有兩個浪形端點 (k = 0 原本, 1 掏空) 時才建第二組
function* gridArrays(nu, ns, fn, normals, kk) {
  const P = new Float32Array((nu + 1) * (ns + 1) * 3), Nn = new Float32Array(P.length), L = new Float32Array(P.length / 3 * 2), F = new Float32Array(L.length), HH = new Float32Array(L.length / 2), ix = [];
  for (let j = 0; j <= ns; j++) for (let i = 0; i <= nu; i++) {
    const k = j * (nu + 1) + i, o = fn(i, j, kk); P.set(o.p, k * 3); if (o.n) Nn.set(o.n, k * 3); L.set(o.l, k * 2); F.set(o.f, k * 2); HH[k] = o.h ?? 9;
    if (i < nu && j < ns) ix.push(k, k + nu + 1, k + 1, k + 1, k + nu + 1, k + nu + 2);
    if (i === nu) yield;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  g.setAttribute('lab', new THREE.BufferAttribute(L, 2)); g.setAttribute('foam', new THREE.BufferAttribute(F, 2)); g.setAttribute('hh', new THREE.BufferAttribute(HH, 1)); g.setIndex(ix);
  if (normals) g.computeVertexNormals();
  return { g };
}
// 指定端點的浪面與法向
function frameK(w, u, s, k) {
  if (!shapeK) return w.frame(u, s);
  const e = 0.01, a = w.shapeAt(u + e, s, k), b = w.shapeAt(u - e, s, k), c = w.shapeAt(u, s + e, k), d = w.shapeAt(u, s - e, k);
  return { S: w.shapeAt(u, s, k), n: norm(cross(add(c, d, -1), add(a, b, -1))) };
}
const hollowK = (w, k) => (k ? w.hollow1 : w.hollow0) ?? w.hollow;
const hollowNow = w => lerp(hollowK(w, 0), hollowK(w, 1), w.pitch || 0);
function foamAt(w, u, s, kk) {
  const h = hollowK(w, kk), start = lerp(0, w.sTube, h), full = Math.min(w.sFoam, start - 1.5);
  const grow = 1 - smooth(full, start, s), reach = lerp(0.1, 3.1, grow) / w.kf, W = w.white(s);
  let f = 0.10 + 0.17 * smooth(4 / w.kf, 1 / w.kf, u) * smooth(-2, 0.3, u) * Math.exp(-Math.abs(s) / 40);
  let lump = 0;
  if (s < start + 1.7) { const back = smooth(-2.2 / w.kb, -0.3 / w.kb, u); f = Math.max(f, smooth(start + 1.7, start - 1.1, s) * smooth(reach + 2.4, reach - 0.8, u) * back); lump = w.lumpAt(u, s, h); }
  if (u < 0 && s < 0) f = Math.max(f, 0.62 * smooth(0, -3, s) * Math.exp(u / 45) * Math.exp(s / 260));
  f = Math.max(f, 0.5 * smooth(5, 0, s) * smooth(-4, 0, s) * smooth(0.5, 0, Math.abs(u) * w.kf));
  return [Math.min(f, 1), lump];
}
function buildWave(w, key = opt.wave) {
  makeMesh(key, Infinity); for (const k in waves) for (const m of waves[k].mesh || []) if (m) m.visible = k === key;
  [waveMesh, lipMesh] = waves[key].mesh; w.amp = 1; U.H.value = w.H;
}
// 算到 until（毫秒時間）為止，算完回傳 true
function makeMesh(k, until) { const g = waves[k] ||= { it: waveGrid(Surf.makeWave(Surf.WAVES[k])) }; while (g.it && performance.now() < until) { const o = g.it.next(); if (o.done) { g.mesh = o.value; g.it = null; } } return !g.it; }
// 隨機浪況：先抽好下一道 (waves.next)，閒著時慢慢算網格；下水時換成 waves.now
const dropWave = k => { for (const m of waves[k]?.mesh || []) if (m) { scene.remove(m); m.geometry.dispose(); } delete waves[k]; };
function rollNext() { if (waves.next?.id === opt.wave) return; dropWave('next'); const cfg = Surf.rollWave(opt.wave); waves.next = { id: opt.wave, cfg, it: waveGrid(Surf.makeWave(cfg)) }; }
function takeNext() { rollNext(); makeMesh('next', Infinity); dropWave('now'); waves.now = waves.next; delete waves.next; return waves.now.cfg; }
function prebuild() { if (opt.rndWave) { rollNext(); if (!waves.next.mesh) { makeMesh('next', performance.now() + 5); return; } }
  const k = Object.keys(Surf.WAVES).find(k => !waves[k]?.mesh); if (k) makeMesh(k, performance.now() + 5); }
function* waveGrid(w) {
  shapeK = !!(w.shapeAt && w.lipAt && w.lipAgeAt); let waveMesh, lipMesh = null;
  const P0 = (u, s, k) => shapeK ? w.shapeAt(u, s, k) : w.at(u, s);
  const nu = 300, ns = 210, AU = 2, AS = 6, mu = Math.asinh(1500 / AU), ms = Math.asinh(1500 / AS);
  const us = i => AU * Math.sinh(lerp(-mu, mu, i / nu)), ss = j => -2 + AS * Math.sinh(lerp(-ms, ms, j / ns));
  const lab = [];
  for (let j = 0; j <= ns; j++) { const row = new Float32Array(nu + 1); let q = us(nu), a = P0(q, ss(j), 0); row[nu] = q;
    for (let i = nu - 1; i >= 0; i--) { const b = P0(us(i), ss(j), 0); q -= Math.hypot(a[0] - b[0], a[1] - b[1]) * w.c / w.q(b[1]); row[i] = q; a = b; } lab.push(row); yield; }
  waveMesh = yield* meshGrid(nu, ns, (i, j, k) => { const u = us(i), s = ss(j), F = frameK(w, u, s, k); return { p: F.S, n: F.n, l: [lab[j][i], s], f: foamAt(w, u, s, k), h: u * w.kf }; });
  if (Math.max(hollowK(w, 0), shapeK ? hollowK(w, 1) : 0) > 0.15) {
    const na = 28, nb = 60, sEnd = w.sFoam - 0.6 * w.H, u1 = 0.35 / w.kf;
    lipMesh = yield* meshGrid(na * 2, nb, (i, j, kk) => {
      const s = -0.02 + (sEnd) * j / nb, top = i <= na, fr = top ? i / na : (na * 2 - i) / na, A = shapeK ? w.lipAgeAt(s, kk) : w.lipAge(s), rag = 1 - 0.05 * Math.sin(s * 5.3 + 2 * Math.sin(s * 1.9)) * Math.sin(s * 2.1) * fr, o = (shapeK ? w.lipAt(A * fr * rag, s, kk) : w.lip(A * fr * rag, s)).slice();
      if (!top) { const a = P0(0, s, kk), b = P0(u1, s, kk), k = (1 - fr) ** 1.3; o[0] += (b[0] - a[0]) * k - 0.03; o[1] += (b[1] - a[1]) * k - 0.05; }
      const tip = smooth(0.55, 1, fr);
      return { p: o, l: [lab[ns >> 1][nu >> 1] - fr * A * w.c, s], f: [Math.min(1, 0.12 + tip * 0.85 * smooth(0, -1.5, s) + 1.0 * smooth(w.sTube * 0.8, lerp(w.sTube, sEnd, 0.4), s)), 0.35 * smooth(w.sTube, sEnd, s) * fr], h: 5000 + fr };
    }, true);
  }
  return [waveMesh, lipMesh];
}

// ---- 水花粒子 ----
const PN = 6000, pp = new Float32Array(PN * 3), pa = new Float32Array(PN * 2), pv = new Float32Array(PN * 3), pl = new Float32Array(PN), pL = new Float32Array(PN); let pi = 0;
const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('a', new THREE.BufferAttribute(pa, 2)); pg.setAttribute('v', new THREE.BufferAttribute(pv, 3));
const pm = new THREE.Points(pg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { px: { value: 900 }, nt: { value: noiseTex } },
  // 小水珠沿飛行方向拉長成水絲（D = 畫面上的方向，S = 拉長倍數），大顆的是水霧
  vertexShader: `attribute vec2 a;attribute vec3 v;uniform float px;varying float A,S;varying vec2 R,D;void main(){A=a.y;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;vec2 d=(viewMatrix*vec4(v,0.)).xy;float l=length(d);D=l>.01?vec2(d.x,-d.y)/l:vec2(1.,0.);S=a.x>.14?1.:1.+min(l*.45,3.);
   gl_PointSize=clamp(a.x*px*.8*S/-m.z,2.,72.);R=fract(position.xz*7.3);A*=smoothstep(.6,2.6,-m.z);}`,
  fragmentShader: `uniform sampler2D nt;varying float A,S;varying vec2 R,D;void main(){vec2 p=gl_PointCoord-.5,q=vec2(dot(p,D),dot(p,vec2(-D.y,D.x))*S);float n=texture2D(nt,gl_PointCoord*.11+R).r,d=length(q)+(n-.45)*(S>1.01?.25:.55);float k=smoothstep(.46,.12,d);if(k*A<.02)discard;gl_FragColor=vec4(mix(vec3(.74,.84,.88),vec3(1.),smoothstep(.45,.1,d)*.8+.2),k*A);}` }));
pm.frustumCulled = false; scene.add(pm);
function spray(x, y, z, vx, vy, vz, size, life) { const i = pi = (pi + 1) % PN; pp.set([x, y, z], i * 3); pv.set([vx, vy, vz], i * 3); pl[i] = pL[i] = life; pa[i * 2] = size; }
const rnd = (a = 1) => (Math.random() * 2 - 1) * a;
let fan = 0, wet = 0;
// 真實的線索：板頭快撐不住時會先貼水，兩側開始噴水（板頭負荷 0.7 → 1）
const noseWet = (sim, dt) => wet += ((sim.state === 'stand' && sim.contact && !sim.end && sim.fp > 0.2 ? smooth(0.7, 1, sim.noseLoad) : 0) - wet) * (1 - Math.exp(-dt * 6));
function stepSpray(sim, dt) {
  const w = sim.w, cx = w.c, cz = sim.Vp, A = w.amp, H = w.H, rate = n => { const v = Math.max(0, n * dt) || 0; return Math.floor(v) + (Math.random() < v % 1 ? 1 : 0); };
  if (A > 0.6) {
    const hl = hollowNow(w), start = lerp(0, w.sTube, hl);
    for (let i = rate(900); i--;) { const s = start - Math.abs(rnd()) ** 1.5 * 16, W = w.white(s), S = w.at(lerp(2.6, 0.4, Math.random() * W) / w.kf, s); spray(S[0] + rnd(0.5), S[1] + 0.1, s, rnd(1.7) - (1 - W) * 0.5, 0.8 + Math.random() ** 1.6 * 3 * Math.sqrt(H), rnd(0.9) - cz * 0.6, Math.random() < 0.12 ? 0.2 + Math.random() * 0.3 : 0.02 + Math.random() ** 2 * 0.06, 0.45 + Math.random() * 0.6); }
    if (hl > 0.2) for (let i = rate(420); i--;) { const s = Math.random() * w.sTube, o = w.lip(w.lipAge(s) * (0.7 + 0.3 * Math.random()), s); spray(o[0], o[1], s, w.vj + rnd(0.6), rnd(0.7), -cz + rnd(0.4), 0.018 + Math.random() ** 2 * 0.06, 0.45); }
    if (U.warn.value > 0.05) for (let i = rate(260 * U.warn.value); i--;) { const s = 4 + Math.random() * 14, S = w.at(0.15 / w.kf, s); spray(S[0] + rnd(0.2), S[1] + 0.05, s, rnd(0.8), 0.3 + Math.random() * 1.4, -cz + rnd(0.5), 0.07 + Math.random() * 0.2, 0.7); }
    for (let i = rate(120); i--;) { const s = -3 + Math.random() * 8, S = w.at(-0.1, s); spray(S[0], S[1] + 0.03, s, -cx * (0.35 + Math.random() * 0.5), 0.6 + Math.random() * 1.6, -cz + rnd(0.4), 0.04 + Math.random() * 0.12, 0.7); }
  }
  if (sim.contact && !sim.end && sim.state !== 'prone') {
    const f = sim.f, n = sim.n, r = cross(f, n), Ff = dot(sim.F.fin, r), k = clamp(Math.abs(Ff) / 900, 0, 2) * clamp(sim.Vr / 7, 0, 1.6), sg = -Math.sign(Ff);
    for (let i = rate(30 + 420 * k); i--;) { const b = add(add(sim.p, f, -Math.random() * sim.b.L * 0.42), r, sg * sim.b.W * 0.4), e = Math.random();
      const vel = add(add(mul(r, sg * (1 + 2.6 * k * e)), n, 0.7 + 2.3 * k * e), sim.v, 0.55); spray(b[0], b[1] + 0.03, b[2], vel[0] + rnd(0.4), vel[1] + rnd(0.4), vel[2] + rnd(0.4), 0.03 + Math.random() * (0.06 + 0.07 * k), 0.35 + Math.random() * 0.5); }
  }
  // 在白浪裡：板子和腿邊一直被打出泡沫，越快撐不住越多
  if (sim.contact && !sim.end && sim.inFoam > 0) for (let i = rate(260 * sim.inFoam * (0.4 + sim.foam)); i--;) { const b = add(sim.p, sim.f, rnd(sim.b.L * 0.5)); spray(b[0] + rnd(0.3), b[1] + 0.05, b[2] + rnd(0.3), sim.v[0] * 0.5 + rnd(1.4), 1 + Math.random() * (1.2 + 2 * sim.foam), sim.v[2] * 0.5 + rnd(1.2), Math.random() < 0.15 ? 0.2 : 0.03 + Math.random() * 0.06, 0.5); }
  if (wet > 0.03) { const f = sim.f, n = sim.n, r = cross(f, n); for (let i = rate(700 * wet); i--;) { const sg = Math.random() < 0.5 ? -1 : 1, a = Math.random(), b = add(add(sim.p, f, sim.b.L * (0.34 + 0.13 * a)), r, sg * sim.b.W * (0.42 - 0.2 * a)), v = add(add(add(mul(r, sg * (0.9 + 1.6 * Math.random())), n, 0.8 + 1.5 * Math.random() * wet), f, -0.8), sim.v, 0.6); spray(b[0], b[1] + 0.06, b[2], v[0] + rnd(0.25), v[1] + rnd(0.25), v[2] + rnd(0.25), 0.02 + Math.random() * 0.05, 0.3 + Math.random() * 0.35); } }
  // 甩尾的水扇：板尾外側的水被板邊鏟起，往轉彎的外側、往上甩成一片
  const om = Math.abs(sim.om); fan = sim.contact && !sim.end && sim.state === 'stand' ? smooth(1.1, 2.4, om) * smooth(4 - 1.5 * whipK, 8 - 2 * whipK, sim.Vr) * smooth(0.25, 0.7, sim.rev ? 0.6 : Math.max(Math.abs(sim.lean), 0.75 * (sim.whip || 0))) : 0;
  if (fan > 0.02) { const f = sim.f, n = sim.n, r = cross(f, n), sg = -Math.sign(dot(sim.F.fin, r)) || 1, hi = smooth(1.3, 0.5, sim.u * w.kf);   // 越靠近浪唇甩得越高
    for (let i = rate((3000 + 4000 * whipK) * fan); i--;) { const a = Math.random(), e = Math.sqrt(Math.random()), mist = Math.random() < 0.15, b = add(add(add(sim.p, f, -sim.b.L * (0.18 + 0.3 * a)), r, sg * sim.b.W * 0.42), n, 0.04), g = (2.2 + 3.6 * e) * (0.6 + 0.4 * fan) * (1 + 0.3 * whipK);
      const vel = add(add(add(mul(r, sg * g), n, 0.8 + 1.5 * e), [0, 1, 0], (1.2 + 3.4 * e) * (0.55 + 0.45 * hi)), f, (a - 0.62) * (3 + 3.4 * e)), q = add(vel, sim.v, 0.6); spray(b[0] + rnd(0.05), b[1] + rnd(0.04), b[2] + rnd(0.05), q[0] + rnd(0.35), q[1] + rnd(0.35), q[2] + rnd(0.35), mist ? 0.16 + Math.random() * 0.26 : 0.016 + Math.random() ** 2 * 0.065, 0.55 + Math.random() * 0.6); } }
  for (let i = 0; i < PN; i++) { if (pl[i] <= 0) { pa[i * 2 + 1] = 0; continue; } pl[i] -= dt; const j = i * 3; pv[j + 1] -= 9.81 * dt; pp[j] += pv[j] * dt; pp[j + 1] += pv[j + 1] * dt; pp[j + 2] += pv[j + 2] * dt; const q = Math.max(0, pl[i] / pL[i]); pa[i * 2 + 1] = Math.min(1, q * 1.6) * (pa[i * 2] > 0.14 ? 0.26 : 0.95); pa[i * 2] *= 1 + dt * (pa[i * 2] > 0.14 ? 1.1 : 0.25); }
  pg.attributes.position.needsUpdate = pg.attributes.a.needsUpdate = pg.attributes.v.needsUpdate = true;
}

// ---- 尾流：隨水往浪壁上方漂走 ----
const WK = 70, wkP = new Float32Array(WK * 6), wkA = new Float32Array(WK * 2), wkG = new THREE.BufferGeometry(); let wake = [];
{ const ix = []; for (let i = 0; i < WK - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); wkG.setIndex(ix); }
wkG.setAttribute('position', new THREE.BufferAttribute(wkP, 3)); wkG.setAttribute('al', new THREE.BufferAttribute(wkA, 1)); wkG.setAttribute('sd', new THREE.BufferAttribute(new Float32Array(WK * 2).map((_, i) => i % 2 ? 1 : -1), 1));
const wkM = new THREE.Mesh(wkG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: `attribute float al,sd;uniform vec2 off;varying float A,S;varying vec2 Q;void main(){A=al;S=sd;Q=vec2(position.x*.6,position.z+off.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`, uniforms: { nt: { value: noiseTex }, off: U.off }, fragmentShader: `varying float A,S;varying vec2 Q;${TEX}void main(){float e=1.-S*S,n=tf(Q*2.3),l=lace(Q*2.6+n);float f=tf(Q*vec2(7.,5.)+n*2.),k=smoothstep(.62,1.12,n*.5+f*.45+l*.30+e*.30+A*.55)*smoothstep(0.,.7,e);gl_FragColor=vec4(mix(vec3(.70,.84,.85),vec3(.97,.99,.98),k),min(.80,A*1.8)*k);}` }));
wkM.frustumCulled = false; scene.add(wkM);
function stepWake(sim, dt) {
  const w = sim.w;
  for (const k of wake) { const F = w.frame(k.u, k.s), a = w.at(k.u + 0.02, k.s), b = F.S; k.u -= w.q(F.S[1]) * dt / Math.max(0.3, Math.hypot(a[0] - b[0], a[1] - b[1]) / 0.02); k.s -= sim.Vp * dt; k.t += dt; k.F = F; }
  if (sim.contact && !sim.end && !sim.rev) { const t = add(sim.p, sim.f, -sim.b.L * 0.45); if (wake.length && Surf.len(add(wake[0].F.S, t, -1)) > 0.9) wake = []; const wu = w.project(t, sim.u); wake.unshift({ u: wu, s: t[2], t: 0, r: cross(sim.f, sim.n), k: clamp(sim.Vr / 7, 0, 1), F: w.frame(wu, t[2]) }); }
  wake = wake.filter(k => k.t < 1.1).slice(0, WK);
  for (let i = 0; i < WK; i++) { const k = wake[Math.min(i, wake.length - 1)]; if (!k) { wkA[i * 2] = wkA[i * 2 + 1] = 0; continue; }
    const c = add(k.F.S, k.F.n, 0.025), h = 0.12 + k.t * 0.35; wkP.set(add(c, k.r, h), i * 6); wkP.set(add(c, k.r, -h), i * 6 + 3); wkA[i * 2] = wkA[i * 2 + 1] = i < wake.length ? 0.5 * k.k * (1 - k.t / 1.1) : 0; }
  wkG.attributes.position.needsUpdate = wkG.attributes.al.needsUpdate = true;
}

// ---- 人與板 ----
const rider = new THREE.Group(), boardG = new THREE.Group(), bodyG = new THREE.Group(); rider.add(boardG, bodyG); scene.add(rider);
const mat = (c, r = 0.6) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
const ACC = mat(0xf0563c, 0.5);
// 衝浪板花紋：以公分為單位畫，圓在四種板上都還是圓；x = 0 是中線、y = 0 是板頭。side 1 是板底，左右翻過來畫，板緣兩側的圖案才接得上
const DESIGNS = { plain: '素白', stripe: '復古條紋', tint: '樹脂漸層', swirl: '樹脂流紋', hibiscus: '扶桑花', checker: '棋盤格', sunrise: '日出海浪', wood: '木紋' };
const boardHW = (b, t) => { const e = Math.abs(2 * t - 1), k = clamp((b.L - 1.8) / 0.95, 0, 1); return b.W / 2 * Math.max(0.004, t > 0.5 ? (1 - e ** lerp(2.0, 2.7, k)) ** lerp(0.85, 0.55, k) : (1 - 0.5 * e ** 2.6) * Math.min(1, ((1 - e) * 26) ** 0.5)); };
const outline = (x, b) => { x.beginPath(); for (let i = 0; i <= 72; i++) { const q = i > 36 ? 72 - i : i, t = 0.5 - 0.5 * Math.cos(q / 36 * Math.PI); x.lineTo((i > 36 ? -100 : 100) * boardHW(b, t), (1 - t) * b.L * 100); } x.closePath(); };
function paintBoard(x, b, id, side, res) {
  const L = b.L * 100, w = b.W * 50, W = w + 2; let sd = 11 + side; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647; if (side) x.scale(-1, 1); x.lineJoin = 'round';
  const box = (c, y0, y1, x0 = -W, x1 = W) => { x.fillStyle = c; x.fillRect(x0, y0, x1 - x0, y1 - y0); };
  const rail = (...a) => { for (const [c, d] of a) { outline(x, b); x.strokeStyle = c; x.lineWidth = d * 2; x.stroke(); } };   // 由寬到窄疊：最後一個是最外緣
  const stringer = (c = '#8a5a33', k = 1) => { box(c, 0, L, -0.55 * k, 0.55 * k); };
  // 板頭色塊：弧形邊界往板尾鼓出，前後一眼就分得出來
  const nose = (c, y, pin, d = 1.4) => { const cap = (q, h) => { x.fillStyle = q; x.beginPath(); x.moveTo(-W, -2); x.lineTo(W, -2); x.lineTo(W, h - w * 0.45); x.quadraticCurveTo(0, h + w * 0.45, -W, h - w * 0.45); x.fill(); }; if (pin) { cap(pin, y + d * 2.2); cap(x.base, y + d * 1.2); } cap(c, y); };
  const fill = c => { x.base = c; box(c, -2, L + 2); };
  if (id === 'stripe') { fill('#f4e8cf'); stringer(); const o = w * 0.16, k = w * 0.15; [['#123f5c', 1.5], ['#f4e8cf', 0.35], ['#e8542f', 1.2], ['#f4e8cf', 0.35], ['#f0a92c', 0.9]].reduce((q, [c, h]) => { box(c, 0, L, q, q + h * k + 0.2); return q + h * k; }, o); nose('#e8542f', L * 0.13, '#123f5c'); rail(['#123f5c', 1.5], ['#f4e8cf', 0.9]); }
  else if (id === 'tint') { const g = x.createLinearGradient(0, 0, 0, L); for (const [k, c] of side ? [[0, '#c2185f'], [0.5, '#ee5a3a'], [1, '#f6a53a']] : [[0, '#c2185f'], [0.24, '#e63f55'], [0.5, '#f47a3c'], [0.76, '#f8b84e'], [1, '#f9e3a4']]) g.addColorStop(k, c); fill(g);
    x.globalAlpha = 0.10; for (let i = 0; i < 26; i++) { const h = R() * L, u = (R() - 0.5) * 2 * w, z = 6 + R() * 14, q = x.createRadialGradient(0, 0, 0, 0, 0, z), c = i % 2 ? '255,240,200' : '150,20,70'; q.addColorStop(0, `rgba(${c},1)`); q.addColorStop(1, `rgba(${c},0)`); x.save(); x.translate(u, h); x.scale(0.7, 2); x.fillStyle = q; x.fillRect(-z, -z, z * 2, z * 2); x.restore(); } x.globalAlpha = 1;
    x.globalAlpha = 0.6; stringer('#7d3a26'); x.globalAlpha = 1; rail(['rgba(150,16,60,.22)', 5.2], ['rgba(140,14,58,.35)', 4.8]); if (!side) rail(['#fff3d6', 5.5], [g, 5], ['rgba(140,14,58,.38)', 5]); }   // 板底樹脂包上板面的那一圈會重疊，顏色比較深
  else if (id === 'swirl') { fill('#f3ecdc'); const s = Math.max(1, Math.min(4, res)), cw = Math.ceil(W * 2 * s), ch = Math.ceil(L * s), c = document.createElement('canvas'); c.width = cw; c.height = ch; const y = c.getContext('2d'), D = y.createImageData(cw, ch), P = [[17, 38, 84], [36, 92, 158], [243, 236, 220], [236, 98, 116], [243, 236, 220], [17, 38, 84]], o = side * 40;
    for (let j = 0, q = 0; j < ch; j++) for (let i = 0; i < cw; i++, q += 4) { let u = i / s / 15, v = j / s / 34 + o; for (let k = 1; k < 5; k++) { const a = u; u += 0.62 / k * Math.sin(k * 1.55 * v + k * 1.3 + 0.7); v += 0.55 / k * Math.sin(k * 1.35 * a + k * 2.1 + o); } const f = (Math.sin(u * 1.5 + v * 1.1) * 0.5 + 0.5) * 4.999, n = f | 0, z = clamp((f - n - 0.86) / 0.14, 0, 1); for (let k = 0; k < 3; k++) D.data[q + k] = P[n][k] + (P[n + 1][k] - P[n][k]) * z; D.data[q + 3] = 255; }
    y.putImageData(D, 0, 0); x.drawImage(c, -W, 0, W * 2, L); nose('#f3ecdc', L * 0.17, '#11264f'); box('#8a5a33', 0, L * 0.17, -0.55, 0.55); rail(['#f3ecdc', 1.9], ['#11264f', 1.3]); }
  else if (id === 'hibiscus') { fill('#d5302f'); stringer('#f7e7c8', 0.8);
    const leaf = (l, h, c) => { x.fillStyle = c; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(h, -l * 0.55, 0, -l); x.quadraticCurveTo(-h, -l * 0.55, 0, 0); x.fill(); x.strokeStyle = '#ffffff40'; x.lineWidth = 0.35; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -l * 0.92); x.stroke(); };
    const flower = (u, h, r, a, c, d) => { x.save(); x.translate(u, h); x.rotate(a); x.scale(r / 10, r / 10); for (const k of [0.3, 2.5, 4.4]) { x.save(); x.rotate(k); x.translate(0, -5); leaf(12, 6.5, k > 4 ? '#0f5b4c' : '#17795f'); x.restore(); }
      for (let i = 0; i < 5; i++) { x.save(); x.rotate(i * 1.2566); x.fillStyle = c; x.strokeStyle = '#00000022'; x.lineWidth = 0.4; x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(-7, -3.5, -6.2, -11, -1.6, -10); x.quadraticCurveTo(0, -8.8, 1.6, -10); x.bezierCurveTo(6.2, -11, 7, -3.5, 0, 0); x.fill(); x.stroke(); x.fillStyle = d; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(-2, -3, 0, -6); x.quadraticCurveTo(2, -3, 0, 0); x.fill(); x.restore(); }
      x.strokeStyle = '#f5b52e'; x.lineWidth = 1; x.lineCap = 'round'; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(2, -4, 5.5, -5.5); x.stroke(); x.lineCap = 'butt'; x.fillStyle = '#f5b52e'; for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(4.4 + i * 0.6, -6 + (i % 2) * 1.3, 0.75, 0, 7); x.fill(); } x.restore(); };
    const n = Math.round(L * 0.72 / (w * 0.62)); for (let i = 0; i < n; i++) { const k = i / (n - 1), h = lerp(L * 0.97, L * 0.30, k); flower((i % 2 ? 1 : -1) * w * (0.52 + 0.1 * R()), h, w * (0.50 - 0.16 * k), R() * 6, i % 3 === 1 ? '#f8b93c' : '#fff0dc', i % 3 === 1 ? '#c8352c' : '#ef7f86'); }
    nose('#d5302f', L * 0.12, '#f7e7c8'); rail(['#f7e7c8', 1.9], ['#d5302f', 1.3]); }
  else if (id === 'checker') { fill('#f6f1e4'); stringer(); const q = w / 4, n = Math.round(L * (side ? 0.22 : 0.36) / q); for (let j = 0; j < n; j++) for (let i = -5; i < 5; i++) if ((i + j) & 1) box('#15181c', L - (j + 1) * q, L - j * q, i * q, (i + 1) * q); box('#e23b2e', L - n * q - q * 0.7, L - n * q); nose('#e23b2e', L * 0.12, '#15181c'); rail(['#15181c', 1.2]); }
  else if (id === 'sunrise') { const h = L * 0.52; fill('#f9c64a'); x.save(); x.translate(0, h); for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i - 4) * 0.30; x.fillStyle = '#ec5a3c'; x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.cos(a - 0.075) * L, Math.sin(a - 0.075) * L); x.lineTo(Math.cos(a + 0.075) * L, Math.sin(a + 0.075) * L); x.fill(); } x.restore();
    for (const [r, c] of [[0.66, '#f9c64a'], [0.58, '#fff1cf'], [0.50, '#e23c34']]) { x.fillStyle = c; x.beginPath(); x.arc(0, h, w * r, 0, 7); x.fill(); }
    const s = w * 0.5, C = ['#1f7fa0', '#12466f', '#2a9fb0', '#0d2f55']; for (let j = 0, y = h + s * 0.3; y < L + s; j++, y += s * 0.62) for (let i = -3; i <= 3; i++) for (const [r, c] of [[1, '#fdf6e4'], [0.84, C[j % 4]], [0.52, '#fdf6e4'], [0.38, C[(j + 1) % 4]]]) { x.fillStyle = c; x.beginPath(); x.arc((i + (j % 2) / 2) * s * 1.14, y + s * 0.62, s * 0.66 * r, Math.PI, 0); x.lineTo((i + (j % 2) / 2) * s * 1.14 + s * 0.66 * r, y + s * 1.3); x.lineTo((i + (j % 2) / 2) * s * 1.14 - s * 0.66 * r, y + s * 1.3); x.fill(); }
    rail(['#fdf6e4', 1.8], ['#0d2f55', 1.2]); }
  else if (id === 'wood') { const C = ['#b9793f', '#8a4f28', '#cf9656', '#a5672f', '#74401f']; fill('#a5672f'); const n = 9, q = W * 2 / n; for (let i = 0; i < n; i++) { const c = C[Math.abs(i - 4)], u = -W + i * q; box(c, 0, L, u, u + q + 0.1); x.strokeStyle = '#3d1e0c'; for (let k = 0; k < 5; k++) { const a = u + R() * q, p = R() * 6; x.globalAlpha = 0.12 + R() * 0.2; x.lineWidth = 0.15 + R() * 0.35; x.beginPath(); for (let y = 0; y <= L; y += 6) x.lineTo(clamp(a + Math.sin(y / 31 + p) * 0.5, u, u + q), y); x.stroke(); } x.globalAlpha = 0.5; box('#3d1e0c', 0, L, u - 0.12, u + 0.12); x.globalAlpha = 1; }
    nose('#5a2d14', L * 0.13, '#f0dcae'); rail(['#f0dcae', 2.6], ['#5a2d14', 2]); }
  else { fill('#f3eee0'); stringer('#a9794c', 0.8); box('#e8533a', L * 0.16, L * 0.20); }
}
const BW = 512, BH = 1024, boardTex = new Map();   // 左半是板面、右半是板底；只留最近用過的四張
function setDesign(id) {
  const b = boardG.b, key = id + b.L; let m = boardTex.get(key); boardTex.delete(key);
  if (!m) { const c = document.createElement('canvas'); c.width = BW; c.height = BH; const x = c.getContext('2d'); for (const s of [0, 1]) { x.save(); x.beginPath(); x.rect(s * BW / 2, 0, BW / 2, BH); x.clip(); x.translate(BW * (0.25 + s / 2), 0); x.scale(0.97 * BW / 2 / (b.W * 100), BH / (b.L * 100)); paintBoard(x, b, id, s, 4); x.restore(); } m = new THREE.CanvasTexture(c); m.encoding = THREE.sRGBEncoding; m.anisotropy = 8; }
  boardTex.set(key, m); if (boardTex.size > 4) { const [k, o] = boardTex.entries().next().value; o.dispose(); boardTex.delete(k); }
  if (!boardMat.map) boardMat.needsUpdate = true; boardMat.map = m;
}
// 選單小圖：左邊板面、右邊板底，跟著目前的板型
function drawThumbs(b) {
  if (drawThumbs.b === b) return; drawThumbs.b = b;
  for (const c of document.querySelectorAll('[data-design] canvas')) { const x = c.getContext('2d'), k = (c.height - 8) / (b.L * 100), g = b.W * 50 * k + 5; x.clearRect(0, 0, c.width, c.height); for (const s of [0, 1]) { x.save(); x.translate(c.width / 2 + (s ? g : -g), 4); x.scale(k, k); outline(x, b); x.lineWidth = 2 / k; x.strokeStyle = '#00000073'; x.stroke(); x.clip(); paintBoard(x, b, c.parentNode.dataset.design, s, k * 1.5); x.restore(); } }
}
const boardMat = new THREE.MeshStandardMaterial({ roughness: 0.25, side: THREE.DoubleSide });
// 貼圖座標：板面和板底各自從正上、正下方投影；兩側板緣的點各複製一份分屬兩面，法線沿用原本算好的，接縫看不出來
function unwrapBoard(g, b, n, m) {
  const p = g.attributes.position, N = g.attributes.normal, P = [], Q = [], uv = [], ix = [], h = m / 2;
  for (let i = 0; i <= n; i++) for (const s of [0, 1]) for (let j = 0; j <= h; j++) { const k = i * m + (s * h + j) % m, z = p.getZ(k) / b.W * 0.97; P.push(p.getX(k), p.getY(k), p.getZ(k)); Q.push(N.getX(k), N.getY(k), N.getZ(k)); uv.push(s ? 0.75 - z / 2 : 0.25 + z / 2, p.getX(k) / b.L + 0.5); }
  for (let i = 0; i < n; i++) for (const s of [0, 1]) for (let j = 0; j < h; j++) { const k = i * (m + 2) + s * (h + 1) + j, q = k + m + 2; ix.push(k, k + 1, q, k + 1, q + 1, q); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(Q, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); o.setIndex(ix); return o;
}
function buildBoard(b) {
  if (boardG.b === b) return; boardG.b = b; shadowed = false; for (const o of boardG.children) o.geometry.dispose(); boardG.clear(); const n = 36, m = 10, P = [], ix = [], th = 0.06;
  for (let i = 0; i <= n; i++) { const t = 0.5 - 0.5 * Math.cos(i / n * Math.PI), x = (t - 0.5) * b.L, e = Math.abs(2 * t - 1), nose = t > 0.5;
    const hw = boardHW(b, t), ro = b.rocker * (nose ? e ** 2.4 : 0.35 * e ** 2);
    for (let j = 0; j < m; j++) { const a = j / m * Math.PI * 2, z = Math.cos(a) * hw, y = Math.sin(a); P.push(x, ro + 0.035 + y * th / 2 * (1 - 0.75 * e ** 4), z); }
    if (i < n) for (let j = 0; j < m; j++) { const k = i * m + j, k2 = i * m + (j + 1) % m; ix.push(k, k2, k + m, k2, k2 + m, k + m); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(ix); g.computeVertexNormals();
  boardG.add(new THREE.Mesh(unwrapBoard(g, b, n, m), boardMat)); setDesign(DESIGNS[opt.design] ? opt.design : 'plain');
  const fs = new THREE.Shape(); fs.moveTo(0, 0); fs.quadraticCurveTo(-0.05, -0.09, -0.12, -0.12); fs.quadraticCurveTo(-0.1, -0.05, -0.1, 0); const fg = new THREE.ExtrudeGeometry(fs, { depth: 0.006, bevelEnabled: false });
  const pos = { single: [[0, 1.5], [0.3, 0.6], [-0.3, 0.6]], '2+1': [[0, 1.25], [0.3, 0.75], [-0.3, 0.75]], thruster: [[0, 0.95], [0.32, 1], [-0.32, 1]], twin: [[0.32, 1.25], [-0.32, 1.25]] }[b.fins.split(' ')[0]];
  for (const [z, s] of pos) { const f = new THREE.Mesh(fg, ACC); f.scale.setScalar(s); f.position.set(-b.L * (z ? 0.34 : 0.43), 0.02, z * b.W); boardG.add(f); }
}
const lin = c => new THREE.Color(c).convertSRGBToLinear();   // 頂點色要自己轉成線性空間，否則會泛白
const { head, uni: hairU } = makeHead(); bodyG.add(head);   // 頭與頭髮在 character.js
const hairW = new THREE.Vector3(), hairT = new THREE.Vector3(), hairQ = new THREE.Quaternion();
// 手腳：融合球曲面只在載入時算一次（character.js），左右鏡像。手 +y 是手指、+x 是手心；腳 +x 是腳趾、腳底在 y = −0.0105
const skinMat = (rough, o) => skinFx(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, ...o }));
const limbs = makeLimbs(), part = g => { const o = new THREE.Mesh(g, limbMat); bodyG.add(o); return o; }, limbMat = skinMat(0.5);
const hF_ = part(limbs.hand), hB_ = part(mirrorZ(limbs.hand)), fF = part(limbs.foot), fB = part(mirrorZ(limbs.foot));

// 四肢、軀幹與衝浪褲：沿骨架曲線放樣的連續曲面，每幀更新約 3700 個頂點
const BODY = { torso: [37, 36], legF: [25, 16, 1], legB: [25, 16, 1], armF: [27, 16, 1], armB: [27, 16, 1], neck: [8, 16] }, SHORTS = { hipS: [13, 32], thF: [14, 22], thB: [14, 22] }, skin = {};
const ringT = (K, v) => K.w ? v - 0.06 * Math.sin(2 * Math.PI * v) : v;   // 四肢的圈數往兩端靠攏：肩、腕、踝的接合處比較細
function tubeMesh(T, material) {
  let nV = 0; const ix = [], uv = []; for (const k in T) { const [n, m, w] = T[k], c = m + 1; for (let i = 0; i < n; i++) for (let j = 0; j < c; j++) { uv.push(j / m, i / (n - 1)); if (i < n - 1 && j < m) { const a = nV + i * c + j; ix.push(a, a + 1, a + c, a + 1, a + c + 1, a + c); } } skin[k] = { o: nV, n, m, w }; nV += n * c; }
  const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(nV * 3).fill(1), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
  const o = new THREE.Mesh(g, material); o.frustumCulled = false; bodyG.add(o); for (const k in T) skin[k].g = g; return o;
}
const bodyMesh = tubeMesh(BODY, skinMat(0.46));
// 肌肉起伏：t 由骨盆 (0) 到肩 (1)，an 是繞身體的角度，正面 = −90°。回傳半徑的增減（公尺）
const g2 = (v, c, w) => Math.exp(-(((v - c) / w) ** 2)), angd = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b)), FRONT = -Math.PI / 2;
function muscle(t, an) {
  const f = angd(an, FRONT), b = angd(an, -FRONT), af = Math.abs(f), ab = Math.abs(b); let d = 0;
  d += 0.012 * g2(t, 0.735, 0.075) * g2(af, 0.62, 0.42) - 0.005 * g2(t, 0.645, 0.024) * smooth(1.25, 0.5, af);          // 胸肌與下緣
  d -= 0.005 * g2(af, 0, 0.10) * smooth(0.28, 0.4, t) * smooth(0.86, 0.76, t);                                             // 中線
  for (const y of [0.40, 0.49, 0.575]) d -= 0.0030 * g2(t, y, 0.016) * smooth(0.62, 0.3, af);                              // 腹肌橫紋
  d += 0.0040 * g2(af, 0.28, 0.2) * smooth(0.32, 0.4, t) * smooth(0.64, 0.56, t);
  d -= 0.004 * g2(af, 0.62, 0.12) * smooth(0.30, 0.38, t) * smooth(0.62, 0.52, t);
  // 背：脊溝從腰到肩胛之間、肩胛骨斜向外、下緣有一道淺凹；兩側豎脊肌往腰收
  const sb = ab - lerp(0.78, 0.46, smooth(0.62, 0.84, t));
  d += 0.0095 * g2(t, 0.735, 0.085) * g2(sb, 0, 0.27) - 0.0035 * g2(t, 0.625, 0.03) * g2(ab, 0.75, 0.3) - 0.0085 * g2(ab, 0, 0.13) * smooth(0.22, 0.36, t) * smooth(0.93, 0.76, t) + 0.0055 * g2(ab, 0.30, 0.17) * g2(t, 0.42, 0.17);
  return d + 0.009 * g2(t, 0.66, 0.11) * g2(af, 1.55, 0.36);                                                                // 背闊肌
}
// 四肢的起伏：+90° 是手肘／膝蓋那一側，−90° 是二頭肌／小腿肚那一側
const armM = (t, an) => { const o = Math.abs(angd(an, -FRONT)), i = Math.abs(angd(an, FRONT)); return 0.0065 * g2(t, 0.28, 0.075) * g2(i, 0, 0.75) + 0.005 * g2(t, 0.24, 0.08) * g2(o, 0.3, 0.6) + 0.0045 * g2(t, 0.505, 0.028) * g2(o, 0, 0.5) - 0.003 * g2(t, 0.5, 0.04) * g2(i, 0, 0.7) + 0.004 * g2(t, 0.63, 0.07) * g2(i, 0.5, 0.7); };
const legM = (t, an) => { const o = Math.abs(angd(an, -FRONT)), i = Math.abs(angd(an, FRONT)); return 0.0075 * g2(t, 0.50, 0.034) * g2(o, 0, 0.55) - 0.0035 * g2(t, 0.435, 0.03) * g2(o, 0, 0.6) + 0.006 * g2(t, 0.38, 0.05) * g2(o, 0.75, 0.4) + 0.013 * g2(t, 0.655, 0.085) * g2(i, 0.15, 0.85) - 0.005 * g2(t, 0.505, 0.04) * g2(i, 0, 0.6) - 0.004 * g2(t, 0.75, 0.16) * g2(o, 0.35, 0.3) + 0.004 * g2(t, 0.94, 0.05) * g2(i, 0, 0.35); };
// 褲管的布料皺褶
const foldM = (t, an) => smooth(0.05, 0.3, t) * (0.0028 * Math.sin(an * 3 + t * 16) + 0.0018 * Math.sin(an * 5 - t * 24 + 1));
// 膚色：凹處深一點、凸處被曬得亮一點；肩膀與背曬得最深，褲頭上緣露出一圈沒曬到的皮膚；手肘、膝蓋偏紅
{ const base = lin(SKIN), dk = lin(0x7d4528), rosy = lin(0xb0603f), pale = lin(0xcf9a70), tan = lin(0x9c5f38), put = (k, f) => { const { o, n, m, g } = skin[k]; for (let i = 0; i < n; i++) for (let j = 0; j <= m; j++) { const c = f(ringT(skin[k], i / (n - 1)), j / m * Math.PI * 2); g.attributes.color.setXYZ(o + i * (m + 1) + j, c.r, c.g, c.b); } };
  const mixc = (a, b, k) => new THREE.Color().lerpColors(a, b, clamp(k, 0, 1)), ao = (c, d) => d < 0 ? mixc(c, dk, Math.min(0.5, -d * 80)) : mixc(c, pale, Math.min(0.22, d * 18));
  put('torso', (t, an) => { const af = Math.abs(angd(an, FRONT)); let c = mixc(base, tan, 0.5 * smooth(0.60, 0.80, t) * Math.max(smooth(0.35, 0.95, af), smooth(0.72, 0.84, t)) + 0.1 * Math.sin(an * 3 + t * 9)); c = mixc(c, pale, 0.5 * smooth(0.365, 0.335, t)); return mixc(ao(c, muscle(t, an)), lin(0x6b3626), 0.8 * smooth(0.075, 0.035, Math.hypot((t - 0.70) * 1.9, af - 0.66))); });
  for (const k of ['legF', 'legB']) put(k, (t, an) => mixc(mixc(ao(base, legM(t, an)), pale, 0.45 * smooth(0.42, 0.34, t)), rosy, 0.4 * g2(t, 0.5, 0.04) * smooth(1.2, 0.3, Math.abs(angd(an, -FRONT)))));
  for (const k of ['armF', 'armB']) put(k, (t, an) => mixc(ao(mixc(base, tan, 0.5 * smooth(0.3, 0.1, t) + 0.3 * smooth(0.55, 0.8, t)), armM(t, an)), rosy, 0.4 * g2(t, 0.5, 0.035) * smooth(1, 0.2, Math.abs(angd(an, -FRONT))))); put('neck', t => mixc(mixc(base, tan, 0.5), dk, 0.3 * smooth(0.45, 1, t))); }

// 衝浪褲花色：畫在 canvas 上的可拼接布料
const PRINTS = { hibiscus: '扶桑花', palm: '棕櫚葉', stripe: '復古條紋', wave: '海浪紋' };
function printCanvas(id) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); let sd = 5; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const wrap = (px, py, s, a, f) => { for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) { x.save(); x.translate(px + ox, py + oy); x.rotate(a); x.scale(s, s); f(); x.restore(); } };
  const leaf = (l, w, col) => { x.fillStyle = col; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(w, -l / 2, 0, -l); x.quadraticCurveTo(-w, -l / 2, 0, 0); x.fill(); };
  const palm = col => { for (let i = -5; i <= 5; i++) { x.save(); x.rotate(i * 0.27); leaf(78 - Math.abs(i) * 5, 9, col); x.restore(); } };
  const flower = (a, b) => { for (let i = 0; i < 5; i++) { x.save(); x.rotate(i * 1.2566); x.fillStyle = a; x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(-42, -22, -34, -72, -8, -66); x.quadraticCurveTo(0, -58, 8, -66); x.bezierCurveTo(34, -72, 42, -22, 0, 0); x.fill(); x.strokeStyle = b; x.lineWidth = 3; for (const k of [-0.22, 0, 0.22]) { x.beginPath(); x.moveTo(0, -6); x.quadraticCurveTo(k * 60, -28, k * 90, -46); x.stroke(); } x.restore(); } x.fillStyle = b; x.beginPath(); x.arc(0, 0, 9, 0, 7); x.fill(); x.strokeStyle = '#f7c948'; x.lineWidth = 5; x.lineCap = 'round'; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(14, -18, 34, -30); x.stroke(); x.fillStyle = '#f7c948'; for (let i = 0; i < 5; i++) { x.beginPath(); x.arc(30 + (i % 3) * 5, -34 + i * 3, 3.6, 0, 7); x.fill(); } };
  if (id === 'hibiscus') { x.fillStyle = '#0d5c74'; x.fillRect(0, 0, 512, 512); const S = [[110, 120], [370, 70], [250, 300], [470, 340], [90, 420]]; for (const [a, b] of S) for (let i = 0; i < 3; i++) wrap(a, b, 1.15, i * 2.1 + a, () => { x.translate(0, -30); leaf(92, 26, i % 2 ? '#1f8f7e' : '#0a4458'); }); S.forEach(([a, b], i) => wrap(a, b, 1.12, i * 1.7, () => flower(i % 2 ? '#ffe9d6' : '#f2583e', i % 2 ? '#f2583e' : '#9c2a20'))); }
  else if (id === 'palm') { x.fillStyle = '#f3ead6'; x.fillRect(0, 0, 512, 512); const C = ['#17594a', '#2f8a6b', '#e8836b', '#0e4238']; for (let i = 0; i < 15; i++) wrap(R() * 512, R() * 512, 1.3 + R() * 0.7, R() * 6.28, () => palm(C[i % 4])); }
  else if (id === 'stripe') { let y = 0; for (const [h, col] of [[92, '#f2b84b'], [20, '#f8efdc'], [64, '#e2553c'], [20, '#f8efdc'], [92, '#134a63'], [18, '#f8efdc'], [44, '#f2b84b'], [18, '#f8efdc'], [64, '#e2553c'], [80, '#134a63']]) { x.fillStyle = col; x.fillRect(0, y, 512, h); y += h; } }
  else { x.fillStyle = '#123a5c'; x.fillRect(0, 0, 512, 512); for (let r = 0; r < 8; r++) for (let q = -1; q < 5; q++) for (let k = 4; k > 0; k--) { x.fillStyle = ['#f6efe0', '#2c86a6', '#f6efe0', '#ef6a4c'][k - 1]; x.beginPath(); x.arc(q * 128 + (r % 2 ? 64 : 0) + 64, r * 64 + 64, k * 15, Math.PI, 0); x.fill(); } }
  x.globalAlpha = 0.05; for (let i = 0; i < 512; i += 4) { x.fillStyle = i % 8 ? '#000' : '#fff'; x.fillRect(i, 0, 2, 512); x.fillRect(0, i, 512, 2); } return c;
}
const cloth = {}; const shortsMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide }), shortsMesh = tubeMesh(SHORTS, shortsMat);
function setShorts(id) { if (!cloth[id]) { const m = cloth[id] = new THREE.CanvasTexture(printCanvas(id)); m.encoding = THREE.sRGBEncoding; m.wrapS = m.wrapT = THREE.RepeatWrapping; m.anisotropy = 4; } shortsMat.map = cloth[id]; shortsMat.needsUpdate = true; }
{ const a = shortsMesh.geometry.attributes, put = (k, u, v0, v1) => { const { o, n, m } = skin[k]; for (let i = 0; i < n; i++) for (let j = 0; j <= m; j++) { const q = o + i * (m + 1) + j, t = i / (n - 1); a.uv.setXY(q, j / m * u, lerp(v0, v1, t)); const d = k === 'hipS' ? (t > 0.99 ? 0.3 : t > 0.82 ? 0.5 : t > 0.74 ? 0.72 : 1) : t > 0.97 ? 0.28 : t > 0.83 ? 0.86 : t > 0.75 ? 0.6 : 1; a.color.setXYZ(q, d, d, d); } }; put('hipS', 2, 0, 0.42); put('thF', 1, 0.9, 0.2); put('thB', 1, 0.6, -0.1); }
const prof = (a, t) => { const x = t * (a.length - 1), i = Math.min(a.length - 2, x | 0), f = x - i, s = f * f * (3 - 2 * f); return a[i] + (a[i + 1] - a[i]) * s; };
const spline = (P, t, o = [0, 0, 0]) => { const n = P.length - 1, x = clamp(t, 0, 0.99999) * n, i = x | 0, f = x - i, a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n, i + 2)]; for (let k = 0; k < 3; k++) o[k] = 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f); return o; };
// side：截面長軸方向（向量，或隨 t 變化的函式）；W、D：長軸與短軸半徑。每幀算 140 圈，所以全用固定的暫存陣列，不產生垃圾
const tC = [0, 0, 0], tA_ = [0, 0, 0], tB_ = [0, 0, 0], tS = [0, 0, 0];
function tube(k, path, side, W, D, t0 = 0, t1 = 1, fat, bump) {
  const K = skin[k], { o, n, m, g } = K;
  if (!K.cs) { K.cs = Array.from({ length: m + 1 }, (_, j) => [Math.cos(j / m * Math.PI * 2), Math.sin(j / m * Math.PI * 2)]); K.B = new Float32Array(n * (m + 1) * 3); K.R = new Float32Array(n * 14);   // 肌肉起伏是固定的，只算一次
    if (bump) for (let i = 0; i < n; i++) for (let j = 0; j <= m; j++) { const t = lerp(t0, t1, ringT(K, i / (n - 1))), an = j / m * Math.PI * 2; K.B.set([bump(t, an), (bump(t, an + 0.06) - bump(t, an - 0.06)) / 0.12, (bump(t + 0.02, an) - bump(t - 0.02, an)) / 0.022], (i * (m + 1) + j) * 3); } }
  const pos = g.attributes.position.array, nor = g.attributes.normal.array, Q = K.R;
  for (let i = 0; i < n; i++) {
    const v0 = ringT(K, i / (n - 1)), t = lerp(t0, t1, v0), ta = Math.max(0, t - 0.03), tb = Math.min(1, t + 0.03), c = path(t, tC), a = path(ta, tA_), b = path(tb, tB_), s = typeof side === 'function' ? side(t, tS) : side;
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2], l = 1 / (Math.hypot(tx, ty, tz) || 1); tx *= l; ty *= l; tz *= l; const wS = (prof(W, tb) - prof(W, ta)) * l, dS = (prof(D, tb) - prof(D, ta)) * l;   // 粗細變化的斜率，法線要跟著傾
    const k = s[0] * tx + s[1] * ty + s[2] * tz; let sx = s[0] - tx * k, sy = s[1] - ty * k, sz = s[2] - tz * k; l = 1 / (Math.hypot(sx, sy, sz) || 1); sx *= l; sy *= l; sz *= l;
    const ex = ty * sz - tz * sy, ey = tz * sx - tx * sz, ez = tx * sy - ty * sx, f = fat ? fat(v0) : 0, w = prof(W, t) + f, d = prof(D, t) + f, r0 = i * 14; Q[r0] = c[0]; Q[r0 + 1] = c[1]; Q[r0 + 2] = c[2]; Q[r0 + 3] = tx; Q[r0 + 4] = ty; Q[r0 + 5] = tz; Q[r0 + 6] = sx; Q[r0 + 7] = sy; Q[r0 + 8] = sz; Q[r0 + 9] = ex; Q[r0 + 10] = ey; Q[r0 + 11] = ez; Q[r0 + 12] = w; Q[r0 + 13] = d;
    for (let j = 0; j <= m; j++) { const x = K.cs[j][0], y = K.cs[j][1], z = (i * (m + 1) + j) * 3, q = o * 3 + z, B = K.B[z], dB = K.B[z + 1] / w, dT = K.B[z + 2] * 0.8 + x * x * wS * d / w + y * y * dS, p = x * (w + B), r = y * (d + B), ns = x * d / w + y * dB, ne = y - x * dB;
      pos[q] = c[0] + sx * p + ex * r; pos[q + 1] = c[1] + sy * p + ey * r; pos[q + 2] = c[2] + sz * p + ez * r;
      nor[q] = sx * ns + ex * ne - tx * dT; nor[q + 1] = sy * ns + ey * ne - ty * dT; nor[q + 2] = sz * ns + ez * ne - tz * dT; }
  }
}
// 接縫融合：兩條曲面相交的地方照「平滑聯集」往外長一道圓角，兩邊法線在交界處相同，腋下和肩膀才看不到接縫
// near_：點到另一條曲面（第 b0–b1 圈）的距離，nE = 法線，nT = 落在該曲面的位置 0–1
// 每幀要算幾千次，所以手動展開：不配置物件、不用慢的 Math.hypot
const nE = new Float64Array(3), sqrt = Math.sqrt, side_ = (Q, i, x, y, z) => { const r = i * 14; return (x - Q[r]) * Q[r + 3] + (y - Q[r + 1]) * Q[r + 4] + (z - Q[r + 2]) * Q[r + 5]; }; let nT = 0;
function near_(K, b0, b1, x, y, z, max) {
  const Q = K.R, B = K.B;
  // 從上一個頂點落在的那一圈開始往前後走，相鄰頂點通常一兩步就到；走出兩端時當成圓頭
  let i = K.at > b0 && K.at <= b1 ? K.at : b1, p0 = side_(Q, i - 1, x, y, z), h1 = side_(Q, i, x, y, z), ax = 0, f = 0;
  for (let n = 0; n < 24; n++) { if (p0 < 0) { if (i === b0 + 1) { ax = p0; break; } i--; h1 = p0; p0 = side_(Q, i - 1, x, y, z); if (p0 >= 0) { f = p0 / (p0 - h1); break; } } else if (h1 > 0) { if (i === b1) { ax = h1; f = 1; break; } i++; p0 = h1; h1 = side_(Q, i, x, y, z); } else { f = p0 / (p0 - h1 || 1); break; } }
  K.at = i; const r = i * 14, a = r - 14, k = 1 - f, X = x - Q[a] * k - Q[r] * f, Y_ = y - Q[a + 1] * k - Q[r + 1] * f, Z = z - Q[a + 2] * k - Q[r + 2] * f, w = Q[a + 12] * k + Q[r + 12] * f, d = Q[a + 13] * k + Q[r + 13] * f, lim = Math.max(w, d) + max + 0.03, l2 = X * X + Y_ * Y_ + Z * Z; if (l2 - ax * ax > lim * lim || ax > max || ax < -max) return 9;
  const sx = Q[a + 6] * k + Q[r + 6] * f, sy = Q[a + 7] * k + Q[r + 7] * f, sz = Q[a + 8] * k + Q[r + 8] * f, ex = Q[a + 9] * k + Q[r + 9] * f, ey = Q[a + 10] * k + Q[r + 10] * f, ez = Q[a + 11] * k + Q[r + 11] * f;
  const u = (X * sx + Y_ * sy + Z * sz) / w, v = (X * ex + Y_ * ey + Z * ez) / d, q = sqrt(u * u + v * v); if ((q - 1) * Math.min(w, d) > max + 0.03) return 9;
  const g = sqrt(u * u / (w * w) + v * v / (d * d)) || 1e-6; let sl = 0; if (!ax) { const A = Q[r] - Q[a], C = Q[r + 1] - Q[a + 1], E = Q[r + 2] - Q[a + 2]; sl = (Q[r + 12] + Q[r + 13] - Q[a + 12] - Q[a + 13]) / 2 / (sqrt(A * A + C * C + E * E) || 1); }
  const c = 1 / sqrt(1 + sl * sl); let e = (q < 1e-4 ? -Math.min(w, d) : q * (q - 1) / g) * c;
  if (B) { const m = K.m; let j = Math.atan2(v, u) / (2 * Math.PI); j = (j < 0 ? j + 1 : j) * m; const j0 = Math.min(j | 0, m - 1), o = ((i - 1) * (m + 1) + j0) * 3, o1 = o + (m + 1) * 3, t = j - j0, e0 = B[o] + (B[o + 3] - B[o]) * t, e1 = B[o1] + (B[o1 + 3] - B[o1]) * t; e -= (e0 + (e1 - e0) * f) * c; }
  let p = u / w / g * c, o = v / d / g * c, s = -sl * c; if (ax) { const k = Math.max(e, 0), l = sqrt(k * k + ax * ax); p *= k / l; o *= k / l; s = ax / l; e = l; }
  nT = (i - 1 + f) / (K.n - 1); nE[0] = sx * p + ex * o + Q[r + 3] * s; nE[1] = sy * p + ey * o + Q[r + 4] * s; nE[2] = sz * p + ez * o + Q[r + 5] * s; return e;
}
// ka 的第 a0–a1 圈往 kb 融合；fillet(t) 是圓角大小，t 取自四肢那一側（own：四肢是 ka）；far2：離接點太遠的點直接跳過
function weld(ka, a0, a1, kb, b0, b1, own, fillet, far2) {
  const A = skin[ka], B = skin[kb], pos = A.g.attributes.position.array, nor = A.g.attributes.normal.array, c = (b0 + Math.round((b1 - b0) * 0.35)) * 14, Q = B.R, max = fillet(0);
  for (let i = a0; i <= a1; i++) { const kA = own ? fillet(ringT(A, i / (A.n - 1))) : 0; if (own && kA < 1e-3) continue; for (let j = 0, q = (A.o + i * (A.m + 1)) * 3; j <= A.m; j++, q += 3) {
    const x = pos[q], y = pos[q + 1], z = pos[q + 2]; if (!own) { const X = x - Q[c], Y_ = y - Q[c + 1], Z = z - Q[c + 2]; if (X * X + Y_ * Y_ + Z * Z > far2) continue; }
    if (own) B.at = 30; const b = near_(B, b0, b1, x, y, z, max); if (b >= max) continue; const k = own ? kA : fillet(ringT(B, nT)); if (Math.abs(b) >= k) continue;
    blend_(pos, nor, q, x, y, z, nor[q], nor[q + 1], nor[q + 2], nE[0], nE[1], nE[2], b, k);
  } }
}
// 頂點 i 沿兩邊法線的混合方向推出去，並寫回混合後的法線
function blend_(P, N, i, x, y, z, a, e, f, nx, ny, nz, b, k) {
  const h = 1 - Math.abs(b) / k, m = 0.5 - 0.5 * b / k, l = (1 - m) / (sqrt(a * a + e * e + f * f) || 1); nx = a * l + nx * m; ny = e * l + ny * m; nz = f * l + nz * m;
  const L = sqrt(nx * nx + ny * ny + nz * nz) || 1, d = h * h * k / 4 / Math.max(L, 0.6) / L; P[i] = x + nx * d; P[i + 1] = y + ny * d; P[i + 2] = z + nz * d; N[i] = nx / L; N[i + 1] = ny / L; N[i + 2] = nz / L;
}
// 腳踝：小腿末端幾圈和腳背、腳跟互相融合。把小腿的骨架轉進腳的座標，腳只有踝附近的頂點會動
const ftQ = new THREE.Quaternion(), ftV = new THREE.Vector3(), LEG0 = 16;
function weldFoot(k, o, sg) {
  const A = skin[k], g = o.geometry, P = g.attributes.position, N = g.attributes.normal, n = A.n - LEG0, fil = r => 0.05 * clamp((n - 1 - r) / 1.6, 0.02, 1);   // 小腿末端收在腳裡面，那附近不融合
  if (!o.userData.ix) { const ix = [], fade = []; for (let i = 0; i < P.count; i++) { const l = Math.hypot(P.getX(i), P.getY(i) - 0.045, P.getZ(i)); if (l < 0.11 && P.getY(i) > 0.008 && P.getX(i) < 0.09) { ix.push(i); fade.push(smooth(0.11, 0.08, l)); } } o.userData = { ix, fade, P0: P.array.slice(), N0: N.array.slice(), K: { n, R: new Float32Array(n * 14) } }; }
  const { ix, fade, P0, N0, K } = o.userData, q = ftQ.copy(o.quaternion).invert(), R = K.R, pa = P.array, na = N.array, c = o.position;
  for (let i = 0; i < n; i++) { const s = (i + LEG0) * 14, d = i * 14; for (let j = 0; j < 12; j += 3) { ftV.set(A.R[s + j] - (j ? 0 : c.x), A.R[s + j + 1] - (j ? 0 : c.y), A.R[s + j + 2] - (j ? 0 : c.z)).applyQuaternion(q); R[d + j] = ftV.x; R[d + j + 1] = ftV.y; R[d + j + 2] = ftV.z; } R[d + 12] = A.R[s + 12]; R[d + 13] = A.R[s + 13]; }
  for (let j = 0; j < ix.length; j++) {
    const i = ix[j] * 3, x = P0[i], y = P0[i + 1], z = P0[i + 2], b = near_(K, 0, n - 1, x, y, z, 0.05), f = fil(nT * (n - 1)) * fade[j];
    if (b < f && b > -f) blend_(pa, na, i, x, y, z, N0[i], N0[i + 1], N0[i + 2], nE[0], nE[1], nE[2], b, f); else { pa[i] = x; pa[i + 1] = y; pa[i + 2] = z; na[i] = N0[i]; na[i + 1] = N0[i + 1]; na[i + 2] = N0[i + 2]; }
  }
  P.needsUpdate = N.needsUpdate = true; const pos = A.g.attributes.position.array, nor = A.g.attributes.normal.array;
  for (let i = LEG0 * (A.m + 1); i < A.n * (A.m + 1); i++) {
    const r = (A.o + i) * 3, f = fil((i / (A.m + 1) | 0) - LEG0); ftV.set(pos[r] - c.x, pos[r + 1] - c.y, pos[r + 2] - c.z); if (ftV.lengthSq() > 0.03) continue; const { x, y, z } = ftV.applyQuaternion(q), b = limbs.ankle(x, y, z * sg, nE); if (b >= f || b <= -f) continue;
    ftV.set(nor[r], nor[r + 1], nor[r + 2]).applyQuaternion(q); blend_(pos, nor, r, x, y, z, ftV.x, ftV.y, ftV.z, nE[0], nE[1], nE[2] * sg, b, f);
    ftV.set(pos[r], pos[r + 1], pos[r + 2]).applyQuaternion(o.quaternion).add(c).toArray(pos, r); ftV.set(nor[r], nor[r + 1], nor[r + 2]).applyQuaternion(o.quaternion).toArray(nor, r);
  }
}
const filA = t => 0.075 * smooth(0.36, 0.13, t), filL = t => 0.055 * smooth(0.60, 0.20, t), filN = t => 0.07 * smooth(0.8, 0.35, t);
// 兩段骨頭在關節處以小圓角過渡
const bend = (a, j, b) => { const p = lerpA(j, a, 0.16), q = lerpA(j, b, 0.16); const c = [0, 0, 0], d = [0, 0, 0]; return (t, o) => { if (t < 0.42) return lerpA(a, p, t / 0.42, o); if (t > 0.58) return lerpA(q, b, (t - 0.58) / 0.42, o); const u = (t - 0.42) / 0.16; return lerpA(lerpA(p, j, u, c), lerpA(j, q, u, d), u, o); }; };
const Y = new THREE.Vector3(0, 1, 0);
const lerpA = (a, b, k, o = [0, 0, 0]) => { o[0] = a[0] + (b[0] - a[0]) * k; o[1] = a[1] + (b[1] - a[1]) * k; o[2] = a[2] + (b[2] - a[2]) * k; return o; };
// 臨界阻尼彈簧：追目標但速度連續，不會突跳；目標本身以 gv 移動時不落後。用解析解，dt 多大都穩定
const sprung = (o, goal, w, dt, gv = 0) => { const e = o.x - goal + gv * dt, r = o.v - gv, j = r + w * e, q = Math.exp(-w * dt); o.x = goal + (e + j * dt) * q; o.v = gv + (r - w * j * dt) * q; return o.x; };
const basisQ = (x, y) => { const X = norm(x), Z = norm(cross(X, y)), Y_ = cross(Z, X); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(X), V3(Y_), V3(Z))); };
function ik(a, b, l1, l2, pole) { const d = add(b, a, -1), L = Math.min(Surf.len(d), (l1 + l2) * 0.999), u = norm(d), x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), q = norm(add(pole, u, -dot(pole, u))); return add(add(a, u, x), q, h); }
let T = 0, calmT = 0, last_ = { lean: 0, weight: 0, crouch: false, paddle: false, pop: false, step: 0, hand: false };
// 各種身體風格的權重 (0–1)：由物理狀態決定，逐格平滑過渡
const sty = { nose: 0, knee: 0, arch: 0, bottom: 0, snap: 0, tube: 0, hand: 0, air: 0, walk: 0, carve: 0, low: 0, idle: 0, front: 0 }, styS = {}; for (const k in sty) styS[k] = { x: 0, v: 0 };
// 欠阻尼彈簧 (z < 1 會稍微甩過頭再回來)，解析解，結果和幀率無關
const swing = (o, goal, w, z, dt) => { const e = o.x - goal, wd = w * Math.sqrt(1 - z * z), q = Math.exp(-z * w * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt) / wd, v = o.v; o.x = goal + q * (e * c + (v + z * w * e) * s); o.v = q * (v * c - (z * w * v + w * w * e) * s); return o.x; };
// pumpK：正在 pump 的程度；pumpA：-1 蹲縮收手 → +1 蹬直甩手。chop：浪面顛簸由膝蓋吸收；bal：轉向時兩手一高一低抓平衡
const life = { k: { x: 0, v: 0 }, a: { x: 0, v: 0 }, g: { x: 1, v: 0 }, g0: { x: 1, v: 0 }, b: { x: 0, v: 0 } }, armS = Array.from({ length: 6 }, () => ({ x: 0, v: 0 })), armC = [0, 0, 0]; let pumpK = 0, pumpA = 0, pumpN = 0, pumpT = 0, pumpG = { x: 1, v: 0 }, chop = 0, bal = 0, armSim = null;
const wob = (f, p) => (Math.sin(T * f + p) + 0.6 * Math.sin(T * f * 1.618 + p * 2.3) + 0.4 * Math.sin(T * f * 2.71 + p * 3.1)) / 2;   // 頻率互不成整數比，不會看出重複
const whipS = { x: 0, v: 0 }, rollS = { x: 0, v: 0 }; let whipK = 0;   // 浪頂甩尾的程度 0–1：板頭翹起、肩膀先轉、鏡頭微傾
function styles(sim, dt) {
  whipK = clamp(sprung(whipS, sim.end || !sim.contact ? 0 : sim.whip || 0, sim.whip ? 20 : 9, dt), 0, 1);
  const L = sim.b.L, H = sim.u * sim.w.kf, fp = sim.fp || 0, on = sim.state === 'stand', land = sim.contact, wt = last_.weight || 0;
  const calm = on && land && Math.abs(sim.om) < 0.45 && Math.abs(sim.lean) < 0.35 && sim.h < 0.1 && fp < 0.4 && !sim.inTube && !(sim.hand > 0.2) && Math.abs(wt) < 0.3;
  calmT = calm ? calmT + dt : 0;
  const knee = on && land && L > 2.5 && fp < 0.1 && wt < -0.3 && Math.abs(sim.lean) > 0.2 ? 1 : 0;
  const Tu = sim.w.frame(sim.u, sim.p[2]).Tu, pumpOn = on && land && !sim.end && sim.flips > 1 && !sim.inTube;
  pumpK = clamp(sprung(life.k, pumpOn ? (L > 2.5 ? 0.6 : 1) * (1 - 0.8 * whipK) * (1 - sty.walk) : 0, pumpOn ? 9 : 5, dt), 0, 1);
  pumpA = sprung(life.a, clamp((dot(sim.v, Tu) - 0.12 * sim.om * (sim.Vr || 0)) / 1.5, -1, 1), 20, dt);   // 用轉速預判，手比腿早一點點動
  pumpT += dt; if (sim.flips !== pumpN) { if (sim.flips > 1) pumpG.goal = lerp(1.6, 0.95, smooth(0.28, 0.55, pumpT)); pumpN = sim.flips; pumpT = 0; } sprung(pumpG, pumpG.goal || 1, 6, dt);   // 節奏快時彈簧跟不滿，目標放大一點，手的行程才不會縮水
  chop = clamp((sprung(life.g, on && land ? sim.g : 1, 11, dt) - sprung(life.g0, on && land ? sim.g : 1, 1.6, dt)) * 0.16, -0.03, 0.14);
  bal = swing(life.b, on && land ? clamp(sim.om, -3, 3) * 0.05 : 0, 7, 0.32, dt);
  const goal = { nose: on ? smooth(0.55, 0.88, fp) : 0, knee, arch: L > 2.1 && calmT > 1.8 ? 1 : 0, air: on && !land && sim.airT > 0.08 ? 1 : 0, tube: on && sim.inTube ? 1 : 0, hand: on ? sim.hand || 0 : 0,
    bottom: on && land && !knee ? smooth(0.3, 0.7, sim.lean) * smooth(1, 1.4, H) : 0, snap: on && land && !knee ? smooth(0.3, 0.7, -sim.lean) : 0,
    carve: on && land && !knee ? smooth(0.3, 0.65, -sim.lean) * smooth(62, 98, Math.atan2(dot(sim.f, Tu), sim.f[2]) * 57.3) : 0, low: on && land ? smooth(0.12, 0.34, sim.h) * smooth(0.75, 0.35, Math.abs(sim.lean)) : 0,
    walk: on && land && sim.b.steps && fp > 0.004 ? (Math.abs(fp - sim.b.steps[sim.step_]) > 0.004 ? 1 : lerp(0.6, 1, smooth(0.2, 0.4, fp))) : 0,
    idle: on && land && !sim.end ? 1 : 0, front: on && land && sim.b.steps ? smooth(0.15, 0.4, fp) : 0 };   // idle：平穩滑行時的平衡小動作；front：站在長板中前段
  if (airP.on > 0.02) for (const k of ['bottom', 'snap', 'carve']) goal[k] *= (1 - airP.on) ** 2;   // 剛落水：先站穩，再擺下一個轉彎的姿勢
  for (const k of ['bottom', 'snap', 'carve']) { goal[k] *= (1 - 0.8 * pumpK) * (1 - goal.front); goal.idle *= 1 - goal[k]; }   // pump 時手腳照 pump 的節奏走，不要每一下都擺出大轉彎；站在長板前段本來就轉不太動，也不擺
  goal.idle *= (1 - pumpK) * (1 - airP.on) * (1 - 0.65 * Math.max(goal.low, goal.tube)) * (1 - 0.5 * goal.nose) * (goal.walk && Math.abs(fp - sim.b.steps[sim.step_]) > 0.004 ? 0.15 : 1);
  for (const k in sty) sty[k] = clamp(sprung(styS[k], goal[k], k === 'arch' || k === 'idle' ? 4.4 : k === 'air' ? 22 : k === 'walk' ? 15 : k === 'snap' ? 14 + 10 * whipK : 14, dt), 0, 1);
}
// Air 的姿勢參數，全部走彈簧：起跳先蹬直 → 騰空縮腿 → 落地前伸腿去接 → 觸水壓低。air reverse 時頭和肩先轉、板子隨後跟上
const AS = {}, airP = {}; for (const k of ['pitch', 'roll', 'twist', 'look', 'legs', 'on', 'rev', 'grab']) { AS[k] = { x: 0, v: 0 }; airP[k] = 0; }
let landN = null, wasN = [0, 1, 0], landed = 9, camF = [0, 0, 1], camFk = 1;
function airPose(sim, dt) {
  const on = sim.state === 'stand' && !sim.end, A = sim.air_, R = on ? sim.rev : null, air = on && !sim.contact && sim.airT > 0.02, t = sim.airT, left = A && A.left != null ? A.left : 0.4;
  landed = air ? (t > 0.12 ? 0 : 9) : landed + dt;   // 太小的彈跳不當成落地
  const near = air ? smooth(0.32, 0.06, left) : 0, catchW = air ? 0 : smooth(0.6, 0.12, landed);
  const rem = !R ? 0 : R.slide ? R.left : Math.max(0, R.goal - Math.abs(sim.spin)) + Math.PI, d = R ? R.dir : 0;                 // 板頭離前進方向還差多少
  const goal = { pitch: air ? lerp(lerp(0.62, 0.06, smooth(0.12, 0.45, t)), R ? 0.2 : 0.03, near) : R ? 0.08 * smooth(0.3, 0, R.t) : 0,   // 蹬板尾：板頭先翹起；轉過 180° 後板尾先落水
    roll: d * (air ? 0.34 * smooth(0, 0.3, t) * (1 - 0.6 * near) : 0.10), twist: d * Math.min(0.85, rem * 0.5), look: d * Math.min(1.35, rem), on: air || R ? 1 : catchW, rev: R ? 1 : 0, grab: air && !R && t > 0.25 && left > 0.25 ? 1 : 0,
    legs: air ? lerp(lerp(-0.1, 0.72, smooth(0.08, 0.3, t)), 0.4, near) : R ? lerp(0.95, 0.5, smooth(0.15, 0.6, R.t)) : 0.9 * catchW };
  const w = { pitch: 14, roll: 11, twist: 13, look: 15, legs: 17, on: air ? 12 : 9, rev: air ? 11 : 7, grab: 12 };
  for (const k in goal) airP[k] = sprung(AS[k], goal[k], w[k], dt); airP.on = clamp(airP.on, 0, 1); airP.rev = clamp(airP.rev, 0, 1); airP.grab = clamp(airP.grab, 0, 1);
}
const upS = [0, 1, 0].map(x => ({ x, v: 0 }));   // 換邊時身體傾斜要有過程
// 走板的落腳表：每一格是 [前腳 x, 後腳 x, 前腳 z, 後腳 z, 前腳角度, 後腳角度]。後腳的下一個落點都在前腳的前面，才會真的交叉
const walkT = {}, walkX = { x: 0, v: 0 }, walkY = { x: 0, v: 0 };
function footing(b) {
  if (walkT.b === b) return walkT.t; const L = b.L, st = b.steps || [0], t = []; let F = 0, B = 0;
  st.forEach((s, i) => { const x = lerp(-L / 2 + 0.73, L / 2 - 0.1, s), ten = s > 0.95, five = s > 0.8;
    if (!i) t.push([F = x + 0.33, B = x - 0.33, 0.02, 0, 0.9, 1.4]);
    else { B = ten ? L / 2 - 0.13 : Math.max(F + 0.10, x - 0.16); F = five ? L / 2 - 0.13 : Math.max(B + 0.30, x + 0.16); t.push([F, B, ten ? -0.075 : -0.06, ten ? 0.075 : 0.08, ten ? 0.08 : five ? 0.3 : 0.75, ten ? 0.12 : 0.9]); } });
  walkT.b = b; return walkT.t = t;
}
// 趴板划水：手的路徑 [相位, x, y, 離板緣]。0 入水 → 0.6 出水，其餘在空中回手；x、y 是板面座標（板中心、水面為原點）
const STROKE = [[0, 0.62, 0.05, 0.03], [0.12, 0.55, -0.07, 0.05], [0.30, 0.30, -0.14, 0.07], [0.48, -0.02, -0.11, 0.07], [0.60, -0.20, 0.03, 0.06], [0.69, -0.19, 0.18, 0.11], [0.80, 0.12, 0.30, 0.17], [0.91, 0.45, 0.24, 0.10]];
const strokeAt = (ph, o) => {   // 週期 Hermite 曲線：位置和速度都連續
  const n = STROKE.length; let i = n - 1; while (STROKE[i][0] > ph) i--;
  const a = STROKE[(i + n - 1) % n], b = STROKE[i], c = STROKE[(i + 1) % n], d = STROKE[(i + 2) % n], gap = (p, q) => (q[0] - p[0] + 1) % 1, h = gap(b, c), h0 = gap(a, b), h1 = gap(c, d), u = (ph - b[0]) / h, u2 = u * u, u3 = u2 * u;
  for (let k = 1; k < 4; k++) { const m0 = (c[k] - a[k]) / (h0 + h) * h, m1 = (d[k] - b[k]) / (h + h1) * h; o[k - 1] = (2 * u3 - 3 * u2 + 1) * b[k] + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * c[k] + (u3 - u2) * m1; } return o;
};
const TOE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI), prone = { act: { x: 0, v: 0 }, last: 0, ph: 0, w: 0, hF: [0, 0, 0], hB: [0, 0, 0], hip: [0, 0, 0], ch: [0, 0, 0], head: [0, 0, 0], fF: [0, 0, 0], fB: [0, 0, 0], q: new THREE.Quaternion(), v: new THREE.Vector3(), sx: [0, 0, -1], hx: [0, 0, -1] };
// 趴姿與起乘前段：肚子貼板、胸口抬起，肩膀跟著划手側滾；起乘時手撐在胸側、推起上身和臀部
function pronePose(sim, dt, deck, u) {
  const P = prone, W = sim.b.W / 2, set = (o, x, y, z) => { P.v.set(x, y, z).applyQuaternion(boardG.quaternion); o[0] = P.v.x; o[1] = P.v.y; o[2] = P.v.z; };
  let go = sim.paddle - P.last; P.last = sim.paddle; if (go < 0 || go > 3) P.act.x = P.act.v = P.w = go = 0;   // 新的一局
  P.w += ((dt > 0 ? go / dt / (2 * Math.PI) : P.w) - P.w) * (1 - Math.exp(-10 * dt)); const d = P.w * dt; P.ph += d;    // 停手時手臂順勢收掉，不會凍在半空
 
  const A = clamp(dt > 0 ? sprung(P.act, go > 1e-6 ? 1 : 0, 9, dt) : P.act.x, 0, 1), k = A * (1 - smooth(0, 0.3, u)), fF = P.ph % 1, an = fF * 2 * Math.PI, c = Math.cos(an) * k, s = Math.sin(an) * k, br = Math.sin(T * 1.9) * 0.006 * (1 - k);
  const push = smooth(0.08, 0.46, u), up = smooth(0.10, 0.44, u), a = smooth(0, 0.3, u);
  set(P.hip, -0.30 + 0.04 * up, 0.17 + 0.47 * up, 0.012 * s); set(P.ch, 0.15 - 0.01 * push, 0.345 + br + 0.20 * push, 0.018 * s); set(P.head, 0.315 - 0.02 * push, 0.525 + br + 0.19 * push, 0.008 * s);
  P.sx[0] = 0.24 * c; P.sx[1] = -0.26 * s; P.hx[0] = -0.05 * c; P.hx[1] = -0.10 * s;                       // 往前伸的那邊肩膀前送，划水的那邊往下沉
  for (let i = 0; i < 2; i++) {
    const sg = i ? 1 : -1, h = i ? P.hB : P.hF, f = i ? P.fB : P.fF, q = (fF + i * 0.5) % 1; strokeAt(q, h);
    let x = lerp(0.40, h[0], A), y = lerp(deck(0.4) + 0.012, h[1], A), z = W + lerp(0.03, h[2], A);         // 沒在划：手扶著板緣滑行
    x = lerp(x, 0.17, a); y = lerp(y, deck(0.17) + 0.035, a) + 0.14 * Math.sin(Math.PI * a); z = lerp(z, Math.min(W - 0.03, 0.21), smooth(0.4, 1, a));
    z = Math.max(z, (W + 0.025) * smooth(0.025, -0.005, y - deck(x))); set(h, x, y, sg * z);
    const kick = 0.022 * Math.sin(an * 2 + i * Math.PI) * k; set(f, -1.135 + 0.33 * smooth(0, 0.42, u), 0.172 + kick - 0.02 * up, sg * 0.065);
    if (dt > 0 && u === 0 && A > 0.6 && d > 0) for (const e of [1, 0.6]) if (q < e % 1 + d && q >= e % 1) {   // 入水、出水各帶起一點水花
      const S = add(add(add(sim.p, sim.f, h[0]), sim.n, 0.02), cross(sim.f, sim.n), h[2]), out = e < 1; for (let j = out ? 16 : 11; j--;) { const g = Math.random(), V = add(add(mul(sim.v, 0.55), sim.f, out ? -0.5 - 0.7 * g : 0.5 * g), sim.n, (out ? 1.1 : 0.7) + g * 0.9); spray(S[0] + rnd(0.05), S[1], S[2] + rnd(0.05), V[0] + rnd(0.45), V[1] + rnd(0.2), V[2] + rnd(0.45), 0.014 + Math.random() * 0.028, 0.3 + Math.random() * 0.25); }
    }
  }
  return A;
}
function pose(sim, dt) {
  const L = sim.b.L, fp = sim.fp || 0, steps = sim.b.steps || [0], onB = v => { const o = new THREE.Vector3(...v).applyEuler(boardG.rotation); return [o.x, o.y, o.z]; };
  const deck = x => { const e = clamp(Math.abs(2 * x / L), 0, 1); return 0.078 + sim.b.rocker * (x > 0 ? e ** 2.4 : 0.35 * e * e); };
  const mix3 = (a, b, k) => a.map((v, i) => lerp(v, b[i], k)), r = cross(sim.f, sim.n), S1 = sty;
  const up = norm([dot(sim.up, sim.f) * 0.6, Math.max(0.35, dot(sim.up, sim.n)), dot(sim.up, r)].map((v, i) => sprung(upS[i], v, 13, dt)));
  let c = clamp(Math.max(sim.h / 0.38, sim.pumping || sim.flips > 1 ? 0.75 * sim.flex : 0) - 0.2 * sim.push, -0.2, 1);   // pump：爬升時蹲縮、下切時蹬直
  c = clamp(Math.max(lerp(c, airP.legs, airP.on), S1.bottom * 0.75, S1.tube, S1.hand * 0.42 * (1 - S1.front), S1.snap * 0.5, S1.carve * 0.62), -0.2, 1);
  c = clamp(c + chop * (1 - airP.on) * (1 - Math.max(S1.bottom, S1.carve)), -0.2, 1);
  // 身體座標 (x 往板頭、y 沿身體往上、z 胸口那側)：浪壁是斜的，照板面座標擺手會歪
  const uX = norm(add([1, 0, 0], up, -up[0])), uZ = cross(uX, up), U = (x, y, z) => [uX[0] * x + up[0] * y + uZ[0] * z, uX[1] * x + up[1] * y + uZ[1] * z, uX[2] * x + up[2] * y + uZ[2] * z];
  const pK = pumpK * (1 - airP.on), pA = pumpA * pK, calmK = (1 - airP.on) * (1 - S1.walk) * (1 - S1.nose);
  const sw = Math.sin(T * 2.1) * 0.03, ln = sim.lean * (1 - airP.on) * (1 - 0.5 * S1.front);
  // 平衡小動作：腳下一顛，膝蓋就沉一下、兩手跟著張開；重心在前後腳、腳尖腳跟之間慢慢換，上身往反方向補，頭大致不動
  const iK = S1.idle, dip = iK * (0.5 + 0.5 * wob(2.9, 1)) ** 2, fore = iK * wob(1.7, 4), toe = iK * wob(2.1, 2), fix = iK * wob(1.9, 0), soft = 1 - 0.55 * S1.front;
  // 走板 (cross step)：前半步前腳釘住、後腳從身體前側跨過去；後半步後腳釘住、前腳從後面繞出來補位。踩著的腳不滑動，倒著播就是後退
  const FT = footing(sim.b); let si = 0; while (si < steps.length - 2 && fp >= steps[si + 1]) si++;
  const A0 = FT[si], A1 = FT[Math.min(si + 1, FT.length - 1)], q = si + 1 < steps.length ? clamp((fp - steps[si]) / (steps[si + 1] - steps[si]), 0, 1) : 0;
  const qB = clamp(q * 2, 0, 1), qF = clamp(q * 2 - 1, 0, 1), uB = smooth(0, 1, qB), uF = smooth(0, 1, qF), aB = Math.sin(qB * Math.PI), aF = Math.sin(qF * Math.PI), hop = Math.abs(A1[0] - A0[0]) < 0.1 ? 0 : 1;
  const W = S1.walk, cr = Math.sin(q * Math.PI) ** 2;   // cr：兩腿交叉的程度
  const xF = lerp(A0[0], A1[0], uF), xB = lerp(A0[1], A1[1], uB) - S1.knee * 0.22;
  const feetF = onB([xF, deck(xF) + 0.09 * aF * hop, lerp(A0[2], A1[2], uF) - 0.13 * aF * hop]), feetB = onB([xB, deck(xB) + 0.13 * aB, lerp(A0[3], A1[3], uB) + 0.15 * aB - 0.1 * S1.knee]);
  const bx = sprung(walkX, lerp((A0[0] + A0[1]) / 2, (A1[0] + A1[1]) / 2, q), 38, dt), mid = onB([bx - S1.knee * 0.11, (deck(xF) + deck(xB)) / 2, 0.01 - 0.05 * S1.knee]);   // 重心連續往前，不跟著每一腳停頓
  let hipH = 0.75 - c * 0.40; hipH = lerp(hipH, 0.30, Math.max(S1.tube, S1.low)); hipH = lerp(hipH, 0.38, S1.knee); hipH = lerp(hipH, 0.78, Math.max(S1.arch, S1.nose));
  hipH = lerp(hipH, 0.735 + 0.025 * Math.sin(q * Math.PI * 2) ** 2, W * (1 - S1.nose));
  let hip = add(add(mid, up, hipH), [S1.nose * 0.1 + S1.knee * 0.12 - 0.07 * S1.snap - 0.05 * S1.bottom, 0, (-0.08 - 0.14 * c) * (1 - S1.nose) * (1 - 0.75 * W) * (1 - S1.arch) * (1 - 0.6 * S1.knee) + 0.07 * S1.arch]);
  { const k = calmK * (1 - Math.max(S1.bottom, S1.snap, S1.carve)); hip = add(hip, U(0.085 * fore * k + 0.05 * pA + 0.05 * Math.max(S1.low, S1.tube), 0.02 * iK - 0.16 * dip, 0.065 * toe)); }
  { let drop = 0; const rk = Math.min(1, W * 3 + Math.max(S1.snap, S1.bottom, airP.on, whipK, pumpK, iK) * 2); if (rk > 0.01) for (const f of [feetF, feetB]) { const e = add(hip, f, -1), v = dot(e, up); drop = Math.max(drop, v - Math.sqrt(Math.max(0.1, 0.62 - dot(e, e) + v * v))); } hip = add(hip, up, -Math.max(0, sprung(walkY, Math.min(drop, 0.2) * rk, 24, dt))); }   // 腿搆不到落腳點就蹲低一點，腳踝才不會脫開
  let lean = [0.16 + c * 0.25, 0, 0.30 + 0.35 * c];
  lean = mix3(lean, [-0.05, 0, -0.34], S1.arch); lean = mix3(lean, [0.03, 0, 0.07], W); lean = mix3(lean, [-0.34, 0, 0.02], S1.nose); lean = mix3(lean, [0.10, 0, 0.12], S1.knee); lean = mix3(lean, [0.2, 0, 0.75], S1.hand * (1 - S1.front));
  // 以下姿勢對照真實照片：bottom turn 上身倒向內側；top turn 往後坐、上身往新方向帶；carve 上身對折；蹲低時胸口貼膝蓋
  lean = mix3(lean, [0.34, -0.30, 0.95], S1.bottom); lean = mix3(lean, [0.30, 0.02, 0.30], S1.snap); lean = mix3(lean, [0.42, -0.30, 0.85], S1.carve); lean = mix3(lean, [0.74, -0.24, 0.68], Math.max(S1.tube, S1.low));
  lean = add(lean, [0.10 * pA - 0.06 * fore, 0, -0.24 * pA + 0.14 * dip - 0.13 * toe + 0.24 * S1.front * ln]);   // pump：蹲時含胸、蹬時挺胸；平時呼吸
  const dir = norm(add(up, lean)), ch = add(hip, dir, 0.46);
  // 上半身先轉：前肩帶往轉彎方向
  const tw = clamp(ln * 0.55 - S1.snap * 0.75 + S1.bottom * 0.35 + airP.twist - 0.45 * whipK - 0.45 * pA - 0.10 * (1 - airP.on), -1.5, 1.1), ct = Math.cos(tw), st = Math.sin(tw), rot = v => [v[0] * ct - v[2] * st, v[1], v[0] * st + v[2] * ct];
  const D = (x, y, z) => U(x * ct - z * st, y, x * st + z * ct);   // 跟著肩膀轉的身體座標
  // 基本站姿：前手指向板頭、後手往外往後張開，手肘放軟
  let hF = D(0.60 - 0.04 * c, -0.20 - ln * 0.10 + 0.03 * c, 0.12), hB = D(-0.57 + 0.05 * c, -0.25 + ln * 0.14 + 0.06 * c, 0.04);
  if (pK > 0.01) { const a = pumpA * pumpG.x * 0.5 + 0.5; hF = mix3(hF, D(lerp(0.42, 0.62, a), lerp(-0.43, 0.06, a), lerp(0.26, 0.06, a)), pK); hB = mix3(hB, D(lerp(-0.30, -0.64, a), lerp(-0.52, -0.22, a), lerp(0.12, 0.06, a)), pK); }   // pump：蹲時兩手收低，蹬時往前往上甩，讓板子變輕
  hF = mix3(hF, U(0.50, 0.00, -0.34), S1.snap); hB = mix3(hB, U(-0.34, 0.34, 0.24), S1.snap);   // 前手領向新方向，後手高舉繞過來平衡
  hF = mix3(hF, [0.54, -0.04, -0.36], S1.carve); hB = mix3(hB, [-0.34, 0.30, 0.10], S1.carve);
  hF = mix3(hF, [0.24, -0.50, -0.10], S1.arch); hB = mix3(hB, [-0.28, -0.48, -0.14], S1.arch);
  hF = mix3(hF, [0.30 + 0.06 * cr, -0.44 + sw + 0.04 * cr, 0.02 + 0.10 * cr], W); hB = mix3(hB, [-0.34 - 0.06 * cr, -0.42 - sw + 0.05 * cr, 0.10 - 0.08 * cr], W);
  hF = mix3(hF, [-0.1, -0.4 + sw, -0.3], S1.nose); hF = add(hF, [0.08, 0, -0.18], 4 * S1.nose * (1 - S1.nose) * W);   /* 手繞過髖部前面，不穿過身體 */ hB = mix3(hB, [-0.14, -0.38 - sw, 0.32], S1.nose);
  hF = mix3(hF, rot([0.58, -0.10, 0.22]), S1.knee); hB = mix3(hB, rot([-0.56, 0.10, -0.08]), S1.knee);
  hF = mix3(hF, U(0.60, -0.22, -0.02), S1.low); hB = mix3(hB, U(-0.62, -0.30, -0.04), S1.low);   // 蹲低：前手越過前膝往前探，後手在板尾上方往後張開
  { const k = S1.tube; hF = mix3(hF, U(0.68, -0.04, 0.06), k); }   // 管內：前手指向出口，後手往後拖向浪壁
  hF = mix3(hF, rot([0.44, 0.10, -0.24]), airP.on); hB = mix3(hB, rot([-0.44, 0.06, 0.16]), airP.on);   // 騰空：兩手張開平衡；轉的時候跟著肩膀帶
  { const k = airP.rev, g = airP.twist; hF = mix3(hF, rot([0.44, 0.02, 0.10 + 0.34 * g]), k); hB = mix3(hB, rot([-0.44, 0.08, 0.10 - 0.16 * g]), k); }
  // 以板面座標指定的手：貼水、拖手、抓板
  hF = mix3(hF, add([0.62, 0.04, 0.86], ch, -1), S1.bottom); hB = mix3(hB, [-0.40, 0.34, -0.16], S1.bottom);   // 前手探水、後手高舉
  { const k = Math.max(S1.low, S1.tube); hB = mix3(hB, mix3(add([-0.30, 0.10, 0.98], ch, -1), [-0.56, -0.34, 0.36], k), Math.max(S1.hand * (1 - S1.front), S1.tube)); } hB = mix3(hB, add(onB([0.1, 0.09, sim.b.W * 0.5]), ch, -1), airP.grab);
  // 身體先動、手跟在後面：手掛在彈簧上，後手比前手慢一點，會稍微甩過頭再回來。抓板、拖水時手要跟緊
  { const fresh = armSim !== sim || sim.state === 'prone' || !(dt > 0) || Surf.len(add(ch, armC, -1)) > 0.5, tight = Math.max(airP.grab, airP.rev, S1.walk, S1.nose), b = bal * calmK * (1 - pK);
    down = clamp(-(sim.f[1] * uX[0] + sim.n[1] * uX[1] + r[1] * uX[2]), 0, 0.7) * 0.4 * calmK * (1 - pK) * (1 - Math.max(S1.bottom, S1.tube));   // 板頭朝下衝時前手要抬高，不然會指著自己的腳
    const gF = add(hF, U(-0.03 * dip, (0.14 * fix + 0.07 * dip) * soft - b + down - 0.07 * S1.front * ln, 0.05 * toe)), gB = add(hB, U(0.03 * dip, (-0.14 * fix + 0.12 * dip) * soft + b + 0.07 * S1.front * ln, 0.06 * toe));
    for (let i = 0; i < 3; i++) { const d = fresh ? 0 : (ch[i] - armC[i]) * 0.22 * (1 - tight); armC[i] = ch[i];
      for (let j = 0; j < 2; j++) { const o = armS[i + 3 * j], g = (j ? gB : gF)[i]; if (fresh) { o.x = g; o.v = 0; } else { o.x -= d; swing(o, g, j ? lerp(13.5, 28, tight) : lerp(18, 28, tight), j ? 0.66 : 0.72, dt); } (j ? hB : hF)[i] = o.x; } } armSim = sim;
    const cap = Math.max(pK, iK * (1 - S1.hand)); if (cap > 0.01) { const o = dot(hB, up) + 0.20; hB = add(hB, up, -cap * 0.75 * (o + Math.sqrt(o * o + 0.004)) / 2); } }   // 後手再怎麼甩也低於肩膀，不會變成揮手
  const S = { hip, ch, head: add(ch, norm(add(dir, [0.15 + 0.12 * c, 0.25, -0.1])), 0.222), fF: feetF, fB: feetB, hF: add(ch, hF), hB: add(ch, hB) };
  // 起乘各部位的先後：撐手 → 推胸、抬臀 → 後腳、前腳依序收進來 → 手離板站起
  const u = sim.state === 'prone' ? 0 : sim.state === 'popup' ? clamp(sim.popT, 0, 1) : 1, p = smooth(0.32, 0.96, u), m = {};
  let glide = 0; if (u < 1) {
    glide = 1 - pronePose(sim, dt, deck, u); const w = { hip: smooth(0.42, 1, u), ch: smooth(0.40, 1, u), hF: smooth(0.48, 1, u), hB: smooth(0.46, 1, u), fB: smooth(0.20, 0.52, u), fF: smooth(0.30, 0.68, u) }; w.head = w.ch;
    for (const k in S) m[k] = lerpA(prone[k], S[k], w[k]); m.fB[1] += 0.05 * Math.sin(Math.PI * w.fB); m.fF[1] += 0.08 * Math.sin(Math.PI * w.fF); { const k = 0.13 * smooth(0.30, 0.55, u) * smooth(1, 0.72, u); m.hip = add(m.hip, up, k); m.ch = add(m.ch, up, k * 0.5); m.head = add(m.head, up, k * 0.5); }
  } else for (const k in S) m[k] = S[k];
  const face = Math.max(S1.nose, S1.knee * 0.5, 0.25 * W + 0.55 * cr), fs = Math.max(S1.nose, 0.3 * W - 0.12 * cr), hx = norm([p * (1 - face * 0.8) + (1 - p) * prone.hx[0], (1 - p) * prone.hx[1], p - 1 - face * p]), sx = norm(mix3(prone.sx, U(ct * (1 - fs * 0.85), 0.28 * pA + 0.10 * fix - 0.5 * bal * calmK, st - fs), p));   // 肩線垂直於脊椎；pump 蹬腿時前肩抬起
  const hf = add(m.hip, hx, 0.09), hb = add(m.hip, hx, -0.09), sf = add(m.ch, sx, 0.186), sb = add(m.ch, sx, -0.186);
  const kP = mix3([0.3, 0.12, 1], [1, 0.1, 0.1], face), pk = smooth(0.02, 0.5, u), pl0 = [0.4 * pk, 1.8 * pk - 1, Math.min(1, 5 * pk)], /* 膝蓋：朝下 → 往站姿那側張開 → 收到胸前 */ kF = ik(hf, m.fF, 0.43, 0.42, mix3(pl0, add(kP, [0, 0, -0.45 * cr]), p)), kB = ik(hb, m.fB, 0.43, 0.42, mix3(pl0, mix3(add(kP, [0.45, -0.1, 0.35 * cr]), [0.7, -1, 0.25], S1.knee), p));
  const qI = boardG.quaternion.clone().invert(), fN = onB([0, 1, 0]);
  for (const k of [kF, kB]) { const o = new THREE.Vector3(...k).applyQuaternion(qI), low = p * (deck(clamp(k[0], -L / 2, L / 2)) + 0.05) - o.y; if (low > 0 && p > 0) for (let i = 0; i < 3; i++) k[i] += fN[i] * low; }
  const reach = (s, h) => { const d = add(h, s, -1), l = Surf.len(d); return l > 0.54 ? add(s, d, 0.54 / l) : h; }; m.hF = reach(sf, m.hF); m.hB = reach(sb, m.hB);
  // 手肘：划水時抬高朝外，扶板和撐板時朝後，站立時垂在身後
  const eS = mix3(D(0, -0.75, -1), [0, -0.3, -1], Math.max(S1.arch, S1.nose, S1.walk)), eN = [-0.1 - 0.7 * Math.max(glide, smooth(0, 0.3, u)), 1 - 0.4 * glide, 0.7], ew = smooth(0.45, 1, u), eF = ik(sf, m.hF, 0.285, 0.265, mix3([eN[0], eN[1], -eN[2]], add(eS, [-0.2, 0, 0]), ew)), eB = ik(sb, m.hB, 0.285, 0.265, mix3(eN, add(eS, [0.2, 0.55 * Math.max(pK, S1.low, S1.tube, 0.8 * S1.idle), 0]), ew));
  // 脊椎：骨盆比胸口直，中段自然彎曲
  const spine = norm(add(m.ch, m.hip, -1)), pelv = norm(add(mul(spine, 0.3 + 0.7 * p), mix3([1, 0.02, 0], up, p), 1 - 0.3 * p)), pts = [add(m.hip, pelv, -0.10), add(m.hip, pelv, 0.06), lerpA(add(m.hip, pelv, 0.24), add(m.ch, spine, -0.2), 0.5), add(m.ch, spine, -0.02), add(m.ch, spine, 0.085)];
  const TW = [0.030, 0.108, 0.142, 0.122, 0.140, 0.172, 0.188, 0.150, 0.050], TD = [0.030, 0.088, 0.108, 0.088, 0.096, 0.112, 0.106, 0.082, 0.046], tp = (t, o) => spline(pts, t, o), td = (t, o) => lerpA(hx, sx, smooth(0.15, 0.75, t), o);
  tube('torso', tp, td, TW, TD, 0, 1, v => -0.016 * smooth(0.28, 0.20, v) - (v > 0.99 ? 0.04 : 0), muscle)   /* 頂端封口，脖子前傾時才不會看穿 */; tube('hipS', tp, td, TW, TD, 0, 0.345, v => v > 0.99 ? 0.004 : v < 0.01 ? -0.028 : 0.010 + 0.004 * (1 - v) + 0.003 * smooth(0.80, 0.84, v));
  const LW = [0.066, 0.092, 0.080, 0.060, 0.052, 0.054, 0.046, 0.033, 0.031], LD = [0.066, 0.092, 0.082, 0.062, 0.053, 0.055, 0.047, 0.037, 0.034], AW = [0.030, 0.064, 0.053, 0.044, 0.041, 0.043, 0.036, 0.029, 0.0268], AD = [0.030, 0.064, 0.055, 0.045, 0.040, 0.041, 0.034, 0.0240, 0.0208], sdF = cross(add(kF, hf, -1), add(m.fF, kF, -1)), sdB = cross(add(kB, hb, -1), add(m.fB, kB, -1));
  const ankle = f => add(f, up, p * 0.020), ok = v => Surf.len(v) > 1e-3 ? v : [1, 0, 0];
  const lF = bend(add(hf, pelv, 0.05), kF, ankle(m.fF)), lB = bend(add(hb, pelv, 0.05), kB, ankle(m.fB)), in_ = v => -0.018 * smooth(0.33, 0.24, v) - (v > 0.99 ? 0.016 : 0), hem = v => v > 0.97 ? 0.006 : v < 0.01 ? -0.05 : 0.013 + 0.018 * v; tube('legF', lF, ok(sdF), LW, LD, 0, 1, in_, legM); tube('legB', lB, ok(sdB), LW, LD, 0, 1, in_, legM);
  tube('thF', lF, ok(sdF), LW, LD, 0, 0.37, hem, foldM); tube('thB', lB, ok(sdB), LW, LD, 0, 0.37, hem, foldM);
  const fUp = onB([0, 1, 0]), arm = (k, o, s, e, h, q) => {   // 手掌先定方向，前臂的扁平面再跟著轉過去，手腕才接得順
    const d = norm(add(h, e, -1)), flat = (1 - p) * Math.max(glide, smooth(0, 0.2, u)) * smooth(0.16, 0.07, dot(h, fUp)), Y1 = norm(mix3(d, [0.97, 0.05, 0.2 * q], flat)), want = mix3(mix3(add(mul(up, -0.8), sx, -0.62 * q), [-1, -0.2, 0], 1 - p), mul(fUp, -1), flat), X1 = norm(add(want, Y1, -dot(want, Y1))), O = o.userData;
    if (!O.x) O.x = X1; O.x = mix3(O.x, X1, 1 - Math.exp(-9 * dt)); const X = norm(add(O.x, Y1, -dot(O.x, Y1))), Z = cross(X, Y1); o.position.set(...h); o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(X), V3(Y1), V3(Z)));
    const n = ok(cross(add(e, s, -1), add(h, e, -1))), n1 = norm(n), zs = mul(Z, dot(Z, n1) < 0 ? -1 : 1); tube(k, bend(add(s, sx, -0.045 * q), e, h), (t, a) => lerpA(n1, zs, smooth(0.6, 0.97, t), a), AW, AD, 0, 1, v => v > 0.99 ? -0.006 : 0, armM)   /* 末圈收進手掌裡 */; };
  arm('armF', hF_, sf, eF, m.hF, 1); arm('armB', hB_, sb, eB, m.hB, -1);
  const nk = add(m.ch, spine, 0.035); const nh = add(m.head, up, -0.03); tube('neck', (t, o) => lerpA(nk, nh, t, o), sx, [0.066, 0.058, 0.050, 0.047], [0.060, 0.055, 0.050, 0.048]);
  const fuse = opt.quality !== 'low' && ease < 2;   // 關節融合佔人物計算的大半，省電或已經降到 30 fps 時略過
  if (fuse) { for (const k of ['armF', 'armB']) { weld(k, 1, 12, 'torso', 15, 36, true, filA); weld('torso', 17, 36, k, 0, 12, false, filA, 0.06); } weld('neck', 0, 5, 'torso', 24, 36, true, filN); weld('torso', 27, 36, 'neck', 0, 7, false, filN, 0.04);
  for (const k of ['thF', 'thB']) { weld(k, 1, 8, 'hipS', 0, 12, true, filL); weld('hipS', 1, 8, k, 0, 8, false, filL, 0.045); } }
  for (const o of [bodyMesh, shortsMesh]) o.geometry.attributes.position.needsUpdate = o.geometry.attributes.normal.needsUpdate = true;
  // 頭看向前進方向，轉彎時先看要去的地方
  const la = airP.look, look = mix3([1, 0.02, 0], Math.abs(la) > 0.02 ? [Math.cos(la), -0.10, Math.sin(la)] : [1, -0.06 - 0.2 * W * (1 - 0.5 * S1.nose), clamp(ln * 0.9, -0.8, 0.7) + S1.tube * 0.05], p); head.position.set(...m.head); head.scale.setScalar(0.88); head.quaternion.copy(basisQ(look, norm(add([0, 1, 0], up, 0.8))));
  // 頭髮：迎面風往後吹，轉彎時往外甩，再彈回來
  const gust = clamp((sim.Vr || 0) / 12, 0, 1) * p; hairT.set(-0.075 * gust - 0.02 * p, 0.03 * gust + (sim.contact ? 0 : 0.05), -clamp(sim.om, -3, 3) * 0.028).applyQuaternion(hairQ.copy(head.quaternion).invert());
  hairW.lerp(hairT, 0.09); hairU.wind.value.copy(hairW); hairU.ht.value = T;
  // 站立時前腳斜 50°、後腳接近橫向；趴著時腳背伸直
  const foot = (o, f, a) => { const d = onB([Math.cos(a), 0, Math.sin(a)]); o.position.set(...f); o.quaternion.copy(basisQ(d, fUp)); if (p < 1) { const k = smooth(0.25, 0.65, u); o.quaternion.slerp(basisQ([-1, 0.12, 0], [0.12, 1, 0]).multiply(TOE), 1 - k); } };
  foot(fF, m.fF, lerp(A0[4], A1[4], uF) - 0.2 * aF * hop); foot(fB, m.fB, lerp(A0[5], A1[5], uB) - 0.35 * aB);
  if (fuse) { weldFoot('legF', fF, 1); weldFoot('legB', fB, -1); }
  if (sim.dbgPose) Object.assign(sim.dbgPose, { q, xF, xB, m, kF, kB, hf, hb, fF: feetF, fB: feetB });
  sim.eye = m.head;
}
const arrows = {}, ARR = { grav: [0xffd23f, '重力'], lift: [0x7dff9a, '水的升力'], drag: [0xff5a4a, '阻力'], fin: [0x5cc8ff, '板鰭側力'] };
for (const k in ARR) { arrows[k] = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, ARR[k][0], 0.18, 0.1); arrows[k].traverse(o => { if (o.material) { o.material.depthTest = false; o.material.toneMapped = false; } }); arrows[k].visible = false; scene.add(arrows[k]); }

// 走板標示：貼在板面上的一條光帶，一個網格畫完。綠色箭頭往板頭 = 可以再走一步；一條橫線 = 先停在這裡；紅色箭頭往板尾、閃爍 = 快退
// 形狀和方向都不同，不靠顏色也分得出來；每個圖形都有深色或白色描邊，板面有花紋也看得清楚
const wkU = { on: { value: new THREE.Vector3() }, t: { value: 0 }, foot: { value: new THREE.Vector2() }, halfL: { value: 1 } }, walkS = { b: null, dim: 0, ld: 0 };
const walkM = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: wkU,
  vertexShader: 'varying vec2 Q;void main(){Q=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec2 Q;uniform vec3 on;uniform vec2 foot;uniform float t,halfL;
   // 一排人字箭頭，尖端朝 +x。回傳 x = 填色，y = 含內圈描邊，z = 含外圈描邊
   vec3 chev(float x,float sp,float aa){float d=max(abs(mod(x+abs(Q.y)*.85,sp)-sp*.5)-sp*.22,abs(Q.y)-.20+.085*smoothstep(.55,1.,-Q.x/halfL));return smoothstep(vec3(aa),vec3(-aa),vec3(d,d-.026,d-.05));}
   void main(){float aa=max(fwidth(Q.x),fwidth(Q.y))*.7+.001;vec4 c=vec4(0.);
    if(on.x>.01){float a=foot.x+.10,b=max(halfL-.02,a+.62);vec3 k=chev(Q.x-t*.55,.30,aa)*smoothstep(a,a+.10,Q.x)*smoothstep(b,b-.12,Q.x);c=mix(c,vec4(mix(vec3(0.,.16,.12),vec3(.25,1.,.58),k.x),k.y),on.x);}
    if(on.y>.01){float a=min(foot.x+.20,halfL-.10),d=abs(Q.x-a)-.055,w=abs(Q.y)-.21,m=max(d,w);vec4 h=vec4(mix(vec3(.10,.07,0.),vec3(1.,.80,.20),smoothstep(aa,-aa,m)),smoothstep(aa,-aa,m-.03));c=mix(c,h,on.y*step(.001,h.a));}
    if(on.z>.01){float a=foot.y-.08;vec3 k=chev(-Q.x-t*.9,.36,aa)*smoothstep(a,a-.10,Q.x)*smoothstep(-halfL+.03,-halfL+.15,Q.x);vec4 b=vec4(mix(vec3(.16,0.,0.),mix(vec3(1.),mix(vec3(.88,.03,.02),vec3(1.,.30,.16),.5+.5*sin(t*15.)),k.x),k.y),k.z);c=mix(c,b,on.z*step(.001,k.z));}
    if(c.a<.01)discard;gl_FragColor=c;}` }));
walkM.frustumCulled = false; walkM.renderOrder = 3; walkM.visible = false; rider.add(walkM);
function walkMark(sim, dt) {
  const b = sim.b, st = b.steps, L = b.L, q = sim.walkCue, S = walkS, on = opt.tip && mode === 'play' && !sim.end && q.cue;
  walkM.castShadow = walkM.receiveShadow = false; if (st.length < 2) { walkM.visible = false; return; }
  if (S.b !== b) { S.b = b; const P = [], I = [], n = 40, W = b.W * 0.44, y = x => { const e = Math.max(0, 2 * x / L); return 0.082 + b.rocker * (x > 0 ? Math.min(e, 1) ** 2.4 + Math.max(0, e - 1) * 1.2 : 0.35 * (2 * x / L) ** 2); };
    for (let i = 0; i <= n; i++) { const x = lerp(-L / 2 + 0.02, L / 2 + 0.62, i / n); P.push(x, y(x), -W, x, y(x), W); if (i < n) I.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    walkM.geometry.dispose(); walkM.geometry = new THREE.BufferGeometry(); walkM.geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); walkM.geometry.setIndex(I); wkU.halfL.value = L / 2; }
  const T_ = footing(b), i = sim.step_, k = 1 - Math.exp(-dt * 12), o = wkU.on.value, near = (a, b) => a + (b - a) * (1 - Math.exp(-dt * 9));
  // 轉彎和蹲管時不邀請走板；快退的警告不受限。還在板尾時亮 3 秒就變淡，不搶畫面
  const calm = sim.contact && !sim.inFoam && Math.abs(sim.om) < 0.6 && Math.abs(sim.lean) < 0.5 && !sim.inTube && !(sim.backT > 0), age = sim.t - q.since, idle = i ? 1 : lerp(1, 0.4, smooth(3, 4, age));
  const go = [on && calm && q.cue === 'fwd' ? idle : 0, on && calm && q.cue === 'hold' && q.why && q.why !== 'end' ? (i ? 1 : 0.4) : 0, on && q.cue === 'back' ? 1 : 0];
  o.x += (go[0] - o.x) * k; o.y += (go[1] - o.y) * k; o.z += (go[2] - o.z) * (go[2] ? 1 - Math.exp(-dt * 25) : k); wkU.t.value = T;
  wkU.foot.value.set(near(wkU.foot.value.x, Math.max(T_[i][0], T_[i][1]) + 0.1), near(wkU.foot.value.y, Math.min(T_[i][0], T_[i][1]) - 0.1));
  walkM.visible = o.x + o.y + o.z > 0.02; walkM.rotation.copy(boardG.rotation); walkM.position.copy(boardG.position);
}
let shadowed = false; const lift_ = { x: 0, v: 0 };
function drawRider(sim, dt) {
  airPose(sim, dt); let n = sim.n, f = sim.f;   // 落水那一刻浪面角度和板子不同：差值在 0.2 秒內消掉，人不會突然歪一下
  if (landed < 0.6 && sim.contact) { if (!landN) landN = add(wasN, n, -1); const k = Math.exp(-11 * landed); n = norm(add(n, landN, k)); f = norm(add(f, n, -dot(f, n))); } else { landN = null; wasN = n.slice(); }
  const r = cross(f, n);
  rider.matrixAutoUpdate = false; const M = new THREE.Matrix4().makeBasis(V3(f), V3(n), V3(r)); M.setPosition(...sim.p);
  if (fallT > 0) { M.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(fallT * 5, fallT * 2, fallT * 3))); M.elements[13] += Math.sin(Math.min(fallT * 3, 3.14)) * 0.5 - fallT * 0.7; }
  rider.matrix.copy(M); rider.matrixWorldNeedsUpdate = true;
  boardG.rotation.set(sim.state === 'prone' ? sim.lean * 0.3 : sim.lean * 0.8 * (1 - airP.on) + airP.roll, 0, (sim.tau - 3 - 1.8 * noseWet(sim, dt)) * Math.PI / 180 + airP.pitch + 0.2 * whipK);
  // 浪面是凹的、板子是直的：把整組往上托，板尾才不會被水面蓋住
  let up = 0; if (sim.contact && !sim.end) { const th = boardG.rotation.z, L = sim.b.L; for (const x of [-0.46, -0.3, 0.36]) { const e = Math.abs(2 * x), q = add(add(sim.p, f, x * L), n, 0.045 + sim.b.rocker * (x > 0 ? e ** 2.4 : 0.35 * e * e) + x * L * Math.sin(th)), F = sim.w.frame(sim.w.project(q, sim.u), q[2]); up = Math.max(up, dot(add(F.S, q, -1), F.n)); } }
  const o_ = add(sim.p, n, Math.max(0, sprung(lift_, Math.min(up, 0.35), 24, dt))); rider.matrix.setPosition(...o_);
  styles(sim, dt); pose(sim, dt); walkMark(sim, dt);
  sunL.target.position.set(sim.p[0], sim.p[1] + 0.6, sim.p[2]); sunL.position.copy(sunL.target.position).addScaledVector(SUN, 10); if (!shadowed) { shadowed = true; rider.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); }
  const o = V3(add(sim.p, n, 0.5));
  for (const k in arrows) { const v = sim.F[k], l = Surf.len(v) / 900, on = opt.force && !sim.end && l > 0.04; arrows[k].visible = on; if (on) { arrows[k].position.copy(o); arrows[k].setDirection(V3(v).normalize()); arrows[k].setLength(l, 0.16, 0.09); } }
}

// ---- 鏡頭 ----
// 位置與注視點各用一組彈簧，並以人的速度當前饋：不突跳，人往回衝時也不會跑出畫面
const camP = new THREE.Vector3(), camT = new THREE.Vector3(), camS = Array.from({ length: 6 }, () => ({ x: 0, v: 0 })), camK = { k: 1, back: 0, up: 0, tube: 0, top: 0, deep: 0 }; let camMode = 0, camInit = true, dbgView = null;
const surfaceY = (w, x, s) => { let y = -9; for (let i = 0; i <= 50; i++) { const S = w.at(lerp(-8, 14, i / 50) / w.kf, s); if (Math.abs(S[0] - x) < 0.4 / w.kf) y = Math.max(y, S[1]); } return y < -8 ? 0 : y; };
function camera(sim, dt) {
  dt = Math.max(0, dt); const w = sim.w, p = sim.p, narrow = cam.aspect < 0.8, ez = r => camInit ? 1 : 1 - Math.exp(-dt * r); let P, L, fov = 58;
  camK.k += (smooth(-1, 7, p[2]) - camK.k) * ez(4); camK.back += ((sim.rev || !sim.contact ? 0 : smooth(0.2, -0.6, sim.f[2])) - camK.back) * ez(5); camK.tube += (smooth(1, -1.2, p[2]) * smooth(0.3, 0.5, hollowNow(w)) - camK.tube) * ez(3); camK.top += ((sim.state === 'stand' && !sim.end ? smooth(1.5, 0.8, sim.u * w.kf) : 0) * (1 - camK.tube) - camK.top) * ez(3); camK.deep += (camK.tube * (sim.inTube ? 1 : 0) - camK.deep) * ez(1.8); camK.up = sim.state === 'prone' ? 0 : camInit ? 1 : Math.min(1, camK.up + dt / 1.1);
  if (camMode === 2 && fallT <= 0) {
    camFk = sim.rev || !sim.contact ? 0 : Math.min(1, camFk + dt * 1.5); camF = camFk >= 1 || camInit ? sim.f.slice() : norm(add(camF, add(sim.f, camF, -1), 1 - Math.exp(-dt * 30 * camFk)));   // 轉動時視線留在前進方向，不跟著板子轉
    const e = new THREE.Vector3(...sim.eye).applyMatrix4(rider.matrix), d = norm(add(mul(camF, 1), norm([sim.v[0] + w.c * 0.3, 0, w.Vp]), 0.7));
    P = add([e.x, e.y, e.z], sim.n, 0.12); L = add(add(P, d, 4), sim.n, -1.7); fov = 86; head.visible = false;
  } else {
    head.visible = true;
    if (camMode === 1) { P = [p[0] + 15, 1.7 + w.H * 0.4, p[2] + 7]; L = [p[0] - 0.5, p[1] + 0.5, p[2]]; fov = 38; }
    else {   // 趴板的鏡頭在 1.1 秒內滑到站立的鏡頭；板頭指回白浪時改看右邊；管浪先停在側面看進浪壁；真的進到管裡才慢慢移到管口斜前方，看得到整個管
      const k = camK.k, d = camK.tube, q = smooth(0, 1, camK.up), lead = lerp(k * (narrow ? 1.5 : 2.4), narrow ? -0.3 : -0.9, camK.back);
      P = lerpA([p[0] + 3.4, p[1] + 1.7, p[2] - 4.4], [p[0] + lerp(lerp(5.8, 4.3, k), 5.8 - 2.2 * camK.deep, d), Math.max(p[1] * 0.55 + 1.5 - 0.35 * camK.deep, 1.1) + (narrow ? 1.6 : 1.4) * camK.top, p[2] + lerp(lerp(2.2, -4.6, k), 3.3 + 3.1 * camK.deep, d)], q); if (mob) P[1] -= 0.55 * q * (1 - d) * (1 - camK.top);
      L = lerpA([p[0] - 1.6, p[1] + 0.8, p[2] + 1.5], [p[0] - 0.4, p[1] * 0.85 + 0.65, p[2] + lead], q); if (mob) L[1] -= mode === 'menu' ? (narrow ? 2.3 : 1.5) : narrow ? 0.6 * q * (1 - d) : 0;   // 直式：天空少一點、浪多一點；選單時把人移到按鈕上方
    }
    if (camMode === 0) fov -= 9 * camK.tube * camK.up;
    if (dbgView) [P, L, fov] = dbgView;
    P[1] = Math.max(P[1], surfaceY(w, P[0], P[2]) + 0.5);
  }
  if (sim.inFoam && !sim.end) { const k = sim.inFoam * (0.04 + 0.1 * sim.foam); P[1] += k * Math.sin(T * 23); L[0] += k * Math.sin(T * 19 + 1); }   // 白浪推撞的晃動
  if (narrow && camMode === 1) fov += 14; else if (camMode === 0) fov += (narrow ? 6 : 0) + 7 * smooth(8, 14, sim.Vr);   // 越快視野越開，才有速度感
  if (camMode === 2) { camP.set(...P); camT.lerp(V3(L), ez(16)); }
  else for (let i = 0; i < 3; i++) { const v = sim.end ? 0 : sim.v[i] * (i === 1 ? 0.6 : 1), a = camS[i], b = camS[i + 3]; if (camInit) { a.x = P[i]; b.x = L[i]; a.v = b.v = v; } camP.setComponent(i, sprung(a, P[i], 7, dt, v)); camT.setComponent(i, sprung(b, L[i], 12, dt, v)); }
  camInit = false;
  cam.position.copy(camP); cam.lookAt(camT); { const a = sprung(rollS, whipK * (camMode === 2 ? 0.07 : 0.035), 9, dt); if (Math.abs(a) > 1e-4) cam.rotateZ(a); } if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
  dome.position.copy(cam.position);
}

// ---- 聲音（全部合成）----
let ac, gRoar, gHiss, master;
function audio() {
  if (ac) { ac.resume(); return; } try {
    ac = new (window.AudioContext || window.webkitAudioContext)(); const B = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate), d = B.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    master = ac.createGain(); master.gain.value = opt.mute ? 0 : 0.5; master.connect(ac.destination);
    const ch = (type, f, q) => { const s = ac.createBufferSource(), l = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = B; s.loop = true; l.type = type; l.frequency.value = f; l.Q.value = q; g.gain.value = 0; s.connect(l).connect(g).connect(master); s.start(); return g; };
    gRoar = ch('lowpass', 320, 0.4); gHiss = ch('bandpass', 2600, 0.5);
  } catch (e) { ac = null; }
}

// ---- 流程 ----
const store = { get: k => { try { return JSON.parse(localStorage.getItem('surf.' + k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem('surf.' + k, JSON.stringify(v)); } catch (e) {} } };
const opt = Object.assign({ wave: 'point', board: 'mid', assist: true, force: false, mute: false, events: true, level: 'easy', rndWave: false, quality: 'mid', shorts: 'hibiscus', design: 'plain', moveTip: true, tip: true }, store.get('opt'));
if (store.get('ctl') !== 2) { opt.level = 'easy'; opt.assist = true; store.set('ctl', 2); store.set('seen', null); }   // 操作改版：重看一次說明，並從容易的設定開始
const mob = matchMedia('(pointer: coarse)').matches; document.body.classList.toggle('mob', mob);
{ const R = document.documentElement, app = navigator.standalone || matchMedia('(display-mode: standalone)').matches, can = !app && document.fullscreenEnabled && R.requestFullscreen; document.body.classList.toggle('app', !!app || self !== top); document.body.classList.toggle('canFull', !!can);   // 瀏覽器支援才放全螢幕鍵；從主畫面開啟時本來就是全螢幕
  $('fullBtn').onclick = () => document.fullscreenElement ? document.exitFullscreen() : R.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); document.addEventListener('fullscreenchange', () => { $('fullBtn').textContent = document.fullscreenElement ? '離開全螢幕' : '全螢幕'; }); }
if (mob && !store.get('mob')) { opt.moveTip = false; store.set('mob', 1); }   // 手機畫面小：小地圖和動作清單預設收起來，暫停頁可以再打開
if (opt.eco) { opt.quality = 'low'; delete opt.eco; }
if (!Surf.WAVES[opt.wave]) opt.wave = 'point'; if (!Surf.BOARDS[opt.board]) opt.board = 'mid';
let sim, mode = 'menu', fallT = 0, endT = 0, resAt = 0, paused = false, best = store.get('best') || {}, evT = 0, p0;

function start(play) {
  const retry = play && mode !== 'menu', rnd = play && opt.rndWave, cfg = rnd ? takeNext() : Surf.WAVES[opt.wave];
  sim = new Surf.Sim(cfg, Surf.BOARDS[opt.board], { assist: play ? opt.assist : true, events: play ? opt.events !== false : false, level: opt.level }); p0 = sim.p.slice();
  buildWave(sim.w, rnd ? 'now' : opt.wave); buildBoard(sim.b); wake = []; tipT = 0; hint_ = ['', -9]; $('event').className = ''; pl.fill(0); fallT = endT = 0; camInit = true; paused = false; Controls.clear(); mode = play ? 'play' : 'menu';
  if (!play) while (sim.t < sim.ta + 3.5 && !sim.end) sim.step(1 / 60, Surf.pilot(sim));
  if (retry) while (sim.t < 0.7) sim.step(1 / 60, last_ = { lean: 0, weight: 0 });   // 重來時少等一點浪
  $('menu').hidden = play; $('hud').hidden = !play; $('result').hidden = true; $('pause').hidden = true; $('event').textContent = ''; document.body.dataset.mode = mode; ui();
  if (rnd) { $('event').textContent = `這道浪 ${cfg.H.toFixed(1)} m，${cfg.note}`; evT = 3; }
  if (play) { audio(); document.activeElement?.blur?.(); }
}
function ui() {
  const w = Surf.makeWave(Surf.WAVES[opt.wave]);
  for (const b of document.querySelectorAll('[data-wave]')) b.setAttribute('aria-pressed', b.dataset.wave === opt.wave);
  for (const b of document.querySelectorAll('[data-board]')) b.setAttribute('aria-pressed', b.dataset.board === opt.board);
  drawThumbs(Surf.BOARDS[opt.board]);
  $('waveInfo').textContent = `浪速 ${(w.c * 3.6).toFixed(0)} km/h，碎波指數 ξ = ${w.irib.toFixed(2)}，${w.hollow > 0.6 ? '捲波，會形成管浪' : w.hollow > 0.15 ? '介於溢波和捲波' : '溢波，白浪從浪頂滾落'}。${opt.rndWave ? `每道浪高 ${(w.H * 0.82).toFixed(1)}–${(w.H * 1.18).toFixed(1)} m 隨機，陡度和崩潰速度也不同。` : ''}`;
  const b = Surf.BOARDS[opt.board]; $('boardInfo').textContent = `${b.size}，${b.vol} L，${b.fins}。${{ long: '最容易追到浪，轉彎慢。', mid: '穩定，適合畫大弧線。', short: '最難起乘，轉向最快。', fish: '板寬、平，鰭少，速度來得快但轉彎弧較大。' }[opt.board]}`;
  for (const [k, a] of [['quality', 'q'], ['shorts', 'shorts'], ['design', 'design']]) for (const b of document.querySelectorAll(`[data-${a}]`)) b.setAttribute('aria-pressed', b.dataset[a] === opt[k]); for (const k of ['moveTip', 'tip', 'moveTip2', 'tip2']) $(k).checked = opt[k.replace('2', '')]; document.body.classList.toggle('noMove', !opt.moveTip);  $('rndWave').checked = !!opt.rndWave; $('evOn').checked = opt.events !== false; $('lvBox').hidden = opt.events === false; $('assist').checked = opt.assist; $('force').checked = opt.force; $('legend').hidden = !opt.force; store.set('opt', opt); if (master) master.gain.value = opt.mute ? 0 : 0.5;
}
$('waves').innerHTML = Object.entries(Surf.WAVES).map(([k, w]) => `<button data-wave="${k}"><b>${w.name}</b><span>${w.H} m</span></button>`).join('');
$('boards').innerHTML = Object.entries(Surf.BOARDS).map(([k, b]) => `<button data-board="${k}"><b>${b.name}</b><span>${b.size}</span></button>`).join('');
$('designs').innerHTML = Object.entries(DESIGNS).map(([k, t]) => `<button data-design="${k}"><canvas width="152" height="208" aria-hidden="true"></canvas>${t}</button>`).join('');
$('designs').onclick = e => { const b = e.target.closest('button'); if (b) { opt.design = b.dataset.design; setDesign(opt.design); ui(); } };
$('legend').innerHTML = Object.values(ARR).map(([c, t]) => `<span><i style="background:#${c.toString(16).padStart(6, '0')}"></i>${t}</span>`).join('');
$('waves').onclick = $('boards').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.wave) opt.wave = b.dataset.wave; else opt.board = b.dataset.board; start(false); };
$('quality').onclick = e => { const b = e.target.closest('button'); if (b) { opt.quality = b.dataset.q; quality(); ui(); } }; $('shorts').onclick = e => { const b = e.target.closest('button'); if (b) { opt.shorts = b.dataset.shorts; setShorts(opt.shorts); ui(); } };
for (const k of ['moveTip', 'tip', 'moveTip2', 'tip2']) $(k).onchange = e => { opt[k.replace('2', '')] = e.target.checked; ui(); }; $('rndWave').onchange = e => { opt.rndWave = e.target.checked; ui(); }; $('evOn').onchange = e => { opt.events = e.target.checked; ui(); }; $('assist').onchange = e => { opt.assist = e.target.checked; ui(); }; $('force').onchange = e => { opt.force = e.target.checked; ui(); };
// 說明頁：第一次下水前自動打開，看完直接開始
const help = then => { const from = document.activeElement; $('helpClose').textContent = then ? '知道了，下水' : '關閉'; $('help').hidden = false; $('help').scrollTop = 0; $('helpClose').focus({ preventScroll: true });
  $('helpClose').onclick = () => { $('help').hidden = true; store.set('seen', 1); if (then) then(); else if (from) from.focus(); }; };
addEventListener('keydown', e => { if ($('help').hidden) return; e.stopImmediatePropagation(); if (e.code === 'Escape') { $('help').hidden = true; } }, true);
$('helpBtn').onclick = $('helpBtn2').onclick = () => help();
$('moreBtn').onclick = () => { const on = $('menu').classList.toggle('more'); $('moreBtn').textContent = on ? '收起設定' : '更多設定'; $('moreBtn').setAttribute('aria-expanded', on); $('menu').scrollTop = 0; };
$('go').onclick = () => mob || store.get('seen') ? start(true) : help(() => start(true)); $('again').onclick = () => start(true); $('back').onclick = $('quit').onclick = () => start(false);
$('resume').onclick = () => { paused = false; $('pause').hidden = true; ac?.resume(); document.activeElement?.blur?.(); }; $('camBtn').onclick = () => { camMode = camMode === 2 ? 0 : 2; camInit = true; }; $('pauseBtn').onclick = () => { if (mode === 'play' && !sim.end) { paused = true; $('pause').hidden = false; ac?.suspend(); $('resume').focus({ preventScroll: true }); } };
// 落水動畫中按一下就看結果；結果頁按 Space 或 Enter 直接再來一道。按住不放的 Space 不算，才不會跳過結果
const skip = () => { if (mode === 'play' && sim.end && endT > 0.35) { result(); return true; } }; $('ctl').addEventListener('pointerdown', skip);
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return; const c = e.code, fire = c === 'Space' || c === 'Enter';
  if (mode === 'result' && fire && (e.repeat || document.activeElement !== $('back'))) { e.preventDefault(); if (!e.repeat && performance.now() - resAt > 350) start(true); return; }
  if (e.repeat) return; if (fire && skip()) { e.preventDefault(); return; }
  if (c === 'KeyC') $('camBtn').click(); if (c === 'KeyH') { opt.moveTip = !opt.moveTip; ui(); } if (c === 'KeyV') { opt.force = !opt.force; ui(); } if (c === 'KeyM') { opt.mute = !opt.mute; ui(); }
  if (c === 'KeyR' && mode !== 'menu') start(true); if (c === 'Escape' && mode !== 'menu') sim.end ? start(false) : paused ? $('resume').click() : $('pauseBtn').click();
});

document.addEventListener('visibilitychange', () => { if (document.hidden) { $('pauseBtn').click(); ac?.suspend(); } else if (!paused) ac?.resume(); });
// 提示至少停 1.2 秒才換，免得一閃而過；趴板和快被白浪追上時要立刻換
let hint_ = ['', -9];
function hint() {
  const s = sim.end ? '' : coach(), now = sim.state !== 'stand' || !opt.tip || /^(白浪|白花|浪唇|現在|要過浪|快退|站得住|先別往前|Air 2|轉起來|落水了|速度不夠飛|管子變小|站太前)/.test(s);
  if (s !== hint_[0] && (now || sim.t - hint_[1] > (/^(現在|要過浪|快退|站得住|先別往前|Air 2|轉起來|落水了)/.test(hint_[0]) ? 0.45 : 1.2))) hint_ = [s, s ? sim.t : -9]; return hint_[0];
}
// 走板的文字和板面標示用同一個判斷，才不會互相矛盾
const WHY = { far: ['離白浪太遠，板尾壓不住', '，按 → 等浪靠近'], slow: ['速度不夠，撐不住板頭', '，按 ← 加速'], low: ['位置太低，板尾沒被浪蓋住', '，按 ↑ 往浪頂'], hollow: ['浪唇拋太遠，壓不到板尾', ''] };
function walkTip() {
  const q = sim.walkCue, y = WHY[q.why], i = sim.step_; if (q.cue === 'back') return `快退，用 Q：${y ? y[0] : '板頭快插水'}`;
  if (Math.abs(sim.om) > 0.6 || sim.backT > 0) return '';
  return q.cue === 'fwd' ? (i || !sim.moves.cross && sim.t - q.since < 3 ? '站得住，用 E 往前走' : '') : i && y ? `先別往前：${y[0]}${y[1]}` : '';
}
const AIR = { far: 'Air reverse：先按 → 等白浪靠近', ready: 'Air 1：按住 Space，再按住 ↓', climb: 'Air 2：Space 不放，改按住 ↑', slow: '速度不夠飛，先按住 ← 加速', go: '現在放開 Space，按住 ←', turn: '現在按住 ← 轉', spin: '轉起來了，等板尾落水', ride: '落水了，順著滑轉回來' };
const showMove = e => { const el = $('event'); el.textContent = mob ? e.replace('　', '\n') : e; el.className = e.includes('完美') ? 'g2' : e.includes('漂亮') ? 'g1' : ''; if (mob) { el.classList.toggle('long', e.split('　')[0].length > 12); void el.offsetWidth; el.classList.add('pop'); } };
const txt = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };   // 內容沒變就不動 DOM
function coach() {
  if (sim.tips.length) { tipS = sim.tips.pop(); sim.tips.length = 0; tipT = sim.t + 2.8; } if (opt.tip && sim.t < tipT && !(sim.p[2] < 1.5) && sim.cue.x < 0.6 && sim.cue.y < 0.55 && sim.walkCue.cue !== 'back' && !/go|turn|climb|spin/.test(sim.airCue)) return tipS;   // 差一點就做成的提示
  if (!opt.tip && sim.state === 'stand') return '';
  const w = sim.w;
  if (sim.state === 'prone') return sim.u > 4.2 / w.kf ? '浪來了，按住 Space 划水' : sim.ready ? (Controls.held ? '放開 Space 起乘' : '按一下 Space 起乘') : sim.early && !Controls.held ? '太早放開了，再按住 Space 划水' : '繼續按住，變紅再放開';
  if (sim.state !== 'stand') return '';
  if (sim.foam > 0.02 && sim.inFoam) return sim.foam > 0.55 ? '白浪快把你推倒了，按住 Space 蹲低撐住' : '白浪打到你了，按住 ← 衝出去';
  if (sim.struck) return '浪唇打到頭了，按住 Space 蹲低';
  const roomy = sim.inTube && w.tubes && !sim.win && Math.min(w.pitch, sim.tubeIn(1.2), sim.tubeIn(2.2)) > 0.6;   // 提示最少停 1.2 秒，所以要 1–2 秒後管子還是大的才叫人站起來
  if (w.hollow > 0.45 && sim.p[2] < 0 && !(roomy && sim.v[2] > 0.5) && w.cover(sim.u, sim.p[2] - 3.2) > 0.1) return w.tubes && sim.h < 0.2 && Math.min(w.pitch, sim.win ? 0 : sim.tubeIn(0.8)) < 0.35 ? '管子變小，按住 Space 蹲低，按 ← 衝' : '白花就在背後，現在按住 ← 衝出去';
  if (sim.inTube) { const next = sim.win ? 0 : sim.tubeIn(1.2); return !w.tubes ? '在管內，蹲低並守住高度' : roomy ? '大管！可以站起來，按 ← 衝出去' : Math.min(w.pitch, next) < 0.4 && next <= w.pitch ? '管子變小，按住 Space 蹲低' : '在管內，蹲低並守住高度'; }
  const wt = walkTip(); if (/^快退/.test(wt)) return wt;
  const ac = sim.airCue, eta = Math.max(0.6, 0.7 * sim.p[2] + 0.8 * sim.v[2] + 1.75);   // 現在開始等，大約幾秒後管子會蓋到人（離太遠、正在往外衝時估不準，不提示）
  const big = w.tubes && !sim.win && !sim.load && sim.stats.time > 6 && sim.b.moves.includes('barrel') && sim.p[2] > 0 && sim.p[2] < 5 && sim.v[2] < 0.5 && Math.min(sim.tubeIn(eta - 0.6), sim.tubeIn(eta + 0.8)) > 0.6;
  if (ac && ac !== 'far' && !(big && /ready|slow/.test(ac))) return AIR[ac];
  if (sim.cue.y > 0.55) return '要過浪了，按 ↓ + → 轉下來';
  if (sim.cue.x > 0.6) return '現在按 ↓ 甩 top turn';
  if (big) return '大管要來了，按 → 等它蓋過來';
  if (sim.stats.time < 6) return ['↑ 往浪頂　↓ 往浪底', '← 加速　→ 減速', '放開就會自己守住高度'][Math.min(2, sim.stats.time / 2 | 0)];
  if (sim.backT > 0.45 && sim.p[2] > 1.5) return sim.p[2] < 7.5 ? '現在按 ↑ 反彈' : '按住 → 衝回白浪';
  if (sim.p[2] < 1.5 && w.hollow < 0.25 || sim.p[2] < w.sTube * 0.9) return '白浪追上來了，按住 ← 加速';
  if (sim.pumping && sim.pumps > 1) return sim.pumps < 6 ? 'Pump 有效，繼續 ↓ 和 ↑ 輪流按' : wt;
  if (sim.bid !== 'long' && !sim.step_ && sim.contact && sim.p[2] < 6 && w.hollow < 0.5 && !sim.win) return '離白浪很近，↓ 和 ↑ 輪流按，pump 加速';
  if (sim.p[2] > 19) return '跑太前面了，按 → 減速等浪';
  if (sim.u > 2.2 / w.kf) return '掉到浪底了，按 ↑ 回到浪壁';
  if (ac === 'far') return AIR.far;
  return wt;
}
function result() {
  mode = 'result'; resAt = performance.now(); const s = sim.stats, sc = sim.score(), k = opt.wave + '.' + opt.board + (opt.rndWave ? '.r' : ''), rec = sim.end.kind !== 'missed' && sc > (best[k] || 0); if (rec) { best[k] = +sc.toFixed(2); store.set('best', best); }
  $('rTitle').textContent = { wipeout: '落水', exit: '滑完了', missed: '沒追到浪' }[sim.end.kind]; $('rWhy').textContent = Controls.say(sim.end.why); $('rScore').textContent = sc.toFixed(1); $('rBest').textContent = best[k] ? (rec ? '這個組合的新紀錄' : `這個組合最佳 ${best[k].toFixed(1)}`) : '估計分數，滿分 10';
  $('rStats').innerHTML = [['浪高', sim.w.H.toFixed(1) + ' m'], ['滑行', s.time.toFixed(1) + ' 秒'], ['距離', s.dist.toFixed(0) + ' m'], ['最高速', (s.vmax * 3.6).toFixed(0) + ' km/h'], ['最大負荷', s.gmax.toFixed(1) + ' G'], ['管內', s.tube.toFixed(1) + ' 秒'], ['轉彎', s.turns + ' 次']].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  { const by = {}; for (const m of sim.log) { const b = by[m.id] = by[m.id] || { n: 0, g: 0, q: -1 }; b.n++; if (m.q > b.q) Object.assign(b, { q: m.q, g: m.grade, note: m.note }); }
    $('rMoves').innerHTML = Object.entries(by).sort((a, b) => b[1].q - a[1].q).map(([id, b]) => `<li><b>${Surf.MOVES[id].name}</b><i class="g${b.g}">${Surf.GRADES[b.g]}</i><span>${b.n} 次${b.note ? `，最好 ${b.note}` : ''}</span></li>`).join('') || '<li>這道浪還沒做出動作</li>'; }
  $('result').hidden = false; $('hud').hidden = true; $('again').focus({ preventScroll: true });
}
// 效能：上限 60 fps（120/144 Hz 螢幕不會多算），選單、結果頁與省電模式 30 fps；跟不上時自動降解析度
const TOUCH = matchMedia('(pointer:coarse)').matches;   // 手機螢幕小、看得近，同樣的倍率會比電腦糊
const prMax = () => Math.min(devicePixelRatio || 1, { low: 1, mid: TOUCH ? 2 : 1.75, high: 2.5 }[opt.quality] || 1.75), prMin = () => Math.min(prMax() * 0.85, { low: 0.8, mid: 1.5, high: 2 }[opt.quality] || 1.5);
let last = performance.now(), next = 0, hudT = 0, slow = 0, pr = prMax(), ease = 0, good = 0, wait = 6, upAt = -99, avg = 0.016, probe = null, capped = false;
function size() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(pr); renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); pm.material.uniforms.px.value = h * pr * 0.9; }
addEventListener('resize', () => { size(); if (paused) renderer.render(scene, cam); }); size();   // 改大小會清空畫布，暫停時要自己補畫一格
function quality() {
  const q = opt.quality; pr = prMax(); ease = good = slow = 0; wait = 6; probe = null; capped = false; size(); water.defines = q === 'high' ? { HQ: 1 } : q === 'low' ? { LQ: 1 } : {}; water.needsUpdate = true; noiseTex.anisotropy = q === 'high' ? 4 : 1; noiseTex.needsUpdate = true;
  sunL.castShadow = q !== 'low'; sunL.shadow.mapSize.setScalar(q === 'high' ? 2048 : 1024); if (sunL.shadow.map) { sunL.shadow.map.dispose(); sunL.shadow.map = null; }
}
for (const b of document.querySelectorAll('[data-shorts] i')) b.style.backgroundImage = `url(${printCanvas(b.parentNode.dataset.shorts).toDataURL('image/jpeg', 0.8)})`;
setShorts(PRINTS[opt.shorts] ? opt.shorts : 'hibiscus'); quality();
// 螢幕更新率：75、90、144 Hz 若硬湊 60 fps，每幀間隔會忽長忽短；改成取更新率的整數分之一
let hz = 60, raf = 0; const iv = [];
function rate(d) { if (d > 4 && d < 100) iv.push(d); if (iv.length < 40) return; hz = 1000 / iv.sort((a, b) => a - b)[10]; iv.length = 0; }
// 跟不上時先試降一小步解析度：有變快才繼續降；沒變快 = 瓶頸不在畫素（例如手機省電模式把畫面鎖在 30 fps），就把畫質還原、改用穩定的 30 fps
// 30 fps 還是跟不上才會再降，而且有下限。順了一陣子會自動升回來，升了又卡就等久一點再試
function adapt(raw, want, now) {
  if (raw > 0.2 || mode === 'play' && sim.t < 1) return;
  avg += (raw - avg) * 0.06;
  if (raw > want * 1.45) { good = 0; if (++slow < 40) return; slow = 0;
    if (now - upAt < 8) wait = Math.min(wait * 2, 120);
    if (probe && avg > probe.m * 0.93) { pr = probe.pr; size(); capped = true; } const first = !capped; probe = null;
    if (capped && ease < 2) ease = 2; else if (pr > prMin() + 0.01) { if (first) probe = { pr, m: avg }; pr = Math.max(prMin(), pr * 0.88); size(); } else if (ease < 2) ease = 2;
  } else { if (good > 2) probe = null; if (ease && good > Math.max(wait, 30) && pr >= prMax() - 0.01) { ease = 0; good = 0; upAt = now; return; } slow = Math.max(0, slow - 0.5); good += raw; if (good > wait && pr < prMax() - 0.01) { good = 0; upAt = now; pr = Math.min(prMax(), pr / 0.88); size(); } }
}
function tick(now) {
  requestAnimationFrame(tick); rate(now - raf); raf = now;
  if (paused) { last = now; return; }
  const fps = opt.quality === 'low' || mode !== 'play' || ease > 1 ? 30 : 60, gap = 1000 * Math.max(1, Math.floor(hz / fps + (ease ? 0.6 : 0.3))) / Math.max(hz, fps);
  if (now < next - 2) return; next = Math.max(next + gap, now);
  const raw = Math.max(0, now - last) / 1000, dt = clamp(raw, 0, 0.05); last = now;
  adapt(raw, Math.max(gap, 1000 / fps) / 1000, now / 1000);
  frame(dt); if (mode !== 'play' || sim.end) prebuild();
}
function frame(dt) {
  T += dt; const demo = mode === 'menu';
  // 輸入與物理固定約每 1/60 秒算一次：掉到 30 或 20 fps 時一幀算兩、三次，手感才不會變
  const n = Math.max(1, Math.round(dt * 60)); for (let i = 0; i < n; i++) { last_ = demo ? Surf.pilot(sim) : Controls.read(sim, dt / n); if (sim.end) break; sim.step(dt / n, last_); }
  if (sim.end) { endT += dt; if (sim.end.kind === 'wipeout') { fallT += dt; if (fallT < 0.5) for (let i = 0; i < 26; i++) spray(sim.p[0] + rnd(0.6), sim.p[1] + 0.1, sim.p[2] + rnd(0.6), rnd(2.4) - 1, 1 + Math.random() * 3.6, rnd(2.4), 0.06 + Math.random() * 0.2, 0.9); }
    if (demo && endT > 1.2) start(false); else if (mode === 'play' && endT > (sim.end.kind === 'wipeout' ? 1.1 : 0.8)) result(); }
  const w = sim.w; U.time.value = T; U.amp.value = w.amp; U.pitch.value = clamp(w.pitch || 0, 0, 1); { const g = sim.win?.id === 'closeout' && sim.win.phase === 'warn' ? 1 : 0; U.warn.value += (g - U.warn.value) * (1 - Math.exp(-dt * 5)); } if (lipMesh) lipMesh.visible = hollowNow(w) > 0.15; U.off.value.set(sim.world[0] - (sim.p[0] - p0[0]), sim.world[2] - (sim.p[2] - p0[2])); land.position.set(-U.off.value.x * 0.6, 0, -U.off.value.y * 0.6); U.rider.value.set(...add(sim.p, sim.n, 0.5));
  { const c = sim.cue, k = 1 - Math.exp(-dt * 12), o = opt.tip && mode === 'play' && !sim.end ? 1 : 0; U.cue.value.x += (c.x * o - U.cue.value.x) * k; U.cue.value.y += (c.y * o - U.cue.value.y) * k; }
  drawRider(sim, dt); stepWake(sim, dt); stepSpray(sim, dt); camera(sim, dt); renderer.render(scene, cam);
  if (gRoar) { const d = 1 / (1 + Math.max(0, sim.p[2]) * 0.06 + Math.max(0, sim.u) * 0.05); gRoar.gain.value += ((demo ? 0.35 : 1.1) * d * w.amp * (sim.inTube ? 1.5 : 1) - gRoar.gain.value) * 0.05; gHiss.gain.value += ((demo || sim.end ? 0.02 : clamp(sim.Vr / 14, 0, 1) * (sim.contact ? 0.16 : 0.02) + clamp(sim.g - 1.2, 0, 2) * 0.08 + fan * 0.22) - gHiss.gain.value) * 0.12; }
  if (mode === 'play' && (hudT += dt) > 0.08) { hudT = 0;
    const V = sim.worldV; txt('spd', (Math.hypot(V[0], V[2]) * 3.6).toFixed(0)); $('spd').classList.toggle('up', sim.push > 0.3 || sim.pumpT < 0.4); txt('gs', sim.contact ? sim.g.toFixed(1) : '0.0'); txt('dst', sim.p[2] > 0 ? sim.p[2].toFixed(0) : '0'); if (mob) { txt('sco', sim.score().toFixed(1)); const calm = sim.stats.time > 8; if (calm !== 'calm' in document.body.dataset) calm ? document.body.dataset.calm = '' : delete document.body.dataset.calm; } txt('hint', Controls.say(hint())); $('hint').classList.toggle('hot', Controls.ready(sim)); Controls.label(sim);
    if (!sim.contact || sim.rev) { if (/^\S+ turn/.test($('event').textContent)) evT = 0; if (sim.events.some(e => /^Air/.test(e))) while (!/^Air/.test(sim.events[0])) sim.events.shift(); }   // 空中不讓前一招的字擋住人
    if (sim.events.length && evT < 0.8 && (sim.contact || sim.airT < 0.1)) { const e = sim.events.shift(); showMove(e); if (mob) { navigator.vibrate?.(e.includes('完美') ? [25, 40, 45] : 22); } evT = 1.6; } else if (sim.stats.tubeNow > 0.3 && !sim.events.length) { $('event').textContent = `管內 ${sim.stats.tubeNow.toFixed(1)} 秒`; evT = 0.6; } else if ((evT -= 0.08) < 0) txt('event', ''); }
}
start(false); $('load').remove(); requestAnimationFrame(tick);
window.__surf = { showMove, renderer, scene, parts: { walkM, sty, stepWake, stepSpray, drawRider, camera }, stepOnly: dt => { if (!sim.end) sim.step(dt, Controls.read(sim, dt)); }, keys: Controls.keys, get sim() { return sim; }, start, frame, opt, adapt, get pr() { return [pr, prMin(), prMax(), ease]; }, get fan() { return fan; }, cam: m => { camMode = m; camInit = true; }, pause: v => { paused = v; }, get last() { return last_; }, view: v => { dbgView = v; camInit = true; }, sty };
}
