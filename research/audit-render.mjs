import fs from 'node:fs';
import {execSync} from 'node:child_process';
import {chromium} from 'playwright-core';
const data=JSON.parse(fs.readFileSync('research/market-index-audit-full.json','utf8'));
const recs=data.recs;
const exe=execSync('which google-chrome || which google-chrome-stable || which chromium || which chromium-browser').toString().trim();
console.log('chrome',exe);
const browser=await chromium.launch({executablePath:exe,args:['--no-sandbox','--disable-dev-shm-usage']});
const ctx=await browser.newContext({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36',locale:'zh-HK',ignoreHTTPSErrors:true});
async function render(url){const page=await ctx.newPage();try{const res=await page.goto(url,{waitUntil:'domcontentloaded',timeout:35000});await page.waitForTimeout(2500);const out=await page.evaluate(()=>({title:document.title,text:document.body?document.body.innerText:'',links:[...document.querySelectorAll('a')].map(a=>({t:(a.innerText||'').trim().slice(0,120),h:a.href})).filter(x=>x.h.startsWith('http')),imgs:[...document.querySelectorAll('img')].map(i=>i.src).filter(Boolean).slice(0,20),og:document.querySelector('meta[property="og:image"]')?.content||''}));return{status:res?res.status():0,finalUrl:page.url(),...out}}catch(e){return{status:0,error:String(e).slice(0,300),text:'',links:[],imgs:[]}}finally{await page.close()}}
const urls=[...new Set(recs.map(r=>r.url).filter(Boolean))];
const pages=new Map();let idx=0;
async function worker(){while(idx<urls.length){const u=urls[idx++];const p=await render(u);p.norm=(p.text||'').replace(/,/g,'');pages.set(u,p);console.log(pages.size+'/'+urls.length,p.status,u,(p.text||'').length)}}
await Promise.all([worker(),worker(),worker()]);
const official=/spink\.com|stacksbowers\.com|ha\.com|cguardian\.com|polyauction|chengxuan|hongsheng|acg/i;
for(const r of recs){const p=pages.get(r.url);if(!p)continue;r.renderStatus=p.status;r.renderFinal=p.finalUrl;r.renderTitle=p.title;r.renderPriceHit=(r.priceTokens||[]).filter(t=>p.norm.includes(t)||p.text.includes(t+'萬')||p.text.includes(t+'万'));r.originalLot=(p.links||[]).find(l=>/original lot/i.test(l.t))?.h||(p.links||[]).find(l=>official.test(l.h)&&/lot|itm/i.test(l.h)&&l.h!==r.url)?.h||'';r.pageImgs=p.imgs;r.ogImage=p.og;const pos=r.renderPriceHit.length?p.norm.indexOf(r.renderPriceHit[0]):-1;r.renderSnippet=pos>=0?p.norm.slice(Math.max(0,pos-140),pos+200):(p.text||'').slice(0,300);r.renderAudit=p.status>=400?'http_'+p.status:r.renderPriceHit.length?'price_found':'price_not_found'}
const origUrls=[...new Set(recs.map(r=>r.originalLot).filter(u=>u&&!pages.has(u)))];
console.log('original lots',origUrls.length);
idx=0;const ourls=origUrls;
async function worker2(){while(idx<ourls.length){const u=ourls[idx++];const p=await render(u);p.norm=(p.text||'').replace(/,/g,'');pages.set(u,p);console.log('orig',idx+'/'+ourls.length,p.status,u)}}
await Promise.all([worker2(),worker2(),worker2()]);
for(const r of recs){if(r.originalLot){const p=pages.get(r.originalLot);r.origStatus=p?.status;r.origPriceHit=(r.priceTokens||[]).filter(t=>p&&((p.norm||'').includes(t)||(p.text||'').includes(t+'萬')));r.origTitle=p?.title;r.origSnippet=p?(p.text||'').slice(0,300):''}}
await browser.close();
const cnt=(a,fn)=>{const o={};for(const x of a){const k=fn(x)||'(missing)';o[k]=(o[k]||0)+1}return o};
const summary={generated:new Date().toISOString(),total:recs.length,byRenderAudit:cnt(recs,r=>r.renderAudit),byHouseRender:{},originalLotFound:recs.filter(r=>r.originalLot).length,origPriceFound:recs.filter(r=>r.origPriceHit&&r.origPriceHit.length).length};
for(const r of recs)(summary.byHouseRender[r.house]??={})[r.renderAudit]=((summary.byHouseRender[r.house]||{})[r.renderAudit]||0)+1;
fs.writeFileSync('research/market-index-audit-render.json',JSON.stringify({summary,recs},null,1));
let md='# Render 核對\n\n```json\n'+JSON.stringify(summary,null,2)+'\n```\n\n## 未吻合\n\n';
for(const r of recs.filter(r=>r.renderAudit!=='price_found'))md+='- ['+r.renderAudit+'/'+r.kind+'] '+r.file.split('/').pop()+' | '+r.item+' | '+r.date+' | '+r.house+' | '+(r.grade||r.rating||r.ctxGrade||'')+' | '+(r.published_price||((r.original_currency||'')+' '+(r.original_amount||'')))+' | lot '+(r.lotVal||'-')+' | '+r.url+' | orig '+(r.originalLot||'-')+' origPrice '+(r.origPriceHit||[]).join(',')+'\n  - title:'+(r.renderTitle||'')+' snippet:'+String(r.renderSnippet||'').slice(0,220)+'\n';
md+='\n## Original lot 建議\n\n';for(const r of recs.filter(r=>r.originalLot))md+='- '+r.house+' '+r.date+' '+(r.published_price||r.original_amount)+' '+r.url+' -> '+r.originalLot+' priceHit '+(r.origPriceHit||[]).join(',')+'\n';
fs.writeFileSync('research/market-index-audit-render.md',md);
console.log(JSON.stringify(summary,null,2));
