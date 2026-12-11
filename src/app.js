(function(){
"use strict";
/* ================= constants ================= */
const CHARS='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const PUNCT='.,:;!?\'"-()&';
const BASIC=CHARS+PUNCT;
const LATIN1_EXTRA='ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿŒœ'+'¡¿«»‹›—–…‘’‚“”„•·@#$%*+/=<>[]{}|\\_~^`€£¥¢©®™°§¶†‡±×÷';
let GLYPHS=BASIC,NG=GLYPHS.length;
const NC=62,GARB=62,FW=16,FH=20,FN=320,TAU=0.025;
const isLowerCh=ch=>ch.toLowerCase()===ch&&ch.toUpperCase()!==ch,isUpperCh=ch=>ch.toUpperCase()===ch&&ch.toLowerCase()!==ch,isLetterCh=ch=>isLowerCh(ch)||isUpperCh(ch);
/* which letter the readers look for: letters and digits read as themselves; accented letters read as their base letter
   with the accent cut away (dotless i reads as l); other characters are not read */
let RB=[];
function buildReadBase(){
  RB=[...GLYPHS].map((ch,ci)=>{
    if(ci<NC)return {t:ci,cut:null};
    const d=ch.normalize('NFD');
    if(d.length>1&&CHARS.includes(d[0]))return {t:CHARS.indexOf(d[0]),alt:d[0]==='i'?CHARS.indexOf('l'):null,cut:d.includes('̧')?'below':'above',lower:isLowerCh(ch)};
    return null;
  });
}
buildReadBase();
const GROUPS=['Il1','O0o','Cc','Ss','Vv','Ww','Xx','Zz','Uu','Kk','Pp'];
const GROUP=new Int32Array(63);for(let i=0;i<63;i++)GROUP[i]=i;
for(const g of GROUPS){const ids=[...g].map(c=>CHARS.indexOf(c));for(const i of ids)GROUP[i]=ids[0];}
const SYM=new Set([...'AHIMOTUVWXYilmnovwx08'].map(c=>CHARS.indexOf(c)));
const FAMILIES={Sans:'Arial, Helvetica, "Liberation Sans", sans-serif',Serif:'Georgia, "Times New Roman", "Liberation Serif", serif',Mono:'"Courier New", Courier, "Liberation Mono", monospace'};
/* skeleton sources: your system's fonts, nine bundled open-licensed faces, or a font you upload */
const SKEL_FAMS={'System sans':FAMILIES.Sans,'System serif':FAMILIES.Serif,'System mono':FAMILIES.Mono};
for(const k of Object.keys(SEED_FONTS))SKEL_FAMS[k]='"ATL Seed '+k+'"';
SKEL_FAMS['Your font']=FAMILIES.Sans;
const SEED_LOADED=new Set(['System sans','System serif','System mono']);let uploadLabel='',uploadN=0;
function seedFam(){return SKEL_FAMS[P.font]||FAMILIES.Sans;}
async function ensureSeedFont(label){
  if(SEED_LOADED.has(label))return true;
  const f=SEED_FONTS[label];if(!f)return false;
  const bin=atob(f.b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  const ff=new FontFace('ATL Seed '+label,u.buffer);await ff.load();document.fonts.add(ff);SEED_LOADED.add(label);return true;
}
const LIFE_PRESETS={'Maze':[[3],[1,2,3,4,5]],'Mazectric':[[3],[1,2,3,4]],'Coral':[[3],[4,5,6,7,8]],'Life without Death':[[3],[0,1,2,3,4,5,6,7,8]],'Diamoeba':[[3,5,6,7,8],[5,6,7,8]],'Anneal':[[4,6,7,8],[3,5,6,7,8]],'Day & Night':[[3,6,7,8],[3,4,6,7,8]],'Lace':[[2,5],[0,1,2,3,4,5]]};
const RD_PRESETS={'Swollen':[55,62],'Ball terminals':[37,65],'Heavy':[78,61],'Halo':[29,57],'Freckled':[22,51]};
const MODELS={conway:"Conway's Life",life:'Life-like',lenia:'Lenia',rd:'Reaction–diffusion',bulbs:'Bulbs'};
const GENS_DEFAULT={conway:12,life:12,lenia:24,rd:24,bulbs:5},BAND_DEFAULT={conway:6,life:6,lenia:8,rd:14,bulbs:3.5};
const $=id=>document.getElementById(id);

/* ================= grid ================= */
let W=64,H=80,N=W*H,BASE=60,PF=4,U=20,SS=2,CW=128,CHT=160;
const UNITS={32:40,64:20,96:12,128:10};
/* grids keep a 4:5 cell ratio with the baseline at 3/4 of the height; the raster canvas uses SS pixels per cell */
function setGrid(w){W=w;H=w*5/4;BASE=w*15/16;PF=w/16;U=UNITS[w];SS=w>=64?2:4;CW=W*SS;CHT=H*SS;N=W*H;if(TC.width!==CW||TC.height!==CHT){TC.width=CW;TC.height=CHT;}}

/* ================= rasterising, thinning, distance ================= */
const rasterCache={};
const TC=document.createElement('canvas');TC.width=128;TC.height=160;
const tctx=TC.getContext('2d',{willReadFrequently:true}),xhCache={};
function xHeightPx(family){
  if(xhCache[family]!=null)return xhCache[family];
  tctx.setTransform(1,0,0,1,0,0);tctx.font='400 120px '+family;
  return xhCache[family]=tctx.measureText('x').actualBoundingBoxAscent||60;
}
const LOWER_PUNCT=new Set([...'.,:;-']);
/* prop scales zones about the baseline before thinning: lowercase by x-height, ascender and descender;
   capitals, digits and tall punctuation by cap height and descender; wid stretches horizontally */
function lowerish(ch){return isLowerCh(ch)||LOWER_PUNCT.has(ch);}
function raster(ci,family,weight,prop){
  const neutral=!prop||(prop.xh===1&&prop.asc===1&&prop.desc===1&&prop.cap===1&&prop.wid===1);
  const key=W+'|'+family+'|'+weight+(neutral?'':'|'+[prop.xh,prop.asc,prop.desc,prop.cap,prop.wid].join(',')),cache=rasterCache[key]||(rasterCache[key]={});
  const ch=GLYPHS[ci];
  if(cache[ch])return cache[ch];
  const wid=neutral?1:prop.wid,FS=BASE*SS,maxInk=CW*0.875;
  tctx.setTransform(1,0,0,1,0,0);tctx.clearRect(0,0,CW,CHT);
  tctx.font=weight+' '+FS+'px '+family;tctx.textBaseline='alphabetic';tctx.fillStyle='#000';
  const m=tctx.measureText(ch),l=m.actualBoundingBoxLeft,r=m.actualBoundingBoxRight,inkW=(l+r)*wid,s=inkW>maxInk?maxInk/inkW:1;
  tctx.translate(CW/2,0);tctx.scale(s*wid,1);tctx.fillText(ch,(l-r)/2,FS);
  let d=tctx.getImageData(0,0,CW,CHT).data;
  if(!neutral&&!(prop.xh===1&&prop.asc===1&&prop.desc===1&&prop.cap===1)){
    const lower=lowerish(ch),xh=xHeightPx(family)*FS/120,out=new Uint8ClampedArray(CW*CHT*4);
    for(let yo=0;yo<CHT;yo++){
      const u2=FS-(yo+0.5);let u;
      if(u2<0)u=u2/prop.desc;
      else if(lower){const xs=xh*prop.xh;u=u2<=xs?u2/prop.xh:xh+(u2-xs)/prop.asc;}
      else u=u2/prop.cap;
      const ys=FS-u-0.5,y0=Math.floor(ys),f=ys-y0;
      for(let x=0;x<CW;x++){
        const a0=(y0>=0&&y0<CHT)?d[(y0*CW+x)*4+3]:0,a1=(y0+1>=0&&y0+1<CHT)?d[((y0+1)*CW+x)*4+3]:0;
        out[(yo*CW+x)*4+3]=a0+(a1-a0)*f;}
    }
    d=out;
  }
  const g=new Uint8Array(N),thr=SS*SS*110;
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){let a=0;for(let j=0;j<SS;j++)for(let i=0;i<SS;i++)a+=d[((y*SS+j)*CW+x*SS+i)*4+3];if(a>thr)g[y*W+x]=1;}
  return cache[ch]=g;
}
/* Zhang–Suen thinning */
function thin(src){
  const g=Uint8Array.from(src),del=[];let changed=true;
  while(changed){changed=false;
    for(let pass=0;pass<2;pass++){del.length=0;
      for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x;if(!g[i])continue;
        const p2=g[i-W],p3=g[i-W+1],p4=g[i+1],p5=g[i+W+1],p6=g[i+W],p7=g[i+W-1],p8=g[i-1],p9=g[i-W-1];
        const b=p2+p3+p4+p5+p6+p7+p8+p9;if(b<2||b>6)continue;
        const a=(!p2&&p3)+(!p3&&p4)+(!p4&&p5)+(!p5&&p6)+(!p6&&p7)+(!p7&&p8)+(!p8&&p9)+(!p9&&p2);
        if(a!==1)continue;
        if(pass===0){if(p2&&p4&&p6)continue;if(p4&&p6&&p8)continue;}else{if(p2&&p4&&p8)continue;if(p2&&p6&&p8)continue;}
        del.push(i);}
      if(del.length){changed=true;for(const i of del)g[i]=0;}
    }}
  return g;
}
function thicken(sk,w){
  const g=Uint8Array.from(sk);if(w<=1)return g;
  for(let y=1;y<H-2;y++)for(let x=1;x<W-2;x++){const i=y*W+x;if(!sk[i])continue;
    if(w===2){g[i+1]=g[i+W]=g[i+W+1]=1;}else{g[i+1]=g[i-1]=g[i+W]=g[i-W]=1;}}
  for(let x=0;x<W;x++){g[x]=0;g[(H-1)*W+x]=0;}for(let y=0;y<H;y++){g[y*W]=0;g[y*W+W-1]=0;}
  return g;
}
/* exact Euclidean distance to the nearest feature cell (Felzenszwalb & Huttenlocher) */
const EDT={f:new Float64Array(161),d:new Float64Array(161),v:new Int32Array(161),z:new Float64Array(162),a:new Int32Array(161)};
function edt1(n){
  const f=EDT.f,d=EDT.d,v=EDT.v,z=EDT.z;let k=0;v[0]=0;z[0]=-1e20;z[1]=1e20;
  for(let q=1;q<n;q++){
    let s=((f[q]+q*q)-(f[v[k]]+v[k]*v[k]))/(2*q-2*v[k]);
    while(s<=z[k]){k--;s=((f[q]+q*q)-(f[v[k]]+v[k]*v[k]))/(2*q-2*v[k]);}
    k++;v[k]=q;z[k]=s;z[k+1]=1e20;
  }
  k=0;for(let q=0;q<n;q++){while(z[k+1]<q)k++;d[q]=(q-v[k])*(q-v[k])+f[v[k]];EDT.a[q]=v[k];}
}
/* distance plus the index of the nearest feature cell */
function edtNear(feature){
  const g=new Float64Array(N),rowOf=new Int32Array(N),out=new Float32Array(N),near=new Int32Array(N);
  for(let i=0;i<N;i++)g[i]=feature[i]?0:1e20;
  for(let x=0;x<W;x++){for(let y=0;y<H;y++)EDT.f[y]=g[y*W+x];edt1(H);for(let y=0;y<H;y++){g[y*W+x]=EDT.d[y];rowOf[y*W+x]=EDT.a[y];}}
  for(let y=0;y<H;y++){for(let x=0;x<W;x++)EDT.f[x]=g[y*W+x];edt1(W);for(let x=0;x<W;x++){out[y*W+x]=Math.sqrt(EDT.d[x]);const xs=EDT.a[x];near[y*W+x]=rowOf[y*W+xs]*W+xs;}}
  return {d:out,near};
}
function edt(feature){
  const g=new Float64Array(N),out=new Float32Array(N);
  for(let i=0;i<N;i++)g[i]=feature[i]?0:1e20;
  for(let x=0;x<W;x++){for(let y=0;y<H;y++)EDT.f[y]=g[y*W+x];edt1(H);for(let y=0;y<H;y++)g[y*W+x]=EDT.d[y];}
  for(let y=0;y<H;y++){for(let x=0;x<W;x++)EDT.f[x]=g[y*W+x];edt1(W);for(let x=0;x<W;x++)out[y*W+x]=Math.sqrt(EDT.d[x]);}
  return out;
}

/* ================= features: blurred 16x20 map ================= */
const pooled=new Float32Array(FN),tmpF=new Float32Array(FN),RAW=new Float32Array(FN);
function features(g,out){
  for(let y=0;y<FH;y++)for(let x=0;x<FW;x++){let s=0;for(let j=0;j<PF;j++){const row=(y*PF+j)*W+x*PF;for(let i=0;i<PF;i++)s+=g[row+i];}pooled[y*FW+x]=s;}
  for(let y=0;y<FH;y++)for(let x=0;x<FW;x++){const i=y*FW+x;tmpF[i]=(x>0?pooled[i-1]:0)+2*pooled[i]+(x<FW-1?pooled[i+1]:0);}
  let mean=0;
  for(let y=0;y<FH;y++)for(let x=0;x<FW;x++){const i=y*FW+x,v=(y>0?tmpF[i-FW]:0)+2*tmpF[i]+(y<FH-1?tmpF[i+FW]:0);RAW[i]=v;mean+=v;}
  mean/=FN;let nrm=0;
  for(let i=0;i<FN;i++){out[i]=RAW[i]-mean;nrm+=out[i]*out[i];}
  nrm=Math.sqrt(nrm)||1;for(let i=0;i<FN;i++)out[i]/=nrm;
  return out;
}
/* counters on the blurred map: background regions that do not touch the edge */
const holeLab=new Int8Array(FN),holeStack=new Int32Array(FN);
function holes(map){
  let mx=0;for(let i=0;i<FN;i++)if(map[i]>mx)mx=map[i];if(mx<=0)return 0;
  const thr=mx*0.35;for(let i=0;i<FN;i++)holeLab[i]=map[i]>=thr?1:0;
  let sp=0;
  const push=i=>{if(holeLab[i]===0){holeLab[i]=2;holeStack[sp++]=i;}};
  for(let x=0;x<FW;x++){push(x);push((FH-1)*FW+x);}for(let y=0;y<FH;y++){push(y*FW);push(y*FW+FW-1);}
  const flood=()=>{let n=0;while(sp){const i=holeStack[--sp];n++;const x=i%FW,y=(i-x)/FW;
    if(x>0)push(i-1);if(x<FW-1)push(i+1);if(y>0)push(i-FW);if(y<FH-1)push(i+FW);}return n;};
  flood();let count=0;
  for(let i=0;i<FN;i++)if(holeLab[i]===0){holeLab[i]=2;holeStack[sp++]=i;if(flood()>=2)count++;}
  return count;
}

/* ================= reader 1: neural network ================= */
const NN=(function(){
  const bin=atob(NN_B64),u8=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
  const layers=[];let off=0;
  for(const [nin,nout] of NN_META){
    const w=new Int8Array(u8.buffer.slice(off,off+nin*nout));off+=nin*nout;
    const sc=new Float32Array(u8.buffer.slice(off,off+4*nout));off+=4*nout;
    const b=new Float32Array(u8.buffer.slice(off,off+4*nout));off+=4*nout;
    layers.push({nin,nout,w,sc,b,h:new Float32Array(nout)});
  }
  return layers;
})();
const nnIn=new Float32Array(FN),nnP=new Float32Array(63);
function nnProbs(f){
  for(let k=0;k<FN;k++)nnIn[k]=f[k]*NN_SCALE;
  let x=nnIn;
  for(let li=0;li<NN.length;li++){const L=NN[li],h=L.h,last=li===NN.length-1;
    for(let j=0;j<L.nout;j++){let s=0;const o=j*L.nin;for(let k=0;k<L.nin;k++)s+=L.w[o+k]*x[k];s=s*L.sc[j]+L.b[j];h[j]=(!last&&s<0)?0:s;}
    x=h;}
  let mx=-1e9;for(let c=0;c<63;c++)if(x[c]>mx)mx=x[c];
  let sum=0;for(let c=0;c<63;c++){nnP[c]=Math.exp(x[c]-mx);sum+=nnP[c];}
  for(let c=0;c<63;c++)nnP[c]/=sum;
  return nnP;
}
/* ================= reader 2: template matching ================= */
let T=null,tClass=null,nT=0,tKey='';
function buildTemplates(){
  if(tKey==='64')return;tKey='64';
  const keepW=W;setGrid(64);
  const variants=[];for(const f of Object.values(FAMILIES))variants.push([f,'400']);
  variants.push([FAMILIES.Sans,'700'],[FAMILIES.Serif,'700']);
  nT=NC*variants.length*2;T=new Float32Array(nT*FN);tClass=new Uint8Array(nT);let t=0;
  for(let ci=0;ci<NC;ci++)for(const [f,w] of variants){
    const g=raster(ci,f,w);
    features(g,T.subarray(t*FN,(t+1)*FN));tClass[t++]=ci;
    features(thicken(thin(g),2),T.subarray(t*FN,(t+1)*FN));tClass[t++]=ci;
  }
  setGrid(keepW);
}
const tScores=new Float32Array(NC),tP=new Float32Array(NC);
function tplProbs(f){
  tScores.fill(-2);
  for(let t=0;t<nT;t++){let d=0;const off=t*FN;for(let k=0;k<FN;k++)d+=T[off+k]*f[k];const c=tClass[t];if(d>tScores[c])tScores[c]=d;}
  let mx=-2;for(let c=0;c<NC;c++)if(tScores[c]>mx)mx=tScores[c];
  let sum=0;for(let c=0;c<NC;c++){tP[c]=Math.exp((tScores[c]-mx)/TAU);sum+=tP[c];}
  for(let c=0;c<NC;c++)tP[c]/=sum;
  return tP;
}
/* margin of the intended letter over the best other letter, with lookalikes merged */
const gsum=new Float32Array(63);
function grouped(p,n,target,noGarb){
  gsum.fill(0);for(let c=0;c<n;c++)gsum[GROUP[c]]+=p[c];
  const tg=GROUP[target];let other=0,best=gsum[tg],top=tg;
  for(let g=0;g<n;g++){if(g===tg||(noGarb&&g===GARB))continue;const v=gsum[g];if(v>other)other=v;if(v>best){best=v;top=g;}}
  return {margin:gsum[tg]-other,correct:top===tg,top:top===tg?target:(top===GARB?-1:top)};
}
/* ================= reader 3: Tesseract ================= */
const CDN='https://cdn.jsdelivr.net/npm/';
const TESS={state:'idle',promise:null,slots:[],queue:[]};
const ocrSmall=document.createElement('canvas');
function drawForOcr(cv,g){
  ocrSmall.width=W;ocrSmall.height=H;
  const sc=ocrSmall.getContext('2d');sc.fillStyle='#fff';sc.fillRect(0,0,W,H);sc.fillStyle='#000';
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(g[y*W+x])sc.fillRect(x,y,1,1);
  const k=120/H,pad=18;cv.width=Math.round(W*k)+pad*2;cv.height=Math.round(H*k)+pad*2;
  const c=cv.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,cv.width,cv.height);
  c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';c.drawImage(ocrSmall,pad,pad,Math.round(W*k),Math.round(H*k));
}
function loadScript(src){return new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=()=>res();s.onerror=()=>rej(new Error('a script was blocked or could not be reached'));document.head.append(s);});}
function idbPut(key,val){return new Promise((res,rej)=>{
  const rq=indexedDB.open('keyval-store');
  rq.onupgradeneeded=()=>{rq.result.createObjectStore('keyval');};
  rq.onerror=()=>rej(rq.error);
  rq.onsuccess=()=>{const db=rq.result;try{const tx=db.transaction('keyval','readwrite');tx.objectStore('keyval').put(val,key);tx.oncomplete=()=>{db.close();res();};tx.onerror=()=>rej(tx.error);}catch(e){rej(e);}};
});}
function timeout(p,ms,what){return Promise.race([p,new Promise((_,rej)=>setTimeout(()=>rej(new Error(what+' timed out')),ms))]);}
/* Tesseract.js is tried from a copy served next to the page first (vendor/tesseract, as on GitHub Pages),
   then from the jsDelivr CDN with the English data from tess/eng-data.js (as inside Claude, where .wasm and .gz files cannot be served). */
const TESS_LOCAL='vendor/tesseract/';
async function tessSource(){
  const abs=u=>new URL(u,document.baseURI).href;
  try{const r=await fetch(abs(TESS_LOCAL+'tesseract.min.js'),{method:'HEAD',cache:'no-store'});
    if(r.ok)return {name:'bundled',script:abs(TESS_LOCAL+'tesseract.min.js'),opts:{workerPath:abs(TESS_LOCAL+'worker.min.js'),corePath:abs(TESS_LOCAL+'core'),langPath:abs(TESS_LOCAL+'lang'),gzip:true,cacheMethod:'none'}};}catch(e){}
  return {name:'CDN',script:CDN+'tesseract.js@5.1.1/dist/tesseract.min.js',preload:true,opts:{workerPath:CDN+'tesseract.js@5.1.1/dist/worker.min.js',corePath:CDN+'tesseract.js-core@5.1.1',langPath:abs('tess'),gzip:false}};
}
function ensureTess(){
  if(TESS.promise)return TESS.promise;
  const say=m=>{$('tessMsg').textContent=m;};
  TESS.promise=(async()=>{
    try{
      TESS.state='loading';say('Loading Tesseract…');
      const src=await tessSource();TESS.source=src.name;
      if(!window.Tesseract)await timeout(loadScript(src.script),30000,'Loading the engine');
      if(src.preload){try{await loadScript('tess/eng-data.js');const bin=atob(window.__TESS_ENG),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);window.__TESS_ENG=null;await idbPut('./eng.traineddata',u);}catch(e){}}
      say('Starting Tesseract…');
      const n=Math.max(1,Math.min(3,(navigator.hardwareConcurrency||2)-1));
      for(let i=0;i<n;i++){
        const w=await timeout(window.Tesseract.createWorker('eng',1,src.opts),60000,'Starting the engine');
        await w.setParameters({tessedit_pageseg_mode:(window.__TESS_PSM||'10'),tessedit_char_whitelist:CHARS});
        TESS.slots.push({w:w,busy:false,cv:document.createElement('canvas')});
      }
      TESS.state='ready';say('Tesseract is reading ('+src.name+' copy, '+n+(n===1?' worker':' workers')+'). Growth is much slower with it.');return true;
    }catch(e){
      TESS.state='failed';TESS.promise=null;
      say('Tesseract could not start here ('+(e&&e.message?e.message:e)+'). The other readers are still in use.');return false;
    }
  })();
  return TESS.promise;
}
function pump(){
  for(const slot of TESS.slots){
    if(slot.busy||!TESS.queue.length)continue;
    const q=TESS.queue.shift();slot.busy=true;drawForOcr(slot.cv,q.grid);
    slot.w.recognize(slot.cv).then(out=>{
      const d=out.data||{},ch=(d.text||'').replace(/\s/g,'')[0],top=ch?CHARS.indexOf(ch):-1;
      const correct=top>=0&&GROUP[top]===GROUP[q.ci],conf=Math.max(0,Math.min(1,(d.confidence||0)/100));
      q.resolve({margin:correct?conf:-conf,correct,top});
    },()=>q.resolve({margin:-1,correct:false,top:-1})).then(()=>{slot.busy=false;pump();});
  }
}
function readTess(g,ci){return new Promise(resolve=>{TESS.queue.push({grid:Uint8Array.from(g),ci,resolve});pump();});}

/* ================= legibility ================= */
/* Readers know normal proportions, so a letter grown at new proportions is mapped back before it is read:
   each reader cell takes the strongest cell over the area it covers, so thin strokes survive shrinking. */
