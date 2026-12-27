import fs from 'node:fs';
const full=JSON.parse(fs.readFileSync('research/market-index-audit-full.json','utf8'));
const rend=JSON.parse(fs.readFileSync('research/market-index-audit-render.json','utf8'));
const key=r=>[r.file,r.path].join('|');
const rmap=new Map(rend.recs.map(r=>[key(r),r]));
const official={"Stack's Bowers":'stacksbowers.com',Heritage:'ha.com',Spink:'spink.com','中國嘉德':'cguardian.com','北京保利':'polyauction.com','北京誠軒':'chengxuan.com'};
async function fetchText(url){try{const res=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36','accept-language':'zh-HK,en;q=0.8'},redirect:'follow'});const html=await res.text();return{status:res.status,final:res.url,html,text:html.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')}}catch(e){return{status:0,text:'',html:''}}}
async function searchDirect(r){const dom=official[r.house];if(!dom)return'';const q='site:'+dom+' "lot '+(r.lotVal||'')+'" '+(r.grade||r.rating||r.ctxGrade||'')+' '+(r.date||'').slice(0,4)+' '+(r.title||r.item||'').slice(0,60);for(const engine of['https://www.bing.com/search?q=','https://html.duckduckgo.com/html/?q=']){const p=await fetchText(engine+encodeURIComponent(q));const links=[...p.html.matchAll(/href="(https?:\/\/[^"]+)"/g)].map(m=>m[1].replace(/&amp;/g,'&')).filter(u=>u.includes(dom)&&/lot|itm/i.test(u));for(const u of[...new Set(links)].slice(0,5)){const c=await fetchText(u);const norm=c.text.replace(/,/g,'');if((r.priceTokens||[]).some(t=>norm.includes(t)))return u}}return''}
const decisions=[];
for(const r of full.recs){const x=rmap.get(key(r))||{};const found=r.audit==='price_found'||x.renderAudit==='price_found';const exception=/泓盛|阿城哥/.test(r.house||'');let action='',newUrl='',reason='';
if(x.originalLot&&x.origPriceHit&&x.origPriceHit.length){action='replace_original';newUrl=x.originalLot}
else if(r.kind==='lot-like'&&found){action='keep_direct'}
else if(exception&&found){action='keep_article_exception'}
else if(r.kind==='lot-like'&&r.lotVal&&String(r.url).includes(String(r.lotVal))){action='keep_direct_blocked_price_unverified';reason='direct lot URL contains lot number but price page blocked/not rendered'}
else{newUrl=await searchDirect(r);if(newUrl)action='replace_search_direct';else{action='remove';reason='no direct lot with same price verified (fetch='+r.audit+', render='+(x.renderAudit||'')+', kind='+r.kind+')'}}
decisions.push({...r,renderAudit:x.renderAudit,originalLot:x.originalLot,ogImage:x.ogImage,pageImgs:x.pageImgs,action,newUrl,reason});console.log(action,r.house,r.date,r.url,newUrl)}
const cnt=(a,fn)=>{const o={};for(const x of a){const k=fn(x)||'(missing)';o[k]=(o[k]||0)+1}return o};
const summary={generated:new Date().toISOString(),total:decisions.length,byAction:cnt(decisions,d=>d.action),byFileAction:{},byHouseAction:{}};
for(const d of decisions){const f=d.file.split('/').pop();(summary.byFileAction[f]??={})[d.action]=((summary.byFileAction[f]||{})[d.action]||0)+1;(summary.byHouseAction[d.house]??={})[d.action]=((summary.byHouseAction[d.house]||{})[d.action]||0)+1}
const files=[...new Set(decisions.map(d=>d.file))];
for(const file of files){const data=JSON.parse(fs.readFileSync(file,'utf8'));const ds=decisions.filter(d=>d.file===file);function match(rec){return ds.find(d=>d.url===rec.url&&d.date===rec.date&&d.house===rec.house&&(d.published_price||'')===(rec.published_price||'')&&(d.original_amount||'')===(rec.original_amount||''))}
function walk(x){if(Array.isArray(x)){const out=[];for(const v of x){if(v&&typeof v==='object'&&v.url){const d=match(v);if(d&&d.action==='remove')continue;if(d&&d.newUrl){v.source_url_secondary=v.url;v.url=d.newUrl}if(d&&!v.photo&&!(v.photos&&v.photos.length)&&(d.ogImage||(d.pageImgs&&d.pageImgs[0])))v.photo=d.ogImage||d.pageImgs[0]}out.push(walk(v))}return out}if(x&&typeof x==='object'){for(const k of Object.keys(x))x[k]=walk(x[k]);if(Array.isArray(x.records)){x.count=x.records.length;const vals=x.records.map(r=>r.hammer_hkd||r.hammer_currency_amount||r.original_amount).filter(v=>typeof v==='number').sort((a,b)=>a-b);if(vals.length){if(x.min_hkd!==undefined)x.min_hkd=vals[0];if(x.max_hkd!==undefined)x.max_hkd=vals[vals.length-1];if(x.median_hkd!==undefined)x.median_hkd=vals[Math.floor(vals.length/2)]}}return x}return x}
fs.writeFileSync(file,JSON.stringify(walk(data),null,2)+'\n')}
fs.writeFileSync('research/market-index-audit-apply.json',JSON.stringify({summary,decisions},null,1));
let md='# Apply 逐批修正/移除\n\n```json\n'+JSON.stringify(summary,null,2)+'\n```\n\n';for(const d of decisions)md+='- ['+d.action+'] '+d.file.split('/').pop()+' | '+d.item+' | '+d.date+' | '+d.house+' | '+(d.published_price||((d.original_currency||'')+' '+(d.original_amount||'')))+' | lot '+(d.lotVal||'-')+' | '+d.url+(d.newUrl?' -> '+d.newUrl:'')+' '+d.reason+'\n';
fs.writeFileSync('research/market-index-audit-apply.md',md);
fs.appendFileSync('research/market-index-audit-log.md','\n## Apply '+summary.generated+'\n```json\n'+JSON.stringify(summary,null,2)+'\n```\n');
console.log(JSON.stringify(summary,null,2));
