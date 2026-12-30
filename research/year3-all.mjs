import fs from 'node:fs';
const V=[['普通版','普通',''],['普通版中圓','中圓',''],['普通版三角圓','三角圓','triangle'],['普通版大圓','大圓',''],['普通版小圓','小圓',''],['普通版開口貝','开口贝',''],['普通版閉口貝','闭口贝',''],['普通版開口貝三角圓','开口贝三角圆',''],['普通版七分臉','七分脸',''],['普通版大扣','大扣',''],['普通版山東大扣','山东大扣','Shandong'],['普通版小扣','小扣',''],['普通版山東小扣','山东小扣',''],['普通版湖南小扣','湖南小扣',''],['普通版江西小扣','江西小扣',''],['普通版加蓋蘇維埃','苏维埃','Soviet'],['甘肅版','甘肃','Kansu Gansu'],['甘肅加字版','甘肃加字','Kansu'],['甘肅粗字版','甘肃粗字',''],['甘肅細字版','甘肃细字',''],['鷹洋邊','鹰洋边',''],['橄欖邊','橄榄边',''],['粗發版','粗发',''],['細發版','细发',''],['粗發橄欖邊','粗发橄榄边',''],['粗發三角圓','粗发三角圆',''],['細發橄欖邊','细发橄榄边',''],['簽字版','签字','signed'],['精製版','精制','proof'],['半精製版','半精制',''],['精製橄欖邊','精制橄榄边',''],['試鑄樣幣','试铸样币','pattern'],['金質試鑄樣幣','金质试铸','gold pattern']];
const HOUSES=['spink.com','stacksbowers.com','ha.com','acgcoin','hscoin','hongsheng','cguardian.com','chengxuan','polyauction','51bidlive.com','shouxi.com'];
async function get(u){try{let r=await fetch(u,{redirect:'follow',headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36','accept-language':'zh-CN,zh;q=0.9,en;q=0.8'},signal:AbortSignal.timeout(20000)});let b=Buffer.from(await r.arrayBuffer());let h=b.toString('utf8');if(h.includes('\uFFFD')){try{h=new TextDecoder('gb18030').decode(b)}catch{}}return{status:r.status,url:r.url,html:h}}catch(e){return{status:0,url:u,html:'',err:String(e)}}}
const strip=h=>h.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ');
function links(h,base){let out=[];for(let m of h.matchAll(/href=["']([^"'#]+)["']/gi)){try{let u=new URL(m[1].replace(/&amp;/g,'&'),base).href;if(u.includes('uddg='))u=decodeURIComponent(u.split('uddg=')[1].split('&')[0]);out.push(u)}catch{}}return[...new Set(out)]}
let mode=process.argv[2]||'year3probe';let results=[];
async function probe(name,u,kw){let r=await get(u);let ls=links(r.html,r.url).filter(x=>HOUSES.some(d=>x.includes(d))||/lot|item|product/i.test(x));let txt=strip(r.html);let idx=kw?txt.indexOf(kw):-1;results.push({name,query:u,status:r.status,final:r.url,len:r.html.length,err:r.err||'',title:(r.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)||[])[1]?.trim().slice(0,200)||'',snippet:idx>=0?txt.slice(Math.max(0,idx-200),idx+600):txt.slice(0,600),links:ls.slice(0,80)});console.log(name,r.status,r.html.length,ls.length)}
if(mode.includes('probe')){
await probe('shouxi-list','http://data.shouxi.com/item_list.php?a=s&c_cid=1&c1_cid=9672&c2_cid=9786&c3_cid=9790&c4_cid=9791&cid=9791','山东大扣');
await probe('shouxi-kw','http://data.shouxi.com/item_list.php?a=s&keyword='+encodeURIComponent('山东大扣'),'山东大扣');
await probe('shouxi-item','http://data.shouxi.com/item.php?id=1686713','山东大扣');
await probe('spink-archive','https://spink.com/archive/index?AuctionLotSearch%5Blook_in%5D=archive&AuctionLotSearch%5Bkeyword%5D='+encodeURIComponent('山東大扣'),'山東');
await probe('stacks','https://auctions.stacksbowers.com/lots?search='+encodeURIComponent('Yuan Shih-kai 1914'),'Yuan');
await probe('heritage','https://coins.ha.com/c/search-results.zx?Ntt='+encodeURIComponent('Yuan Shih-kai 1914 dollar')+'&N=0&Nty=1','Yuan');
await probe('bing','https://www.bing.com/search?q='+encodeURIComponent('"山东大扣" 袁世凯 拍卖'),'山东大扣');
await probe('cguardian','https://www.cguardian.com/','嘉德');
await probe('poly','https://www.polyauction.com.cn/','保利');
await probe('chengxuan','https://www.bjchengxuan.com/','诚轩');
await probe('hscoin','https://www.hscoin.com/','泓盛');
await probe('acg','https://www.acgcoin.com/','阿城');
fs.writeFileSync('research/year3-probe.json',JSON.stringify(results,null,1));
fs.writeFileSync('research/year3-probe.md','# Year3 probe\n\n'+results.map(r=>'## '+r.name+' '+r.status+' len='+r.len+'\n'+r.final+'\n'+r.title+'\n'+r.snippet+'\nLinks:\n'+r.links.slice(0,30).join('\n')).join('\n\n'));
}
console.log('done',mode,results.length);