let UNWARP=null;
function buildUnwarp(){
  const p=P.prop;
  if(!p||(p.xh===1&&p.asc===1&&p.desc===1&&p.cap===1&&p.wid===1)){UNWARP=null;return;}
  const xhC=xHeightPx(seedFam())*BASE/120;
  const fwd=(u,lower)=>u<0?u*p.desc:lower?(u<=xhC?u*p.xh:xhC*p.xh+(u-xhC)*p.asc):u*p.cap;
  const rows=lower=>{const r=[];for(let yo=0;yo<H;yo++){const a=BASE-fwd(BASE-yo,lower),b=BASE-fwd(BASE-yo-1,lower);
    r.push([Math.max(0,Math.floor(Math.min(a,b))),Math.min(H-1,Math.ceil(Math.max(a,b))-1)]);}return r;};
  const cols=[];for(let xo=0;xo<W;xo++){const a=W/2+(xo-W/2)*p.wid,b=W/2+(xo+1-W/2)*p.wid;cols.push([Math.max(0,Math.floor(a)),Math.min(W-1,Math.ceil(b)-1)]);}
  UNWARP={lower:rows(true),cap:rows(false),cols};
}
function readerView(g,ci){
  if(!UNWARP)return g;
  const rm=lowerish(GLYPHS[ci])?UNWARP.lower:UNWARP.cap,cm=UNWARP.cols,out=new Uint8Array(N);
  for(let yo=0;yo<H;yo++){const [y0,y1]=rm[yo];if(y1<y0)continue;
    for(let xo=0;xo<W;xo++){const [x0,x1]=cm[xo];let v=0;
      for(let y=y0;y<=y1&&!v;y++)for(let x=x0;x<=x1;x++)if(g[y*W+x]){v=1;break;}
      out[yo*W+xo]=v;}}
  return out;
}
let P={},REF={neural:[],template:[],tesseract:[],holes:[],neuralTop:[],templateTop:[],tesseractTop:[],neuralTopM:[],templateTopM:[],tesseractTopM:[]},CUT={x:0,cap:0,base:0};
const fbuf=new Float32Array(FN);
function cutAccent(g,rb){
  const out=Uint8Array.from(g);
  if(rb.cut==='above'){const lim=rb.lower?CUT.x:CUT.cap;for(let i=0;i<lim*W;i++)out[i]=0;}
  else{for(let i=(CUT.base+1)*W;i<N;i++)out[i]=0;}
  return out;
}
async function legibility(g,ci,allowTess){
  const rb=RB[ci];
  if(!rb)return {score:1,raw:1,correct:true,top:ci,topo:false,detail:'not checked by the readers',unchecked:true};
  const t=rb.t;
  g=readerView(g,ci);if(rb.cut)g=cutAccent(g,rb);
  features(g,fbuf);
  /* a reader that cannot read the clean seed letter judges growth against how it sees that seed letter */
  const pick=(name,p,n)=>{
    let r=grouped(p,n,t);if(rb.alt!=null){const r2=grouped(p,n,rb.alt);if(r2.margin>r.margin)r=r2;}
    const rt=REF[name+'Top'][t];
    if(P.normalise&&!(REF[name][t]>0.05)&&rt>=0&&GROUP[rt]!==GROUP[t]){
      /* the letter passes if it reads as itself or as the reader saw its seed; the non-letter class is ignored */
      const r0=grouped(p,n,t,true),r3=grouped(p,n,rt,true),use3=r3.margin>r0.margin,b=use3?r3:r0;
      r={margin:b.margin,correct:r0.correct||r3.correct,top:b.top,seedRel:use3};
    }
    return r;};
  const parts=[];
  if(P.rNeural)parts.push(['neural',pick('neural',nnProbs(fbuf),63)]);
  if(P.rTemplate)parts.push(['template',pick('template',tplProbs(fbuf),NC)]);
  const topo=P.topo&&REF.holes[t]!=null&&holes(RAW)!==REF.holes[t];
  if(allowTess&&P.rTess&&TESS.state==='ready'){
    let r=await readTess(g,t);const conf=Math.abs(r.margin);
    if(rb.alt!=null&&r.top>=0&&GROUP[r.top]===GROUP[rb.alt])r={margin:conf,correct:true,top:r.top};
    if(P.normalise&&!(REF.tesseract[t]>0.05)&&REF.tesseractTop[t]>=0){const same=r.top>=0&&GROUP[r.top]===GROUP[REF.tesseractTop[t]];r={margin:same?conf:-conf,correct:same,top:r.top,seedRel:true};}
    parts.push(['tesseract',r]);
  }
  if(!parts.length)return {score:1,raw:1,correct:true,top:ci,topo:false,detail:'no reader'};
  let sum=0,min=1,rsum=0,rmin=1,ok=0,top=ci;const detail=[];
  for(const [name,r] of parts){
    let s=Math.max(0,r.margin);const ref=r.seedRel?REF[name+'TopM'][t]:REF[name][t];
    if(P.normalise&&ref>0.05)s=Math.min(1,s/ref);
    sum+=s;if(s<min)min=s;rsum+=r.margin;if(r.margin<rmin)rmin=r.margin;
    if(r.correct)ok++;else if(top===ci)top=r.top;
    detail.push(name+' '+Math.round(s*100)+'%'+(r.seedRel?' (judged against the seed letter)':''));
  }
  const strict=P.combine==='Strictest';
  let score=strict?min:sum/parts.length,raw=strict?rmin:rsum/parts.length;if(topo){score*=0.6;raw-=0.2;}
  const correct=strict?ok===parts.length:ok*2>=parts.length;
  return {score,raw,correct,top:correct?ci:top,topo,detail:(rb.cut?'read as '+CHARS[t]+' · ':'')+detail.join(' · ')+(topo?' · counter closed':'')};
}
async function buildRefs(id){
  REF={neural:[],template:[],tesseract:[],holes:[],neuralTop:[],templateTop:[],tesseractTop:[],neuralTopM:[],templateTopM:[],tesseractTopM:[]};
  const gs=[],seedRead=(name,p,n,ci)=>{REF[name][ci]=grouped(p,n,ci).margin;const top=grouped(p,n,ci,true).top;REF[name+'Top'][ci]=top;REF[name+'TopM'][ci]=top>=0?grouped(p,n,top,true).margin:0;};
  for(let ci=0;ci<NC;ci++){
    const g=readerView(raster(ci,seedFam(),'400',P.prop),ci);gs.push(g);features(g,fbuf);
    seedRead('neural',nnProbs(fbuf),63,ci);
    seedRead('template',tplProbs(fbuf),NC,ci);
    REF.holes[ci]=holes(RAW);
  }
  const rowsOf=g=>{let top=H,bot=-1;for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(g[y*W+x]){if(y<top)top=y;bot=y;}return [top,bot];};
  const mg=Math.max(1,Math.round(BASE/30)),xr=rowsOf(gs[CHARS.indexOf('x')]),hr=rowsOf(gs[CHARS.indexOf('H')]);
  CUT={x:Math.max(0,xr[0]-mg),cap:Math.max(0,hr[0]-mg),base:Math.min(H-1,xr[1]+mg)};
  if(P.rTess&&TESS.state==='ready'){
    await Promise.all(gs.map((g,ci)=>readTess(g,ci).then(r=>{REF.tesseract[ci]=r.margin;REF.tesseractTop[ci]=r.top;REF.tesseractTopM[ci]=Math.abs(r.margin);})));
  }
}

/* ================= automata ================= */
function rng(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
let KER=null;
function buildKernel(){
  const R=P.lR,sx=1+0.6*P.grain,sy=1-0.6*P.grain,ext=Math.ceil(R*1.4),dx=[],dy=[],w=[];let sum=0;
  for(let j=-ext;j<=ext;j++)for(let i=-ext;i<=ext;i++){
    const r=Math.hypot(i/sx,j/sy)/R;if(r<=0||r>=1)continue;
    const k=Math.exp(4-1/(r*(1-r)));if(k<1e-4)continue;dx.push(i);dy.push(j);w.push(k);sum+=k;}
  KER={dx:Int32Array.from(dx),dy:Int32Array.from(dy),w:Float32Array.from(w.map(v=>v/sum)),n:w.length};
}
function threshold(F,mask,thr){const g=new Uint8Array(N);for(let i=0;i<N;i++)g[i]=(F[i]>=thr||(P.anchor&&mask[i]))?1:0;return g;}
function mirror(a,ax){
  for(let y=0;y<H;y++){const row=y*W;for(let x=0;x<W;x++){const m=ax-x;if(m<=x)break;if(m<W)a[row+m]=a[row+x];}}
}
function lifeRule(){
  if(P.model==='conway')return {B:[0,0,0,1,0,0,0,0,0],S:[0,0,1,1,0,0,0,0,0],pb:1,pd:1,grain:0};
  return {B:P.B,S:P.S,pb:P.birth,pd:P.decay,grain:P.grain};
}
function lifeStep(st){
  const R=lifeRule(),cur=st.cur,nx=new Uint8Array(N),rand=st.rand,bw=st.bw,mask=st.mask,wh=1+R.grain,wv=1-R.grain,ch=P.chaos;let diff=0;
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x;
    let n=cur[i-W-1]+cur[i-W+1]+cur[i+W-1]+cur[i+W+1]+wh*(cur[i-1]+cur[i+1])+wv*(cur[i-W]+cur[i+W]);
    n=Math.min(8,Math.round(n));let v=cur[i];
    if(v){
      if(!(P.anchor&&mask[i])){if(!R.S[n]){if(rand()<R.pd)v=0;}else if(ch>0&&rand()<ch*0.04)v=0;}
    }else{
      const b=bw[i];
      if(b>0.005){if(R.B[n]){if(rand()<R.pb*b)v=1;}else if(n>0&&ch>0&&rand()<ch*0.12*b)v=1;}
    }
    nx[i]=v;if(v!==cur[i])diff++;
  }
  if(st.axis>=0)mirror(nx,st.axis);
  return diff?{grid:nx}:null;
}
function leniaStep(st){
  const F=st.F,nf=new Float32Array(N),K=KER,nk=K.n,mu=P.lMu,s2=2*P.lSig*P.lSig,dt=P.lDt,bw=st.bw,mask=st.mask,rand=st.rand,ch=P.chaos;let maxd=0;
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x,b=bw[i];
    if(b<0.003){nf[i]=(P.anchor&&mask[i])?1:0;continue;}
    let u=0;for(let k=0;k<nk;k++){const xx=x+K.dx[k],yy=y+K.dy[k];if(xx<0||yy<0||xx>=W||yy>=H)continue;u+=K.w[k]*F[yy*W+xx];}
    let v=F[i]+dt*(2*Math.exp(-(u-mu)*(u-mu)/s2)-1);
    if(ch>0&&u>0.01)v+=ch*0.3*(rand()-0.5);
    v=(v<0?0:v>1?1:v)*b;if(P.anchor&&mask[i])v=1;
    nf[i]=v;const d=Math.abs(v-F[i]);if(d>maxd)maxd=d;
  }
  if(st.axis>=0)mirror(nf,st.axis);
  return maxd>1e-4?{F:nf,grid:threshold(nf,mask,P.lThr)}:null;
}
function rdStep(st){
  const f=P.rF,k=P.rK,bw=st.bw,mask=st.mask;
  let A=st.A,B=st.B,A1=new Float32Array(N).fill(1),B1=new Float32Array(N),A2=new Float32Array(N).fill(1),B2=new Float32Array(N);
  for(let s=0;s<P.rSub;s++){
    const An=(s&1)?A2:A1,Bn=(s&1)?B2:B1;
    for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x,a=A[i],b=B[i];
      const la=-a+0.2*(A[i-1]+A[i+1]+A[i-W]+A[i+W])+0.05*(A[i-W-1]+A[i-W+1]+A[i+W-1]+A[i+W+1]);
      const lb=-b+0.2*(B[i-1]+B[i+1]+B[i-W]+B[i+W])+0.05*(B[i-W-1]+B[i-W+1]+B[i+W-1]+B[i+W+1]);
      const ab2=a*b*b;let na=a+(la-ab2+f*(1-a)),nb=b+(0.5*lb+ab2-(k+f)*b);
      na=na<0?0:na>1?1:na;nb=(nb<0?0:nb>1?1:nb)*bw[i];if(P.anchor&&mask[i]&&nb<0.3)nb=0.3;
      An[i]=na;Bn[i]=nb;}
    A=An;B=Bn;
  }
  A=Float32Array.from(A);B=Float32Array.from(B);
  if(st.axis>=0){mirror(A,st.axis);mirror(B,st.axis);}
  return {A,B,grid:threshold(B,mask,P.rThr)};
}

/* Bulbs: discs that bud touching neighbours inside the band, like a marquee sign */
function bulbR(st){return P.bSize*(1+P.bVar*(2*st.rand()-1));}
function discFree(list,x,y,r,gap,skip){
  for(let i=0;i<list.length;i++){const d=list[i];if(d===skip)continue;const dx=d.x-x,dy=d.y-y,m=d.r+r+gap;if(dx*dx+dy*dy<m*m-1e-6)return false;}
  return true;
}
function discInBand(st,x,y,r){
  if(x-r<1||y-r<1||x+r>W-1||y+r>H-1)return false;
  return st.bw[Math.floor(y)*W+Math.floor(x)]>0.5;
}
function rasterDiscs(discs){
  const g=new Uint8Array(N);
  for(const d of discs){
    const x0=Math.max(0,Math.floor(d.x-d.r)),x1=Math.min(W-1,Math.floor(d.x+d.r)),y0=Math.max(0,Math.floor(d.y-d.r)),y1=Math.min(H-1,Math.floor(d.y+d.r)),rr=d.r*d.r*0.92;
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const nx=Math.max(x,Math.min(d.x,x+1)),ny=Math.max(y,Math.min(d.y,y+1)),dx=nx-d.x,dy=ny-d.y;
      if(dx*dx+dy*dy<rr)g[y*W+x]=1;}
  }
  return g;
}
function mirrorDiscs(st,list,fresh){
  /* keep the letter symmetric: new bulbs on the right are dropped, new bulbs on the left get a twin */
  const X=(st.axis+1)/2,gap=P.bGap*P.bSize,out=list.filter(d=>!fresh.has(d)||d.x<=X+0.05);
  for(const d of list){if(!fresh.has(d)||d.x>X-0.3)continue;const t={x:2*X-d.x,y:d.y,r:d.r,seed:d.seed,gen:d.gen};
    if(discInBand(st,t.x,t.y,t.r)&&discFree(out,t.x,t.y,t.r,gap))out.push(t);}
  return out;
}
function seedDiscs(st){
  const cells=[];for(let i=0;i<N;i++)if(st.base[i])cells.push(i);
  for(let i=cells.length-1;i>0;i--){const j=Math.floor(st.rand()*(i+1));const t=cells[i];cells[i]=cells[j];cells[j]=t;}
  const gap=P.bGap*P.bSize,jit=P.chaos*1.5;let discs=[];
  for(const i of cells){
    const x=(i%W)+0.5+(st.rand()-0.5)*jit,y=Math.floor(i/W)+0.5+(st.rand()-0.5)*jit,r=bulbR(st);
    if(x-r<0.5||y-r<0.5||x+r>W-0.5||y+r>H-0.5)continue;
    if(discFree(discs,x,y,r,gap))discs.push({x,y,r,seed:1,gen:0});
  }
  if(st.axis>=0)discs=mirrorDiscs(st,discs,new Set(discs));
  return discs;
}
function bulbStep(st){
  const gap=P.bGap*P.bSize,all=st.discs.slice(),fresh=new Set(),order=all.map((_,i)=>i);
  for(let i=order.length-1;i>0;i--){const j=Math.floor(st.rand()*(i+1));const t=order[i];order[i]=order[j];order[j]=t;}
  for(const oi of order){const d=all[oi];if(st.rand()>P.bSpawn)continue;
    for(let t=0;t<8;t++){const r=bulbR(st),a=st.rand()*6.2832,dist=d.r+r+gap+0.02,x=d.x+dist*Math.cos(a),y=d.y+dist*Math.sin(a);
      if(discInBand(st,x,y,r)&&discFree(all,x,y,r,gap)){const nd={x,y,r,seed:0,gen:st.gens+1};all.push(nd);fresh.add(nd);break;}}
  }
  let out=all;
  if(P.chaos>0)out=all.filter(d=>d.seed||fresh.has(d)||st.rand()>P.chaos*0.15);
  if(st.axis>=0)out=mirrorDiscs(st,out,fresh);
  if(!fresh.size&&out.length===st.discs.length)return null;
  return {discs:out,grid:rasterDiscs(out)};
}
function propose(st){return P.model==='lenia'?leniaStep(st):P.model==='rd'?rdStep(st):P.model==='bulbs'?bulbStep(st):lifeStep(st);}
/* a smaller version of a refused step: a fraction lam of the change */
function soften(st,cand,lam){
  if(cand.discs){const old=new Set(st.discs),keep=st.discs.filter(d=>cand.discs.includes(d)||d.seed);
    for(const d of cand.discs)if(!old.has(d)&&st.rand()<lam)keep.push(d);return {discs:keep,grid:rasterDiscs(keep)};}
  if(cand.F){const nf=new Float32Array(N);for(let i=0;i<N;i++)nf[i]=st.F[i]+lam*(cand.F[i]-st.F[i]);return {F:nf,grid:threshold(nf,st.mask,P.lThr)};}
  if(cand.B){const A=new Float32Array(N),B=new Float32Array(N);for(let i=0;i<N;i++){A[i]=st.A[i]+lam*(cand.A[i]-st.A[i]);B[i]=st.B[i]+lam*(cand.B[i]-st.B[i]);}return {A,B,grid:threshold(B,st.mask,P.rThr)};}
  const g=new Uint8Array(N);for(let i=0;i<N;i++)g[i]=(cand.grid[i]!==st.cur[i]&&st.rand()<lam)?cand.grid[i]:st.cur[i];
  return {grid:g};
}
function measureWeight(g,sk){
  const bg=new Uint8Array(N);for(let i=0;i<N;i++)bg[i]=g[i]?0:1;
  const d=edt(bg);let s=0,n=0;
  for(let i=0;i<N;i++)if(sk[i]&&g[i]){s+=d[i];n++;}
  return n?Math.max(1,2*s/n-1):0;
}

/* ================= glyph cultures ================= */
let SKEL=[],SEEDS=[],ANCH=[],BASES=[],BANDW=[],AXIS=[],XROW=0,CAPROW=0;
const N8=i=>[i-1,i+1,i-W,i+W,i-W-1,i-W+1,i+W-1,i+W+1];
/* remove branches shorter than L cells, one connected piece at a time, so a dot or short stroke is never lost */
function prune(sk,L){
  if(L<=0)return sk;
  const out=new Uint8Array(N),seen=new Int32Array(N);let cid=0;
  for(let s=0;s<N;s++){if(!sk[s]||seen[s])continue;
    cid++;const comp=[s];seen[s]=cid;for(let q=0;q<comp.length;q++)for(const j of N8(comp[q]))if(j>=0&&j<N&&sk[j]&&!seen[j]){seen[j]=cid;comp.push(j);}
    const g=new Uint8Array(N);for(const i of comp)g[i]=1;
    const nb=i=>{let n=0;for(const j of N8(i))n+=g[j]||0;return n;};
    for(let t=0;t<L;t++){const rm=comp.filter(i=>g[i]&&nb(i)<=1);if(!rm.length)break;for(const i of rm)g[i]=0;}
    let left=0;for(const i of comp)left+=g[i];
    if(left<2){for(const i of comp)out[i]=1;continue;}
    for(let t=0;t<L;t++){const add=[];for(const i of comp)if(g[i]&&nb(i)===1)for(const j of N8(i))if(sk[j]&&!g[j]&&seen[j]===cid)add.push(j);
      if(!add.length)break;for(const j of add)g[j]=1;}
    for(const i of comp)if(g[i])out[i]=1;
  }
  return out;
}
function outlineOf(r){const o=new Uint8Array(N);for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x;if(r[i]&&(!r[i-1]||!r[i+1]||!r[i-W]||!r[i+W]))o[i]=1;}return o;}
function stripesOf(r){const p=Math.max(2,Math.round(BASE/10)),o=new Uint8Array(N);for(let y=0;y<H;y++)if(y%p===0)for(let x=0;x<W;x++)o[y*W+x]=r[y*W+x];return o;}
function pointsOf(sk){
  const dd=Math.pow(BASE/7.5,2),pts=[],o=new Uint8Array(N),deg=i=>{let n=0;for(const j of N8(i))n+=sk[j]||0;return n;};
  const cells=[];for(let i=0;i<N;i++)if(sk[i])cells.push(i);
  cells.sort((a,b)=>{const da=deg(a),db=deg(b),ka=(da===1||da>2)?0:1,kb=(db===1||db>2)?0:1;return ka-kb||a-b;});
  for(const i of cells){const x=i%W,y=(i-x)/W;if(pts.every(([px,py])=>(px-x)*(px-x)+(py-y)*(py-y)>=dd)){pts.push([x,y]);o[i]=1;}}
  return o;
}
/* the growth band: a fixed distance from the seed, or with contrast, wider along the stress and narrower across it */
function bandField(seed){
  const bw=new Float32Array(N);
  if(!(P.contrast>0)){const d=edt(seed);for(let i=0;i<N;i++){const t=(d[i]-P.band)/0.7;bw[i]=t>12?0:1/(1+Math.exp(t));}return bw;}
  const {d,near}=edtNear(seed),R=Math.max(2,Math.round(BASE/10)),th=(90-P.stress)*Math.PI/180,bandAt=new Float32Array(N);
  for(let i=0;i<N;i++){if(!seed[i])continue;const x=i%W,y=(i-x)/W;let sxx=0,syy=0,sxy=0;
    for(let dy=-R;dy<=R;dy++){const yy=y+dy;if(yy<0||yy>=H)continue;for(let dx=-R;dx<=R;dx++){const xx=x+dx;if(xx<0||xx>=W||!seed[yy*W+xx])continue;sxx+=dx*dx;syy+=dy*dy;sxy+=dx*dy;}}
    const phi=-0.5*Math.atan2(2*sxy,sxx-syy),f=Math.abs(Math.cos(phi-th));
    bandAt[i]=Math.max(0.5,P.band*(1+P.contrast*(2*f-1)));}
  for(let i=0;i<N;i++){const t=(d[i]-bandAt[near[i]])/0.7;bw[i]=t>12?0:1/(1+Math.exp(t));}
  return bw;
}
function prepareSeeds(){
  SKEL=[];SEEDS=[];ANCH=[];BASES=[];BANDW=[];AXIS=[];
  const fam=seedFam();
  for(let ci=0;ci<NG;ci++){
    const r=raster(ci,fam,'400',P.prop);let sk=thin(r);if(P.prune>0)sk=prune(sk,P.prune);
    let seed,anch,base;
    switch(P.seedType){
      case 'Outline':{base=outlineOf(r);seed=thicken(base,P.weight);anch=seed;break;}
      case 'Stripes':{base=stripesOf(r);seed=base;anch=base;break;}
      case 'Points':{base=pointsOf(sk);seed=thicken(base,P.weight);anch=seed;break;}
      case 'Solid':{base=r;seed=r;anch=thicken(sk,P.weight);break;}
      default:{base=sk;seed=thicken(sk,P.weight);anch=seed;}
    }
    if(P.model==='bulbs'){seed=base;anch=base;}
    SKEL.push(sk);SEEDS.push(seed);ANCH.push(anch);BASES.push(base);
    BANDW.push(bandField(seed));
    let a0=W,b0=-1;for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(seed[y*W+x]){if(x<a0)a0=x;if(x>b0)b0=x;}
    AXIS.push(b0<0?-1:a0+b0);
  }
  const top=g=>{for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(g[y*W+x])return y;return Math.round(BASE/2);};
  XROW=top(raster(CHARS.indexOf('x'),fam,'400',P.prop));
  CAPROW=top(raster(CHARS.indexOf('H'),fam,'400',P.prop));
}
function newGlyph(ci,k,salt){
  const seed=SEEDS[ci],mask=ANCH[ci],bw=BANDW[ci];salt=salt||0;
  const st={ci,k,salt,ch:GLYPHS[ci],locked:false,sk:SKEL[ci],mask,seed,base:BASES[ci],bw,cur:Uint8Array.from(seed),F:null,A:null,B:null,discs:null,res:null,gens:0,held:false,done:false,strikes:0,reason:'',weight:0,m:null,
    rand:rng(P.seed*7919+ci*104729+k*15485863+salt*49979687+1),axis:(P.sym&&SYM.has(ci))?AXIS[ci]:-1};
  if(P.model==='lenia'){
    const F=new Float32Array(N);
    for(let i=0;i<N;i++){F[i]=seed[i];if(!seed[i]&&P.chaos>0&&bw[i]>0.05)F[i]=P.chaos*0.6*st.rand()*bw[i];}
    if(st.axis>=0)mirror(F,st.axis);
    st.F=F;st.cur=threshold(F,mask,P.lThr);
  }else if(P.model==='bulbs'){
    st.discs=seedDiscs(st);st.cur=rasterDiscs(st.discs);
  }else if(P.model==='rd'){
    const A=new Float32Array(N).fill(1),B=new Float32Array(N);
    for(let i=0;i<N;i++){if(seed[i])B[i]=0.8;else if(bw[i]>0.3&&st.rand()<0.1+P.chaos)B[i]=st.rand()*Math.min(0.9*P.rThr,0.25);}
    if(st.axis>=0){mirror(B,st.axis);}
    st.A=A;st.B=B;st.cur=threshold(B,mask,P.rThr);
  }
  st.weight=measureWeight(st.cur,st.sk);
  st.hist=st.discs?null:[packBits(st.cur)];st.pm=null;
  return st;
}
let job=0;
/* accept a step that keeps the letter above the floor, or that makes a letter below the floor clearer */
function better(r,p){return r.score>=P.floor||r.score>p.score+1e-9||(r.score<=1e-9&&p.score<=1e-9&&r.raw>p.raw+1e-9);}
const FLANK={lower:['n','o'],upper:['H','O'],other:['0','0']};
async function judge(st,cand,allowTess){
  let r=await legibility(cand.grid,st.ci,allowTess);
  if((P.wordGrow||st.flank)&&!r.unchecked&&r.score>=P.floor){
    const ch=GLYPHS[st.ci],f=st.flank||(isLowerCh(ch)?FLANK.lower:isUpperCh(ch)?FLANK.upper:FLANK.other),L=f[0]?G[GLYPHS.indexOf(f[0])]:null,Rt=f[1]?G[GLYPHS.indexOf(f[1])]:null;
    if(L||Rt){const tmp={cur:cand.grid,m:null},rc=await legibility(contextGrid(tmp,metrics(tmp),L,Rt),st.ci,false);
      if(rc.score<r.score)r=Object.assign({},r,{score:rc.score,raw:Math.min(r.raw,rc.raw),correct:r.correct&&rc.correct,detail:r.detail+' · between neighbours '+Math.round(rc.score*100)+'%'});}
  }
  return r;
}
async function advance(st,id,allowTess){
  if(st.done)return;
  if(st.gens>=P.gens){st.done=true;st.reason='limit';return;}
  let cand=propose(st);if(!cand){st.done=true;st.reason='stable';return;}
  let r=await judge(st,cand,allowTess);if(id!==job)return;
  let ok=better(r,st.res);
  for(let t=0;!ok&&t<P.attempts-1;t++){
    const lam=Math.min(0.9,Math.pow(0.6,t+1)*(0.75+0.5*st.rand())),c2=soften(st,cand,lam);
    r=await judge(st,c2,allowTess);if(id!==job)return;ok=better(r,st.res);if(ok)cand=c2;
  }
  if(!ok){st.strikes++;if(st.strikes>P.patience){st.held=true;st.done=true;st.reason='held';}return;}
  st.strikes=0;st.cur=cand.grid;if(cand.F)st.F=cand.F;if(cand.B){st.A=cand.A;st.B=cand.B;}if(cand.discs)st.discs=cand.discs;
  st.res=r;st.gens++;st.m=null;st.pm=null;if(st.hist)st.hist.push(packBits(st.cur));st.weight=measureWeight(st.cur,st.sk);
  if(P.target>0&&st.weight>=P.target){st.done=true;st.reason='weight';}
  else if(st.gens>=P.gens){st.done=true;st.reason='limit';}
}
async function growToEnd(st,id,allowTess){
  let t0=performance.now();
  while(!st.done){await advance(st,id,allowTess);if(id!==job)return false;
    if(performance.now()-t0>12){await yieldUI();if(id!==job)return false;t0=performance.now();}}
  return true;
}
/* readable first, then how far it grew, then how clear it is */
const quality=st=>!st.res?0:(st.res.correct?4:0)+(st.res.score>=P.floor?2:0)+Math.min(1,st.gens/Math.max(1,P.gens))+0.1*st.res.score;
/* letters that end misread, below the floor, or held well short of the generation limit are regrown with new random seeds; the best attempt is kept */
async function rescue(id){
  if(!(P.rescue>0)||!(P.floor>0))return;
  const bad=G.filter(st=>!st.kept&&!st.locked&&st.res&&!st.res.unchecked&&(!st.res.correct||st.res.score<P.floor||(st.held&&st.gens<0.75*P.gens)));
  for(let n=0;n<bad.length;n++){
    const st0=bad[n];let best=st0;
    altStatus='rescuing '+(n+1)+' of '+bad.length+' letters';transport();
    for(let a=1;a<=P.rescue;a++){
      const s2=newGlyph(st0.ci,0,a);s2.res=await legibility(s2.cur,s2.ci,true);if(id!==job)return;
      if(!await growToEnd(s2,id,true))return;
      if(quality(s2)>quality(best))best=s2;
      if(best.res.correct&&best.res.score>=P.floor&&!(best.held&&best.gens<0.75*P.gens))break;
    }
    if(best!==st0){best.rescued=true;G[st0.ci]=best;drawCard(st0.ci);drawSpecimen();summary();}
  }
  altStatus='';
}

