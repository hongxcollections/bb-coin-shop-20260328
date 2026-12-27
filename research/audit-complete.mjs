import fs from 'node:fs';
import {chromium} from 'playwright-core';
const args=process.argv.slice(2);const phase=args[1]||'probe';const start=+args[2]||0;const count=+args[3]||120;
const files=['marketIndexData.json','marketIndexSun.json','marketIndexYear10.json','marketIndexYear3Varieties.json','marketIndexYear8.json','marketIndexYear9.json'].map(f=>'client/src/data/'+f);
const J=p=>{try{return JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){return null}};
const full=J('research/market-index-audit-full.json')||{recs:[],tsExtra:[]};
const rend=J('research/market-index-audit-render.json')||{recs:[]};
const key=r=>r.file+'|'+r.path;
const fmap=new Map((full.recs||[]).map(r=>[key(r),r]));
const rmap=new Map((rend.recs||[]).map(r=>[key(r),r]));
let datas={},recs=[];
function walk(x,file,path,ctx){if(Array.isArray(x)){x.forEach((v,i)=>walk(v,file,path+'.'+i,ctx));return}if(x&&typeof x==='object'){const c={...ctx};if(x.item&&typeof x.item==='string')c.item=x.item;if(x.grade&&typeof x.grade==='string')c.grade=x.grade;if('published_price'in x&&'url'in x){recs.push({file,path,ctx:c,rec:x})}for(const k of Object.keys(x))walk(x[k],file,path+'.'+k,c)}}
for(const f of files){datas[f]=J(f);walk(datas[f],f,'',{})}
const now=()=>new Date().toISOString();
const cnt=(a,fn)=>{const o={};for(const x of a){const k=fn(x)||'(none)';o[k]=(o[k]||0)+1}return o};
function saveData(){for(const f of files)fs.writeFileSync(f,JSON.stringify(datas[f],null,2)+'\n')}
function log(s){fs.appendFileSync('research/market-index-audit-log.md','\n- '+now()+' '+s+'\n');console.log(s)}
function rowsFile(){const p='research/market-index-audit-complete-rows.json';return J(p)||[]}
function mergeRows(newRows){const old=rowsFile();const m=new Map(old.map(r=>[r.phase+'|'+r.key,r]));for(const r of newRows)m.set(r.phase+'|'+r.key,r);const all=[...m.values()];fs.writeFileSync('research/market-index-audit-complete-rows.json',JSON.stringify(all,null,1));return all}
const junk=/logo|icon|avatar|sprite|placeholder|banner|loading|blank|favicon|social|flag_|wechat|qrcode|qr-code|advert|promo|spinner/i;
function cleanImgs(list,rec,lotVal,og){const out=[];const seen=new Set();const exist=[rec.photo,...(rec.photos||[])].filter(Boolean);const stems=exist.map(u=>{try{return new URL(u).pathname.split('/').pop().replace(/\.[a-z]+$/i,'')}catch{return ''}}).filter(Boolean);const dirs=exist.map(u=>{try{const p=new URL(u).pathname;return p.slice(0,p.lastIndexOf('/'))}catch{return ''}}).filter(Boolean);
 for(let u of list||[]){if(!u||typeof u!=='string')continue;u=u.replace(/&amp;/g,'&').trim();if(!/^https?:\/\//.test(u))continue;if(junk.test(u))continue;if(!/\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(u)&&!/image|photo|lot|media|cdn|upload/i.test(u))continue;const norm=u.split('#')[0];if(seen.has(norm))continue;seen.add(norm);out.push(norm)}
 const strong=out.filter(u=>{const p=(()=>{try{return decodeURIComponent(new URL(u).pathname)}catch{return u}})();return (lotVal&&p.includes(String(lotVal)))||stems.some(s=>s&&p.includes(s.replace(/[a-z]$/i,'')))||dirs.some(d=>d&&p.startsWith(d))||u===og});
 let chosen=strong.length?strong:out.slice(0,8);
 for(const e of exist)if(!chosen.includes(e))chosen.push(e);
 chosen=[...new Set(chosen)].slice(0,24);
 chosen.sort((a,b)=>{const ea=exist.indexOf(a),eb=exist.indexOf(b);if(ea>=0&&eb>=0)return ea-eb;if(ea>=0)return -1;if(eb>=0)return 1;return a.localeCompare(b)});
 return chosen}
async function probeVariants(photos){const extra=[];for(const u of photos.slice(0,4)){const m=u.match(/^(.*?)([a-zA-Z]|_\d+|-\d+|\d+)(\.(?:jpe?g|png|webp))(\?.*)?$/i);if(!m)continue;const cands=[];if(/^[a-zA-Z]$/.test(m[2])){for(const c of 'abcdefgh')cands.push(m[1]+c+m[3])}else if(/^[_-]/.test(m[2])){for(let i=1;i<=8;i++)cands.push(m[1]+m[2][0]+i+m[3])}else{for(let i=1;i<=8;i++)cands.push(m[1]+i+m[3])}
 for(const c of cands){if(photos.includes(c)||extra.includes(c))continue;try{const r=await fetch(c,{headers:{'user-agent':'Mozilla/5.0'},signal:AbortSignal.timeout(8000)});const ct=r.headers.get('content-type')||'';if(r.ok&&/image/i.test(ct))extra.push(c);try{await r.body?.cancel()}catch{}}catch{}}}
 return [...new Set([...photos,...extra])].slice(0,24)}
let browser=null,ctx=null;
async function getCtx(){if(!browser){browser=await chromium.launch({headless:true});ctx=await browser.newContext({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',locale:'zh-HK',viewport:{width:1365,height:900}})}return ctx}
async function renderPage(url){const c=await getCtx();const page=await c.newPage();let out={url,ok:false,title:'',text:'',imgs:[],links:[],og:'',err:''};try{await page.goto(url,{waitUntil:'domcontentloaded',timeout:25000});await page.waitForTimeout(1800);await page.evaluate(async()=>{window.scrollTo(0,document.body.scrollHeight);await new Promise(r=>setTimeout(r,600));window.scrollTo(0,0)}).catch(()=>{});
 const d=await page.evaluate(()=>{const imgs=[];const push=u=>{if(u)imgs.push(u)};for(const im of document.images){push(im.currentSrc||im.src);for(const a of ['data-src','data-original','data-lazy-src','data-zoom-image','data-large','data-full'])push(im.getAttribute(a));const ss=im.getAttribute('srcset')||im.getAttribute('data-srcset');if(ss)for(const p of ss.split(','))push(p.trim().split(/\s+/)[0])}
 for(const a of document.querySelectorAll('a[href]')){const h=a.href;if(/\.(jpe?g|png|webp|gif)(\?|$)/i.test(h))push(h)}
 for(const el of document.querySelectorAll('[data-image],[data-photo],[data-src]')){for(const a of ['data-image','data-photo','data-src'])push(el.getAttribute(a))}
 const og=document.querySelector('meta[property="og:image"]')?.content||'';push(og);
 return{title:document.title||'',text:(document.body?document.body.innerText:'').slice(0,30000),imgs:[...new Set(imgs.map(u=>{try{return new URL(u,location.href).href}catch{return u}}))].slice(0,80),links:[...document.querySelectorAll('a[href]')].map(a=>a.href).slice(0,300),og}});
 out={url,ok:true,...d,finalUrl:page.url()}}catch(e){out.err=String(e).slice(0,200)}finally{await page.close().catch(()=>{})}return out}
const blocked=p=>!p.ok||/just a moment|attention required|access denied|verify you are human|captcha|403 forbidden|請稍候|安全驗證/i.test(p.title+' '+p.text.slice(0,500));
function priceTokens(r,fr){const t=new Set();const add=v=>{if(v==null)return;const s=String(v).replace(/[^0-9.]/g,'');if(s&&+s>0){t.add(s);t.add(String(Math.round(+s)));t.add(Number(s).toLocaleString('en-US'))}};add(r.published_price);add(r.original_amount);for(const x of (fr&&fr.priceTokens)||[])add(x);return[...t]}
function lotValOf(r,fr){if(fr&&fr.lotVal)return fr.lotVal;const m=String(r.url||'').match(/lot[^0-9]{0,12}(\d{2,})/i)||String(r.lot||'').match(/(\d{2,})/);return m?m[1]:''}
async function processRec(entry,ph){const r=entry.rec;const k=key(entry);const fr=fmap.get(k);const lotVal=lotValOf(r,fr);const page=await renderPage(r.url);const norm=page.text.replace(/,/g,'');const toks=priceTokens(r,fr);const priceHit=toks.filter(t=>norm.includes(t.replace(/,/g,'')));
 const lotHit=lotVal?norm.includes(String(lotVal)):false;const gradeHit=entry.ctx.grade?norm.toLowerCase().includes(String(entry.ctx.grade).toLowerCase().split(' ')[0]):false;
 let photos=cleanImgs(page.imgs,r,lotVal,page.og);photos=await probeVariants(photos);
 const before=(r.photos||[]).length;let action='keep';
 if(!blocked(page)&&photos.length){r.photos=photos;r.photo=photos[0];action=before===photos.length?'photos_same':'photos_updated'}
 else if(blocked(page)&&(r.photo||before)){if(!before&&r.photo)r.photos=[r.photo];action='blocked_keep_existing'}
 else action=blocked(page)?'blocked_no_photo':'no_imgs_found';
 return{phase:ph,key:k,file:entry.file,path:entry.path,item:entry.ctx.item||'',grade:entry.ctx.grade||'',date:r.date,house:r.house,lot:r.lot||lotVal,published_price:r.published_price,url:r.url,title:page.title.slice(0,160),ok:page.ok,blocked:blocked(page),err:page.err,lotHit,priceHit,gradeHit,imgsFound:page.imgs.length,photosBefore:before,photosAfter:(r.photos||[]).length,photos:r.photos||[],action,at:now()}}
async function pool(items,fn,n=6){const out=[];let i=0;await Promise.all(Array.from({length:Math.min(n,items.length||1)},async()=>{while(i<items.length){const idx=i++;out[idx]=await fn(items[idx],idx);console.log(idx,items[idx].file||'',out[idx]&&out[idx].action||'')}}));return out}
function summaryMd(rows){return rows.map(r=>'- ['+r.action+'] '+r.file.split('/').pop()+' '+r.path+' | '+(r.item||'')+' | '+(r.date||'')+' '+(r.house||'')+' lot '+(r.lot||'')+' | '+(r.published_price||'')+' | photos '+r.photosBefore+'->'+r.photosAfter+' | lotHit='+r.lotHit+' priceHit='+JSON.stringify(r.priceHit)+' blocked='+r.blocked+' | '+r.url+' | '+r.title).join('\n')}
async function main(){
 const dist=cnt(recs,e=>String((e.rec.photos||[]).length));
 if(phase==='probe'){
  const hits=recs.filter(e=>JSON.stringify(e.rec).includes('33099')||JSON.stringify(e.rec).includes('20740')||JSON.stringify(e.rec).includes('20,740')).map(e=>({file:e.file,path:e.path,ctx:e.ctx,rec:e.rec}));
  const direct=(full.recs||[]).filter(r=>r.audit==='direct_blocked'||r.kind==='lot-like'&&r.audit!=='price_found');
  const article=(full.recs||[]).filter(r=>r.kind==='article');
  const fe=fs.readFileSync('client/src/pages/MarketIndex.tsx','utf8').split('\n');
  const feLines=fe.map((l,i)=>[i+1,l]).filter(([n,l])=>/photos|photoViewer|thumbnails/.test(l)).map(([n,l])=>n+': '+l.trim().slice(0,900));
  const out={generatedAt:now(),total:recs.length,perFile:cnt(recs,e=>e.file),photosDist:dist,photoOnly:recs.filter(e=>e.rec.photo&&!(e.rec.photos||[]).length).length,noPhoto:recs.filter(e=>!e.rec.photo&&!(e.rec.photos||[]).length).length,domains:cnt(recs,e=>{try{return new URL(e.rec.url).hostname}catch{return '(none)'}}),hits,fullSummary:full.summary,fullRecs:(full.recs||[]).length,tsExtraCount:(full.tsExtra||[]).length,tsExtraSample:(full.tsExtra||[]).slice(0,3),renderSummary:rend.summary,directCount:direct.length,direct:direct.map(r=>({file:r.file,path:r.path,item:r.item,grade:r.ctxGrade,date:r.date,house:r.house,lot:r.lotVal,published_price:r.published_price,url:r.url,audit:r.audit,kind:r.kind})),articleCount:article.length,articleSample:article.slice(0,5),frontend:feLines};
  fs.writeFileSync('research/market-index-audit-complete.json',JSON.stringify(out,null,1));
  fs.writeFileSync('research/market-index-audit-complete.md','# Complete probe '+out.generatedAt+'\n\n```json\n'+JSON.stringify({...out,frontend:undefined},null,1).slice(0,30000)+'\n```\n## frontend\n'+feLines.join('\n')+'\n');
  log('complete-probe total='+out.total+' photosDist='+JSON.stringify(dist)+' tsExtra='+out.tsExtraCount+' direct='+direct.length+' article='+article.length+' hits='+hits.length);
 }
 else if(phase==='lot33099'){
  let hits=recs.filter(e=>JSON.stringify(e.rec).includes('33099')||JSON.stringify(e.rec).includes('20740')||JSON.stringify(e.rec).includes('20,740'));
  const rows=[];for(const e of hits)rows.push(await processRec(e,'lot33099'));
  const nb=await renderPage('https://www.numisbids.com/sale/10753/lot/33099');
  const nbPhotos=await probeVariants(cleanImgs(nb.imgs,{},'33099',nb.og));
  const nbRow={phase:'lot33099-numisbids',key:'numisbids-33099',url:nb.url,title:nb.title,ok:nb.ok,blocked:blocked(nb),err:nb.err,text:nb.text.slice(0,3000),imgs:nb.imgs,photos:nbPhotos,at:now()};
  if(nbPhotos.length&&!blocked(nb)){for(const e of hits){e.rec.photos=[...new Set([...nbPhotos,...(e.rec.photos||[])])];e.rec.photo=e.rec.photos[0]}}
  saveData();mergeRows([...rows,nbRow]);
  fs.writeFileSync('research/market-index-audit-lot33099.md','# Lot33099 '+now()+'\n\nHits: '+hits.length+'\n'+summaryMd(rows)+'\n\nNumisBids blocked='+nbRow.blocked+' title='+nb.title+' photos='+JSON.stringify(nbPhotos)+'\n\n'+nb.text.slice(0,2000)+'\n');
  log('lot33099 hits='+hits.length+' rows='+rows.map(r=>r.action+':'+r.photosAfter).join(',')+' numisbidsBlocked='+nbRow.blocked+' nbPhotos='+nbPhotos.length);
 }
 else if(phase==='batch'){
  const slice=recs.slice(start,start+count);const rows=await pool(slice,e=>processRec(e,'batch'),6);saveData();const all=mergeRows(rows);
  fs.writeFileSync('research/market-index-audit-complete-batch.md','# Batch '+start+'-'+(start+slice.length)+' / '+recs.length+' '+now()+'\n\n'+summaryMd(rows)+'\n');
  log('complete-batch '+start+'-'+(start+slice.length)+'/'+recs.length+' actions='+JSON.stringify(cnt(rows,r=>r.action))+' photosDistNow='+JSON.stringify(cnt(recs,e=>String((e.rec.photos||[]).length))));
 }
 else if(phase==='ts'){
  const ts=full.tsExtra||[];const rows=await pool(ts,async(t,idx)=>{const url=t.url||t.href||'';const page=url?await renderPage(url):{ok:false,title:'',text:'',imgs:[],og:'',err:'no url'};const norm=page.text.replace(/,/g,'');const toks=[t.published_price,t.price,t.original_amount].filter(Boolean).map(String);const priceHit=toks.filter(x=>norm.includes(x.replace(/[^0-9]/g,'')));const photos=await probeVariants(cleanImgs(page.imgs,{},t.lotVal||t.lot||'',page.og));
   const match=recs.filter(e=>e.rec.url===url);let applied=0;if(!blocked(page)&&photos.length)for(const e of match){e.rec.photos=[...new Set([...photos,...(e.rec.photos||[])])];e.rec.photo=e.rec.photos[0];applied++}
   return{phase:'ts',key:'ts-'+idx,file:'server/marketIndexRecords.ts',path:String(idx),item:t.item||t.variety||'',grade:t.grade||t.ctxGrade||'',date:t.date,house:t.house,lot:t.lotVal||t.lot,published_price:t.published_price||t.price,url,title:page.title.slice(0,160),ok:page.ok,blocked:blocked(page),err:page.err,lotHit:false,priceHit,gradeHit:false,imgsFound:page.imgs.length,photosBefore:0,photosAfter:photos.length,photos,action:blocked(page)?'ts_blocked_keep':(photos.length?'ts_verified_photos':'ts_verified_no_imgs'),matchedJson:match.length,applied,tsRaw:t,at:now()}},6);
  saveData();mergeRows(rows);fs.writeFileSync('research/market-index-audit-complete-ts.md','# TS extra '+rows.length+' '+now()+'\n\n'+summaryMd(rows)+'\n');
  log('complete-ts total='+rows.length+' actions='+JSON.stringify(cnt(rows,r=>r.action)));
 }
 else if(phase==='direct'||phase==='article'){
  const want=phase==='direct'?(full.recs||[]).filter(r=>r.audit==='direct_blocked'):(full.recs||[]).filter(r=>r.kind==='article');
  const entries=want.map(w=>recs.find(e=>key(e)===key(w))).filter(Boolean);
  const rows=await pool(entries,e=>processRec(e,phase),6);
  const removed=[];
  for(let i=0;i<rows.length;i++){const r=rows[i];const e=entries[i];if(!r.blocked&&!r.lotHit&&!r.priceHit.length&&!r.gradeHit){r.action=phase+'_mismatch_remove';removed.push(e)}else if(!r.blocked&&(r.lotHit||r.priceHit.length)){r.action=phase+'_verified_keep'}else if(r.blocked){r.action=phase+'_blocked_keep_unverified'}else{r.action=phase+'_partial_keep'}}
  if(removed.length){const rm=new Set(removed.map(e=>e.rec));const strip=x=>{if(Array.isArray(x))return x.filter(v=>!rm.has(v)).map(strip);if(x&&typeof x==='object'){for(const k of Object.keys(x))x[k]=strip(x[k])}return x};for(const f of files)datas[f]=strip(datas[f])}
  saveData();mergeRows(rows);fs.writeFileSync('research/market-index-audit-complete-'+phase+'.md','# '+phase+' '+rows.length+' (want '+want.length+') '+now()+'\n\n'+summaryMd(rows)+'\n');
  log('complete-'+phase+' want='+want.length+' found='+entries.length+' removed='+removed.length+' actions='+JSON.stringify(cnt(rows,r=>r.action)));
 }
 else if(phase==='finalize'){
  let fe=fs.readFileSync('client/src/pages/MarketIndex.tsx','utf8');const before=fe;
  fe=fe.replace(/\.slice\(0,\s*1\)/g,'');
  if(fe!==before)fs.writeFileSync('client/src/pages/MarketIndex.tsx',fe);
  const rows=rowsFile();const out={generatedAt:now(),total:recs.length,photosDist:cnt(recs,e=>String((e.rec.photos||[]).length)),photoOnly:recs.filter(e=>e.rec.photo&&!(e.rec.photos||[]).length).length,noPhoto:recs.filter(e=>!e.rec.photo&&!(e.rec.photos||[]).length).length,multi:recs.filter(e=>(e.rec.photos||[]).length>1).length,rowsByPhase:cnt(rows,r=>r.phase),rowsByAction:cnt(rows,r=>r.action),frontendChanged:fe!==before,frontendHasPhotosMap:/photos/.test(fe)&&/map/.test(fe)};
  fs.writeFileSync('research/market-index-audit-complete-final.json',JSON.stringify(out,null,1));
  fs.writeFileSync('research/market-index-audit-complete-final.md','# Complete final '+out.generatedAt+'\n\n```json\n'+JSON.stringify(out,null,1)+'\n```\n');
  log('complete-finalize '+JSON.stringify(out));
 }
 else{log('complete unknown phase '+phase)}
 if(browser)await browser.close().catch(()=>{});
}
main().catch(e=>{console.error(e);try{log('complete ERROR '+phase+' '+String(e).slice(0,300))}catch{}process.exit(1)});
