import fs from 'node:fs';
const R=p=>fs.readFileSync(p,'utf8');
const J=p=>{try{return JSON.parse(R(p))}catch(e){return{__err:String(e)}}};
const files=['marketIndexRecords.json','marketIndex2024.json','marketIndex2025.json','marketIndex2026.json','marketIndexArchive.json'].map(f=>'client/src/data/'+f);
let recs=[];
for(const f of files){const d=J(f);const a=Array.isArray(d)?d:(d.records||d.items||[]);a.forEach((r,i)=>recs.push({file:f,i,...r}));}
const dist={};let photoOnly=0,noPhoto=0;
for(const r of recs){const n=Array.isArray(r.photos)?r.photos.length:0;dist[n]=(dist[n]||0)+1;if(r.photo&&!n)photoOnly++;if(!r.photo&&!n)noPhoto++;}
const dom={};for(const r of recs){try{const h=new URL(r.sourceUrl||r.url||'').hostname;dom[h]=(dom[h]||0)+1}catch{dom['(none)']=(dom['(none)']||0)+1}}
const ts=R('server/marketIndexRecords.ts');
const tsUrls=[...new Set([...ts.matchAll(/https?:\/\/[^"'\s]+/g)].map(m=>m[0]))];
const rowsOf=d=>Array.isArray(d)?d:(d.rows||d.results||d.records||d.items||[]);
const full=J('research/market-index-audit-full.json'),rend=J('research/market-index-audit-render.json'),inv=J('research/market-index-audit-inventory.json');
const summ=(name,d)=>{const rows=rowsOf(d);const keys=rows[0]?Object.keys(rows[0]):[];const verdicts={};for(const r of rows){const v=r.verdict||r.status||r.kind||r.type||'?';verdicts[v]=(verdicts[v]||0)+1}return{name,topKeys:Object.keys(d||{}),rows:rows.length,rowKeys:keys,verdicts,sample:rows.slice(0,2)}};
const pick=r=>({file:r.file,i:r.i,id:r.id,date:r.date,house:r.house,lot:r.lot,grade:r.grade,variety:r.variety,published_price:r.published_price,price:r.price,priceUsd:r.priceUsd,sourceUrl:r.sourceUrl||r.url,photo:r.photo,photos:r.photos,note:r.note});
const hits=recs.filter(r=>JSON.stringify(r).includes('33099')||JSON.stringify(r).includes('20740')||JSON.stringify(r).includes('20,740')).map(pick);
const fullRows=rowsOf(full);
const direct=fullRows.filter(r=>JSON.stringify(r).includes('direct_blocked'));
const article=fullRows.filter(r=>JSON.stringify(r).includes('article'));
const fe=R('client/src/pages/MarketIndex.tsx').split('\n');
const feLines=fe.map((l,i)=>[i+1,l]).filter(([n,l])=>/photos|photoViewer|thumbnails/.test(l)).map(([n,l])=>n+': '+l.trim().slice(0,600));
const out={generatedAt:new Date().toISOString(),total:recs.length,perFile:Object.fromEntries(files.map(f=>[f,recs.filter(r=>r.file===f).length])),photosDist:dist,photoOnly,noPhoto,domains:dom,recordKeys:recs[0]?Object.keys(recs[0]):[],sample:recs.slice(0,3).map(pick),hits33099or20740:hits,tsUniqueUrls:tsUrls.length,tsUrls,full:summ('full',full),render:summ('render',rend),inventory:summ('inventory',inv),directCount:direct.length,direct:direct.slice(0,20),articleCount:article.length,article:article.slice(0,10),frontend:feLines};
fs.writeFileSync('research/market-index-audit-complete.json',JSON.stringify(out,null,1));
let md='# Complete audit probe '+out.generatedAt+'\n\n- total '+out.total+' perFile '+JSON.stringify(out.perFile)+'\n- photosDist '+JSON.stringify(dist)+' photoOnly '+photoOnly+' noPhoto '+noPhoto+'\n- domains '+JSON.stringify(dom)+'\n- recordKeys '+out.recordKeys.join(',')+'\n- hits33099/20740 '+JSON.stringify(hits,null,1)+'\n- TS unique urls '+tsUrls.length+'\n'+tsUrls.map(u=>'- '+u).join('\n')+'\n- full '+JSON.stringify(out.full)+'\n- render '+JSON.stringify(out.render)+'\n- inventory '+JSON.stringify(out.inventory)+'\n- direct '+direct.length+' '+JSON.stringify(direct.slice(0,20),null,1)+'\n- article '+article.length+' '+JSON.stringify(article.slice(0,5),null,1)+'\n## frontend\n'+feLines.join('\n')+'\n';
fs.writeFileSync('research/market-index-audit-complete.md',md);
fs.appendFileSync('research/market-index-audit-log.md','\n- '+out.generatedAt+' complete-probe: total='+out.total+' photosDist='+JSON.stringify(dist)+' tsUrls='+tsUrls.length+' direct='+direct.length+' article='+article.length+' hits='+hits.length+' (probe only, no data change)\n');
console.log(md.slice(0,4000));