/* ================= spacing and kerning ================= */
function metrics(st){
  if(st.m)return st.m;
  const g=st.cur,first=new Int16Array(H).fill(-1),last=new Int16Array(H).fill(-1);let xmin=W,xmax=-1;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(g[y*W+x]){if(first[y]<0)first[y]=x;last[y]=x;if(x<xmin)xmin=x;if(x>xmax)xmax=x;}
  const S=P.spacing/100*BASE,extra=(st.ch&&LOOSE.get(st.ch))||0;
  if(xmax<0)return st.m={empty:true,xmin:0,xmax:-1,first,last,sbL:0,sbR:0,adv:0.28*BASE};
  const D=0.2*BASE;let la=0,ra=0,rows=0;
  for(let y=Math.min(XROW,BASE-2);y<BASE;y++){rows++;la+=first[y]<0?D:Math.min(first[y]-xmin,D);ra+=last[y]<0?D:Math.min(xmax-last[y],D);}
  const sbL=Math.max(0.2*S,S-0.8*la/rows)+extra,sbR=Math.max(0.2*S,S-0.8*ra/rows)+extra;
  return st.m={empty:false,xmin,xmax,first,last,sbL,sbR,adv:sbL+(xmax-xmin+1)+sbR};
}
/* Kerning works on each letter's envelope: for every row, the closest ink to each side over all its alternates,
   so one kerning value suits whichever alternate turns up. Clearance is measured in two dimensions (rows above and
   below count), so diagonals and overhangs cannot interlock. */
function envOf(sts){
  const lg=new Float32Array(H).fill(1e9),rg=new Float32Array(H).fill(1e9);let empty=true;
  for(const st of sts){const m=metrics(st);if(m.empty)continue;empty=false;
    for(let y=0;y<H;y++){if(m.first[y]<0)continue;const l=m.sbL+m.first[y]-m.xmin,r=m.sbR+m.xmax-m.last[y];if(l<lg[y])lg[y]=l;if(r<rg[y])rg[y]=r;}}
  return {empty,lg,rg};
}
function letterEnv(ci){
  const st=G[ci];if(!st)return {empty:true};const sts=[st];
  if(altReady&&!st.edited)for(const row of ALT)if(row[ci])sts.push(row[ci]);
  return envOf(sts);
}
const kenv=st=>(st.ci!=null&&G[st.ci])?letterEnv(st.ci):envOf([st]);
function kernPair(a,b){
  if(a.empty||b.empty)return 0;
  const S=P.spacing/100*BASE,R=Math.max(1,Math.ceil(0.6*S)),cA=0.6*S,cB=0.4*S;let n=0,sum=0,needA=-1e9,needB=-1e9;
  for(let y=0;y<H;y++){const ar=a.rg[y];if(ar>=1e8)continue;
    const br=b.lg[y];if(br<1e8){n++;sum+=Math.min(ar+br,3*S);}
    for(let dy=-R;dy<=R;dy++){const yy=y+dy;if(yy<0||yy>=H)continue;const bl=b.lg[yy];if(bl>=1e8)continue;
      const g=ar+bl,d2=dy*dy;
      if(cA*cA>d2){const k=Math.sqrt(cA*cA-d2)-g;if(k>needA)needA=k;}
      if(cB*cB>d2){const k=Math.sqrt(cB*cB-d2)-g;if(k>needB)needB=k;}}}
  if(n<2)return 0;
  const mean=sum/n,ref=2*S;let k=0;
  if(mean>ref)k=-0.6*(mean-ref);
  if(k<0)k=Math.max(k,needA);
  if(k<needB)k=needB;
  return Math.abs(k)<0.15*S?0:k;
}


/* ================= word check: letters read between their neighbours =================
   The window around a letter keeps any neighbour ink that reaches into its own spacing. */
function contextGrid(stX,mX,left,right){
  const S=P.spacing/100*BASE,offX=mX.sbL-mX.xmin,lo=Math.floor(mX.xmin-0.5*S),hi=Math.ceil(mX.xmax+0.5*S),out=Uint8Array.from(stX.cur);
  const blit=(st,shift)=>{const g=st.cur;for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(g[y*W+x]){const xx=Math.round(x+shift);if(xx>=lo&&xx<=hi&&xx>=0&&xx<W)out[y*W+xx]=1;}};
  if(left){const mL=metrics(left),k=P.kern?kernPair(kenv(left),kenv(stX)):0;blit(left,(mL.sbL-mL.xmin)-mL.adv-k-offX);}
  if(right){const mR=metrics(right),k=P.kern?kernPair(kenv(stX),kenv(right)):0;blit(right,mX.adv+k+(mR.sbL-mR.xmin)-offX);}
  return out;
}
let wordJob=0;
/* Each letter is read between its neighbours in the specimen and between standard neighbours (nXn, HXH, 0X0), so every
   letter is checked. Where one reads less clearly there, its spacing is loosened a little and checked again. */
async function wordCheck(round,track,fixedN){
  round=round||0;track=track||new Map();
  const my=++wordJob,id=job,V=altReady?P.variants:1,weak=new Map(),text=$('specText').value;
  if(!round)for(const st of G)st.word=null;
  const words=text.split(/\s+/).filter(Boolean);
  for(const ch of GLYPHS){if(!isLetterCh(ch)&&!/[0-9]/.test(ch))continue;const f=isLowerCh(ch)?FLANK.lower:isUpperCh(ch)?FLANK.upper:FLANK.other;words.push(f[0]+ch+f[1]);}
  let n=0;
  for(const word of words){
    const items=[];let idx=0;
    for(const ch of word){const ci=GLYPHS.indexOf(ch);if(ci<0||!G[ci]){items.push(null);idx=0;continue;}items.push({ci,st:variantState(idx%V,ci)});idx++;}
    for(let i=0;i<items.length;i++){
      const it=items[i];if(!it)continue;const L=items[i-1]||null,Rt=items[i+1]||null;if(!L&&!Rt)continue;
      const solo=G[it.ci].res;if(!solo||solo.unchecked||!solo.correct||solo.score<P.floor)continue;
      const r=await legibility(contextGrid(it.st,metrics(it.st),L&&L.st,Rt&&Rt.st),it.ci,false);
      if(my!==wordJob||id!==job)return;
      if(!r.correct||r.score<P.floor){const p=weak.get(it.ci);if(!p||r.score<p.score)weak.set(it.ci,{score:r.score,word,L:L?GLYPHS[L.ci]:null,R:Rt?GLYPHS[Rt.ci]:null});}
      if(++n%40===0){await yieldUI();if(my!==wordJob||id!==job)return;}
    }
  }
  /* loosen a crowded letter a step at a time; a step that does not make it read better is taken back and that letter is left alone */
  if(weak.size&&$('loosen').checked&&round<3){
    const S=P.spacing/100*BASE,clear=ci=>{G[ci].m=null;for(const row of ALT)if(row[ci])row[ci].m=null;};let stepped=false;
    for(const [ci,w] of weak){const ch=GLYPHS[ci],t=track.get(ci);
      if(t&&t.stuck)continue;
      if(t&&w.score<=t.score+0.02){if(t.prev)LOOSE.set(ch,t.prev);else LOOSE.delete(ch);t.stuck=true;clear(ci);stepped=true;continue;}
      const prev=LOOSE.get(ch)||0;if(prev>=0.45*S)continue;
      track.set(ci,{score:w.score,prev});LOOSE.set(ch,prev+0.15*S);clear(ci);stepped=true;}
    if(stepped){drawSpecimen();return wordCheck(round+1,track,fixedN);}
  }
  for(const st of G)st.word=null;
  for(const [ci,w] of weak){G[ci].word=w;drawCard(ci);}
  for(const st of G)if(!st.word)drawCard(st.ci);
  const loose=[...LOOSE.keys()].filter(ch=>GLYPHS.includes(ch)).length;
  const list=[...weak].sort((p,q)=>p[1].score-q[1].score).slice(0,5).map(([ci,w])=>GLYPHS[ci]+' in “'+w.word+'” ('+Math.round(w.score*100)+'%)');
  $('wordMsg').textContent=(!weak.size?'Word check: every letter still reads between its neighbours.'
    :'Word check: '+weak.size+(weak.size===1?' letter reads':' letters read')+' less clearly between neighbours: '+list.join(', ')+'. Click a card to regrow or edit it.')
    +(loose?' Spacing was loosened around '+loose+(loose===1?' letter':' letters')+' that crowded their neighbours.':'')
    +(fixedN?' Regrew '+fixedN+(fixedN===1?' letter':' letters')+' that still crowded them.':'');
  scheduleSave();
  if(!fixedN&&weak.size&&$('loosen').checked&&(P.variants<=1||altReady)){
    const n=await fixCrowded(weak);
    if(n&&id===job)return wordCheck(0,null,n);
  }
}
/* letters still crowded after spacing are regrown with new seeds, judged between the neighbours that crowded them;
   a new growth is kept only if it reads clearly on its own and better in that company */
async function fixCrowded(weak){
  const id=job,list=[...weak].filter(([ci])=>{const st=G[ci];return st&&!st.locked&&!st.edited&&!st.crowdTried&&!st.res.unchecked;});
  if(!list.length)return 0;
  const tries=Math.max(2,P.rescue||0);let fixed=0;
  for(let n=0;n<list.length;n++){
    const [ci,w]=list[n],st0=G[ci];st0.crowdTried=true;
    altStatus='regrowing crowded letters, '+(n+1)+' of '+list.length;transport();
    const nb=c=>c?G[GLYPHS.indexOf(c)]:null;
    const inCtx=async st=>{const r=await legibility(contextGrid(st,metrics(st),nb(w.L),nb(w.R)),ci,false);return r.correct?r.score:r.score-1;};
    let best=st0,bestS=await inCtx(st0);if(id!==job)return 0;
    for(let a=1;a<=tries;a++){
      const s2=newGlyph(ci,0,(st0.salt||0)+97*a+13);s2.flank=[w.L,w.R];s2.res=await legibility(s2.cur,ci,true);if(id!==job)return 0;
      if(!await growToEnd(s2,id,true))return 0;
      if(!s2.res||!s2.res.correct||s2.res.score<P.floor)continue;
      const sc=await inCtx(s2);if(id!==job)return 0;
      if(sc>bestS+0.02){best=s2;bestS=sc;}
      if(bestS>=P.floor)break;
    }
    if(best!==st0){
      best.crowdTried=true;best.rescued=true;best.m=null;G[ci]=best;
      for(let k=1;k<=ALT.length;k++){const s=newGlyph(ci,k,best.salt);s.flank=best.flank;s.res=await legibility(s.cur,ci,false);if(!await growToEnd(s,id,false))return 0;s.crowdTried=true;ALT[k-1][ci]=s;}
      fixed++;drawCard(ci);drawSpecimen();summary();
    }
  }
  altStatus=altReady&&P.variants>1?P.variants+' alternates per letter':'';transport();
  return fixed;
}
let wordTimer=0;function scheduleWordCheck(){clearTimeout(wordTimer);wordTimer=setTimeout(()=>{if(finished)wordCheck();},250);}

/* ================= shape parameters, applied after growth =================
   Growth replays each letter from its skeleton (0) to fully grown (100) through M+1 recorded masters.
   Cell size, roundness, width and slant reshape every cell. The preview and the variable font use the same maths. */
const M=4;
const VSQ=[[-1,1,1],[0,1,0],[1,1,1],[1,0,0],[1,-1,1],[0,-1,0],[-1,-1,1],[-1,0,0]];
const VCI=[[-0.7071,0.7071],[0,1.29],[0.7071,0.7071],[1.29,0],[0.7071,-0.7071],[0,-1.29],[-0.7071,-0.7071],[-1.29,0]];
const SQ4=[[-1,1,1],[1,1,1],[1,-1,1],[-1,-1,1]];
let PAR={grow:1,size:1,round:0,width:1,slant:0,facet:0};
function round0(){return P.model==='bulbs'?1:0;}
function parDefault(){return PAR.facet===0&&PAR.grow>=0.999&&PAR.size>=0.999&&Math.abs(PAR.width-1)<1e-3&&PAR.slant===0&&Math.abs(PAR.round-round0())<1e-3;}
function packBits(g){const b=new Uint8Array((N+7)>>3);for(let i=0;i<N;i++)if(g[i])b[i>>3]|=1<<(i&7);return b;}
function bitAt(b,i){return (b[i>>3]>>(i&7))&1;}
function shapeAt(r){return VSQ.map((p,i)=>[p[0]+r*(VCI[i][0]-p[0]),p[1]+r*(VCI[i][1]-p[1]),p[2]]);}
function paramCells(st){
  if(st.pm)return st.pm;
  const G=st.gens,cells=[];
  if(st.discs){for(const d of st.discs){const gs=[];for(let j=0;j<=M;j++)gs.push(d.gen<=Math.round(j/M*G)?1:0);cells.push({x:d.x,y:d.y,h:d.r,gs,seed:d.seed});}}
  else{
    const ms=[],L=st.hist.length-1;for(let j=0;j<=M;j++)ms.push(st.hist[Math.round(j/M*L)]);
    for(let i=0;i<N;i++){let any=0;const gs=[];for(let j=0;j<=M;j++){const v=bitAt(ms[j],i);gs.push(v);any|=v;}
      if(any)cells.push({x:i%W+0.5,y:Math.floor(i/W)+0.5,h:0.525,gs,seed:st.mask[i]});}
  }
  return st.pm={cells};
}
function growAt(gs,g){const u=g*M,j=Math.min(M-1,Math.floor(u)),f=u-j;return gs[j]+(gs[j+1]-gs[j])*f;}

/* ================= facets: outlines simplified into polygons =================
   A traced outline keeps only the corners that stand further than eps from the straight line between its neighbours,
   so stair-steps become diagonals and curves become a few flat facets. Bulbs become polygons. */
/* facets grow with the slider but never past a fraction of the letter's own stroke weight, so thin strokes keep both edges */
function facetEps(){return 0.75+Math.pow(PAR.facet/100,1.3)*BASE/8;}
/* sample a polygon's even-odd fill at sub×sub points per cell inside a box */
function scanFill(poly,x0,y0,cols,rows,sub){
  const out=new Uint8Array(rows*cols),n=poly.length,xs=[];
  for(let j=0;j<rows;j++){const y=y0+(j+0.5)/sub;xs.length=0;
    for(let i=0;i<n;i++){const a=poly[i],b=poly[(i+1)%n];if((a[1]<=y)!==(b[1]<=y))xs.push(a[0]+(y-a[1])/(b[1]-a[1])*(b[0]-a[0]));}
    xs.sort((u,v)=>u-v);
    for(let k=0;k+1<xs.length;k+=2){let c0=Math.ceil((xs[k]-x0)*sub-0.5),c1=Math.floor((xs[k+1]-x0)*sub-0.5);if(c0<0)c0=0;if(c1>cols-1)c1=cols-1;for(let c=c0;c<=c1;c++)out[j*cols+c]=1;}}
  return out;
}
function segX(a,b,c,d){const o=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);const d1=o(a,b,c),d2=o(a,b,d),d3=o(c,d,a),d4=o(c,d,b);return ((d1>0&&d2<0)||(d1<0&&d2>0))&&((d3>0&&d4<0)||(d3<0&&d4>0));}
function crosses(P,Q){const same=P===Q;
  for(let i=0;i<P.length;i++){const a=P[i],b=P[(i+1)%P.length];
    for(let j=same?i+2:0;j<Q.length;j++){if(same&&i===0&&j===Q.length-1)continue;if(segX(a,b,Q[j],Q[(j+1)%Q.length]))return true;}}
  return false;}
/* how many horizontal or vertical runs of A keep less than 40% of their length in B: a stroke that tapers away or a chord
   that bridges a gap shows up as many such runs; a clipped tip as one or two */
function runsKept(A,B,cols,rows){
  let bad=0;
  const scan=(n,m,at)=>{for(let a=0;a<n;a++){let b=0;while(b<m){if(!A[at(a,b)]){b++;continue;}let L=0,k=0;while(b<m&&A[at(a,b)]){L++;if(B[at(a,b)])k++;b++;}if(k<Math.max(1,0.4*L))bad++;}}};
  scan(rows,cols,(j,i)=>j*cols+i);scan(cols,rows,(i,j)=>j*cols+i);
  return bad;
}
/* Try the full facet size first; where an outline would lose too much of its own area, gain too much, or cross itself,
   step the size down for that outline only. Thin strokes facet as far as they can without breaking. */
function facetFit(lp,want){
  if(want<=0.76)return facetLoop(lp,0.75);
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(const q of lp){if(q[0]<x0)x0=q[0];if(q[0]>x1)x1=q[0];if(q[1]<y0)y0=q[1];if(q[1]>y1)y1=q[1];}
  const sub=2,cols=Math.max(1,Math.round((x1-x0)*sub)),rows=Math.max(1,Math.round((y1-y0)*sub)),orig=scanFill(lp,x0,y0,cols,rows,sub);
  let area=0;for(const v of orig)area+=v;
  for(let eps=want;;eps=Math.max(0.75,eps*0.72)){
    const f=facetLoop(lp,eps);
    if(eps<=0.75||!f)return f||facetLoop(lp,0.75);
    if(f.length<3)continue;
    const nf=scanFill(f,x0,y0,cols,rows,sub);let miss=0,extra=0;
    for(let i=0;i<orig.length;i++){if(orig[i]&&!nf[i])miss++;else if(nf[i]&&!orig[i])extra++;}
    if(miss<=0.18*area&&extra<=0.24*area&&runsKept(orig,nf,cols,rows)<=3&&runsKept(nf,orig,cols,rows)<=3&&!crosses(f,f))return f;
  }
}
function bulbSides(){return Math.max(3,Math.round(8-5*PAR.facet/100));}
function segDist(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],L=dx*dx+dy*dy;let t=L?((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L:0;t=t<0?0:t>1?1:t;return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);}
function simplifyOpen(pts,eps){
  const keep=new Uint8Array(pts.length);keep[0]=keep[pts.length-1]=1;const stack=[[0,pts.length-1]];
  while(stack.length){const [i0,i1]=stack.pop();let md=-1,mi=-1;
    for(let i=i0+1;i<i1;i++){const d=segDist(pts[i],pts[i0],pts[i1]);if(d>md){md=d;mi=i;}}
    if(md>eps){keep[mi]=1;stack.push([i0,mi],[mi,i1]);}}
  return pts.filter((_,i)=>keep[i]);
}
function polyArea(p){let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=a[0]*b[1]-b[0]*a[1];}return s/2;}
function facetLoop(lp,eps){
  if(lp.length<4)return lp;
  let far=0,fd=-1;for(let i=1;i<lp.length;i++){const d=(lp[i][0]-lp[0][0])**2+(lp[i][1]-lp[0][1])**2;if(d>fd){fd=d;far=i;}}
  const s=simplifyOpen(lp.slice(0,far+1),eps).concat(simplifyOpen(lp.slice(far).concat([lp[0]]),eps).slice(1,-1));
  if(s.length>=3&&Math.abs(polyArea(s))>=0.4)return s;
  /* a speck too small to keep its outline becomes a triangle: its first point, its farthest point, and the point farthest from that line */
  let k=-1,kd=-1;for(let i=1;i<lp.length;i++){if(i===far)continue;const d=segDist(lp[i],lp[0],lp[far]);if(d>kd){kd=d;k=i;}}
  const tri=[0,far,k].sort((x,y)=>x-y).map(i=>lp[i]);return Math.abs(polyArea(tri))>0.05?tri:null;
}
/* polygons in cell coordinates for a letter at the current growth: [{pts:[[x,y]...]}] (y grows downward) */
function facetPolys(st,which){
  const key=PAR.facet+'|'+PAR.grow+'|'+PAR.size+'|'+(which||'');
  if(st.fc&&st.fc.key===key&&st.fc.pm===st.pm)return st.fc.polys;
  const pc=paramCells(st),polys=[];
  if(st.discs){
    const n=bulbSides();
    for(const cl of pc.cells){if(which==='seed'&&!cl.seed||which==='rest'&&cl.seed)continue;
      const r=cl.h*PAR.size*growAt(cl.gs,PAR.grow);if(r<0.05)continue;
      const rot=wob(Math.round(cl.x*10),Math.round(cl.y*10))*6.2832,R=r/Math.cos(Math.PI/n)*0.92,pts=[];
      for(let k=0;k<n;k++){const ang=rot+k*6.2832/n;pts.push([cl.x+R*Math.cos(ang),cl.y+R*Math.sin(ang)]);}
      polys.push(pts);}
  }else{
    const g=new Uint8Array(N);
    for(const cl of pc.cells){if(which==='seed'&&!cl.seed||which==='rest'&&cl.seed)continue;if(growAt(cl.gs,PAR.grow)>=0.5)g[Math.floor(cl.y)*W+Math.floor(cl.x)]=1;}
    const want=facetEps(),loops=traceLoops(g),fit=loops.map(lp=>facetFit(lp,want));
    /* two outlines that now cross (a counter against its letter) both step back to finer facets */
    for(let pass=0;pass<3;pass++){let bad=false;
      for(let a=0;a<fit.length;a++)for(let b=a+1;b<fit.length;b++)if(fit[a]&&fit[b]&&crosses(fit[a],fit[b])){bad=true;fit[a]=facetLoop(loops[a],0.75);fit[b]=facetLoop(loops[b],0.75);}
      if(!bad)break;}
    for(const f of fit)if(f)polys.push(f);
  }
  st.fc={key,pm:st.pm,polys};return polys;
}
/* corner rounding: each corner becomes a quadratic curve that starts and ends a fraction t of the way along its two edges;
   at t = 0.5 the curves meet at the edge midpoints. Points: [x, y, on-curve 1 / off-curve 0] */
