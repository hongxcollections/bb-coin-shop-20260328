import fs from 'node:fs';
const files=['client/src/data/marketIndexData.json','client/src/data/marketIndexSunData.json','client/src/data/marketIndexYear10Data.json','client/src/data/marketIndexYear3VarietiesData.json','client/src/data/marketIndexYear8Data.json','client/src/data/marketIndexYear9Data.json'];
const recs=[];
function walk(x,file,path){if(Array.isArray(x)){x.forEach((v,i)=>walk(v,file,path+'['+i+']'));return}if(x&&typeof x==='object'){if(x.sourceUrl||x.url||x.priceHKD||x.hammerPrice||x.realisedPrice)recs.push({file,path,...x});for(const[k,v]of Object.entries(x))walk(v,file,path+'.'+k)}}
for(const f of files){try{walk(JSON.parse(fs.readFileSync(f,'utf8')),f,'$')}catch(e){recs.push({file:f,error:String(e)})}}
const ts=fs.readFileSync('server/marketIndexRecords.ts','utf8');
const tsUrls=[...ts.matchAll(/https?:\/\/[^"'\s\])]+/g)].map(m=>m[0]);
const cnt=(arr,fn)=>{const o={};for(const a of arr){const k=fn(a)||'(missing)';o[k]=(o[k]||0)+1}return o};
const urlOf=r=>r.sourceUrl||r.url||'';
const host=u=>{try{return new URL(u).hostname}catch{return '(invalid)'}};
const dup=Object.entries(cnt(recs,urlOf)).filter(([k,v])=>k&&v>1);
const sample={};for(const r of recs){const h=host(urlOf(r));(sample[h]??=[]).length<3&&sample[h].push(r)}
const out={generated:new Date().toISOString(),jsonRecords:recs.length,byFile:cnt(recs,r=>r.file),byCategory:cnt(recs,r=>r.category||r.coinType||r.type||r.series),byHouse:cnt(recs,r=>r.auctionHouse||r.house||r.source),byHost:cnt(recs,r=>host(urlOf(r))),keys:cnt(recs.flatMap(r=>Object.keys(r)),k=>k),missingUrl:recs.filter(r=>!urlOf(r)).length,tsUrlCount:tsUrls.length,tsByHost:cnt(tsUrls,host),duplicateUrlCount:dup.length,duplicates:dup.slice(0,100),sample};
fs.writeFileSync('research/market-index-audit-inventory.json',JSON.stringify(out,null,2));
fs.writeFileSync('research/market-index-audit-inventory.md','# 市場行情 seed 盤點\n\n```json\n'+JSON.stringify({...out,sample:undefined,duplicates:undefined},null,2)+'\n```\n');
console.log(JSON.stringify(out,null,2).slice(0,12000));
