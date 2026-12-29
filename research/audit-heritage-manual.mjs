import fs from 'node:fs';
import path from 'node:path';
const lots=[['3137-36158',525,640.5],['3055-37136',160,192],['3120-32206',420,504],['3137-38265',550,671],['3077-38209',10000,12000],['3100-34125',22000,26400],['3100-34131',55000,66000],['3134-33085',22000,26840],['3087-30210',1400,1680],['3120-32205',800,960],['3100-34135',20000,24000],['3087-30207',30000,36000],['3134-33099',17000,20740]];
const results=[];
let browser;
try{const {chromium}=await import('playwright-core');
for(const opts of [{channel:'chrome'},{executablePath:'/usr/bin/google-chrome'},{executablePath:'/usr/bin/chromium-browser'},{}]){try{browser=await chromium.launch({...opts,headless:true,args:['--no-sandbox']});break}catch(e){console.log('launch fail',e.message)}}
const ctx=await browser.newContext({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',locale:'en-US'});
for(const [id,hammer,sold] of lots){const lot=id.split('-')[1];const url='https://coins.ha.com/itm/a/'+id+'.s';let photos=[],title='',text='';
try{const page=await ctx.newPage();await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
for(let i=0;i<4;i++){await page.waitForTimeout(6000);title=await page.title();if(!/just a moment|請稍候/i.test(title))break}
await page.waitForTimeout(3000);
const data=await page.evaluate(()=>({imgs:[...document.images].map(i=>i.currentSrc||i.src),html:document.documentElement.innerHTML.slice(0,400000),text:document.body.innerText.slice(0,3000)}));
text=data.text;let all=[...data.imgs];const re=/https?:\\/\\/[^"'\\s<>]+(?:heritagestatic|heritage)[^"'\\s<>]*/gi;all.push(...(data.html.match(re)||[]).map(s=>s.replace(/&amp;/g,'&')));
const seen=new Set();for(let u of all){if(!/heritagestatic|dyn\d*\.heritage/i.test(u))continue;if(/logo|icon|avatar|sprite/i.test(u))continue;const m=u.match(/path%5B[^%]+%5D|path\[[^\]]+\]|\/(\d{6,})[-_.]/);const k=m?m[0]:u.split('?')[0];if(seen.has(k))continue;seen.add(k);u=u.replace(/([?&]w=)\d+/,'$11200').replace(/([?&]h=)\d+/,'$11200');photos.push(u)}
await page.close()}catch(e){text='ERR '+e.message}
results.push({id,lot,url,hammer,sold,title,photos,priceHit:text.includes(sold.toLocaleString('en-US'))||text.includes(String(sold))});console.log(id,title,photos.length,photos)}
await browser.close()}catch(e){console.log('playwright fail',e)}
const dir='client/src/data';const files=fs.readdirSync(dir).filter(f=>f.endsWith('.json')).map(f=>path.join(dir,f));
let updated=0,inserted=0;const byLot=new Map(results.map(r=>[r.lot,r]));
function isRec(o){return o&&typeof o==='object'&&!Array.isArray(o)&&('url'in o||'lot'in o)}
function walk(x,file){if(Array.isArray(x)){for(const v of x)walk(v,file);return}if(x&&typeof x==='object'){if(isRec(x)){const s=JSON.stringify(x);for(const r of results){if(r.photos.length&&(String(x.lot)===r.lot||String(x.url||'').includes(r.id)||String(x.url||'').includes('-'+r.lot))){x.photos=r.photos;if('photo'in x)x.photo=r.photos[0];updated++;console.log('update',file,r.lot,r.photos.length)}}}
for(const v of Object.values(x))walk(v,file)}}
for(const file of files){const data=JSON.parse(fs.readFileSync(file,'utf8'));walk(data,file);fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n')}
const r99=byLot.get('33099');let exists=false;for(const file of files){if(fs.readFileSync(file,'utf8').includes('33099'))exists=true}
if(!exists){let best=null;function find(x,file){if(Array.isArray(x)){const s=JSON.stringify(x);if(x.some(isRec)&&(/帆船|Junk|21年/.test(s)))best={arr:x,file};for(const v of x)find(v,file)}else if(x&&typeof x==='object')for(const v of Object.values(x))find(v,file)}
for(const file of files)find(JSON.parse(fs.readFileSync(file,'utf8')),file);
if(best){const data=JSON.parse(fs.readFileSync(best.file,'utf8'));let target=null;function find2(x){if(Array.isArray(x)){const s=JSON.stringify(x);if(x.some(isRec)&&(/帆船|Junk|21年/.test(s)))target=x;for(const v of x)find2(v)}else if(x&&typeof x==='object')for(const v of Object.values(x))find2(v)}find2(data);
const tpl=target.find(r=>isRec(r)&&/XF/.test(JSON.stringify(r)))||target.find(isRec);const rec=JSON.parse(JSON.stringify(tpl));
Object.assign(rec,{lot:'33099',url:r99.url,date:'2026-06',grade:'XF45',house:'Heritage',photos:r99.photos,note:'Heritage #3134 Lot 33099 Birds Over Junk XF45 PCGS sold 2026-06-17 US$20740 incl BP hammer US$17000 verified logged-in ywkyee'});
if('photo'in rec)rec.photo=r99.photos[0];if('published_price'in rec)rec.published_price=20740;if('hammer_usd'in rec)rec.hammer_usd=17000;if('hammer_hkd'in rec)rec.hammer_hkd=Math.round(17000*7.8);if('price'in rec)rec.price=20740;if('currency'in rec)rec.currency='USD';
target.push(rec);fs.writeFileSync(best.file,JSON.stringify(data,null,2)+'\n');inserted=1;console.log('inserted 33099 into',best.file)}}
const summary={generated:new Date().toISOString(),lots:results.map(r=>({id:r.id,title:r.title,hammer:r.hammer,sold:r.sold,priceHit:r.priceHit,photoCount:r.photos.length,photos:r.photos})),updated,inserted33099:inserted,note:'27 no-photo are Acheng exception kept'};
fs.writeFileSync('research/market-index-audit-heritage-manual.md','# Heritage manual 13 lots\n\n```json\n'+JSON.stringify(summary,null,2)+'\n```\n');
fs.appendFileSync('research/market-index-audit-log.md','\n## Heritage manual '+summary.generated+' updated='+updated+' inserted33099='+inserted+' photos='+results.map(r=>r.lot+':'+r.photos.length).join(',')+' 27 Acheng exception kept\n');
console.log(JSON.stringify(summary,null,2));