function cornerT(){return PAR.facet>0?Math.max(0,Math.min(1,PAR.round))*0.5:0;}
function roundCorners(pts,t,keepAll){
  if(t<=0.001&&!keepAll)return pts.map(p=>[p[0],p[1],1]);
  const out=[],n=pts.length;
  for(let i=0;i<n;i++){const V=pts[i],A=pts[(i+n-1)%n],B=pts[(i+1)%n];
    const a=[V[0]+(A[0]-V[0])*t,V[1]+(A[1]-V[1])*t,1],b=[V[0]+(B[0]-V[0])*t,V[1]+(B[1]-V[1])*t,1];
    if(!keepAll&&out.length){const l=out[out.length-1];if(Math.abs(l[0]-a[0])<1e-6&&Math.abs(l[1]-a[1])<1e-6)out.pop();}
    out.push(a,[V[0],V[1],0],b);}
  if(!keepAll&&t>=0.4999){const f=out[0],l=out[out.length-1];if(Math.abs(l[0]-f[0])<1e-6&&Math.abs(l[1]-f[1])<1e-6)out.pop();}
  return out;
}
function paintFacet(ctx,st,x0,y0,off,c,lights){
  const w=PAR.width,t=Math.tan(PAR.slant*Math.PI/180),polys=facetPolys(st);
  const X=p=>x0+((off+p[0])*w+t*(BASE-p[1]))*c,Y=p=>y0+p[1]*c,rt=cornerT();
  ctx.beginPath();
  for(const raw of polys){
    if(rt<=0.001){ctx.moveTo(X(raw[0]),Y(raw[0]));for(let i=1;i<raw.length;i++)ctx.lineTo(X(raw[i]),Y(raw[i]));ctx.closePath();continue;}
    const pts=roundCorners(raw,rt,false);ctx.moveTo(X(pts[0]),Y(pts[0]));
    for(let i=1;i<=pts.length;i++){const p=pts[i%pts.length];if(p[2]===0){const q=pts[(i+1)%pts.length];ctx.quadraticCurveTo(X(p),Y(p),X(q),Y(q));i++;}else ctx.lineTo(X(p),Y(p));}
    ctx.closePath();}
  if(lights){ctx.save();ctx.globalCompositeOperation='lighter';ctx.shadowColor=NIGHT.glow;ctx.shadowBlur=Math.max(3,c*2);ctx.fillStyle='rgba(255,214,160,0.5)';ctx.fill();ctx.shadowBlur=0;ctx.fillStyle=NIGHT.core;ctx.fill();ctx.restore();}
  else{ctx.fillStyle=INK;ctx.fill();}
}

/* ================= run loop ================= */
let G=[],ALT=[],altReady=false,altStatus='';
let paused=false,waiter=null,tickNo=0,finished=false;
function clock(){return new Promise(res=>{if(paused){waiter=res;return;}const sp=+$('speed').value;setTimeout(res,sp>=31?0:1000/sp);});}
function transport(){
  $('play').textContent=finished?'Replay':(paused?'Play':'Pause');
  $('stepBtn').disabled=finished;
  const sp=+$('speed').value;$('speedOut').textContent=sp>=31?'instant':(sp+' gen/s');
  $('genNow').textContent=(finished?'finished after step ':(paused?'paused at step ':'step '))+tickNo+' · up to '+P.gens+' generations per letter'+(altStatus?' · '+altStatus:'');
  $('dlFont').disabled=!finished||!DL||(P.variants>1&&!altReady);$('dlFamily').disabled=$('dlFont').disabled;
  if(typeof undoUI==='function'){undoUI();if(finished&&(P.variants<=1||altReady))scheduleSave();scheduleSize();}
}
async function run(id){
  await buildRefs(id);if(id!==job)return;
  await Promise.all(G.map(async st=>{const r=await legibility(st.cur,st.ci,true);if(id===job){st.res=r;drawCard(st.ci);}}));
  if(id!==job)return;
  summary();drawSpecimen();
  while(id===job){
    if(G.every(st=>st.done)){await rescue(id);if(id!==job)return;finished=true;transport();summary();drawSpecimen();wordCheck();break;}
    await clock();if(id!==job)return;
    if(P.rTess)await Promise.all(G.filter(st=>!st.done).map(st=>advance(st,id,true).then(()=>{if(id===job)drawCard(st.ci);})));
    else{let t0=performance.now();
      for(const st of G){if(st.done)continue;await advance(st,id,true);if(id!==job)return;drawCard(st.ci);
        if(performance.now()-t0>12){await yieldUI();if(id!==job)return;t0=performance.now();}}}
    if(id!==job)return;
    tickNo++;drawSpecimen();summary();transport();
  }
  if(id===job&&P.variants>1)growAlternates(id);
}
async function growAlternates(id){
  ALT=[];altReady=false;const total=(P.variants-1)*NG;let done=0;
  for(let k=1;k<P.variants;k++){
    const row=[];ALT.push(row);
    for(let ci=0;ci<NG;ci++){
      const kept=KEPT_ALT.get(GLYPHS[ci]);
      if(kept&&kept[k-1]){const s=kept[k-1];s.ci=ci;row.push(s);done++;continue;}
      const st=newGlyph(ci,k,G[ci].salt||0);st.res=await legibility(st.cur,ci,false);if(id!==job)return;
      if(!await growToEnd(st,id,false))return;
      row.push(st);done++;
      if(done%4===0){altStatus='growing alternates '+done+' of '+total;transport();await new Promise(r=>setTimeout(r,0));if(id!==job)return;}
    }
  }
  altReady=true;altStatus=(P.variants)+' alternates per letter';transport();drawSpecimen();wordCheck();
}
let KEPT_ALT=new Map();
function inScope(ch,s){return s==='all'?true:s==='upper'?isUpperCh(ch):s==='lower'?isLowerCh(ch):!isLetterCh(ch);}
/* reason: 'charset' keeps every letter that already exists; otherwise letters outside the scope and locked letters are kept */
function regenerate(reason,restore){
  if(!SEED_LOADED.has(fontChoice)){
    const want=fontChoice;
    ensureSeedFont(want).then(ok=>{if(!ok)fontChoice='System sans';syncSeedFont();regenerate(reason,restore);},()=>{say('seedCredit','That skeleton font could not be loaded; using your system sans instead.');fontChoice='System sans';syncSeedFont();regenerate(reason,restore);});
    return;
  }
  if(reason!=='restore')pushUndo();
  const oldW=W,oldG=G,oldAlt=ALT,oldV=ALT.length+1,oldGlyphs=GLYPHS;
  const id=++job;
  params();readPar();
  GLYPHS=P.charset==='latin1'?BASIC+LATIN1_EXTRA:BASIC;NG=GLYPHS.length;
  if(GLYPHS!==oldGlyphs){buildReadBase();buildCards();}
  setGrid(P.grid);buildTemplates();prepareSeeds();buildUnwarp();readTheme();
  if(P.model==='lenia')buildKernel();
  TESS.queue.length=0;waiter=null;paused=false;finished=false;tickNo=0;ALT=[];altReady=false;altStatus='';
  const old=new Map(oldG.map(st=>[st.ch,st])),scope=$('scope').value;
  const keep=ch=>{const o=old.get(ch);return !!o&&oldW===W&&(o.locked||reason==='charset'||!inScope(ch,scope));};
  KEPT_ALT=new Map();
  G=[];
  for(let ci=0;ci<NG;ci++){
    const ch=GLYPHS[ci];
    if(restore&&restore.G.has(ch)&&restoreLetter(restore,ch,ci))continue;
    if(keep(ch)){const o=old.get(ch);o.ci=ci;o.done=true;o.kept=true;G.push(o);
      if(oldAlt.length&&oldV===P.variants)KEPT_ALT.set(ch,oldAlt.map(row=>row[oldG.indexOf(o)]));}
    else G.push(newGlyph(ci,0));
  }
  if(reason!=='restore')for(const ch of [...LOOSE.keys()]){const st=G[GLYPHS.indexOf(ch)];if(!st||!st.kept)LOOSE.delete(ch);}
  for(let ci=0;ci<NG;ci++)drawCard(ci);
  $('wordMsg').textContent='';
  drawSpecimen();transport();autoName();staleSample();run(id);
}

/* ================= drawing ================= */
let INK='#000',ACC='#00f',cellStyle='Solid';
function readTheme(){const cs=getComputedStyle(document.documentElement);INK=cs.getPropertyValue('--ink').trim();ACC=cs.getPropertyValue('--accent').trim();}
/* a stable per-cell size wobble so lit cells look like hand-set bulbs */
function wob(x,y){let h=(x*374761393+y*668265263)|0;h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;}
function bulbsOf(st){
  if(st.discs)return st.discs.map(d=>[d.x,d.y,d.r,d.seed]);
  const out=[],g=st.cur;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(g[y*W+x])out.push([x+0.5,y+0.5,0.5*(0.8+0.35*wob(x,y)),st.mask[y*W+x]]);
  return out;
}
const NIGHT={bg0:'#2b2a6e',bg1:'#0c0d1c',bg2:'#06070d',halo:'rgba(255,214,160,0.55)',glow:'rgba(255,196,128,0.95)',core:'#fffaf0',seed:'#cfe0ff'};
function paintNight(ctx,w,h){
  const g=ctx.createLinearGradient(0,0,w,h*0.6);g.addColorStop(0,NIGHT.bg0);g.addColorStop(0.35,NIGHT.bg1);g.addColorStop(1,NIGHT.bg2);
  ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
}
function paintLights(ctx,st,ox,oy,c,tint){paintLightsList(ctx,bulbsOf(st),ox,oy,c,tint,!!st.discs);}
/* The glow is drawn once per paint at reduced resolution and scaled up, which looks the same (it is a blur) at a fraction of the cost.
   The specimen collects every bulb first (LB) so the glow is drawn once for the whole canvas. */
