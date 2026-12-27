import fs from 'node:fs';
const files=['marketIndexData.json','marketIndexSun.json','marketIndexYear10.json','marketIndexYear3Varieties.json','marketIndexYear8.json','marketIndexYear9.json'].map(f=>'client/src/data/'+f);
const recs=[];
function walk(x,file,path,ctx){if(Array.isArray(x)){x.forEach((v,i)=>walk(v,file,path+'['+i+']',ctx));return}if(x&&typeof x==='object'){const c={...ctx};if(x.item)c.item=x.item;if(x.variety&&path.includes('grades'))c.variety=x.variety;if(x.url||x.original_amount)recs.push({file,path,item:c.item||x.item||'',...x});for(const[k,v]of Object.entries(x))walk(v,file,path+'.'+k,{...c,grade:/^(MS|AU|XF|VF|UNC)/.test(k)?k:c.grade})}}
for(const f of files)walk(JSON.parse(fs.readFileSync(f,'utf8')),f,'$',{});
const ts=fs.readFileSync('server/marketIndexRecords.ts','utf8');
const tsUrls=[...ts.matchAll(/https?:\/\/[^"'\s\])]+/g)].map(m=>({url:m[0],ctx:ts.slice(Math.max(0,m.index-500),m.index+200)}));
const jsonUrls=new Set(recs.map(r=>r.url));
const tsExtra=tsUrls.filter(u=>!jsonUrls.has(u.url));
const cnt=(a,fn)=>{const o={};for(const x of a){const k=fn(x)||'(missing)';o[k]=(o[k]||0)+1}return o};
const host=u=>{try{return new URL(u).hostname}catch{return'(invalid)'}};
async function fetchPage(url){try{const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),25000);const res=await fetch(url,{signal:ctl.signal,redirect:'follow',headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36','accept-language':'zh-HK,zh;q=0.9,en;q=0.8'}});clearTimeout(t);const html=await res.text();return{status:res.status,finalUrl:res.url,len:html.length,html}}catch(e){return{status:0,error:String(e),html:''}}}
const strip=h=>h.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ');
function priceTokens(r){const vals=new Set();for(const[k,v]of Object.entries(r)){if(/amount|price/.test(k)&&typeof v==='number'&&v>0)vals.add(v)}if(r.original_amount&&r.buyer_premium_rate)vals.add(Math.round(r.original_amount*(1+r.buyer_premium_rate)));const toks=new Set();for(const v of vals){toks.add(String(Math.round(v)));if(v>=10000)toks.add(String(Math.round(v/100)/100).replace(/0+$/,'').replace(/\.$/,''))}return[...toks]}
const urls=[...new Set(recs.map(r=>r.url).filter(Boolean))];
const pages=new Map();let idx=0;
async function worker(){while(idx<urls.length){const u=urls[idx++];const p=await fetchPage(u);p.text=strip(p.html);p.norm=p.text.replace(/,/g,'');delete p.html;pages.set(u,p);console.log(pages.size+'/'+urls.length,p.status,u)}}
await Promise.all(Array.from({length:6},worker));
for(const r of recs){const p=pages.get(r.url);if(!r.url){r.audit='no_url';continue}r.http=p.status;r.finalUrl=p.finalUrl;r.len=p.len;const toks=priceTokens(r);r.priceTokens=toks;r.priceHit=toks.filter(t=>p.norm.includes(t)||p.text.includes(t+'萬')||p.text.includes(t+' 万'));const grade=String(r.rating||r.grade||'').replace(/\s/g,'');r.gradeHit=grade?p.text.replace(/\s/g,'').toUpperCase().includes(grade.toUpperCase()):null;const lot=(String(r.title||'')+' '+String(r.auction_name||'')).match(/lot\s*(?:no\.?)?\s*(\d+)/i);r.lot=lot?lot[1]:null;r.lotHit=r.lot?(p.text.toLowerCase().includes('lot '+r.lot)||p.text.includes(r.lot+'號')||p.text.includes(r.lot+'号')):null;const blocked=/captcha|access denied|verify you are human|just a moment|請登入|请登录/i.test(p.text);r.audit=p.status===0?'fetch_error':p.status>=400?'http_'+p.status:blocked&&!r.priceHit.length?'blocked':r.priceHit.length?'price_found':'price_not_found';const pos=r.priceHit.length?p.norm.indexOf(r.priceHit[0]):-1;r.snippet=pos>=0?p.text.slice(Math.max(0,pos-120),pos+180):p.text.slice(0,300)}
const summary={generated:new Date().toISOString(),total:recs.length,uniqueUrls:urls.length,tsUrlCount:tsUrls.length,tsExtraCount:tsExtra.length,byFile:cnt(recs,r=>r.file.split('/').pop()),byItem:cnt(recs,r=>r.item),byHouse:cnt(recs,r=>r.house),byHost:cnt(recs,r=>host(r.url||'')),byAudit:cnt(recs,r=>r.audit),byFileAudit:{},byHouseAudit:{}};
for(const r of recs){const f=r.file.split('/').pop();(summary.byFileAudit[f]??={})[r.audit]=((summary.byFileAudit[f]||{})[r.audit]||0)+1;(summary.byHouseAudit[r.house]??={})[r.audit]=((summary.byHouseAudit[r.house]||{})[r.audit]||0)+1}
fs.writeFileSync('research/market-index-audit-full.json',JSON.stringify({summary,tsExtra,recs},null,1));
const bad=recs.filter(r=>r.audit!=='price_found');
let md='# 市場行情 seed 全面核對\n\n```json\n'+JSON.stringify(summary,null,2)+'\n```\n\n## 未吻合/未能確認 ('+bad.length+')\n\n';
for(const r of bad)md+='- ['+r.audit+'] '+r.file.split('/').pop()+' | '+r.item+' | '+r.date+' | '+r.house+' | '+r.auction_name+' | '+(r.rating||r.grade||'')+' | '+(r.original_currency||'')+' '+(r.original_amount||'')+' | lot '+(r.lot||'-')+' | '+r.url+' | HTTP '+r.http+' final '+(r.finalUrl||'')+'\n  - '+(r.title||'')+'\n  - snippet: '+String(r.snippet||'').slice(0,220)+'\n';
md+='\n## TS 額外連結 ('+tsExtra.length+')\n\n';for(const u of tsExtra)md+='- '+u.url+'\n  - ctx: '+u.ctx.replace(/\s+/g,' ').slice(-350)+'\n';
fs.writeFileSync('research/market-index-audit-full.md',md);
console.log(JSON.stringify(summary,null,2));
