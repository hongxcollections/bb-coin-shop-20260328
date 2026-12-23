export const PRICE_UNITS=[{value:'all',label:'全部'},{value:'single_coin',label:'單枚'},{value:'single_note',label:'單張'},{value:'set',label:'套盒'}] as const;
export type PriceUnit=typeof PRICE_UNITS[number]['value'];
export const priceUnitLabel=(v?:string|null)=>PRICE_UNITS.find(u=>u.value===v)?.label??'全部';
export const normalizePriceUnit=(v?:string|null):PriceUnit=>PRICE_UNITS.some(u=>u.value===v)?v as PriceUnit:'all';
export const safeArray=<T,>(v:T[]|undefined|null):T[]=>Array.isArray(v)?v:[];
export const isTestItemName=(name?:string|null)=>/(^|[^a-z])(testung|test|testing)([^a-z]|$)|測試|测試/i.test(String(name??''));
export type ShopItemLike={name?:string|null;isTestItem?:boolean|number|null;status?:string|null;price?:number|string|null;salePrice?:number|string|null;priceUnit?:string|null;infoText?:string|null;conditionText?:string|null;certificateText?:string|null;flawText?:string|null;handoverText?:string|null};
export const isSoldItem=(i:ShopItemLike)=>i.status==='sold';
export const isTestItem=(i:ShopItemLike)=>i.isTestItem===undefined||i.isTestItem===null?isTestItemName(i.name):Boolean(i.isTestItem);
export const isGuestVisibleItem=(i:ShopItemLike)=>!isTestItem(i);
export const isRecommendationEligible=(i:ShopItemLike)=>isGuestVisibleItem(i)&&!isSoldItem(i);
export const guestVisibleItems=<T extends ShopItemLike>(items:T[]|undefined|null)=>safeArray(items).filter(isGuestVisibleItem);
export const countFromCases=(cases:{items?:ShopItemLike[]|null}[]|undefined|null,guest=true)=>safeArray(cases).reduce((n,c)=>n+safeArray(c.items).filter(i=>!guest||isGuestVisibleItem(i)).length,0);
export function parseTimeHHMM(v:string){const m=/^(\d{1,2}):(\d{2})$/.exec(String(v).trim());if(!m)return null;const h=+m[1],min=+m[2];if(h>23||min>59)return null;return h*60+min;}
export const isValidTimeHHMM=(v:string)=>parseTimeHHMM(v)!==null;
export function validatePromoWindow(start:string,end:string,others:{start:string;end:string}[]=[]){const s=parseTimeHHMM(start),e=parseTimeHHMM(end);if(s===null||e===null)return{ok:false,error:'時間格式錯誤，請用 00:00–23:59'};if(e<=s)return{ok:false,error:'到期時間必須晚過開始時間'};const overlap=others.some(o=>{const os=parseTimeHHMM(o.start),oe=parseTimeHHMM(o.end);return os!==null&&oe!==null&&s<oe&&os<e;});return overlap?{ok:false,error:'限時時段重疊'}:{ok:true,error:null};}
export function formatChineseExpiry(d:Date){return `${d.getMonth()+1}月${d.getDate()}日 ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')} 到期`;}
export function parseChineseExpiry(text:string,year=new Date().getFullYear()){const m=/(\d{1,2})月(\d{1,2})日\s*(\d{1,2}):(\d{2})/.exec(String(text));if(!m)return null;const mins=parseTimeHHMM(`${m[3]}:${m[4]}`);if(mins===null)return null;const d=new Date(year,+m[1]-1,+m[2],Math.floor(mins/60),mins%60);return d.getMonth()+1===+m[1]&&d.getDate()===+m[2]?d:null;}
export const guestLinkStatus=(expiresAt:Date|string|number|null|undefined,revokedAt:unknown,now=new Date())=>revokedAt?'revoked':expiresAt&&new Date(expiresAt).getTime()<=now.getTime()?'expired':'active';
export const maskSecret=(v?:string|null)=>{const s=String(v??'');return s.length<=8?'••••':`${s.slice(0,4)}••••${s.slice(-4)}`;};
export const extractYear=(i:ShopItemLike)=>{const m=/(?:18|19|20)\d{2}/.exec(`${i.name??''} ${i.infoText??''}`);return m?m[0]:null;};
export const extractGrade=(i:ShopItemLike)=>{const m=/\b(PMG|PCGS|NGC|MS|PF|PR|AU|XF|EF|VF|F|VG|UNC|BU)\s?-?\d{0,2}\b/i.exec(`${i.name??''} ${i.infoText??''}`);return m?m[0].toUpperCase().replace(/\s/g,''):null;};
export type MultiFilters={statuses?:string[];priceRanges?:string[];grades?:string[];years?:string[];priceUnits?:string[]};
export function priceRangeOf(i:ShopItemLike){const p=Number(i.salePrice??i.price??0);if(!p)return'待詢';if(p<500)return'500以下';if(p<2000)return'500–1999';if(p<10000)return'2000–9999';return'10000以上';}
export function matchesMultiFilters(i:ShopItemLike,f:MultiFilters){if(f.statuses?.length&&!f.statuses.includes(i.status??''))return false;if(f.priceRanges?.length&&!f.priceRanges.includes(priceRangeOf(i)))return false;if(f.grades?.length){const g=extractGrade(i);if(!g||!f.grades.some(x=>g.startsWith(x)))return false;}if(f.years?.length){const y=extractYear(i);if(!y||!f.years.includes(y))return false;}if(f.priceUnits?.length&&!f.priceUnits.includes('all')&&!f.priceUnits.includes(normalizePriceUnit(i.priceUnit)))return false;return true;}
export const detailRows=(i:ShopItemLike)=>[['品相',i.conditionText],['證書',i.certificateText],['瑕疵',i.flawText],['交收',i.handoverText]].filter(([,v])=>String(v??'').trim()).map(([label,value])=>({label,value:String(value).trim()}));
export function aggregateFunnel(events:{eventType:string;count?:number}[]){const get=(...types:string[])=>events.filter(e=>types.includes(e.eventType)).reduce((n,e)=>n+(e.count??1),0);const steps=[{key:'browse',label:'瀏覽',count:get('shop_view','case_view','item_view')},{key:'favorite',label:'收藏',count:get('favorite_add')},{key:'inquiry',label:'查詢',count:get('inquiry_add')},{key:'whatsapp',label:'WhatsApp',count:get('whatsapp_click')}];return steps.map((s,idx)=>({...s,rateFromBrowse:steps[0].count?Math.round(s.count/steps[0].count*1000)/10:0,rateFromPrevious:idx===0?100:steps[idx-1].count?Math.round(s.count/steps[idx-1].count*1000)/10:0}));}