let LB=null;
const LOW=document.createElement('canvas');
function paintLightsList(ctx,bs,ox,oy,c,tint,disc){
  if(!bs.length)return;
  if(LB&&!tint){const a=LB[disc?1:0];for(const [x,y,r] of bs)a.push(ox+x*c,oy+y*c,r);return;}
  const a=[];for(const [x,y,r] of bs)a.push(ox+x*c,oy+y*c,r);
  lightsFlat(ctx,a,c,disc,tint?bs:null);
}
function lightsFlat(ctx,a,c,disc,tintList){
  const cw=ctx.canvas.width,ch=ctx.canvas.height,q=cw*ch>300000?0.25:0.5;
  const lw=Math.max(1,Math.ceil(cw*q)),lh=Math.max(1,Math.ceil(ch*q));
  if(LOW.width!==lw||LOW.height!==lh){LOW.width=lw;LOW.height=lh;}
  const lx=LOW.getContext('2d');lx.setTransform(1,0,0,1,0,0);lx.globalCompositeOperation='source-over';lx.clearRect(0,0,lw,lh);lx.globalCompositeOperation='lighter';
  /* only the shadows go in the low-resolution layer: the shapes are drawn off to the side and their shadows offset back in */
  const OFF=lw+4*Math.max(1,c);
  const halo=(blur,alpha,scale)=>{lx.shadowColor=NIGHT.glow;lx.shadowBlur=Math.max(1,blur*q);lx.shadowOffsetX=OFF;lx.fillStyle='rgba(255,214,160,'+alpha+')';lx.beginPath();
    for(let i=0;i<a.length;i+=3){const R=a[i+2]*scale*c*q,x=a[i]*q-OFF,y=a[i+1]*q;lx.moveTo(x+R,y);lx.arc(x,y,R,0,6.2832);}lx.fill();};
  halo(Math.max(3,c*(disc?3.2:1.6)),0.18,1.1);
  halo(Math.max(2,c*(disc?1.2:0.7)),0.5,1);
  lx.shadowBlur=0;lx.shadowOffsetX=0;
  ctx.save();ctx.globalCompositeOperation='lighter';ctx.imageSmoothingEnabled=true;
  ctx.drawImage(LOW,0,0,lw,lh,0,0,lw/q,lh/q);
  for(const [alpha,scale] of [[0.18,1.1],[0.5,1]]){ctx.fillStyle='rgba(255,214,160,'+alpha+')';ctx.beginPath();
    for(let i=0;i<a.length;i+=3){const R=a[i+2]*scale*c;ctx.moveTo(a[i]+R,a[i+1]);ctx.arc(a[i],a[i+1],R,0,6.2832);}ctx.fill();}
  for(let pass=0;pass<(tintList?2:1);pass++){
    ctx.fillStyle=pass?NIGHT.seed:NIGHT.core;ctx.beginPath();
    for(let i=0,b=0;i<a.length;i+=3,b++){if(tintList&&(!!tintList[b][3])!==(pass===1))continue;const R=a[i+2]*0.78*c;ctx.moveTo(a[i]+R,a[i+1]);ctx.arc(a[i],a[i+1],R,0,6.2832);}
    ctx.fill();
  }
  ctx.restore();
}
function flushLights(ctx,c){if(!LB)return;const b=LB;LB=null;if(b[0].length)lightsFlat(ctx,b[0],c,false,null);if(b[1].length)lightsFlat(ctx,b[1],c,true,null);}
function paintGlyph(ctx,st,ox,oy,c,tint){
  if(cellStyle==='Lights')return paintLights(ctx,st,ox,oy,c,tint);
  if(st.discs){
    for(let pass=0;pass<(tint?2:1);pass++){
      ctx.fillStyle=pass?ACC:INK;ctx.beginPath();
      for(const d of st.discs){if(tint&&(!!d.seed)!==(pass===1))continue;
        const r=cellStyle==='Cells'?d.r*0.8:d.r;ctx.moveTo(ox+(d.x+r)*c,oy+d.y*c);ctx.arc(ox+d.x*c,oy+d.y*c,r*c,0,6.2832);}
      ctx.fill();
    }
    return;
  }
  const g=st.cur,mask=tint?st.mask:null,gap=(cellStyle==='Cells'&&c>=3)?Math.max(1,c*0.16):0;
  for(let pass=0;pass<(mask?2:1);pass++){
    ctx.fillStyle=pass?ACC:INK;ctx.beginPath();
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;if(!g[i])continue;
      if(mask&&(!!mask[i])!==(pass===1))continue;
      if(cellStyle==='Dots'){ctx.moveTo(ox+(x+.96)*c,oy+(y+.5)*c);ctx.arc(ox+(x+.5)*c,oy+(y+.5)*c,c*0.46,0,6.2832);}
      else ctx.rect(ox+x*c,oy+y*c,c-gap,c-gap);
    }
    ctx.fill();
  }
}
/* draw a glyph at the current shape parameters; x0 is the pen position in device pixels */
function paintParam(ctx,st,x0,y0,off,c,lights){
  const g0=st.discs?1:0,pc=paramCells(st),w=PAR.width,t=Math.tan(PAR.slant*Math.PI/180),s=PAR.size,sh=shapeAt(g0===round0()?PAR.round:g0);
  const place=cl=>{const k=s*growAt(cl.gs,PAR.grow);return [(off+cl.x)*w+t*(BASE-cl.y),cl.y,cl.h*k];};
  if(lights){
    const bs=[];for(const cl of pc.cells){const [X,Y,hk]=place(cl);if(hk>0.02)bs.push([X,Y,hk*(st.discs?1:0.95),cl.seed]);}
    return paintLightsList(ctx,bs,x0,y0,c,false,!!st.discs);
  }
  ctx.fillStyle=INK;ctx.beginPath();
  for(const cl of pc.cells){const [X,Y,hk]=place(cl);if(hk<0.02)continue;
    const px=i=>x0+(X+sh[i][0]*hk)*c,py=i=>y0+(Y-sh[i][1]*hk)*c;
    ctx.moveTo(px(0),py(0));
    for(let i=1;i<8;i+=2){const n=(i+1)%8;ctx.quadraticCurveTo(px(i),py(i),px(n),py(n));}
    ctx.closePath();}
  ctx.fill();
}
const cards=[];
function buildCards(){
  const grid=$('grid');grid.textContent='';cards.length=0;
  for(let ci=0;ci<NG;ci++){
    const el=document.createElement('div');el.className='card';el.tabIndex=0;el.setAttribute('role','button');
    const cv=document.createElement('canvas');cv.setAttribute('role','img');
    const meta=document.createElement('div');meta.className='meta';
    const b=document.createElement('b');b.textContent=GLYPHS[ci];const pc=document.createElement('span');
    meta.append(b,pc);const note=document.createElement('div');note.className='note';
    el.append(cv,meta,note);grid.append(el);cards.push({el,cv,pc,note});
    el.addEventListener('click',()=>openInspector(ci));
    el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openInspector(ci);}});
  }
}
function drawCard(ci){
  const st=G[ci],k=cards[ci];if(!st||!k)return;
  const dpr=Math.min(3,window.devicePixelRatio||1),c=Math.max(1,Math.round(4*dpr*32/W));
  if(k.cv.width!==W*c||k.cv.height!==H*c){k.cv.width=W*c;k.cv.height=H*c;}
  const ctx=k.cv.getContext('2d');ctx.clearRect(0,0,k.cv.width,k.cv.height);
  if(cellStyle==='Lights')paintNight(ctx,k.cv.width,k.cv.height);
  paintGlyph(ctx,st,0,0,c,$('showSeed').checked);
  const r=st.res,tag=(st.locked?'locked · ':'')+(st.edited?'edited · ':'')+(st.rescued?'rescued · ':'');
  k.el.setAttribute('aria-label',GLYPHS[ci]+(st.locked?', locked':'')+'. Open to regrow, lock or edit.');
  if(!r){k.pc.textContent='…';k.el.className='card';k.note.textContent='waiting for the reader';k.el.title='';return;}
  if(r.unchecked){k.pc.textContent='–';k.el.className='card'+(st.locked?' locked':'');k.note.textContent=tag+'not read · gen '+st.gens;k.el.title=r.detail;return;}
  const pct=Math.round(r.score*100);k.pc.textContent=pct+'%';
  const state=!r.correct?'bad':(r.score<P.floor||st.word)?'warn':'good';
  k.el.className='card '+state+(st.locked?' locked':'');
  k.note.textContent=tag+(!r.correct?(r.top<0?'not read as a letter':('reads as '+CHARS[r.top])):
    r.score<P.floor?(r.topo?'counter closed':'below the floor'):
    st.word?('crowded in “'+st.word.word+'”'):
    st.reason==='weight'?('weight reached, gen '+st.gens):st.held?('held at gen '+st.gens):r.topo?'counter closed':
    st.reason==='stable'?('stable at gen '+st.gens):('gen '+st.gens+' of '+P.gens));
  k.el.title=r.detail+' · stroke weight ≈ '+st.weight.toFixed(1)+' cells'+(st.word?' · between neighbours in “'+st.word.word+'”: '+Math.round(st.word.score*100)+'%':'');
}
function variantState(k,ci){return k===0||G[ci].edited||!ALT[k-1]?G[ci]:ALT[k-1][ci];}
function layout(maxCells){
  const text=$('specText').value,out=[],V=altReady?P.variants:1,space=0.28*BASE;let x=0,line=0;
  for(const word of text.split(/\s+/)){
    const gl=[];let w=0,prev=null,idx=0;
    for(const ch of word){const ci=GLYPHS.indexOf(ch);if(ci<0||!G[ci]){idx=0;prev=null;continue;}
      const st=variantState(idx%V,ci),m=metrics(st),kn=(prev!=null&&P.kern)?kernPair(letterEnv(prev),letterEnv(ci)):0;
      const sw=PAR.width;gl.push({st,m,dx:w+kn*sw});w+=(kn+m.adv)*sw;prev=ci;idx++;}
    if(!gl.length)continue;
    if(x>0&&x+w>maxCells){x=0;line++;}
    for(const g of gl)out.push({st:g.st,pen:x+g.dx,off:g.m.sbL-g.m.xmin,x:x+g.dx+g.m.sbL-g.m.xmin,line});
    x+=w+space;
  }
  return {items:out,lines:line+1};
}
function drawSpecimen(){
  const cv=$('specCanvas'),cssW=cv.clientWidth||600,dpr=Math.min(3,window.devicePixelRatio||1),lights=cellStyle==='Lights';
  const cellCss=Math.max(1,Math.min(200/W,cssW/(W*5.6))),pad=lights?Math.round(H*cellCss*0.22):0;
  const L=layout(Math.floor((cssW-2*pad)/cellCss)),cssH=L.lines*H*cellCss+2*pad,pw=Math.round(cssW*dpr),ph=Math.round(cssH*dpr);
  cv.style.height=cssH+'px';if(cv.width!==pw||cv.height!==ph){cv.width=pw;cv.height=ph;}
  cv.classList.toggle('night',lights);
  const ctx=cv.getContext('2d'),c=cellCss*dpr,p=pad*dpr;ctx.clearRect(0,0,cv.width,cv.height);
  if(lights){paintNight(ctx,cv.width,cv.height);LB=[[],[]];}
  const pd=parDefault();
  for(const it of L.items){
    if(PAR.facet>0)paintFacet(ctx,it.st,p+it.pen*c,p+it.line*H*c,it.off,c,lights);
    else if(pd)paintGlyph(ctx,it.st,p+it.x*c,p+it.line*H*c,c,false);
    else paintParam(ctx,it.st,p+it.pen*c,p+it.line*H*c,it.off,c,lights);
  }
  flushLights(ctx,c);LB=null;
  if(typeof miniUI==='function'){miniUI();scheduleSize();}
}
function summary(){
  let n=0,sc=0,ok=0,held=0,w=0;
  for(const st of G){if(!st.res||st.res.unchecked)continue;n++;sc+=st.res.score;if(st.res.correct)ok++;if(st.held)held++;w+=st.weight;}
  if(!n)return;
  $('tConf').textContent=Math.round(sc/n*100)+'%';
  $('tRead').textContent=ok+' / '+n;
  $('tHeld').textContent=held+' / '+n;
  $('tWeight').textContent=(w/n).toFixed(1)+' cells';
}
function specimenSvg(){
  const L=layout(1e9),c=10;let maxX=0,body='';
  if(PAR.facet>0){
    const t=Math.tan(PAR.slant*Math.PI/180);
    for(const it of L.items){const d=[];
      for(const pts of facetPolys(it.st)){d.push('M'+pts.map(p=>{const X=it.pen+(it.off+p[0])*PAR.width+t*(BASE-p[1]);if(X>maxX)maxX=X;return (X*c).toFixed(1)+' '+(p[1]*c).toFixed(1);}).join('L')+'Z');}
      if(d.length)body+='<path d="'+d.join('')+'"/>';}
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+Math.ceil(maxX*c)+' '+(H*c)+'" fill="#111">'+body+'</svg>';
  }
  if(!parDefault()){
    const t=Math.tan(PAR.slant*Math.PI/180),sh=shapeAt(PAR.round);
    for(const it of L.items)for(const cl of paramCells(it.st).cells){
      const k=PAR.size*growAt(cl.gs,PAR.grow);if(k<0.02)continue;
      const X=it.pen+(it.off+cl.x)*PAR.width+t*(BASE-cl.y),Y=cl.y,hk=cl.h*k,f=i=>((X+sh[i][0]*hk)*c).toFixed(1)+' '+((Y-sh[i][1]*hk)*c).toFixed(1);
      body+='<path d="M'+f(0)+'Q'+f(1)+' '+f(2)+'Q'+f(3)+' '+f(4)+'Q'+f(5)+' '+f(6)+'Q'+f(7)+' '+f(0)+'Z"/>';
      if(X+hk*1.3>maxX)maxX=X+hk*1.3;}
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+Math.ceil(maxX*c)+' '+(H*c)+'" fill="#111">'+body+'</svg>';
  }
  for(const it of L.items){const g=it.st.cur;
    if(it.st.discs){for(const d of it.st.discs){body+='<circle cx="'+((it.x+d.x)*c).toFixed(1)+'" cy="'+(d.y*c).toFixed(1)+'" r="'+(d.r*c).toFixed(1)+'"/>';if(it.x+d.x+d.r>maxX)maxX=it.x+d.x+d.r;}continue;}
    for(let y=0;y<H;y++){let run=-1;
      for(let x=0;x<=W;x++){const on=x<W&&g[y*W+x];
        if(cellStyle==='Dots'){if(on)body+='<circle cx="'+((it.x+x+.5)*c).toFixed(1)+'" cy="'+((y+.5)*c)+'" r="'+(c*.46)+'"/>';}
        else if(on&&run<0)run=x;else if(!on&&run>=0){body+='<rect x="'+((it.x+run)*c).toFixed(1)+'" y="'+(y*c)+'" width="'+((x-run)*c)+'" height="'+c+'"/>';run=-1;}
        if(on&&it.x+x+1>maxX)maxX=it.x+x+1;}}
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+Math.ceil(maxX*c)+' '+(H*c)+'" fill="#111">'+body+'</svg>';
}
function ruleText(){
  if(P.model==='lenia')return 'Lenia R'+P.lR+' mu'+P.lMu+' sigma'+P.lSig+' dt'+P.lDt;
  if(P.model==='rd')return 'Gray-Scott f'+P.rF+' k'+P.rK;
  if(P.model==='bulbs')return 'Bulbs size'+P.bSize+' variation'+P.bVar+' bud'+P.bSpawn;
  const R=lifeRule();return 'B'+R.B.map((v,i)=>v?i:'').join('')+'/S'+R.S.map((v,i)=>v?i:'').join('');
}
function glyphJson(){
  const o={cols:W,rows:H,baselineRow:BASE,settings:{automaton:ruleText(),generations:P.gens,band:P.band,legibilityFloor:P.floor,seed:P.seed},glyphs:{}};
  for(const st of G){const rows=[],m=metrics(st);
    for(let y=0;y<H;y++){let s='';for(let x=0;x<W;x++)s+=st.cur[y*W+x]?'#':'.';rows.push(s);}
    o.glyphs[GLYPHS[st.ci]]={legibility:st.res&&!st.res.unchecked?+st.res.score.toFixed(3):null,advanceCells:+m.adv.toFixed(2),rows};
    if(st.discs)o.glyphs[GLYPHS[st.ci]].bulbs=st.discs.map(d=>[+d.x.toFixed(2),+d.y.toFixed(2),+d.r.toFixed(2)]);}
  return JSON.stringify(o);
}

/* ================= font writer ================= */
function wr(){const b=[];return {b,
  u8:v=>{b.push(v&255);},u16:v=>{b.push((v>>8)&255,v&255);},
  u32:v=>{b.push((v>>>24)&255,(v>>>16)&255,(v>>>8)&255,v&255);},
  tag:s=>{for(let i=0;i<4;i++)b.push(s.charCodeAt(i));},
  bytes:a=>{for(const v of a)b.push(v);},
  fixed:v=>{const n=Math.round(v*65536);b.push((n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255);}};}
/* outline of the live cells as merged loops; diagonal neighbours stay separate */
function traceLoops(g){
  const VW=W+1,edges=new Map();
  const add=(x1,y1,x2,y2)=>{const k=y1*VW+x1;let a=edges.get(k);if(!a)edges.set(k,a=[]);a.push({to:y2*VW+x2,dx:x2-x1,dy:y2-y1,used:false});};
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;if(!g[i])continue;
    if(y===0||!g[i-W])add(x,y,x+1,y);
    if(x===W-1||!g[i+1])add(x+1,y,x+1,y+1);
    if(y===H-1||!g[i+W])add(x+1,y+1,x,y+1);
    if(x===0||!g[i-1])add(x,y+1,x,y);}
  const loops=[];
  for(const [start,list] of edges)for(const e0 of list){
    if(e0.used)continue;e0.used=true;
    const pts=[start];let cur=e0.to,dx=e0.dx,dy=e0.dy,guard=0;
    while(cur!==start&&guard++<100000){
      pts.push(cur);const outs=edges.get(cur);let pick=null;
      const prefs=[[-dy,dx],[dx,dy],[dy,-dx]];
      for(const [px,py] of prefs){for(const e of outs)if(!e.used&&e.dx===px&&e.dy===py){pick=e;break;}if(pick)break;}
      if(!pick)break;pick.used=true;cur=pick.to;dx=pick.dx;dy=pick.dy;
    }
    const n=pts.length,keep=[];
    for(let i=0;i<n;i++){const a=pts[(i+n-1)%n],b=pts[i],c=pts[(i+1)%n];
      const ax=a%VW,ay=(a-ax)/VW,bx=b%VW,by=(b-bx)/VW,cx=c%VW,cy=(c-cx)/VW;
      if((bx-ax)*(cy-by)-(by-ay)*(cx-bx)!==0)keep.push([bx,by]);}
    if(keep.length>=4)loops.push(keep);
  }
  return loops;
}
function encodeGlyph(cs,overlap){
  if(!cs.length)return {bytes:[],np:0,nc:0,x0:0,y0:0,x1:0,y1:0};
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,np=0;
  for(const c of cs)for(const p of c){np++;if(p[0]<x0)x0=p[0];if(p[0]>x1)x1=p[0];if(p[1]<y0)y0=p[1];if(p[1]>y1)y1=p[1];}
  const w=wr();w.u16(cs.length);w.u16(x0);w.u16(y0);w.u16(x1);w.u16(y1);
  let end=-1;for(const c of cs){end+=c.length;w.u16(end);}
  w.u16(0);
  const flags=[],xb=wr(),yb=wr();let px=0,py=0,first=true;
  for(const c of cs)for(const p of c){
    const dx=p[0]-px,dy=p[1]-py;let f=1;
    if(dx===0)f|=0x10;else if(dx>-256&&dx<256){f|=0x02;if(dx>0)f|=0x10;xb.u8(Math.abs(dx));}else xb.u16(dx);
    if(p[2]===0)f&=~1;
    if(dy===0)f|=0x20;else if(dy>-256&&dy<256){f|=0x04;if(dy>0)f|=0x20;yb.u8(Math.abs(dy));}else yb.u16(dy);
    if(first&&overlap)f|=0x40;first=false;flags.push(f);px=p[0];py=p[1];
  }
  for(let i=0;i<flags.length;){let j=i;while(j+1<flags.length&&flags[j+1]===flags[i]&&j-i<255)j++;
    if(j>i){w.u8(flags[i]|0x08);w.u8(j-i);}else w.u8(flags[i]);i=j+1;}
  w.bytes(xb.b);w.bytes(yb.b);
  while(w.b.length%4)w.u8(0);
  return {bytes:w.b,np,nc:cs.length,x0,y0,x1,y1};
}
function checksum(b){let s=0;for(let i=0;i<b.length;i+=4)s=(s+(((b[i]<<24)|((b[i+1]||0)<<16)|((b[i+2]||0)<<8)|(b[i+3]||0))>>>0))>>>0;return s;}
const LICENCES={
  ofl:['This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: https://openfontlicense.org','https://openfontlicense.org'],
  cc0:['To the extent possible under law, the author has waived all copyright and related or neighboring rights to this font. CC0 1.0 Universal.','https://creativecommons.org/publicdomain/zero/1.0/']};
function familyName(){
  const v=($('fontName').value||'').replace(/[^A-Za-z0-9 ]/g,'').replace(/\s+/g,' ').trim().slice(0,40);
  return v||$('fontName').placeholder;
}
function autoName(){$('fontName').placeholder='Automata '+{conway:'Life',life:'Rule',lenia:'Lenia',rd:'Diffusion',bulbs:'Bulbs'}[P.model]+' '+P.seed;}
function buildFont(opt){
  const variable=!!opt.variable,colour=!!opt.colour&&!variable,V=altReady&&!(variable&&opt.alts===false)?P.variants:1;
  const family=opt.family||familyName();
  const order=[...Array(NG).keys()].sort((a,b)=>GLYPHS.charCodeAt(a)-GLYPHS.charCodeAt(b));
  const h0=Math.round(0.525*U),hmin=Math.round(0.15*U),dS=h0-hmin;
  const glyphs=[];
  /* .notdef and space */
  const E=BASE*U;
  glyphs.push({adv:Math.round(0.5*E),cs:[[[0.06*E,0],[0.06*E,0.7*E],[0.44*E,0.7*E],[0.44*E,0]].map(p=>p.map(Math.round)),[[0.11*E,0.05*E],[0.39*E,0.05*E],[0.39*E,0.65*E],[0.11*E,0.65*E]].map(p=>p.map(Math.round))],deltas:null});
  glyphs.push({adv:Math.round(0.28*E),cs:[],deltas:null});
  const pd=parDefault(),r0=round0(),wF=variable?1:PAR.width,tS=variable?0:Math.tan(PAR.slant*Math.PI/180);
  /* a bulb is 8 off-curve points; TrueType implies the on-curve midpoints, which trace a circle */
  const K8=1/Math.cos(Math.PI/8);
  const discGlyph=(discs,ox,adv)=>{
    const cs=[];
    for(const d of discs){const cx=ox+d.x*U,cy=(BASE-d.y)*U,R=d.r*U*K8,pts=[];
      for(let k=0;k<8;k++){const a=Math.PI/8-k*Math.PI/4;pts.push([Math.round(cx+R*Math.cos(a)),Math.round(cy+R*Math.sin(a)),0]);}
      cs.push(pts);}
    return {adv,cs};
  };
  const cellGlyph=(g,ox,adv)=>({adv,cs:traceLoops(g).map(lp=>lp.map(p=>[ox+p[0]*U,(BASE-p[1])*U]).reverse())});
  /* static font at the current shape settings: each cell becomes its own shape */
  const paramGlyph=(cells,ox,adv,disc)=>{
    const g0=disc?1:0,sh=g0===r0?(PAR.round<0.001?SQ4:shapeAt(PAR.round)):(disc?shapeAt(1):SQ4),cs=[];
    for(const cl of cells){const k=PAR.size*growAt(cl.gs,PAR.grow);if(k<0.02)continue;
      const cyU=(BASE-cl.y)*U,cxU=(ox+cl.x*U)*wF+tS*cyU,h=cl.h*U*k;
      cs.push(sh.map(v=>[Math.round(cxU+v[0]*h),Math.round(cyU+v[1]*h),v[2]]));}
    return {adv:Math.round(adv*wF),cs};
  };
  /* when every cell is either fully grown or absent, full size and square, the reshaped letter is still one merged
     outline: trace it and apply width and slant, instead of writing every cell as its own square */
  const mergedGlyph=(st,ox,adv)=>{
    if(st.discs||PAR.size<0.999)return null;
    const own=r0===0;if(own&&PAR.round>0.001)return null;
    const g=new Uint8Array(N);
    for(const cl of paramCells(st).cells){const k=growAt(cl.gs,PAR.grow);if(k>1e-6&&k<1-1e-6)return null;if(k>0.5)g[Math.floor(cl.y)*W+Math.floor(cl.x)]=1;}
    return {adv:Math.round(adv*wF),cs:traceLoops(g).map(lp=>lp.map(p=>{const cyU=(BASE-p[1])*U;return [Math.round((ox+p[0]*U)*wF+tS*cyU),Math.round(cyU)];}).reverse())};
  };
  /* static font with facets: each polygon becomes a contour; TrueType wants outer contours clockwise */
  const facetGlyph=(st,ox,adv,which)=>{
    const cs=[];
    for(const pts of facetPolys(st,which)){
      const ccw=polyArea(pts)>0;
      let q=roundCorners(pts,cornerT(),false).map(p=>{const cyU=(BASE-p[1])*U;return [Math.round((ox+p[0]*U)*wF+tS*cyU),Math.round(cyU),p[2]];});
      q=q.filter((p,i)=>{const n=q[(i+1)%q.length];return p[0]!==n[0]||p[1]!==n[1];});
      if(q.length<3)continue;
      /* y flips into font units, so a loop that ran anticlockwise on screen runs clockwise in the font */
      cs.push(st.discs?(ccw?q:q.reverse()):q.reverse());
    }
    return {adv:Math.round(adv*wF),cs};
  };
  /* variable font: every cell that is alive at any master exists in every glyph, so outlines stay compatible.
     Position = centre + size·growth·half·(shape + roundness change): the products become tuples on combined regions. */
  const FV=variable&&PAR.facet>0;
  const AX=Object.assign({grow:true,size:true,round:true,width:true,slant:true},opt.axes||{});
  if(FV){AX.grow=false;AX.size=false;AX.round=true;}
  const axList=[];if(AX.grow)axList.push('GROW');if(AX.size)axList.push('CELL');if(AX.round)axList.push('ROND');if(AX.width)axList.push('wdth');if(AX.slant)axList.push('slnt');
  const eight=AX.round||r0===1,V0=eight?shapeAt(r0):SQ4,DV=VSQ.map((p,i)=>[VCI[i][0]-p[0],VCI[i][1]-p[1]]);
  const SIG=-0.7,RHO=r0===0?1:-1,TAN12=Math.tan(12*Math.PI/180),CELLR=[-1,-1,0],RONDR=RHO>0?[0,1,1]:[-1,-1,0];
  const tent=j=>[j===0?-1:(j-1)/M-1,j/M-1,(j+1)/M-1];
  const T0v=regs=>({regs,pts:[],dx:[],dy:[]});
  const varGlyph=(pc,ox,adv,disc)=>{
    /* a letter from another model (locked or kept while mixing) keeps its own default shape and skips roundness */
    const g0=disc?1:0,own=g0===r0,npcG=(disc||eight)?8:4,V0g=npcG===8?shapeAt(g0):SQ4,roundOK=AX.round&&own;
    /* Points the font can infer are left out: TrueType interpolates unlisted points of a contour from the listed ones.
       Scaling about the centre needs only the four edge points (or two opposite corners of a square); a shift needs one point. */
    const cs=[],npc=npcG,ALL=[...Array(npc).keys()],SREF=npc===8?[1,3,5,7]:[0,2];let np=0;
    const T0=regs=>({regs,pts:[],dx:[],dy:[]});
    const tA=T0({CELL:CELLR}),tB=T0({ROND:RONDR}),tAB=T0({CELL:CELLR,ROND:RONDR}),tWm=T0({wdth:[-1,-1,0]}),tWp=T0({wdth:[0,1,1]}),tS=T0({slnt:[-1,-1,0]});
    const tT=[],tAT=[],tBT=[],tABT=[];
    for(let j=0;j<M;j++){const T=tent(j);tT.push(T0({GROW:T}));tAT.push(T0({GROW:T,CELL:CELLR}));tBT.push(T0({GROW:T,ROND:RONDR}));tABT.push(T0({GROW:T,CELL:CELLR,ROND:RONDR}));}
    const put=(t,base,idx,vv,f)=>{
      let any=false;const xs=new Array(idx.length),ys=new Array(idx.length);
      for(let k=0;k<idx.length;k++){const v=vv[idx[k]];xs[k]=Math.round(f*v[0]);ys[k]=Math.round(f*v[1]);if(xs[k]||ys[k])any=true;}
      if(!any)return;for(let k=0;k<idx.length;k++){t.pts.push(base+idx[k]);t.dx.push(xs[k]);t.dy.push(ys[k]);}
    };
    const shift=(t,base,v)=>{if(v){t.pts.push(base);t.dx.push(v);t.dy.push(0);}};
    for(const cl of pc.cells){
      const cxU=ox+cl.x*U,cyU=(BASE-cl.y)*U,h=cl.h*U,gD=cl.gs[M],base=np,sref=gD?SREF:ALL;
      cs.push(V0g.map(v=>[Math.round(cxU+gD*h*v[0]),Math.round(cyU+gD*h*v[1]),v[2]]));np+=npc;
      if(gD){
        if(AX.size)put(tA,base,SREF,V0g,SIG*gD*h);
        if(roundOK){put(tB,base,ALL,DV,RHO*gD*h);if(AX.size)put(tAB,base,ALL,DV,SIG*RHO*gD*h);}
      }
      if(AX.grow)for(let j=0;j<M;j++){const d=cl.gs[j]-gD;if(!d)continue;
        put(tT[j],base,sref,V0g,d*h);if(AX.size)put(tAT[j],base,sref,V0g,SIG*d*h);
        if(roundOK){put(tBT[j],base,ALL,DV,RHO*d*h);if(AX.size)put(tABT[j],base,ALL,DV,SIG*RHO*d*h);}
      }
      if(AX.width){const v=Math.round(0.3*cxU);shift(tWm,base,-v);shift(tWp,base,v);}
      if(AX.slant)shift(tS,base,Math.round(TAN12*cyU));
    }
    if(AX.width){const v=Math.round(adv*0.3);if(v){tWm.pts.push(np+1);tWm.dx.push(-v);tWm.dy.push(0);tWp.pts.push(np+1);tWp.dx.push(v);tWp.dy.push(0);}}
    const all=[tA,tB,tAB,...tT,...tAT,...tBT,...tABT,tWm,tWp,tS];
    return {adv,cs,tuples:all.filter(t=>t.pts.length)};
  };
  /* faceted variable glyph: every corner is three points (on, off, on). At Round corners 0 they sit on the corner;
     the axis slides the two on-curve points halfway along their edges. Width scales x, slant shears it, and the
     combined regions keep rounding exact at every width and slant. */
  const facetVarGlyph=(st,ox,adv)=>{
    const cs=[],tR=T0v({ROND:[0,1,1]}),tWm=T0v({wdth:[-1,-1,0]}),tWp=T0v({wdth:[0,1,1]}),tS=T0v({slnt:[-1,-1,0]}),
      tRWm=T0v({ROND:[0,1,1],wdth:[-1,-1,0]}),tRWp=T0v({ROND:[0,1,1],wdth:[0,1,1]}),tRS=T0v({ROND:[0,1,1],slnt:[-1,-1,0]});
    let np=0;
    for(const pts of facetPolys(st)){
      const ccw=polyArea(pts)>0,ord=(st.discs?!ccw:true)?pts.slice().reverse():pts.slice();
      const n=ord.length;if(n<3)continue;
      const fu=p=>[ox+p[0]*U,(BASE-p[1])*U],con=[];
      for(let i=0;i<n;i++){const V=fu(ord[i]),A=fu(ord[(i+n-1)%n]),B=fu(ord[(i+1)%n]),base=np+3*i;
        const vx=Math.round(V[0]),vy=Math.round(V[1]);con.push([vx,vy,1],[vx,vy,0],[vx,vy,1]);
        const ra=[(A[0]-V[0])*0.5,(A[1]-V[1])*0.5],rb=[(B[0]-V[0])*0.5,(B[1]-V[1])*0.5];
        /* every point is listed in every tuple, zeros included: unlisted points would be interpolated and the corners would drift */
        const R=[ra,[0,0],rb],push=(t,k,dx,dy)=>{t.pts.push(base+k);t.dx.push(dx);t.dy.push(dy);};
        for(let k=0;k<3;k++){const r=R[k];
          push(tR,k,Math.round(r[0]),Math.round(r[1]));
          if(AX.width){const w=Math.round(0.3*r[0]);push(tRWm,k,-w,0);push(tRWp,k,w,0);const vw=Math.round(0.3*V[0]);push(tWm,k,-vw,0);push(tWp,k,vw,0);}
          if(AX.slant){push(tRS,k,Math.round(TAN12*r[1]),0);push(tS,k,Math.round(TAN12*V[1]),0);}}
      }
      cs.push(con);np+=con.length;
    }
    if(AX.width){const v=Math.round(adv*0.3);if(v){tWm.pts.push(np+1);tWm.dx.push(-v);tWm.dy.push(0);tWp.pts.push(np+1);tWp.dx.push(v);tWp.dy.push(0);}}
    return {adv,cs,tuples:[tR,tWm,tWp,tS,tRWm,tRWp,tRS].filter(t=>t.dx.some(v=>v)||t.dy.some(v=>v))};
  };
  const letterGid=[];
  for(let k=0;k<V;k++)for(const ci of order){
    const st=variantState(k,ci),m=metrics(st),ox=Math.round((m.sbL-m.xmin)*U),adv=Math.round(m.adv*U);
    const gl=FV?facetVarGlyph(st,ox,adv):variable?varGlyph(paramCells(st),ox,adv,!!st.discs):(PAR.facet>0)?facetGlyph(st,ox,adv,null):!pd?(mergedGlyph(st,ox,adv)||paramGlyph(paramCells(st).cells,ox,adv,!!st.discs)):st.discs?discGlyph(st.discs,ox,adv):cellGlyph(st.cur,ox,adv);
    letterGid.push(glyphs.length);glyphs.push(Object.assign(gl,{st,ox,baseAdv:adv}));
  }
  const layers=[];
  if(colour){
    for(const gid of letterGid){
      const gl=glyphs[gid],rec={base:gid,layers:[]};
      const pushLayer=(g,pal)=>{if(g.cs.length){rec.layers.push([glyphs.length,pal]);glyphs.push(g);}};
      if(PAR.facet>0){pushLayer(facetGlyph(gl.st,gl.ox,gl.baseAdv,'rest'),0xFFFF);pushLayer(facetGlyph(gl.st,gl.ox,gl.baseAdv,'seed'),0);}
      else if(!pd){const cells=paramCells(gl.st).cells;pushLayer(paramGlyph(cells.filter(c=>!c.seed),gl.ox,gl.baseAdv,!!gl.st.discs),0xFFFF);pushLayer(paramGlyph(cells.filter(c=>c.seed),gl.ox,gl.baseAdv,!!gl.st.discs),0);}
      else if(gl.st.discs){pushLayer(discGlyph(gl.st.discs.filter(d=>!d.seed),gl.ox,gl.adv),0xFFFF);pushLayer(discGlyph(gl.st.discs.filter(d=>d.seed),gl.ox,gl.adv),0);}
      else{const skel=new Uint8Array(N),rest=new Uint8Array(N);
        for(let i=0;i<N;i++){if(gl.st.cur[i]){if(gl.st.mask[i])skel[i]=1;else rest[i]=1;}}
        pushLayer(cellGlyph(rest,gl.ox,gl.adv),0xFFFF);pushLayer(cellGlyph(skel,gl.ox,gl.adv),0);}
      layers.push(rec);
    }
  }
  const ng=glyphs.length;
  /* glyf, loca, hmtx */
  const glyf=wr(),loca=wr(),hmtx=wr();
  let xMin=32767,yMin=32767,xMax=-32768,yMax=-32768,maxPts=0,maxCon=0,advMax=0,minLsb=32767,minRsb=32767,maxExt=-32768,advSum=0,advN=0;
  const enc=[];
  for(const gl of glyphs){
    const e=encodeGlyph(gl.cs,variable||!pd||!!(gl.st&&gl.st.discs));enc.push(e);
    loca.u32(glyf.b.length);glyf.bytes(e.bytes);
    hmtx.u16(gl.adv);hmtx.u16(e.nc?e.x0:0);
    advMax=Math.max(advMax,gl.adv);if(gl.adv>0){advSum+=gl.adv;advN++;}
    if(e.nc){xMin=Math.min(xMin,e.x0);yMin=Math.min(yMin,e.y0);xMax=Math.max(xMax,e.x1);yMax=Math.max(yMax,e.y1);
      maxPts=Math.max(maxPts,e.np);maxCon=Math.max(maxCon,e.nc);minLsb=Math.min(minLsb,e.x0);minRsb=Math.min(minRsb,gl.adv-e.x1);maxExt=Math.max(maxExt,e.x1);}
  }
  loca.u32(glyf.b.length);
  if(maxCon===0){xMin=yMin=0;xMax=yMax=0;minLsb=minRsb=0;maxExt=0;}
  /* vertical metrics: typo = hhea, line gap 0, total at least 120% of the em; win = bounding box */
  let asc=Math.max(yMax,Math.round(0.8*E)),desc=Math.min(yMin,-Math.round(0.2*E));
  if(asc-desc<1.2*E)asc=Math.round(desc+1.2*E);
  const now=Math.floor(Date.now()/1000)+2082844800;
  const head=wr();head.u32(0x00010000);head.u32(0x00010000);head.u32(0);head.u32(0x5F0F3CF5);head.u16(0x000B);head.u16(E);
  head.u32(0);head.u32(now);head.u32(0);head.u32(now);head.u16(xMin);head.u16(yMin);head.u16(xMax);head.u16(yMax);
  head.u16(0);head.u16(8);head.u16(2);head.u16(1);head.u16(0);
  const hhea=wr();hhea.u32(0x00010000);hhea.u16(asc);hhea.u16(desc);hhea.u16(0);hhea.u16(advMax);hhea.u16(minLsb);hhea.u16(minRsb);hhea.u16(maxExt);
  hhea.u16(1);hhea.u16(0);hhea.u16(0);for(let i=0;i<4;i++)hhea.u16(0);hhea.u16(0);hhea.u16(ng);
  const maxp=wr();maxp.u32(0x00010000);maxp.u16(ng);maxp.u16(maxPts);maxp.u16(maxCon);maxp.u16(0);maxp.u16(0);maxp.u16(2);for(let i=0;i<8;i++)maxp.u16(0);
  const xH=(BASE-XROW)*U,capH=(BASE-CAPROW)*U;
  const os2=wr();os2.u16(4);os2.u16(Math.round(advSum/Math.max(1,advN)));os2.u16(400);os2.u16(5);os2.u16(0);
  os2.u16(Math.round(0.65*E));os2.u16(Math.round(0.6*E));os2.u16(0);os2.u16(Math.round(0.075*E));
  os2.u16(Math.round(0.65*E));os2.u16(Math.round(0.6*E));os2.u16(0);os2.u16(Math.round(0.35*E));
  os2.u16(Math.round(0.05*E));os2.u16(Math.round(xH/2));os2.u16(0);for(let i=0;i<10;i++)os2.u8(0);
  let ur1=1,ur2=0,lastCode=32;
  for(const c of [...GLYPHS].map(ch=>ch.charCodeAt(0))){if(c>lastCode)lastCode=c;
    if(c>=0x80&&c<=0xFF)ur1|=1<<1;if(c>=0x100&&c<=0x17F)ur1|=1<<2;if(c>=0x2000&&c<=0x206F)ur1|=1<<31;if(c>=0x20A0&&c<=0x20CF)ur2|=1<<1;if(c>=0x2100&&c<=0x214F)ur2|=1<<5;}
  os2.u32(ur1>>>0);os2.u32(ur2);os2.u32(0);os2.u32(0);os2.tag('ATLB');os2.u16(0x00C0);os2.u16(32);os2.u16(lastCode);
  os2.u16(asc);os2.u16(desc);os2.u16(0);os2.u16(Math.max(0,yMax));os2.u16(Math.max(0,-yMin));os2.u32(1);os2.u32(0);
  os2.u16(xH);os2.u16(capH);os2.u16(0);os2.u16(32);os2.u16(2);
  const post=wr();post.u32(0x00030000);post.u32(0);post.u16(-Math.round(0.1*E));post.u16(Math.round(0.05*E));for(let i=0;i<5;i++)post.u32(0);
  /* cmap: codes in order map to consecutive glyph ids */
  const codes=[32].concat(order.map(ci=>GLYPHS.charCodeAt(ci))),gids=[1].concat(order.map((_,j)=>2+j));
  const segs=[];
  for(let i=0;i<codes.length;i++){const s=segs[segs.length-1];
    if(s&&s.end===codes[i]-1&&s.gEnd===gids[i]-1){s.end=codes[i];s.gEnd=gids[i];}else segs.push({start:codes[i],end:codes[i],gEnd:gids[i],delta:(gids[i]-codes[i])&0xFFFF});}
  segs.push({start:0xFFFF,end:0xFFFF,delta:1});
  const sc=segs.length,pow=Math.pow(2,Math.floor(Math.log2(sc)));
  const cmap=wr();cmap.u16(0);cmap.u16(2);cmap.u16(0);cmap.u16(3);cmap.u32(20);cmap.u16(3);cmap.u16(1);cmap.u32(20);
  cmap.u16(4);cmap.u16(16+sc*8);cmap.u16(0);cmap.u16(sc*2);cmap.u16(pow*2);cmap.u16(Math.log2(pow));cmap.u16(sc*2-pow*2);
  for(const s of segs)cmap.u16(s.end);cmap.u16(0);for(const s of segs)cmap.u16(s.start);for(const s of segs)cmap.u16(s.delta);for(const s of segs)cmap.u16(0);
  /* name */
  const sty=(!variable&&opt.style&&opt.style!=='Regular')?opt.style:'';
  const lic=LICENCES[opt.licence]||LICENCES.ofl,ps=family.replace(/ /g,'')+(variable?'Variable':'')+'-'+(sty?sty.replace(/ /g,''):'Regular');
  const year=new Date().getFullYear();
  const srcName=SEED_FONTS[P.font]?SEED_FONTS[P.font].source+' ('+SEED_FONTS[P.font].licence+')':P.font==='Your font'?uploadLabel:P.font;
  const names=[[0,'Copyright '+year+' the font author. Grown with Automata Type Lab ('+ruleText()+', seed '+P.seed+') from skeletons traced from '+srcName+'.'],
    [1,family+(variable?' Variable':'')+(sty?' '+sty:'')],[2,'Regular'],[3,'1.000;ATLB;'+ps+';'+now],[4,family+(variable?' Variable':'')+' '+(sty||'Regular')],
    [5,'Version 1.000'],[6,ps],[13,lic[0]],[14,lic[1]]];
  if(sty)names.push([16,family],[17,sty]);
  const AXDEF={GROW:[0,100,100,'Growth'],CELL:[30,100,100,'Cell size'],ROND:FV?[0,0,100,'Round corners']:[0,r0*100,100,'Roundness'],wdth:[70,100,130,'Width'],slnt:[-12,0,0,'Slant']};
  const INST=[['Regular',{}],['Seedling',{GROW:0}],['Half grown',{GROW:50}],['Dotted',{CELL:45,ROND:100}],['Squared',{ROND:0}],['Rounded',{ROND:100}],['Condensed',{wdth:75}],['Wide',{wdth:125}],['Oblique',{slnt:-10}]]
    .filter(([nm,c])=>(nm!=='Rounded'||FV)&&(nm!=='Dotted'||!FV)&&Object.keys(c).every(x=>axList.includes(x))&&!Object.entries(c).every(([x,v])=>AXDEF[x][1]===v)||nm==='Regular');
  if(variable){let nid=256;for(const x of axList)names.push([nid++,AXDEF[x][3]]);for(const [nm] of INST)names.push([nid++,nm]);}
  const name=wr(),strs=wr();name.u16(0);name.u16(names.length);name.u16(6+12*names.length);
  for(const [nid,s] of names){name.u16(3);name.u16(1);name.u16(0x409);name.u16(nid);name.u16(s.length*2);name.u16(strs.b.length);for(let i=0;i<s.length;i++)strs.u16(s.charCodeAt(i));}
  name.bytes(strs.b);
  const tables=[['OS/2',os2.b],['cmap',cmap.b],['glyf',glyf.b],['head',head.b],['hhea',hhea.b],['hmtx',hmtx.b],['loca',loca.b],['maxp',maxp.b],['name',name.b],['post',post.b]];
  /* GSUB: calt cycles the alternates */
  if(V>1){
    const lo=k=>2+NG*k,cov=k=>{const c=wr();c.u16(2);c.u16(1);c.u16(lo(k));c.u16(lo(k)+NG-1);c.u16(0);return c.b;};
    const scripts=wr();scripts.u16(2);scripts.tag('DFLT');scripts.u16(14);scripts.tag('latn');scripts.u16(26);
    for(let s=0;s<2;s++){scripts.u16(4);scripts.u16(0);scripts.u16(0);scripts.u16(0xFFFF);scripts.u16(1);scripts.u16(0);}
    const feats=wr();feats.u16(1);feats.tag('calt');feats.u16(8);feats.u16(0);feats.u16(1);feats.u16(0);
    const lookups=[];
    const chain=wr();chain.u16(6);chain.u16(0);chain.u16(V-1);
    for(let k=1;k<V;k++)chain.u16(6+2*(V-1)+(k-1)*38);
    for(let k=1;k<V;k++){chain.u16(3);chain.u16(1);chain.u16(18);chain.u16(1);chain.u16(28);chain.u16(0);chain.u16(1);chain.u16(0);chain.u16(k);chain.bytes(cov(k-1));chain.bytes(cov(0));}
    lookups.push(chain.b);
    for(let k=1;k<V;k++){const l=wr();l.u16(1);l.u16(0);l.u16(1);l.u16(8);l.u16(1);l.u16(6);l.u16(NG*k);l.bytes(cov(0));lookups.push(l.b);}
    const ll=wr();ll.u16(lookups.length);let off=2+2*lookups.length;for(const l of lookups){ll.u16(off);off+=l.length;}for(const l of lookups)ll.bytes(l);
    const gsub=wr();gsub.u32(0x00010000);gsub.u16(10);gsub.u16(10+scripts.b.length);gsub.u16(10+scripts.b.length+feats.b.length);
    gsub.bytes(scripts.b);gsub.bytes(feats.b);gsub.bytes(ll.b);
    tables.push(['GSUB',gsub.b]);
  }
  /* kern */
  if(opt.kern){
    const base=[];
    const EV=[];for(const a of order)EV[a]=letterEnv(a);
    for(const a of order)for(const b of order){const k=Math.round(kernPair(EV[a],EV[b])*U*wF);if(k)base.push([order.indexOf(a),order.indexOf(b),k]);}
    base.sort((p,q)=>Math.abs(q[2])-Math.abs(p[2]));
    const cap=Math.floor(10000/(V*V)),use=base.slice(0,cap),pairs=[];
    for(const [a,b,k] of use)for(let va=0;va<V;va++)for(let vb=0;vb<V;vb++)pairs.push([2+NG*va+a,2+NG*vb+b,k]);
    pairs.sort((p,q)=>(p[0]-q[0])||(p[1]-q[1]));
    if(pairs.length){
      const n=pairs.length,e=Math.floor(Math.log2(n)),sr=6*Math.pow(2,e);
      const kern=wr();kern.u16(0);kern.u16(1);kern.u16(0);kern.u16(14+6*n);kern.u16(1);kern.u16(n);kern.u16(sr);kern.u16(e);kern.u16(6*n-sr);
      for(const [a,b,k] of pairs){kern.u16(a);kern.u16(b);kern.u16(k);}
      tables.push(['kern',kern.b]);
    }
  }
  /* colour layers */
  if(colour&&layers.length){
    const recs=layers.filter(r=>r.layers.length);let li=0;
    const colr=wr();colr.u16(0);colr.u16(recs.length);colr.u32(14);colr.u32(14+6*recs.length);
    const total=recs.reduce((s,r)=>s+r.layers.length,0);colr.u16(total);
    for(const r of recs){colr.u16(r.base);colr.u16(li);colr.u16(r.layers.length);li+=r.layers.length;}
    for(const r of recs)for(const [gid,pal] of r.layers){colr.u16(gid);colr.u16(pal);}
    const hex=(ACC.match(/^#([0-9a-f]{6})$/i)||[0,'5a35c8'])[1],rgb=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16));
    const cpal=wr();cpal.u16(0);cpal.u16(1);cpal.u16(1);cpal.u16(1);cpal.u32(14);cpal.u16(0);cpal.u8(rgb[2]);cpal.u8(rgb[1]);cpal.u8(rgb[0]);cpal.u8(255);
    tables.push(['COLR',colr.b],['CPAL',cpal.b]);
  }
  /* variable: fvar, STAT and gvar with intermediate regions for the growth masters */
  if(variable){
    if(!axList.length)throw new Error('choose at least one axis');
    const na=axList.length,nameOf={};let nid=256;for(const x of axList)nameOf[x]=nid++;
    const fvar=wr();fvar.u16(1);fvar.u16(0);fvar.u16(16);fvar.u16(2);fvar.u16(na);fvar.u16(20);fvar.u16(INST.length);fvar.u16(4+4*na);
    for(const x of axList){const d=AXDEF[x];fvar.tag(x);fvar.fixed(d[0]);fvar.fixed(d[1]);fvar.fixed(d[2]);fvar.u16(0);fvar.u16(nameOf[x]);}
    for(const [,c] of INST){fvar.u16(nid++);fvar.u16(0);for(const x of axList)fvar.fixed(c[x]!=null?c[x]:AXDEF[x][1]);}
    const stat=wr();stat.u16(1);stat.u16(1);stat.u16(8);stat.u16(na);stat.u32(20);stat.u16(0);stat.u32(0);stat.u16(2);
    axList.forEach((x,i)=>{stat.tag(x);stat.u16(nameOf[x]);stat.u16(i);});
    const f2=v=>Math.round(v*16384)&0xFFFF;
    const packPts=pts=>{const o=[],n=pts.length;if(n<128)o.push(n);else o.push(0x80|(n>>8),n&255);
      const d=pts.map((p,i)=>p-(i?pts[i-1]:0));
      for(let i=0;i<n;){const words=d[i]>255;let j=i;while(j<n&&j-i<128&&(d[j]>255)===words)j++;
        o.push((words?0x80:0)|(j-i-1));for(let t=i;t<j;t++){if(words)o.push(d[t]>>8,d[t]&255);else o.push(d[t]);}i=j;}
      return o;};
    const small=v=>v>=-128&&v<=127;
    const packD=vals=>{const o=[];for(let i=0;i<vals.length;){const v=vals[i];let j=i;
      if(v===0){while(j<vals.length&&vals[j]===0&&j-i<64)j++;o.push(0x80|(j-i-1));}
      else if(small(v)){while(j<vals.length&&vals[j]!==0&&small(vals[j])&&j-i<64)j++;o.push(j-i-1);for(let t=i;t<j;t++)o.push(vals[t]&255);}
      else{while(j<vals.length&&!small(vals[j])&&j-i<64)j++;o.push(0x40|(j-i-1));for(let t=i;t<j;t++)o.push((vals[t]>>8)&255,vals[t]&255);}
      i=j;}return o;};
    const data=[],offs=[];let pos=0;
    for(const gl of glyphs){
      offs.push(pos);
      if(!gl.tuples||!gl.tuples.length){data.push([]);continue;}
      const hdrs=[],sers=[];
      for(const t of gl.tuples){
        const ser=packPts(t.pts).concat(packD(t.dx),packD(t.dy));
        if(ser.length>65535)throw new Error('one letter has too much variation data; use the coarse grid or fewer axes');
        const inter=!!t.regs.GROW,h=wr();h.u16(ser.length);h.u16(0x8000|0x2000|(inter?0x4000:0));
        for(const x of axList)h.u16(f2(t.regs[x]?t.regs[x][1]:0));
        if(inter){for(const x of axList)h.u16(f2(t.regs[x]?t.regs[x][0]:0));for(const x of axList)h.u16(f2(t.regs[x]?t.regs[x][2]:0));}
        hdrs.push(h.b);sers.push(ser);
      }
      const hb=hdrs.reduce((s,h)=>s+h.length,0),w=wr();w.u16(gl.tuples.length);w.u16(4+hb);
      for(const h of hdrs)w.bytes(h);for(const s of sers)w.bytes(s);if(w.b.length%2)w.u8(0);
      data.push(w.b);pos+=w.b.length;
    }
    offs.push(pos);
    const gvar=wr(),stOff=20+4*(ng+1);
    gvar.u16(1);gvar.u16(0);gvar.u16(na);gvar.u16(0);gvar.u32(stOff);gvar.u16(ng);gvar.u16(1);gvar.u32(stOff);
    for(const o of offs)gvar.u32(o);
    for(const d of data)gvar.bytes(d);
    tables.push(['fvar',fvar.b],['STAT',stat.b],['gvar',gvar.b]);
  }
  /* assemble */
  tables.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const nt=tables.length,p2=Math.pow(2,Math.floor(Math.log2(nt)));
  let off=12+16*nt;const dir=wr();dir.u32(0x00010000);dir.u16(nt);dir.u16(p2*16);dir.u16(Math.log2(p2));dir.u16(nt*16-p2*16);
  let headOff=0;
  for(const [tag,b] of tables){const len=b.length;while(b.length%4)b.push(0);
    dir.tag(tag);dir.u32(checksum(b));dir.u32(off);dir.u32(len);if(tag==='head')headOff=off;off+=b.length;}
  const file=new Uint8Array(off);file.set(dir.b,0);let o=dir.b.length;for(const [,b] of tables){file.set(b,o);o+=b.length;}
  const adj=(0xB1B0AFBA-checksum(file))>>>0;
  file[headOff+8]=adj>>>24;file[headOff+9]=(adj>>>16)&255;file[headOff+10]=(adj>>>8)&255;file[headOff+11]=adj&255;
  return file;
}

/* ================= controls ================= */
const B=new Array(9).fill(false),S=new Array(9).fill(false);
let fontChoice='System sans',seedTypeChoice='Centreline',modelChoice='lenia',gridPrev=64,combineChoice='Average',formatChoice='Static',rdChoice='Swollen';
function chipRow(host,names,get,set,labels,noRegen){
  const btns=names.map((nm,i)=>{const b=document.createElement('button');b.type='button';b.textContent=labels?labels[i]:nm;b.addEventListener('click',()=>{set(nm);sync();if(!noRegen)schedule();});host.append(b);return b;});
  const sync=()=>btns.forEach((b,i)=>b.setAttribute('aria-pressed',String(get()===names[i])));
  sync();return sync;
}
function ruleRow(host,arr){
  const btns=[];for(let n=0;n<9;n++){const b=document.createElement('button');b.type='button';b.textContent=n;b.addEventListener('click',()=>{arr[n]=!arr[n];syncRules();schedule();});host.append(b);btns.push(b);}
  return ()=>btns.forEach((b,n)=>b.setAttribute('aria-pressed',String(arr[n])));
}
function currentPreset(){
  for(const [nm,p] of Object.entries(LIFE_PRESETS)){let same=true;for(let n=0;n<9;n++)if(B[n]!==p[0].includes(n)||S[n]!==p[1].includes(n))same=false;if(same)return nm;}
  return '';
}
function applyPreset(nm){const p=LIFE_PRESETS[nm];for(let n=0;n<9;n++){B[n]=p[0].includes(n);S[n]=p[1].includes(n);}}
applyPreset('Maze');
const syncB=ruleRow($('ruleB'),B),syncS=ruleRow($('ruleS'),S);
const syncPre=chipRow($('presets'),Object.keys(LIFE_PRESETS),()=>currentPreset(),nm=>{applyPreset(nm);syncB();syncS();});
function syncRules(){syncB();syncS();syncPre();}
syncRules();
function showPanels(){
  $('conwayPanel').hidden=modelChoice!=='conway';$('lifePanel').hidden=modelChoice!=='life';
  $('leniaPanel').hidden=modelChoice!=='lenia';$('rdPanel').hidden=modelChoice!=='rd';$('bulbsPanel').hidden=modelChoice!=='bulbs';
  $('grainCtl').hidden=modelChoice==='conway'||modelChoice==='rd'||modelChoice==='bulbs';
  $('weightCtl').hidden=modelChoice==='bulbs';
}
const syncModel=chipRow($('model'),Object.keys(MODELS),()=>modelChoice,nm=>{
  modelChoice=nm;$('gens').value=GENS_DEFAULT[nm];$('band').value=BAND_DEFAULT[nm]*(+$('gridSel').value/64);
  if(nm==='bulbs'&&cellStyle==='Solid'){cellStyle='Lights';syncStyle();}
  if((nm==='bulbs')!==(+$('pRound').value===100)){$('pRound').value=nm==='bulbs'?100:0;}
  $('axRound').checked=nm==='bulbs';
  showPanels();},Object.values(MODELS));
/* sizes measured in cells follow the grid so letters keep their look */
$('gridSel').addEventListener('input',()=>{
  const w=+$('gridSel').value,f=w/gridPrev;gridPrev=w;
  for(const id of ['band','target','lR','bSize','prune']){const el=$(id);el.value=Math.max(+el.min,Math.min(+el.max,+el.value*f));}
});
const syncRd=chipRow($('rdPresets'),Object.keys(RD_PRESETS),()=>rdChoice,nm=>{rdChoice=nm;$('rF').value=RD_PRESETS[nm][0];$('rK').value=RD_PRESETS[nm][1];});
const syncCombine=chipRow($('combine'),['Average','Strictest'],()=>combineChoice,nm=>{combineChoice=nm;});
for(const k of Object.keys(SKEL_FAMS)){if(k==='Your font')continue;const o=document.createElement('option');o.value=k;o.textContent=k;$('seedFont').append(o);}
function syncSeedFont(){$('seedFont').value=fontChoice;}
$('seedFont').addEventListener('input',()=>{fontChoice=$('seedFont').value;seedCredit();});
$('seedType').addEventListener('input',()=>{seedTypeChoice=$('seedType').value;});
function useUploadedFont(fam,name,quiet){
  SKEL_FAMS['Your font']='"'+fam+'"';SEED_LOADED.add('Your font');uploadLabel=name;
  let o=[...$('seedFont').options].find(x=>x.value==='Your font');
  if(!o){o=document.createElement('option');o.value='Your font';$('seedFont').append(o);}
  o.textContent='Your font: '+name;fontChoice='Your font';syncSeedFont();seedCredit();if(!quiet)schedule();
}
function seedCredit(){
  const f=SEED_FONTS[fontChoice];
  $('seedCredit').textContent=f?('Traced from '+f.source+' ('+f.licence+'). A font grown from it may count as a derivative, so keep that licence in mind when you share it.')
    :fontChoice==='Your font'?('Traced from '+uploadLabel+'. Check that font\'s licence before sharing what you grow from it.')
    :'Traced from whichever '+fontChoice.replace('System ','')+' font your system provides, so results can differ between computers.';
}
$('uploadBtn').addEventListener('click',()=>$('uploadFile').click());
$('uploadFile').addEventListener('change',async e=>{
  const f=e.target.files&&e.target.files[0];e.target.value='';if(!f)return;
  try{
    const buf=await f.arrayBuffer();UPLOAD_B64=buf.byteLength<3e6?b64(new Uint8Array(buf)):'';
    const fam='ATL Upload '+(++uploadN),ff=new FontFace(fam,buf);await ff.load();document.fonts.add(ff);
    useUploadedFont(fam,f.name);
  }catch(err){say('seedCredit','That file could not be read as a font. Try a .ttf, .otf or .woff file.');}
});
$('resetProp').addEventListener('click',()=>{for(const id of ['propXh','propAsc','propDesc','propCap','propWid'])$(id).value=100;schedule();});
const syncStyle=chipRow($('style'),['Solid','Cells','Dots','Lights'],()=>cellStyle,nm=>{cellStyle=nm;redrawAll();},null,true);
function redrawAll(){if(G.length){drawSpecimen();for(let ci=0;ci<NG;ci++)drawCard(ci);}}
const syncFormat=chipRow($('format'),['Static','Variable'],()=>formatChoice,nm=>{formatChoice=nm;formatUI();},null,true);
function formatUI(){
  const v=formatChoice==='Variable';$('colour').disabled=v;$('axesField').hidden=!v;
  $('formatNote').textContent=v?'The variable font carries the checked axes, so every shape setting stays adjustable in apps that support variable fonts. Roundness on cell fonts costs the most data; fine-grid fonts with many cells can run to several megabytes. Alternates are left out unless you include them, which keeps the file about a third of the size.'
    :'The static font is a snapshot of the shape settings you see in the specimen, facets included.';
  if(v&&PAR.facet>0)$('formatNote').textContent='With facets on, the variable font keeps the faceted outlines at the current growth and cell size; Width, Slant and Round corners stay adjustable. Faceted letters change shape as they grow, so growth and cell size cannot be axes here.';
  $('axGrow').disabled=$('axSize').disabled=$('axRound').disabled=v&&PAR.facet>0;
}
function outputs(){
  const cellsLbl=v=>v+(+v===1?' cell':' cells');
  $('gensOut').textContent=$('gens').value;
  $('birthOut').textContent=$('birth').value+'%';$('decayOut').textContent=$('decay').value+'%';
  $('lROut').textContent=cellsLbl($('lR').value);$('lMuOut').textContent=($('lMu').value/100).toFixed(2);
  $('lSigOut').textContent=($('lSig').value/100).toFixed(2);$('lDtOut').textContent=($('lDt').value/100).toFixed(2);
  $('lThrOut').textContent=($('lThr').value/100).toFixed(2);
  $('rFOut').textContent=($('rF').value/1000).toFixed(3);$('rKOut').textContent=($('rK').value/1000).toFixed(3);
  $('rSubOut').textContent=$('rSub').value;
  $('bSizeOut').textContent=(+$('bSize').value).toFixed(1)+' cells';$('bVarOut').textContent=$('bVar').value+'%';
  $('bGapOut').textContent=$('bGap').value+'%';$('bSpawnOut').textContent=$('bSpawn').value+'%';$('rThrOut').textContent=($('rThr').value/100).toFixed(2);
  $('bandOut').textContent=cellsLbl($('band').value);
  $('targetOut').textContent=+$('target').value?cellsLbl($('target').value):'off';
  $('chaosOut').textContent=$('chaos').value+'%';
  const g=+$('grain').value;$('grainOut').textContent=g===0?'even':(Math.abs(g)+'% '+(g>0?'horizontal':'vertical'));
  $('floorOut').textContent=$('floor').value+'%';
  $('contrastOut').textContent=+$('contrast').value?$('contrast').value+'%':'none';
  const sa=+$('stress').value;$('stressOut').textContent=sa===0?'upright':Math.abs(sa)+'° '+(sa>0?'right':'left');
  $('attemptsOut').textContent=$('attempts').value;
  const rs=+$('rescue').value;$('rescueOut').textContent=rs?rs+(rs===1?' try':' tries'):'off';
  const pt=+$('patience').value;$('patienceOut').textContent=pt===0?'none':pt+(pt===1?' retry':' retries');
  for(const id of ['propXh','propAsc','propDesc','propCap','propWid'])$(id+'Out').textContent=$(id).value+'%';
  $('pruneOut').textContent=+$('prune').value?$('prune').value+' cells':'off';
  $('weightOut').textContent=['hairline','double','bold'][$('weight').value-1];
  $('variantsOut').textContent=+$('variants').value===1?'none':$('variants').value;
  $('spacingOut').textContent=$('spacing').value+'% of em';
  const preset=Object.entries(RD_PRESETS).find(([,v])=>v[0]===+$('rF').value&&v[1]===+$('rK').value);rdChoice=preset?preset[0]:'';syncRd();
}
function params(){
  P={model:modelChoice,grid:+$('gridSel').value,charset:$('charset').value,gens:+$('gens').value,
     contrast:$('contrast').value/100,stress:+$('stress').value,attempts:+$('attempts').value,rescue:+$('rescue').value,wordGrow:$('wordGrow').checked,
     B:B.map(Boolean),S:S.map(Boolean),birth:$('birth').value/100,decay:$('decay').value/100,
     lR:+$('lR').value,lMu:$('lMu').value/100,lSig:$('lSig').value/100,lDt:$('lDt').value/100,lThr:$('lThr').value/100,
     bSize:+$('bSize').value,bVar:$('bVar').value/100,bGap:$('bGap').value/100,bSpawn:$('bSpawn').value/100,
     rF:$('rF').value/1000,rK:$('rK').value/1000,rSub:+$('rSub').value,rThr:$('rThr').value/100,
     band:+$('band').value,target:+$('target').value,chaos:$('chaos').value/100,grain:$('grain').value/100,anchor:$('anchor').checked,sym:$('sym').checked,
     rNeural:$('rNeural').checked,rTemplate:$('rTemplate').checked,rTess:$('rTess').checked,combine:combineChoice,
     floor:$('floor').value/100,patience:+$('patience').value,normalise:$('normalise').checked,topo:$('topo').checked,
     font:fontChoice,seedType:seedTypeChoice,prune:+$('prune').value,
     prop:{xh:$('propXh').value/100,asc:$('propAsc').value/100,desc:$('propDesc').value/100,cap:$('propCap').value/100,wid:$('propWid').value/100},
     weight:+$('weight').value,seed:(+$('seed').value||0),
     variants:+$('variants').value,spacing:+$('spacing').value,kern:$('kern').checked};
}
/* controls that only change the view or the export do not restart growth */
const VIEW_ONLY=new Set(['showSeed','spacing','kern','colour','fontName','licence','speed','scope','pinPreview','loosen','varAlts']);
/* shape parameters: redraw only */
let facetWas=false;
function readPar(){
  PAR={grow:$('pGrow').value/100,size:$('pSize').value/100,round:$('pRound').value/100,width:$('pWidth').value/100,slant:+$('pSlant').value,facet:+$('pFacet').value};
  const fv=+$('pFacet').value;$('pFacetOut').textContent=fv?fv+'%':'off';
  if((fv>0)!==facetWas){if(fv>0&&+$('pRound').value===round0()*100&&round0()===1)$('pRound').value=0;
    else if(fv===0&&round0()===1&&+$('pRound').value===0)$('pRound').value=100;
    facetWas=fv>0;PAR.round=$('pRound').value/100;}
  document.querySelector('label[for=pRound]').textContent=fv>0?'Round corners':'Roundness';
  $('pGrowOut').textContent=$('pGrow').value+'%';$('pSizeOut').textContent=$('pSize').value+'%';
  $('pRoundOut').textContent=$('pRound').value+'%';$('pWidthOut').textContent=$('pWidth').value+'%';$('pSlantOut').textContent=$('pSlant').value+'°';
}
function parChanged(){readPar();drawSpecimen();updateSample();formatUI();}
for(const id of ['pGrow','pSize','pRound','pWidth','pSlant','pFacet'])$(id).addEventListener('input',parChanged);
$('resetPar').addEventListener('click',()=>{$('pGrow').value=100;$('pSize').value=100;$('pRound').value=round0()*100;$('pWidth').value=100;$('pSlant').value=0;$('pFacet').value=0;parChanged();});
let anim=0;
$('animGrow').addEventListener('click',()=>{
  cancelAnimationFrame(anim);
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){$('pGrow').value=100;parChanged();return;}
  const t0=performance.now(),dur=2600;
  const frame=t=>{const u=Math.min(1,(t-t0)/dur);$('pGrow').value=Math.round(100*u);parChanged();if(u<1)anim=requestAnimationFrame(frame);};
  anim=requestAnimationFrame(frame);
});
/* try the real font file in the page */
let sample=null,sampleN=0;
function exportOpts(){
  return {variable:formatChoice==='Variable',alts:$('varAlts').checked,colour:$('colour').checked,kern:$('kern').checked,licence:$('licence').value,family:familyName(),
    axes:PAR.facet>0?{grow:false,size:false,round:true,width:$('axWidth').checked,slant:$('axSlant').checked}:{grow:$('axGrow').checked,size:$('axSize').checked,round:$('axRound').checked,width:$('axWidth').checked,slant:$('axSlant').checked}};
}
function updateSample(){
  if(!sample)return;
  const el=$('fontSample'),v=[];
  if(sample.variable){const ax=sample.axes;
    if(ax.grow)v.push('"GROW" '+PAR.grow*100);if(ax.size)v.push('"CELL" '+PAR.size*100);if(ax.round)v.push('"ROND" '+PAR.round*100);
    if(ax.width)v.push('"wdth" '+PAR.width*100);if(ax.slant)v.push('"slnt" '+(-PAR.slant));}
  el.style.fontVariationSettings=v.length?v.join(', '):'normal';$('proof').style.fontVariationSettings=el.style.fontVariationSettings;
}
function staleSample(){if(sample){$('sampleMsg').textContent='The letters have changed since this font was built. Try the font again to see the new growth.';}}
$('tryFont').addEventListener('click',()=>{
  const o=exportOpts();say('exportMsg','Building the font…');
  setTimeout(async()=>{
    let bytes;try{bytes=buildFont(o);}catch(e){say('exportMsg','The font could not be built: '+e.message);return;}
    const fam='ATL Preview '+(++sampleN);
    try{const ff=new FontFace(fam,bytes.buffer);await ff.load();document.fonts.add(ff);}
    catch(e){say('exportMsg','The browser refused the font ('+(e&&e.message?e.message:e)+').');return;}
    sample={variable:o.variable,axes:o.axes};
    const el=$('fontSample');el.style.fontFamily='"'+fam+'", sans-serif';
    if(!el.textContent.trim())el.textContent=$('specText').value;
    $('sampleWrap').hidden=false;buildProof(fam);updateSample();
    const kb=Math.round(bytes.length/1024);
    say('exportMsg','Built '+kb+' KB.');
    $('sampleMsg').textContent=o.variable?'This is the variable font file itself. The shape sliders above drive its axes; type to try other words.':'This is the static font file, fixed at the current shape settings. Type to try other words.';
  },30);
});
let timer=0;
function schedule(e){
  outputs();
  if(e&&e.target&&VIEW_ONLY.has(e.target.id)){
    P.spacing=+$('spacing').value;P.kern=$('kern').checked;
    for(const st of G)st.m=null;for(const row of ALT)for(const st of row)st.m=null;
    if(e.target.id==='loosen'&&!$('loosen').checked)LOOSE.clear();
    for(const st of G)st.m=null;for(const row of ALT)for(const st of row)st.m=null;
    for(let ci=0;ci<NG;ci++)drawCard(ci);drawSpecimen();if(['spacing','kern','loosen'].includes(e.target.id))scheduleWordCheck();return;
  }
  const why=e&&e.target&&e.target.id==='charset'?'charset':undefined;
  clearTimeout(timer);timer=setTimeout(()=>regenerate(why),120);
}
$('controls').addEventListener('input',schedule);
$('controls').addEventListener('submit',e=>e.preventDefault());
$('spacing').addEventListener('input',schedule);$('kern').addEventListener('input',schedule);
$('variants').addEventListener('input',()=>{outputs();clearTimeout(timer);timer=setTimeout(()=>{
  P.variants=+$('variants').value;
  if(!finished)return;
  const id=++job;ALT=[];altReady=false;altStatus='';transport();drawSpecimen();
  if(P.variants>1)growAlternates(id);
},150);});
$('rTess').addEventListener('change',()=>{if($('rTess').checked)ensureTess().then(ok=>{if(!ok)$('rTess').checked=false;schedule();});else $('tessMsg').textContent='';});
$('specText').addEventListener('input',()=>{if(G.length){drawSpecimen();scheduleWordCheck();}});
$('reroll').addEventListener('click',()=>{$('seed').value=Math.floor(Math.random()*1e6);schedule();});
$('play').addEventListener('click',()=>{if(finished){regenerate('replay');return;}paused=!paused;if(!paused&&waiter){const w=waiter;waiter=null;w();}transport();});
$('stepBtn').addEventListener('click',()=>{if(finished)return;if(!paused){paused=true;transport();return;}if(waiter){const w=waiter;waiter=null;w();}});
$('restart').addEventListener('click',()=>regenerate('restart'));
$('speed').addEventListener('input',transport);
const say=(id,m)=>{$(id).textContent=m;};
function copy(text,what){
  const no='The browser blocked the copy. Open the page in its own tab and try again.';
  try{navigator.clipboard.writeText(text).then(()=>say('copyMsg',what+' copied to the clipboard.'),()=>say('copyMsg',no));}catch(e){say('copyMsg',no);}
}
$('copySvg').addEventListener('click',()=>copy(specimenSvg(),'Specimen SVG'));
$('copyJson').addEventListener('click',()=>copy(glyphJson(),'Glyph bitmaps'));
let DL=null,dlTries=0;
(function findDownloads(){
  if(window.claude&&typeof window.claude.use==='function'){window.claude.use('downloads').then(d=>{if(d){DL=d;transport();}else say('exportMsg','Downloads are not available in this view.');},()=>{});}
  else if(dlTries++<20)setTimeout(findDownloads,250);
  else say('exportMsg','Downloads are not available in this view.');
})();
$('dlFont').addEventListener('click',()=>{
  if(!DL)return;
  const variable=formatChoice==='Variable',family=familyName();let bytes;
  try{bytes=buildFont(Object.assign(exportOpts(),{variable,family}));}
  catch(e){say('exportMsg','The font could not be built: '+e.message);return;}
  const kb=Math.round(bytes.length/1024);
  DL.save({filename:family.replace(/ /g,'-')+(variable?'-Variable':'')+'.ttf',data:new Blob([bytes])}).then(
    ()=>say('exportMsg','Saved '+kb+' KB'+(variable?' variable font with a Cell size axis (30–100).':'.')),
    e=>say('exportMsg',e&&e.code==='declined'?'Download cancelled.':'The font could not be saved in this view'+(e&&e.code?' ('+e.code+').':'.')));
});
/* ================= one letter: regrow, lock, edit ================= */
let INSP=null;
function openInspector(ci){INSP={ci,editing:false,painting:false,val:1};$('inspector').hidden=false;if(typeof miniUI==='function')miniUI();drawInspector();$('inspClose').focus();}
function closeInspector(){const ci=INSP&&INSP.ci;$('inspector').hidden=true;INSP=null;miniUI();if(ci!=null&&cards[ci])cards[ci].el.focus();}
function inspCell(){return Math.max(2,Math.floor(Math.min(380,window.innerWidth-90)/W));}
function drawInspector(){
  if(!INSP)return;
  const st=G[INSP.ci],cv=$('inspCanvas'),cc=inspCell(),dpr=Math.min(3,window.devicePixelRatio||1),c=cc*dpr;
  cv.width=W*c;cv.height=H*c;cv.style.width=W*cc+'px';cv.style.height=H*cc+'px';
  const ctx=cv.getContext('2d');ctx.clearRect(0,0,cv.width,cv.height);
  if(cellStyle==='Lights')paintNight(ctx,cv.width,cv.height);
  if(INSP.editing&&cc>=4){ctx.strokeStyle='rgba(127,127,127,0.18)';ctx.lineWidth=1;ctx.beginPath();
    for(let x=0;x<=W;x++){ctx.moveTo(x*c+0.5,0);ctx.lineTo(x*c+0.5,cv.height);}for(let y=0;y<=H;y++){ctx.moveTo(0,y*c+0.5);ctx.lineTo(cv.width,y*c+0.5);}ctx.stroke();
    ctx.strokeStyle='rgba(127,127,127,0.5)';ctx.beginPath();ctx.moveTo(0,BASE*c+0.5);ctx.lineTo(cv.width,BASE*c+0.5);ctx.stroke();}
  paintGlyph(ctx,st,0,0,c,$('showSeed').checked);
  const r=st.res;
  $('inspTitle').textContent='Letter '+GLYPHS[INSP.ci];
  $('inspInfo').textContent=(r?(r.unchecked?'Not checked by the readers.':'Legibility '+Math.round(r.score*100)+'%'+(r.correct?'':' (misread)')+'. '+r.detail+'.'):'Waiting for the reader.')+
    ' Grown '+st.gens+' generations'+(st.edited?', edited by hand':'')+(st.locked?', locked.':'.');
  $('inspLock').textContent=st.locked?'Unlock':'Lock';$('inspLock').setAttribute('aria-pressed',String(!!st.locked));
  $('inspEdit').setAttribute('aria-pressed',String(INSP.editing));$('inspEdit').textContent=INSP.editing?'Done editing':(st.discs?'Edit bulbs':'Edit cells');
  $('inspUndo').disabled=!st.pre;
}
function afterEdit(st){
  st.m=null;st.pm=null;st.locked=true;st.edited=true;
  if(st.hist0)st.hist=replayEdits(st.hist0,st.cur);else if(st.hist)st.hist[st.hist.length-1]=packBits(st.cur);
  st.fc=null;st.weight=measureWeight(st.cur,st.sk);drawCard(st.ci);drawSpecimen();drawInspector();scheduleSave();
}
async function rescore(st){st.res=await legibility(st.cur,st.ci,true);drawCard(st.ci);drawInspector();summary();scheduleWordCheck();}
function editAt(e,down){
  if(!INSP||!INSP.editing)return;
  const st=G[INSP.ci],rect=$('inspCanvas').getBoundingClientRect(),cc=inspCell(),fx=(e.clientX-rect.left)/cc,fy=(e.clientY-rect.top)/cc,x=Math.floor(fx),y=Math.floor(fy);
  if(x<1||y<1||x>=W-1||y>=H-1)return;
  if(!st.pre)st.pre={cur:Uint8Array.from(st.cur),discs:st.discs?st.discs.slice():null,hist:st.hist?st.hist.slice():null,hist0:st.hist0||null,edited:!!st.edited};
  if(st.hist&&!st.hist0)st.hist0=st.hist.slice();
  if(st.discs){
    if(!down)return;
    const hit=st.discs.findIndex(d=>(d.x-fx)*(d.x-fx)+(d.y-fy)*(d.y-fy)<=d.r*d.r);
    if(hit>=0)st.discs=st.discs.filter((_,i)=>i!==hit);else{let g=st.gens,best=1e9;for(const d of st.discs){const q=(d.x-fx)*(d.x-fx)+(d.y-fy)*(d.y-fy);if(q<best){best=q;g=d.gen;}}st.discs=st.discs.concat([{x:fx,y:fy,r:P.bSize,seed:0,gen:g}]);}
    st.cur=rasterDiscs(st.discs);
  }else{
    const i=y*W+x;if(down)INSP.val=st.cur[i]?0:1;
    if(st.cur[i]===INSP.val)return;st.cur=Uint8Array.from(st.cur);st.cur[i]=INSP.val;
  }
  afterEdit(st);
}
$('inspCanvas').addEventListener('pointerdown',e=>{if(!INSP||!INSP.editing)return;INSP.painting=true;try{$('inspCanvas').setPointerCapture(e.pointerId);}catch(_){}editAt(e,true);});
$('inspCanvas').addEventListener('pointermove',e=>{if(INSP&&INSP.painting)editAt(e,false);});
const endPaint=()=>{if(INSP&&INSP.painting){INSP.painting=false;rescore(G[INSP.ci]);}};
$('inspCanvas').addEventListener('pointerup',endPaint);$('inspCanvas').addEventListener('pointercancel',endPaint);
$('inspClose').addEventListener('click',closeInspector);
$('inspector').addEventListener('click',e=>{if(e.target===$('inspector'))closeInspector();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&INSP)closeInspector();});
$('inspLock').addEventListener('click',()=>{const st=G[INSP.ci];st.locked=!st.locked;drawCard(INSP.ci);drawInspector();scheduleSave();});
$('inspEdit').addEventListener('click',()=>{INSP.editing=!INSP.editing;drawInspector();});
$('inspUndo').addEventListener('click',()=>{const st=G[INSP.ci];if(!st.pre)return;st.cur=st.pre.cur;st.discs=st.pre.discs;st.hist=st.pre.hist;st.hist0=st.pre.hist0;st.edited=st.pre.edited;st.pre=null;st.m=null;st.pm=null;st.fc=null;
  st.weight=measureWeight(st.cur,st.sk);drawSpecimen();rescore(st);});
$('inspRegrow').addEventListener('click',async()=>{
  if(!INSP)return;const ci=INSP.ci,id=job,btn=$('inspRegrow'),salt=(G[ci].salt||0)+1+Math.floor(Math.random()*1000);
  btn.disabled=true;btn.textContent='Growing…';pushUndo();
  try{
    if(!SEEDS[ci]){prepareSeeds();if(P.model==='lenia')buildKernel();}
    const s2=newGlyph(ci,0,salt);s2.res=await legibility(s2.cur,ci,true);
    if(!await growToEnd(s2,id,true))return;
    G[ci]=s2;
    for(let k=1;k<=ALT.length;k++){const s=newGlyph(ci,k,salt);s.res=await legibility(s.cur,ci,false);if(!await growToEnd(s,id,false))return;ALT[k-1][ci]=s;}
    drawCard(ci);drawSpecimen();summary();scheduleWordCheck();scheduleSave();
  }finally{btn.disabled=false;btn.textContent='Regrow this letter';if(INSP&&INSP.ci===ci)drawInspector();}
});
let rz=0;window.addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(()=>{if(G.length){drawSpecimen();for(let ci=0;ci<NG;ci++)drawCard(ci);}},120);});
function retheme(){readTheme();if(G.length){drawSpecimen();for(let ci=0;ci<NG;ci++)drawCard(ci);}}
new MutationObserver(retheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
try{matchMedia('(prefers-color-scheme: dark)').addEventListener('change',retheme);}catch(e){}


/* ================= helpers ================= */
function yieldUI(){return new Promise(r=>setTimeout(r,0));}
function b64(u8){let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s);}
function unb64(s){const t=atob(s),u=new Uint8Array(t.length);for(let i=0;i<t.length;i++)u[i]=t.charCodeAt(i);return u;}
function unpackBits(b){const g=new Uint8Array(N);for(let i=0;i<N;i++)g[i]=bitAt(b,i);return g;}
async function gz(str){const buf=await new Response(new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();return b64(new Uint8Array(buf));}
async function gunz(s){return await new Response(new Blob([unb64(s)]).stream().pipeThrough(new DecompressionStream('gzip'))).text();}
let LOOSE=new Map(),UPLOAD_B64='';

/* ================= hand edits replayed through growth =================
   Cells removed by hand vanish from every stage; cells added by hand appear at the stage their neighbours first did,
   so the Growth slider and the variable font's Growth axis grow edited letters in naturally. */
function replayEdits(frames,cur){
  const L=frames.length-1,last=frames[L],out=frames.map(f=>f.slice()),ap=new Int16Array(N).fill(-1),add=[];
  for(let i=0;i<N;i++){
    const was=bitAt(last,i),now=cur[i];
    if(was&&!now){for(let j=0;j<=L;j++)out[j][i>>3]&=~(1<<(i&7));}
    else if(was&&now){for(let j=0;j<=L;j++)if(bitAt(frames[j],i)){ap[i]=j;break;}}
    else if(now)add.push(i);
  }
  for(let pass=0,changed=true;changed&&pass<96;pass++){
    changed=false;
    for(const i of add){const x=i%W,y=(i/W)|0;let best=ap[i]<0?32767:ap[i];
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=W||yy>=H)continue;const v=ap[yy*W+xx];if(v>=0&&v<best)best=v;}
      if(best<32767&&best!==ap[i]){ap[i]=best;changed=true;}}
  }
  for(const i of add){for(let j=ap[i]<0?L:ap[i];j<=L;j++)out[j][i>>3]|=1<<(i&7);}
  return out;
}

