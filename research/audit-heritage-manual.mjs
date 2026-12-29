import fs from 'node:fs';
import path from 'node:path';
const MAP={'36158':[35586310,35586316,35640806,35640807],'37136':[15438715,15438714,15417655,15417656],'32206':[31323796,31323797,31296602,31296603],'38265':[35499020,35499028,35447485,35447486],'38209':[21596485,21596486,21649836,21649837],'34125':[26063999,26064000,25999298,25999299,26064525,26064526],'34131':[26063459,26063460,26064672,26064673],'33085':[34457276,34457277,34349957,34349958,34428638,34428639],'30210':[23131285,23131286,23103689,23103690],'32205':[31233967,31233968,31190064,31190065],'34135':[26061510,26061518,25839801,25839802,26038410,26038411],'30207':[23142040,23142041,23208372,23208373],'33099':[34529492,34529495,34504302,34504303]};
const url=id=>'https://dyn1.heritagestatic.com/ha?p='+String(id).slice(0,5).split('').join('-')+'-'+id+'&w=612&h=600&it=product';
const results=Object.entries(MAP).map(([lot,ids])=>({lot,photos:ids.map(url)}));
const dir='client/src/data';const files=fs.readdirSync(dir).filter(f=>f.endsWith('.json')).map(f=>path.join(dir,f));
let updated=0,inserted=0;
function isRec(o){return o&&typeof o==='object'&&!Array.isArray(o)&&('url' in o||'lot' in o)}
function walk(x){if(Array.isArray(x)){x.forEach(walk);return}if(x&&typeof x==='object'){if(isRec(x)){for(const r of results){if(String(x.lot)===r.lot||String(x.url||'').includes('-'+r.lot)){x.photos=r.photos;if('photo' in x)x.photo=r.photos[0];updated++}}}Object.values(x).forEach(walk)}}
for(const file of files){const data=JSON.parse(fs.readFileSync(file,'utf8'));walk(data);fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n')}
let exists=files.some(f=>fs.readFileSync(f,'utf8').includes('33099'));
if(!exists){let best=null;function find(x,file){if(Array.isArray(x)){const s=JSON.stringify(x);if(x.some(isRec)&&(/帆船|Junk|21年/.test(s)))best={file};x.forEach(v=>find(v,file))}else if(x&&typeof x==='object')Object.values(x).forEach(v=>find(v,file))}
for(const file of files)find(JSON.parse(fs.readFileSync(file,'utf8')),file);
if(best){const data=JSON.parse(fs.readFileSync(best.file,'utf8'));let target=null;function find2(x){if(Array.isArray(x)){const s=JSON.stringify(x);if(x.some(isRec)&&(/帆船|Junk|21年/.test(s)))target=x;x.forEach(find2)}else if(x&&typeof x==='object')Object.values(x).forEach(find2)}find2(data);
const tpl=target.find(r=>isRec(r)&&/XF/.test(JSON.stringify(r)))||target.find(isRec);const rec=JSON.parse(JSON.stringify(tpl));const photos=MAP['33099'].map(url);
Object.assign(rec,{lot:'33099',url:'https://coins.ha.com/itm/a/3134-33099.s',date:'2026-06',grade:'XF45',house:'Heritage',photos,note:'Heritage #3134 Lot 33099 Birds Over Junk XF45 PCGS sold 2026-06-17 US$20740 incl BP hammer US$17000 verified logged-in ywkyee'});
if('photo' in rec)rec.photo=photos[0];if('published_price' in rec)rec.published_price=20740;if('hammer_usd' in rec)rec.hammer_usd=17000;if('hammer_hkd' in rec)rec.hammer_hkd=Math.round(17000*7.8);if('price' in rec)rec.price=20740;if('currency' in rec)rec.currency='USD';
target.push(rec);fs.writeFileSync(best.file,JSON.stringify(data,null,2)+'\n');inserted=1}}
const summary={generated:new Date().toISOString(),updated,inserted33099:inserted,lots:results.map(r=>({lot:r.lot,photoCount:r.photos.length,photos:r.photos})),note:'27 Acheng exception kept'};
fs.writeFileSync('research/market-index-audit-heritage-manual.md','# Heritage manual map 13 lots\n\n```json\n'+JSON.stringify(summary,null,2)+'\n```\n');
fs.appendFileSync('research/market-index-audit-log.md','\n## Heritage manual map '+summary.generated+' updated='+updated+' inserted33099='+inserted+' photos='+results.map(r=>r.lot+':'+r.photos.length).join(',')+' 27 Acheng exception kept\n');
console.log(JSON.stringify(summary,null,2));