/* ================= settings, projects and autosave ================= */
const NOT_SETTINGS=new Set(['uploadFile','projFile','presetSel','presetName']);
const PRESET_SKIP=new Set(['specText','fontName','scope','speed','pinPreview']);
function captureSettings(){
  const v={};
  for(const e of document.querySelectorAll('input[id],select[id]')){if(NOT_SETTINGS.has(e.id)||e.type==='file')continue;v[e.id]=e.type==='checkbox'?e.checked:e.value;}
  return {v,chips:{modelChoice,cellStyle,combineChoice,formatChoice},B:B.slice(),S:S.slice()};
}
function applySettings(s){
  if(!s||typeof s!=='object')return;
  const v=(s.v&&typeof s.v==='object')?s.v:{};
  for(const id of Object.keys(v)){
    if(NOT_SETTINGS.has(id))continue;const e=document.getElementById(id);
    if(!e||!(e instanceof HTMLInputElement||e instanceof HTMLSelectElement)||e.type==='file')continue;
    const val=v[id];
    if(e.type==='checkbox')e.checked=!!val;
    else if(e.tagName==='SELECT'){if([...e.options].some(o=>o.value===String(val)))e.value=String(val);}
    else if(typeof val==='string'||typeof val==='number')e.value=String(val);
  }
  const c=(s.chips&&typeof s.chips==='object')?s.chips:{};
  if(MODELS[c.modelChoice])modelChoice=c.modelChoice;
  if(['Solid','Cells','Dots','Lights'].includes(c.cellStyle))cellStyle=c.cellStyle;
  if(['Average','Strictest'].includes(c.combineChoice))combineChoice=c.combineChoice;
  if(['Static','Variable'].includes(c.formatChoice))formatChoice=c.formatChoice;
  if(Array.isArray(s.B)&&s.B.length===9)for(let n=0;n<9;n++)B[n]=!!s.B[n];
  if(Array.isArray(s.S)&&s.S.length===9)for(let n=0;n<9;n++)S[n]=!!s.S[n];
  fontChoice=$('seedFont').value;if(!SKEL_FAMS[fontChoice]||(fontChoice==='Your font'&&!SEED_LOADED.has('Your font')))fontChoice='System sans';
  seedTypeChoice=$('seedType').value;gridPrev=+$('gridSel').value;
  syncModel();syncStyle();syncCombine();syncFormat();syncRules();syncSeedFont();showPanels();seedCredit();outputs();readPar();formatUI();
}
function packState(st){
  const o={ch:st.ch,k:st.k||0,gens:st.gens,salt:st.salt||0,locked:!!st.locked,edited:!!st.edited,held:!!st.held,reason:st.reason||'',rescued:!!st.rescued};
  if(st.discs)o.discs=st.discs.map(d=>[Math.round(d.x*1000)/1000,Math.round(d.y*1000)/1000,Math.round(d.r*1000)/1000,d.seed?1:0,d.gen|0]);
  else{
    const ms=h=>{const L=h.length-1,out=[];for(let j=0;j<=M;j++)out.push(b64(h[Math.round(j/M*L)]));return out;};
    o.ms=st.hist?ms(st.hist):[b64(packBits(st.cur))];
    if(st.hist0)o.ms0=ms(st.hist0);
  }
  return o;
}
function unpackState(o,ci,k){
  if(!o||typeof o!=='object')return null;
  const st=newGlyph(ci,k,+o.salt||0),nb=(N+7)>>3;
  st.gens=Math.max(0,o.gens|0);st.locked=!!o.locked;st.edited=!!o.edited;st.held=!!o.held;st.reason=String(o.reason||'');st.rescued=!!o.rescued;
  if(Array.isArray(o.discs)){
    if(P.model!=='bulbs'&&!st.discs){/* letter from the bulbs model kept while mixing */}
    st.discs=o.discs.filter(a=>Array.isArray(a)&&a.length===5&&a.every(Number.isFinite)).map(a=>({x:a[0],y:a[1],r:a[2],seed:a[3],gen:a[4]}));
    st.cur=rasterDiscs(st.discs);st.hist=null;
  }else{
    if(!Array.isArray(o.ms)||!o.ms.length)return null;
    const fr=o.ms.map(unb64);if(fr.some(f=>f.length!==nb))return null;
    st.hist=fr;st.cur=unpackBits(fr[fr.length-1]);st.discs=null;
    if(Array.isArray(o.ms0)){const f0=o.ms0.map(unb64);if(f0.every(f=>f.length===nb))st.hist0=f0;}
  }
  st.F=null;st.A=null;st.B=null;st.done=true;st.kept=true;st.m=null;st.pm=null;st.res=null;
  st.weight=measureWeight(st.cur,st.sk);
  return st;
}
/* used by regenerate: put a saved letter (and its alternates) in place of a new one */
function restoreLetter(restore,ch,ci){
  let st=null;const o=restore.G.get(ch);
  try{st=restore.packed?unpackState(o,ci,0):o;}catch(e){st=null;}
  if(!st)return false;
  st.ci=ci;st.done=true;st.kept=true;G.push(st);
  const alts=restore.ALT.get(ch);
  if(alts&&alts.length===P.variants-1){
    const list=[];
    for(let k=0;k<alts.length;k++){let a=null;try{a=restore.packed?unpackState(alts[k],ci,k+1):alts[k];}catch(e){a=null;}if(!a){list.length=0;break;}a.ci=ci;a.done=true;list.push(a);}
    if(list.length)KEPT_ALT.set(ch,list);
  }
  return true;
}
function projectData(withLetters,withPresets){
  const d={app:'Automata Type Lab',format:1,saved:new Date().toISOString(),settings:captureSettings(),loose:Object.fromEntries(LOOSE)};
  if(withPresets)d.presets=USER_PRESETS;
  if(fontChoice==='Your font'&&UPLOAD_B64)d.upload={name:uploadLabel,data:UPLOAD_B64};
  if(withLetters&&G.length)d.letters={grid:W,glyphs:GLYPHS,G:G.map(packState),ALT:altReady?ALT.map(r=>r.map(packState)):[]};
  return d;
}
async function loadProject(d){
  if(!d||typeof d!=='object'||d.app!=='Automata Type Lab'||!d.settings)throw new Error('This is not an Automata Type Lab project file.');
  if(d.upload&&typeof d.upload.data==='string'){
    try{const buf=unb64(d.upload.data),fam='ATL Upload '+(++uploadN),ff=new FontFace(fam,buf.buffer);await ff.load();document.fonts.add(ff);
      UPLOAD_B64=d.upload.data;useUploadedFont(fam,String(d.upload.name||'uploaded font').slice(0,80),true);}catch(e){}
  }
  if(d.presets&&typeof d.presets==='object'){for(const [k,v] of Object.entries(d.presets))if(typeof k==='string'&&v&&typeof v==='object')USER_PRESETS[k.slice(0,40)]=v;storePresets();fillPresets();}
  applySettings(d.settings);
  LOOSE=new Map(Object.entries(d.loose||{}).filter(([k,v])=>typeof k==='string'&&Number.isFinite(v)).map(([k,v])=>[k,Math.max(0,Math.min(20,v))]));
  let restore=null;const L=d.letters;
  const glyphs=$('charset').value==='latin1'?BASIC+LATIN1_EXTRA:BASIC;
  if(L&&L.grid===+$('gridSel').value&&L.glyphs===glyphs&&Array.isArray(L.G)&&L.G.length===glyphs.length){
    restore={packed:true,G:new Map(),ALT:new Map()};
    L.G.forEach(o=>{if(o&&typeof o.ch==='string')restore.G.set(o.ch,o);});
    if(Array.isArray(L.ALT)&&L.ALT.length)L.G.forEach((o,ci)=>{if(o)restore.ALT.set(o.ch,L.ALT.map(r=>Array.isArray(r)?r[ci]:null));});
  }
  regenerate('restore',restore);
  return !!restore;
}
const SAVE_KEY='atl-autosave-v1';
let saveTimer=0,saveReady=false,DEFAULTS=null;
function scheduleSave(){if(!saveReady)return;clearTimeout(saveTimer);saveTimer=setTimeout(autosave,1200);}
async function autosave(){
  if(typeof CompressionStream==='undefined')return;
  const full=finished&&(P.variants<=1||altReady);
  for(const withLetters of full?[true,false]:[false]){
    try{const s=await gz(JSON.stringify(projectData(withLetters,false)));localStorage.setItem(SAVE_KEY,s);return;}catch(e){}
  }
}
document.addEventListener('input',scheduleSave);document.addEventListener('change',scheduleSave);
async function boot(){
  DEFAULTS=captureSettings();loadPresets();
  let raw=null;try{raw=localStorage.getItem(SAVE_KEY);}catch(e){}
  if(raw&&typeof DecompressionStream!=='undefined'){
    try{const d=JSON.parse(await gunz(raw));const had=await loadProject(d);saveReady=true;
      showProjMsg(had?'Restored your last session, letters included.':'Restored your last settings; the letters are growing again.',true);return;}
    catch(e){}
  }
  saveReady=true;regenerate();
}
function showProjMsg(text,fresh){
  const m=$('projMsg');m.textContent=text;
  if(fresh){const b=document.createElement('button');b.type='button';b.className='linkish';b.textContent='Start fresh';
    b.addEventListener('click',()=>{try{localStorage.removeItem(SAVE_KEY);}catch(e){}LOOSE=new Map();applySettings(DEFAULTS);regenerate();m.textContent='Back to the default settings.';});
    m.append(' ',b);}
}
$('projSave').addEventListener('click',async()=>{
  if(!DL){showProjMsg('Saving files is not available in this view.');return;}
  if(!finished){showProjMsg('Wait for growth to finish, then save the project.');return;}
  const name=familyName().replace(/ /g,'-')+'.atl.json',data=JSON.stringify(projectData(true,true));
  DL.save({filename:name,data}).then(()=>showProjMsg('Saved '+name+' ('+Math.max(1,Math.round(data.length/1024))+' KB). Open it here later to pick up where you left off.'),
    e=>showProjMsg(e&&e.code==='declined'?'Save cancelled.':'The project could not be saved in this view.'));
});
$('projOpen').addEventListener('click',()=>$('projFile').click());
$('projFile').addEventListener('change',async e=>{
  const f=e.target.files&&e.target.files[0];e.target.value='';if(!f)return;
  try{const d=JSON.parse(await f.text());const had=await loadProject(d);showProjMsg('Opened '+f.name+(had?'.':'; its letters did not match, so they are growing again from its settings.'));}
  catch(err){showProjMsg(err&&err.message&&err.message.startsWith('This is not')?err.message:'That file could not be read as a project.');}
});

/* ================= undo for whole regrows ================= */
const UNDO=[],REDO=[];
function snapshot(){
  if(!G.length||!finished)return null;
  const cl=st=>st&&Object.assign({},st,{hist:st.hist&&st.hist.slice(),hist0:st.hist0&&st.hist0.slice(),discs:st.discs&&st.discs.slice(),m:null,pm:null,fc:null,pre:null});
  return {settings:captureSettings(),loose:new Map(LOOSE),G:new Map(G.map(s=>[s.ch,cl(s)])),ALT:new Map(altReady?G.map((s,ci)=>[s.ch,ALT.map(r=>cl(r[ci]))]):[])};
}
function pushUndo(){const s=snapshot();if(!s)return;UNDO.push(s);if(UNDO.length>6)UNDO.shift();REDO.length=0;undoUI();}
function restoreSnap(s){applySettings(s.settings);LOOSE=new Map(s.loose);regenerate('restore',{packed:false,G:s.G,ALT:s.ALT});}
function undoUI(){$('undoBtn').disabled=!UNDO.length;$('redoBtn').disabled=!REDO.length;
  $('undoBtn').title=UNDO.length?'Go back to the letters before the last regrow ('+UNDO.length+' saved)':'Nothing to undo yet';}
$('undoBtn').addEventListener('click',()=>{if(!UNDO.length)return;const cur=snapshot();if(cur)REDO.push(cur);restoreSnap(UNDO.pop());undoUI();});
$('redoBtn').addEventListener('click',()=>{if(!REDO.length)return;const cur=snapshot();if(cur)UNDO.push(cur);restoreSnap(REDO.pop());undoUI();});

/* ================= presets ================= */
const BUILTIN_PRESETS={
  'Lenia stipple':{},
  'Marquee bulbs':{chips:{modelChoice:'bulbs',cellStyle:'Lights'},v:{gens:5,band:3.5,pRound:100,axRound:true}},
  'Chiselled facets':{chips:{modelChoice:'rd',cellStyle:'Solid'},v:{rF:78,rK:61,band:14,gens:24,seedFont:'Bookman',pFacet:60}},
  'Coral maze':{chips:{modelChoice:'life'},B:[0,0,0,1,0,0,0,0,0],S:[0,0,0,0,1,1,1,1,1],v:{gens:12,band:6}},
  'Ball terminals':{chips:{modelChoice:'rd'},v:{rF:37,rK:65,band:14,gens:24,seedFont:'Geometric'}},
  'Typewriter grit':{chips:{modelChoice:'conway',cellStyle:'Cells'},v:{gens:12,band:6,seedFont:'Typewriter'}}
};
let USER_PRESETS={};
function loadPresets(){try{const r=JSON.parse(localStorage.getItem('atl-presets')||'{}');if(r&&typeof r==='object')USER_PRESETS=r;}catch(e){}fillPresets();}
function storePresets(){try{localStorage.setItem('atl-presets',JSON.stringify(USER_PRESETS));}catch(e){}}
function fillPresets(){
  const sel=$('presetSel'),cur=sel.value;sel.textContent='';
  const add=(host,v,t)=>{const o=document.createElement('option');o.value=v;o.textContent=t;host.append(o);};
  add(sel,'','Choose a preset…');
  const g1=document.createElement('optgroup');g1.label='Built in';for(const k of Object.keys(BUILTIN_PRESETS))add(g1,'b:'+k,k);sel.append(g1);
  const mine=Object.keys(USER_PRESETS);
  if(mine.length){const g2=document.createElement('optgroup');g2.label='Yours';for(const k of mine)add(g2,'u:'+k,k);sel.append(g2);}
  sel.value=[...sel.options].some(o=>o.value===cur)?cur:'';$('presetDel').disabled=!sel.value.startsWith('u:');
}
function presetOf(){const s=captureSettings();for(const id of PRESET_SKIP)delete s.v[id];return s;}
function applyPresetSettings(p){
  const keep={};for(const id of PRESET_SKIP){const e=$(id);if(e)keep[id]=e.type==='checkbox'?e.checked:e.value;}
  const m={v:Object.assign({},DEFAULTS.v,p.v||{},keep),chips:Object.assign({},DEFAULTS.chips,p.chips||{}),B:p.B||DEFAULTS.B,S:p.S||DEFAULTS.S};
  applySettings(m);LOOSE=new Map();regenerate();
}
for(const id of ['presetSel','presetName'])for(const ev of ['input','change'])$(id).addEventListener(ev,e=>e.stopPropagation());
$('presetSel').addEventListener('change',()=>{
  const v=$('presetSel').value;$('presetDel').disabled=!v.startsWith('u:');if(!v)return;
  const p=v.startsWith('b:')?BUILTIN_PRESETS[v.slice(2)]:USER_PRESETS[v.slice(2)];if(!p)return;
  applyPresetSettings(p);showProjMsg('Growing the “'+v.slice(2)+'” preset. Undo regrow brings back the letters you had.');scheduleSave();
});
$('presetSave').addEventListener('click',()=>{$('presetNameRow').hidden=false;$('presetName').value='';$('presetName').focus();});
$('presetCancel').addEventListener('click',()=>{$('presetNameRow').hidden=true;});
const savePreset=()=>{
  const nm=$('presetName').value.replace(/[\u0000-\u001f]/g,'').trim().slice(0,40);if(!nm){$('presetName').focus();return;}
  USER_PRESETS[nm]=presetOf();storePresets();fillPresets();$('presetSel').value='u:'+nm;$('presetDel').disabled=false;$('presetNameRow').hidden=true;
  showProjMsg('Saved the preset “'+nm+'” in this browser. Project files carry your presets too.');
};
$('presetOk').addEventListener('click',savePreset);
$('presetName').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();savePreset();}if(e.key==='Escape'){e.stopPropagation();$('presetNameRow').hidden=true;}});
$('presetDel').addEventListener('click',()=>{const v=$('presetSel').value;if(!v.startsWith('u:'))return;delete USER_PRESETS[v.slice(2)];storePresets();$('presetSel').value='';fillPresets();showProjMsg('Deleted the preset “'+v.slice(2)+'”.');});

/* ================= font size estimate ================= */
let sizeTimer=0,sizeSig='';
function scheduleSize(){
  clearTimeout(sizeTimer);
  if(!finished||(P.variants>1&&!altReady)){return;}
  sizeTimer=setTimeout(()=>{const run=()=>estimateSize();if(window.requestIdleCallback)requestIdleCallback(run,{timeout:2000});else run();},1500);
}
function estimateSize(){
  if(!finished)return;
  const o=exportOpts(),sig=JSON.stringify(o)+'|'+(o.variable?'':JSON.stringify(PAR))+'|'+job+'|'+UNDO.length+'|'+G.reduce((a,s)=>a+(s.edited?1:0)+s.gens,0)+'|'+LOOSE.size;
  if(sig===sizeSig)return;sizeSig=sig;
  try{
    const kb=buildFont(o).length/1024,txt=kb>1024?(kb/1024).toFixed(1)+' MB':Math.max(1,Math.round(kb))+' KB';
    $('sizeNote').textContent=(o.variable?'The variable font':'The font')+' will be about '+txt+'.'+
      (o.variable&&kb>3000?' That is heavy for a website: leave out alternates or the Roundness axis, or grow on a coarser grid, to shrink it.':'');
  }catch(e){$('sizeNote').textContent='';}
}
for(const id of ['varAlts','axGrow','axSize','axRound','axWidth','axSlant','colour','kern','licence'])$(id).addEventListener('change',scheduleSize);

/* ================= family export (.zip) ================= */
const CRCT=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(u){let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=CRCT[(c^u[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;}
async function deflateRaw(u){if(typeof CompressionStream==='undefined')return null;try{return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());}catch(e){return null;}}
async function makeZip(files){
  const enc=new TextEncoder(),parts=[],central=[],d=new Date();let off=0;
  const tm=((d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1))&0xFFFF,dt=(((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate())&0xFFFF;
  for(const f of files){
    const nm=enc.encode(f.name),data=typeof f.data==='string'?enc.encode(f.data):f.data,crc=crc32(data),z=await deflateRaw(data),useZ=!!z&&z.length<data.length,body=useZ?z:data;
    const h=new DataView(new ArrayBuffer(30));
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(8,useZ?8:0,true);h.setUint16(10,tm,true);h.setUint16(12,dt,true);
    h.setUint32(14,crc,true);h.setUint32(18,body.length,true);h.setUint32(22,data.length,true);h.setUint16(26,nm.length,true);
    parts.push(new Uint8Array(h.buffer),nm,body);
    const c=new DataView(new ArrayBuffer(46));
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(10,useZ?8:0,true);c.setUint16(12,tm,true);c.setUint16(14,dt,true);
    c.setUint32(16,crc,true);c.setUint32(20,body.length,true);c.setUint32(24,data.length,true);c.setUint16(28,nm.length,true);c.setUint32(42,off,true);
    central.push(new Uint8Array(c.buffer),nm);off+=30+nm.length+body.length;
  }
  const csz=central.reduce((a,b)=>a+b.length,0),e=new DataView(new ArrayBuffer(22));
  e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,csz,true);e.setUint32(16,off,true);
  return new Blob([...parts,...central,new Uint8Array(e.buffer)]);
}
/* styles are made from the current shape settings, so the family is built around what you see */
function familyStyles(){
  const p=PAR,out=[['Regular',{}]];
  if(p.grow>0.3)out.push(['Seedling',{grow:Math.max(1/M,Math.round(p.grow*0.4*M)/M)}]);
  out.push(['Condensed',{width:Math.max(0.7,Math.round(p.width*80)/100)}],['Wide',{width:Math.min(1.3,Math.round(p.width*120)/100)}]);
  out.push(p.slant<5?['Oblique',{slant:10}]:['Upright',{slant:0}]);
  out.push(p.facet>0?['Smooth',{facet:0}]:['Faceted',{facet:60}]);
  return out;
}
async function buildFamily(){
  const base=exportOpts(),fam=familyName(),saved=Object.assign({},PAR),files=[],styles=familyStyles(),dash=fam.replace(/ /g,'-');
  try{
    for(const [nm,ch] of styles){
      say('exportMsg','Building '+nm+'…');await yieldUI();
      Object.assign(PAR,saved,ch);
      files.push({name:dash+'/'+dash+'-'+nm.replace(/ /g,'')+'.ttf',data:buildFont(Object.assign({},base,{variable:false,colour:false,family:fam,style:nm}))});
    }
    Object.assign(PAR,saved);say('exportMsg','Building the variable font…');await yieldUI();
    files.push({name:dash+'/'+dash+'-Variable.ttf',data:buildFont(Object.assign({},base,{variable:true,alts:false,family:fam}))});
  }finally{Object.assign(PAR,saved);}
  const lic=LICENCES[base.licence]||LICENCES.ofl,src=SEED_FONTS[P.font]?SEED_FONTS[P.font].source+' ('+SEED_FONTS[P.font].licence+')':P.font==='Your font'?uploadLabel:P.font;
  const readme=[fam,'='.repeat(fam.length),'','Grown with Automata Type Lab on '+new Date().toISOString().slice(0,10)+'.','',
    'Styles: '+styles.map(s=>s[0]).join(', ')+', plus '+dash+'-Variable.ttf with the axes '+['grow','size','round','width','slant'].filter(a=>base.axes[a]).join(', ')+'.',
    'Each static style is the current letters with a different shape setting; the variable font holds them all on its axes and leaves out the alternates to stay small.','',
    'Automaton: '+ruleText()+', seed '+P.seed+', '+W+' × '+H+' grid, '+GLYPHS.length+' characters.',
    'Skeletons traced from: '+src+'.','','Licence: '+lic[0],lic[1],'',
    'project.atl.json reopens these letters in Automata Type Lab (Open project…).',''].join('\n');
  files.push({name:dash+'/README.txt',data:readme},{name:dash+'/project.atl.json',data:JSON.stringify(projectData(true,false))});
  return {blob:await makeZip(files),name:dash+'-family.zip',count:styles.length+1};
}
$('dlFamily').addEventListener('click',async()=>{
  if(!DL||!finished)return;
  const btn=$('dlFamily');btn.disabled=true;
  try{
    const z=await buildFamily();say('exportMsg','Family ready.');
    await DL.save({filename:z.name,data:z.blob}).then(()=>say('exportMsg','Saved '+z.name+': '+z.count+' fonts, a README and the project file.'),
      e=>say('exportMsg',e&&e.code==='declined'?'Download cancelled.':'The family could not be saved in this view'+(e&&e.code?' ('+e.code+').':'.')));
  }catch(e){say('exportMsg','The family could not be built: '+(e&&e.message||e));}
  finally{btn.disabled=false;drawSpecimen();}
});

/* ================= proof sheet, set in the real font file ================= */
const PROOF_PARA='Every letter here began as a thin skeleton and grew one generation at a time, under a rule that knows nothing about reading. After each step a reader looked at the letter and refused any change that blurred it. What remains was grown rather than drawn: its rhythm comes from the automaton, its bones from the skeleton font, and its legibility from the reader.';
function buildProof(fam){
  const host=$('proof');host.textContent='';host.style.fontFamily='"'+fam+'", sans-serif';
  const sec=t=>{const h=document.createElement('h3');h.className='proof-h';h.textContent=t;host.append(h);};
  const line=(t,px,cls,label)=>{const d=document.createElement('div');d.className='proof-line'+(cls?' '+cls:'');d.style.fontSize=px+'px';d.textContent=t;if(label)d.dataset.size=label;host.append(d);return d;};
  const spec=$('specText').value.trim()||'Grown not drawn';
  sec('Waterfall');for(const px of [12,16,24,36,56,88])line(spec,px,'',px+' px');
  sec('Pangrams');for(const t of ['Sphinx of black quartz, judge my vow.','Pack my box with five dozen liquor jugs!','THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG','0123456789 (1.5) & "quoted" - it\'s 7:30;'])line(t,30);
  sec('Spacing');
  line([...'abcdefghijklmnopqrstuvwxyz'].map(c=>'n'+c).join('')+'n',26);
  line([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c=>'H'+c).join('')+'H',26);
  line([...'0123456789'].map(c=>'0'+c).join('')+'0 AVATAR Tyre WAVE Lyft',26);
  sec('Paragraph');line(PROOF_PARA,15,'para','15 px');line(PROOF_PARA,22,'para','22 px');
  if(GLYPHS.length>BASIC.length){sec('Accents');line('Ça a été déjà vu — Über Größe, señor; à bientôt. Øresund, Æsir, Œuvre, naïve, façade, ÿ.',30);}
}

/* ================= pinned preview on small screens ================= */
let miniOn=false,specVisible=true;
try{new IntersectionObserver(es=>{for(const e of es)specVisible=e.isIntersecting;miniUI();},{threshold:0.15}).observe($('specCanvas'));}catch(e){}
function miniUI(){
  const want=!specVisible&&$('pinPreview').checked&&window.innerWidth<=860&&G.length>0&&!INSP;
  if(want!==miniOn){miniOn=want;$('miniSpec').hidden=!want;}
  if(miniOn){const src=$('specCanvas'),cv=$('miniCanvas');if(cv.width!==src.width||cv.height!==src.height){cv.width=src.width;cv.height=src.height;}
    const x=cv.getContext('2d');x.clearRect(0,0,cv.width,cv.height);x.drawImage(src,0,0);}
}
$('miniHide').addEventListener('click',()=>{$('pinPreview').checked=false;miniUI();scheduleSave();});
$('miniCanvas').addEventListener('click',()=>$('specCanvas').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'}));
$('pinPreview').addEventListener('change',miniUI);
window.addEventListener('resize',miniUI);

window.AutomataType={loadUpload:async(buf,name)=>{const fam='ATL Upload '+(++uploadN),ff=new FontFace(fam,buf);await ff.load();document.fonts.add(ff);useUploadedFont(fam,name);},openInspector,setPar:p=>{for(const [k,v] of Object.entries(p))$(k).value=v;parChanged();},buildFont,state:()=>({G,ALT,altReady,finished,P,W,H,LOOSE,UNDO,REDO}),projectData,loadProject,buildFamily,ensureTess,readTess:(g,ci)=>readTess(g,ci),tessState:()=>({state:TESS.state,source:TESS.source,workers:TESS.slots.length}),legibility:(g,ci)=>legibility(g,ci,false)};
buildCards();showPanels();outputs();readPar();formatUI();seedCredit();boot();
})();
