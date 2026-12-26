import { sql } from "drizzle-orm";
import { getDb } from "./db";
import {
  classifyYear3Variety,
  classifyYear8Varieties,  classifyYear9Varieties, classifyYear10Varieties,
  marketIndexScoreQueryPlan,
  marketIndexRecordDedupKey,
  MARKET_INDEX_XF_OR_BELOW_SCORE_PATTERN,
} from "../client/src/lib/marketIndexEnhancements";
import dataY3 from "../client/src/data/marketIndexData.json";
import dataY8 from "../client/src/data/marketIndexYear8.json";
import dataY9 from "../client/src/data/marketIndexYear9.json";
import dataY10 from "../client/src/data/marketIndexYear10.json";
import dataVar from "../client/src/data/marketIndexYear3Varieties.json"; import dataSun from "../client/src/data/marketIndexSun.json";
type Rec = Record<string, any>;
type Row = { sub: string; variety: string; score: string; house: string; date: string; hammer: number | null; dedup: string; data: Rec };

function scoreCondition(scores: string[]) {
  const plan = marketIndexScoreQueryPlan(scores);
  if (plan.unrestricted) return sql`1 = 1`;
  const clauses = [];
  if (plan.includeXfOrBelow) {
    clauses.push(sql`score REGEXP ${MARKET_INDEX_XF_OR_BELOW_SCORE_PATTERN}`);
  }
  if (plan.exactScores.length) {
    clauses.push(sql`score IN (${sql.join(plan.exactScores.map((score) => sql`${score}`), sql`, `)})`);
  }
  return clauses.length ? sql`(${sql.join(clauses, sql` OR `)})` : sql`1 = 0`;
}

function seedRows(): Row[] {
  const rows: Row[] = [];
  const push = (sub: string, variety: string, score: string, r: Rec) => rows.push({
    sub,
    variety,
    score,
    house: String(r.house || ""),
    date: String(r.date || ""),
    hammer: typeof r.hammer_hkd === "number" ? r.hammer_hkd : null,
    dedup: sub === "袁大頭8年"
      ? marketIndexRecordDedupKey(sub, score, r)
      : [r.date, r.house, r.lot, r.published_price, r.url].join("|"),
    data: r,
  });
  for (const [score, g] of Object.entries((dataY3 as any).grades)) for (const r of (g as any).records) push("袁大頭3年", /三角[圓圆]/.test((r.variety || "") + "|" + (r.title || "") + "|" + (r.title_zh || "")) ? "三角圓" : "普通版", score, r);
  for (const r of (dataVar as any).records) { const m = String(r.grade || "").match(/MS\d+\+?/); if (m) push("袁大頭3年", classifyYear3Variety(r), m[0], r); }
  for (const [score, g] of Object.entries((dataY8 as any).grades)) {
    for (const r of (g as any).records) {
      for (const variety of classifyYear8Varieties(r)) push("袁大頭8年", variety, score, r);
    }
  }
  for (const [score, g] of Object.entries((dataY9 as any).grades)) for (const r of (g as any).records) for (const variety of classifyYear9Varieties(r)) push("袁大頭9年", variety, score, r);  for (const [score, g] of Object.entries((dataY10 as any).grades)) for (const r of (g as any).records) for (const variety of classifyYear10Varieties(r)) push("袁大頭10年", variety, score, r); const others: [string, any][] = [];
  for (const [sub, d] of others) for (const [score, g] of Object.entries(d.grades)) for (const r of (g as any).records) push(sub, "", score, r);
  for (const [score, g] of Object.entries((dataSun as any).grades)) for (const r of (g as any).records) push("孫小頭", String(r.variety || "普通六角星"), score, r); const sunExtra: [string,string,string,string,number][] = [["S","2023-04","48309","AU58",216],["S","2023-04","48311","AU58",216],["S","2023-04","48312","AU58",216],["S","2023-04","48310","AU58",240],["S","2023-01","40818","AU58",360],["H","2022-12","36295","AU58",600],["S","2022-11","74404","AU58",288],["S","2023-04","48317","AU55",216],["S","2023-04","48314","AU55",216],["S","2023-04","48315","AU55",192],["H","2022-11","99129","AU55",204],["S","2023-04","48319","AU53",192],["S","2023-04","48325","AU50",408],["S","2022-11","74405","AU50",168],["S","2023-04","48324","AG3",192],["H","2022-12","35220","MS63",660],["H","2022-12","36251","MS63",2400],["H","2022-12","36252","MS63",900],["S","2022-10","52192","MS65+",8400],["S","2022-10","52193","MS65",4200],["S","2022-10","52194","MS65",3120],["S","2022-10","52199","MS64",1380],["S","2022-10","52204","MS64",1800],["S","2022-10","52195","MS64",1800],["S","2022-10","52205","MS64",1680],["S","2022-10","52198","MS64",2160],["S","2022-10","52197","MS64",1200],["S","2022-10","52196","MS64",1800],["S","2022-10","52207","MS64",1620],["S","2022-10","52200","MS64",1200],["S","2022-10","52206","MS64",1620],["S","2022-10","52201","MS64",1320],["S","2022-10","59001","MS63+",810],["S","2022-10","52208","MS63",2760],["S","2022-10","59014","MS63",690],["S","2022-10","52203","MS63",1440],["S","2022-10","59060","MS63",720],["S","2022-10","59002","MS63",660],["S","2022-10","59003","MS63",600],["S","2022-10","59059","MS63",780],["S","2022-10","59005","MS63",960],["S","2022-10","59056","MS63",720],["S","2022-10","59004","MS63",870],["S","2022-10","59013","MS63",720],["S","2022-10","59011","MS63",780],["S","2022-10","59057","MS63",720],["S","2022-10","59009","MS63",780],["S","2022-10","59008","MS63",900],["S","2022-10","59010","MS63",780],["S","2022-10","59058","MS63",900],["S","2022-10","59012","MS63",810],["S","2022-10","59015","MS63",720],["S","2022-10","59007","MS63",900],["S","2022-10","59006","MS63",840],["S","2022-10","59017","MS62+",552],["S","2022-10","59018","MS62+",504],["S","2022-10","59031","MS62",456],["S","2022-10","59029","MS62",480],["S","2022-10","59026","MS62",504],["S","2022-10","59038","MS62",456],["S","2022-10","59033","MS62",456],["S","2022-10","59032","MS62",456],["S","2022-10","59024","MS62",456],["S","2022-10","59037","MS62",720],["S","2022-10","59061","MS62",576],["S","2022-10","59040","MS62",480],["S","2022-10","59039","MS62",456],["S","2022-10","59030","MS62",456],["S","2022-10","59036","MS62",456],["S","2022-10","59020","MS62",480],["S","2022-10","59028","MS62",480],["S","2022-10","59034","MS62",456],["S","2022-10","59035","MS62",456],["S","2022-10","59022","MS62",456],["S","2022-10","59027","MS62",600],["S","2022-10","59062","MS62",480],["S","2022-10","59021","MS62",432],["S","2022-10","59025","MS62",480],["S","2022-10","59023","MS62",504],["H","2022-10","99155","MS62",408],["S","2022-10","59042","MS61",336],["S","2022-10","59050","AU58",264],["S","2022-10","59049","AU58",504],["S","2022-10","59051","AU58",660],["S","2022-10","59048","AU58",216],["S","2022-10","59053","AU55",408],["S","2022-10","59063","AU50",216],["S","2022-10","59055","VF35",264],["H","2022-07","36233","MS63+",1050],["H","2022-07","35261","MS63",960],["H","2022-07","36239","MS63",840],["H","2022-07","36237","MS63",900],["H","2022-07","36238","MS63",1020],["H","2022-07","36254","AU55",204],["S","2022-05","51153","MS67",48000],["S","2022-05","54176","MS65",6000],["S","2022-05","54175","MS65",5040],["S","2022-05","54173","MS65",4800],["S","2022-05","54177","MS65",5040],["S","2022-05","54174","MS65",5040],["S","2022-05","54178","MS64+",2640],["S","2022-05","54184","MS64",1980],["S","2022-05","54183","MS64",1740],["S","2022-05","54182","MS64",1920],["S","2022-05","54186","MS64",1980],["S","2022-05","54180","MS64",1860],["S","2022-05","54181","MS64",1800],["S","2022-05","54179","MS64",1920],["S","2022-05","61001","MS63+",1440],["S","2022-05","61002","MS63+",1200],["S","2022-05","61010","MS63",960],["S","2022-05","61007","MS63",1020],["S","2022-05","61008","MS63",990],["S","2022-05","61009","MS63",1020],["S","2022-05","61006","MS63",1020],["S","2022-05","61005","MS63",1080],["S","2022-05","61018","MS62",600],["S","2022-05","61015","MS62",1020],["S","2022-05","61032","MS62",630],["S","2022-05","61016","MS62",600],["S","2022-05","61026","MS62",600],["S","2022-05","61013","MS62",600],["S","2022-05","61021","MS62",660],["S","2022-05","61029","MS62",660],["S","2022-05","61030","MS62",690],["S","2022-05","61025","MS62",660],["S","2022-05","61024","MS62",690],["S","2022-05","61028","MS62",630],["S","2022-05","61027","MS62",900],["S","2022-05","61022","MS62",630],["S","2022-05","61017","MS62",720],["S","2022-05","61019","MS62",600],["S","2022-05","61014","MS62",660],["S","2022-05","61031","MS62",660],["S","2022-05","61034","MS62",600],["S","2022-05","61033","MS62",600],["S","2022-05","61020","MS62",720],["S","2022-05","61023","MS62",660],["S","2022-05","61041","MS61",456],["S","2022-05","61049","MS61",552],["S","2022-05","61042","MS61",528],["S","2022-05","61048","MS61",552],["S","2022-05","61040","MS61",456],["S","2022-05","61047","MS61",480],["S","2022-05","61044","MS61",432],["S","2022-05","61046","MS61",432],["S","2022-05","61043","MS61",456],["S","2022-05","61045","MS61",480]]; for (const [h,date,lot,grade,price] of sunExtra) push("孫小頭","普通六角星",grade.replace("+",""),{house:h==="S"?"Stack's Bowers":"Heritage",date,lot,grade,variety:"普通六角星",published_price:"US$"+price+"含佣20%",hammer_hkd:price*6.5,url:"https://www.pcgs.com/auctionprices/details/1927-y-318a-lm-49-k-608-ms/116601",note:"含佣除1.2反推落槌 USD1=HKD7.8"}); const sunOld: [string,string,string,string,number,number][] = [["S","2020-05","41607","MS65",5280,1.2],["S","2020-05","43612","MS64",1020,1.2],["S","2020-05","43611","MS64",1020,1.2],["S","2020-05","43613","MS63+",720,1.2],["S","2020-05","43616","MS63",720,1.2],["S","2020-05","43617","MS63",660,1.2],["S","2020-05","43614","MS63",780,1.2],["S","2020-05","43615","MS63",1260,1.2],["S","2020-05","43618","MS63",780,1.2],["S","2020-05","43621","MS62",840,1.2],["S","2020-05","43622","MS61",240,1.2],["H","2020-01","61240","AU58",186,1.2],["H","2019-12","63221","MS63",468,1.2],["H","2019-08","65229","AU58",138,1.2],["S","2019-08","52167","MS66+",10200,1.2],["S","2019-08","52170","MS64",720,1.2],["S","2019-08","53482","MS62",228,1.2],["S","2019-08","53481","MS62",216,1.2],["H","2019-07","64225","MS63",336,1.2],["H","2019-06","31056","MS64",900,1.2],["S","2019-03","60525","MS64",870,1.2],["S","2019-03","60524","MS64",660,1.2],["S","2019-03","63419","MS63+",456,1.2],["S","2019-03","63422","MS63",336,1.2],["S","2019-03","63423","MS63",360,1.2],["S","2019-03","63424","MS63",360,1.2],["S","2019-03","63421","MS63",384,1.2],["S","2019-03","63428","MS62",336,1.2],["S","2019-03","63427","MS62",240,1.2],["S","2019-03","63426","MS62",552,1.2],["S","2019-03","63429","MS62",204,1.2],["S","2019-03","63431","MS61",240,1.2],["H","2019-03","62155","MS64",690,1.2],["H","2019-01","30211","MS65+",2640,1.2],["S","2018-10","72097","MS63",312,1.2],["S","2018-08","60393","MS65+",2880,1.2],["S","2018-08","60392","MS65+",2880,1.2],["S","2018-08","60394","MS65",1560,1.2],["S","2018-08","60395","MS64",576,1.2],["S","2018-08","63275","MS62",264,1.2],["H","2018-06","31186","AU55",264,1.2],["S","2018-04","53303","MS64",780,1.2],["S","2018-04","53301","MS64",660,1.2],["S","2018-04","53300","MS64",1320,1.2],["S","2018-04","53304","MS63+",456,1.2],["S","2018-04","53305","MS63",360,1.2],["S","2018-04","53308","MS62",216,1.2],["S","2018-04","53309","MS61",180,1.2],["H","2017-12","37161","MS66",5040,1.2],["H","2017-12","37162","MS65",2040,1.2],["H","2017-12","38135","MS64",660,1.2],["H","2017-12","38137","MS64",660,1.2],["H","2017-12","38138","MS63",336,1.2],["H","2017-12","38146","VF35",312,1.2],["S","2017-08","60116","MS65",2280,1.2],["S","2017-04","72057","MS65",2151,1.195],["S","2017-04","72058","MS64",956,1.195],["H","2016-12","37169","MS65+",3107,1.195],["H","2016-12","38117","MS64+",598,1.195],["H","2016-12","38118","MS64",502,1.195],["H","2016-12","38120","MS63",227,1.195],["S","2016-08","62068","MS64",550,1.195],["S","2016-08","62069","MS64",598,1.195],["S","2016-08","63013","MS63",311,1.195],["S","2016-04","80031","MS64+",1793,1.195],["S","2016-04","80032","MS64",502,1.195],["S","2016-04","80035","MS64",837,1.195],["S","2016-04","80033","MS64",574,1.195],["S","2016-04","80034","MS64",1135,1.195],["S","2016-04","83016","MS63",263,1.195],["H","2015-12","29187","MS66",5497,1.195],["H","2015-12","29586","MS65",1315,1.195],["S","2015-12","60040","MS65",1434,1.195],["S","2015-12","60039","MS65",2629,1.195],["S","2015-12","62029","MS63",508,1.195],["S","2015-08","52059","MS64+",956,1.195],["S","2015-08","52060","MS64",956,1.195],["S","2015-04","10333","MS65",2629,1.195],["S","2015-04","10331","MS65",1613,1.195],["S","2015-04","10332","MS65",1792,1.195],["S","2015-04","10337","MS64",1075,1.195],["S","2015-04","10335","MS64",776,1.195],["S","2015-04","10336","MS64",537,1.195],["S","2014-12","32049","MS65",1673,1.195],["S","2014-12","32048","MS65",1673,1.195],["S","2014-12","40041","MS63",806,1.195],["S","2014-12","40042","MS63",310,1.195],["S","2014-12","40043","MS63",310,1.195],["S","2014-08","41060","MS66",5975,1.195],["S","2013-08","1009","MS65",1852,1.195],["S","2013-08","501","MS64",1494,1.195],["S","2013-08","502","MS63",478,1.195],["S","2012-04","40017","MS65",2300,1.195],["S","2012-04","40016","MS64",1035,1.195],["S","2011-12","2065","MS64",1495,1.195],["S","2011-12","2066","MS63",661,1.195]]; for (const [h,date,lot,grade,price,div] of sunOld) push("孫小頭","普通六角星",grade.replace("+",""),{house:h==="S"?"Stack's Bowers":"Heritage",date,lot,grade,variety:"普通六角星",published_price:"US$"+price+"含佣",hammer_hkd:Math.round(price/div*7.8),url:"https://www.pcgs.com/auctionprices/details/1927-y-318a-lm-49-k-608-ms/116601",note:"含佣除"+div+"反推落槌 USD1=HKD7.8"}); const yOld:any[]=[["袁大頭3年","普通版","https://www.pcgs.com/auctionprices/details/1914-y-329-lm-63-ms/506925",[["S","2015-12","62011","MS63",717,1.195],["S","2015-12","62013","MS63",657,1.195],["H","2015-09","29517","MS64",881,1.175],["S","2015-08","52067","MS65",3107,1.195],["S","2015-08","52069","MS64",1434,1.195],["S","2015-08","52068","MS64",2629,1.195],["S","2015-08","52070","MS64",1076,1.195],["S","2015-08","52073","MS64",896,1.195],["H","2015-04","31908","MS64",1057,1.175],["S","2015-04","10353","MS65",4331,1.195],["S","2015-04","10348","MS65",3883,1.195],["S","2015-04","10349","MS64",1135,1.195],["S","2015-04","10350","MS64",1135,1.195],["S","2015-04","10354","MS64",1792,1.195],["S","2015-04","10362","MS64",1792,1.195],["S","2015-04","10355","MS64",1434,1.195],["S","2015-04","14024","MS62",346,1.195],["S","2014-12","32061","MS65",3107,1.195],["S","2014-12","32062","MS65",2987,1.195],["S","2014-12","40019","MS63",419,1.195],["S","2014-12","40020","MS63",525,1.195],["S","2014-12","40022","MS62",358,1.195],["S","2014-12","40023","MS62",298,1.195],["S","2014-12","40024","MS61",185,1.195],["S","2014-08","41076","MS64",2509,1.195],["S","2014-08","41075","MS64",1314,1.195],["S","2014-08","41077","MS64",1254,1.195],["S","2014-08","41078","MS64",1015,1.195],["S","2014-08","50042","MS63",394,1.195],["S","2014-08","50045","MS62",251,1.195],["S","2014-08","50044","MS62",323,1.195],["北京保利","2014-06","11883","MS61",276,1.15],["中國嘉德","2014-05","849","MS63",516,1.15],["北京誠軒","2014-05","2121","MS66",12914,1.15],["北京誠軒","2014-05","2115","MS64",830,1.15],["北京誠軒","2014-05","2116","MS64",1199,1.15],["北京誠軒","2014-05","2113","MS64",1568,1.15],["北京誠軒","2014-05","2114","MS63+",1015,1.15],["S","2014-04","31088","MS66",14340,1.195],["S","2014-04","31089","MS66",8066,1.195],["S","2014-04","31094","MS65",2629,1.195],["S","2014-04","31092","MS65",7469,1.195],["S","2014-04","31093","MS65",2749,1.195],["S","2014-04","31091","MS65",2988,1.195],["S","2014-04","31090","MS65",3346,1.195],["S","2014-04","31101","MS64",1315,1.195],["S","2014-04","31103","MS64",1554,1.195],["S","2014-04","31099","MS64",1255,1.195],["S","2014-04","31095","MS64",2629,1.195],["S","2014-04","31096","MS64",2390,1.195],["S","2014-04","31097","MS64",1315,1.195],["S","2014-04","31104","MS64",1315,1.195],["S","2014-04","31098","MS64",1434,1.195],["S","2014-04","31100","MS64",1554,1.195],["S","2014-04","31102","MS64",1434,1.195],["S","2014-04","31105","MS63",538,1.195],["S","2014-04","31106","MS63",538,1.195],["S","2014-04","40059","MS63",454,1.195],["S","2014-04","31107","MS63",508,1.195],["S","2014-04","40061","MS62",323,1.195],["S","2014-04","40063","MS61",209,1.195],["S","2014-04","40065","MS61",221,1.195],["S","2014-04","40064","MS61",209,1.195],["S","2014-04","40066","MS60",185,1.195],["S","2014-04","31110","AU58",717,1.195],["S","2014-04","40067","AU58",161,1.195],["S","2014-04","31111","AU55",866,1.195],["H","2014-01","27722","MS63",411,1.175],["H","2013-09","24223","MS65",3290,1.175],["H","2013-09","24221","MS64+",1233,1.175],["S","2013-08","51085","MS64+",2151,1.195],["S","2013-08","51086","MS64+",2509,1.195],["S","2013-08","51087","MS64",1135,1.195],["S","2013-08","51088","MS63",597,1.195],["S","2013-08","51089","MS63",537,1.195],["S","2012-02","20176","MS66",14340,1.195],["S","2012-02","20177","MS66",15535,1.195],["S","2012-02","20181","MS65",5975,1.195],["S","2012-02","20185","MS64",1793,1.195],["H","2011-09","23954","MS62",690,1.15],["H","2011-04","23468","MS64",2185,1.15]]],["袁大頭8年","普通版","https://www.pcgs.com/auctionprices/details/1919-lm-76-ms/568446",[["S","2022-10","52291","AU55",3600,1.2],["S","2022-10","52300","XF45",1800,1.2],["S","2022-10","52302","XF40",2040,1.2],["S","2022-10","52304","VF35",1080,1.2],["S","2022-05","54285","MS61",9000,1.2],["S","2022-05","54297","XF45",3600,1.2],["S","2022-05","54296","XF45",4080,1.2],["S","2022-05","61370","VF35",1500,1.2],["S","2022-05","61373","VF25",990,1.2],["H","2021-12","35222","XF45",4560,1.2],["H","2021-12","35224","XF45",4080,1.2],["S","2021-12","42218","XF45",3840,1.2],["S","2021-10","25341","XF40",1980,1.2],["S","2021-10","25342","XF40",1560,1.2],["H","2021-06","38294","XF45",3120,1.2],["H","2021-06","38295","XF40",1920,1.2],["H","2021-06","39225","VF25",1020,1.2],["S","2021-04","52335","AU55",3840,1.2],["S","2021-04","52337","AU53",3840,1.2],["S","2021-04","52339","AU50",3600,1.2],["S","2021-04","54517","VF30",960,1.2],["S","2020-10","41388","AU58",6000,1.2],["S","2020-10","41391","AU53",1680,1.2],["S","2020-10","45885","XF40",1140,1.2],["S","2020-10","45884","XF40",1050,1.2],["S","2020-05","41507","MS64",26400,1.2],["S","2019-08","52247","AU55",1320,1.2],["H","2019-06","30142","MS61",3840,1.2],["S","2019-03","60606","AU55",1560,1.2],["S","2018-08","60430","AU58",1320,1.2],["S","2018-08","60432","AU55",840,1.2],["S","2018-08","60431","AU55",1050,1.2],["S","2018-08","60434","AU53",780,1.2]]],["袁大頭9年","海南版 Hainan","https://www.pcgs.com/auctionprices",[["H","2021-06","38299","MS63",7200,1.2],["H","2021-06","38300","MS62",4200,1.2],["H","2021-06","38301","AU58",1800,1.2],["S","2020-10","41402","MS61",2640,1.2],["S","2020-10","41403","AU58",1680,1.2],["S","2020-10","41404","AU55",1320,1.2],["S","2019-08","52258","MS62",3600,1.2],["S","2019-08","52259","AU58",1440,1.2],["S","2019-03","60618","AU55",1080,1.2],["S","2018-08","60444","AU58",960,1.2],["S","2018-08","60445","AU55",720,1.2]]],["袁大頭10年","標準版","https://www.pcgs.com/auctionprices/details/1921-lm-79-ms/568448",[["H","2021-06","39243","MS62",1320,1.2],["S","2021-04","52387","MS64",9600,1.2],["S","2021-04","52389","MS63+",2880,1.2],["S","2021-04","52388","MS63+",2640,1.2],["S","2021-04","52390","MS63",2040,1.2],["S","2021-04","54545","MS62",1560,1.2],["H","2020-12","30215","MS64",4560,1.2],["S","2020-10","41423","MS64",2400,1.2],["S","2020-10","41422","MS64",2640,1.2],["S","2020-10","41426","MS63+",3360,1.2],["S","2020-10","41424","MS63+",4560,1.2],["S","2020-10","41425","MS63+",1560,1.2],["S","2020-10","45925","MS62",780,1.2],["S","2020-10","45931","MS61",3600,1.2],["S","2020-10","45933","MS61",660,1.2],["S","2020-10","45937","AU58",312,1.2],["S","2020-05","41545","MS65",7200,1.2],["S","2020-05","41549","MS64",2040,1.2],["S","2020-05","41557","MS63+",1500,1.2],["S","2020-05","41556","MS63+",1260,1.2],["S","2020-05","43592","XF40",480,1.2],["S","2019-03","60629","MS64",1140,1.2],["S","2019-03","60630","MS63+",960,1.2],["S","2019-03","60631","MS63+",690,1.2],["S","2019-03","60632","MS63",840,1.2],["S","2018-08","60454","MS64",1200,1.2],["S","2018-08","63304","MS63",504,1.2],["S","2018-08","63306","MS62",336,1.2],["S","2018-08","63305","MS62",336,1.2],["S","2018-08","63308","MS61",288,1.2],["S","2018-08","63309","MS61",264,1.2],["S","2018-08","63307","MS61",264,1.2],["S","2018-04","53365","MS63",576,1.2],["S","2018-04","53366","MS63",576,1.2],["S","2017-08","60151","MS64+",1920,1.195]]]];for(const[sub,variety,url,list]of yOld)for(const[hc,date,lot,grade,price,div]of list)push(sub,variety,String(grade).replace("+",""),{house:hc==="S"?"Stack's Bowers":hc==="H"?"Heritage":hc,date,lot,grade,variety,published_price:"US$"+price+"含佣",hammer_hkd:Math.round(price/div*7.8),url,note:"含佣除"+div+"反推落槌 USD1=HKD7.8"});return rows;
}
let ensured = false; let ensuring: Promise<void> | null = null;
async function ensureRecordsTable(db: any) {
  if (ensured) return;
  if (ensuring) return ensuring;
  ensuring = (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS market_index_records (id INT AUTO_INCREMENT PRIMARY KEY, category VARCHAR(32) NOT NULL, sub VARCHAR(64) NOT NULL, variety VARCHAR(64) NOT NULL DEFAULT '', score VARCHAR(16) NOT NULL, rating VARCHAR(16) NOT NULL DEFAULT 'PCGS', house VARCHAR(128) NOT NULL, record_date VARCHAR(16) NOT NULL, hammer_hkd INT NULL, dedup_key VARCHAR(512) NOT NULL, data JSON NOT NULL, UNIQUE KEY uq_mir_seed (sub, variety, score, dedup_key), KEY idx_mir_query (category, sub, score, rating))`);
  const rows = seedRows();
  const values = rows.map((r) => sql`(${"機制幣"}, ${r.sub}, ${r.variety}, ${r.score}, ${"PCGS"}, ${r.house}, ${r.date}, ${r.hammer}, ${r.dedup}, ${JSON.stringify(r.data)})`);
  await db.execute(sql`INSERT INTO market_index_records (category, sub, variety, score, rating, house, record_date, hammer_hkd, dedup_key, data) VALUES ${sql.join(values, sql`, `)} ON DUPLICATE KEY UPDATE house = VALUES(house), record_date = VALUES(record_date), hammer_hkd = VALUES(hammer_hkd), data = VALUES(data)`);
  const keys = rows.map((r) => sql`(${r.sub}, ${r.variety}, ${r.score}, ${r.dedup})`);
  await db.execute(sql`DELETE FROM market_index_records WHERE (sub, variety, score, dedup_key) NOT IN (${sql.join(keys, sql`, `)})`);
  })();
  try { await ensuring; ensured = true; } finally { ensuring = null; }
}
export async function queryMarketIndexRecords(input: { category: string; sub: string; varieties: string[]; score: string; ratings: string[]; houses: string[] }) {
  const db: any = await getDb(); if (!db) throw new Error("資料庫未連接");
  await ensureRecordsTable(db);
  const conds: any[] = [sql`category = ${input.category}`, sql`sub = ${input.sub}`, scoreCondition([input.score])];
  if (input.sub === "袁大頭3年" || input.sub === "袁大頭8年") {
    if (input.varieties.length) conds.push(sql`variety IN (${sql.join(input.varieties.map((v) => sql`${v}`), sql`, `)})`);
    else conds.push(sql`1 = 0`);
  } else if (input.varieties.length) {
    conds.push(sql`variety IN (${sql.join(input.varieties.map((v) => sql`${v}`), sql`, `)})`);
  }
  if (input.ratings.length) conds.push(sql`rating IN (${sql.join(input.ratings.map((v) => sql`${v}`), sql`, `)})`); else conds.push(sql`1 = 0`);
  const houses = input.houses.filter((h) => h !== "全部");
  if (houses.length) conds.push(sql`(${sql.join(houses.map((h) => sql`house LIKE ${"%" + h + "%"}`), sql` OR `)})`);
  const where = sql.join(conds, sql` AND `);
  const [rows]: any = await db.execute(sql`SELECT data FROM market_index_records WHERE id IN (SELECT MIN(id) FROM market_index_records WHERE ${where} GROUP BY dedup_key) ORDER BY record_date DESC, id ASC`);
  const [cnt]: any = await db.execute(sql`SELECT COUNT(*) AS c FROM market_index_records`);
  const baseConds = conds.slice(0, input.varieties.length ? 4 : 3).concat(input.ratings.length ? [sql`rating IN (${sql.join(input.ratings.map((v) => sql`${v}`), sql`, `)})`] : [sql`1 = 0`]);
  const [allRows]: any = await db.execute(sql`SELECT data FROM market_index_records WHERE id IN (SELECT MIN(id) FROM market_index_records WHERE ${sql.join(baseConds, sql` AND `)} GROUP BY dedup_key)`);
  const byYear: Record<string, number[]> = {};
  for (const r of allRows as any[]) { const d = typeof r.data === "string" ? JSON.parse(r.data) : r.data; const y = String(d.date || "").slice(0, 4); if (y && typeof d.hammer_hkd === "number") (byYear[y] ||= []).push(d.hammer_hkd); }
  const years = Object.keys(byYear).sort(); const baseAvg = years.length ? byYear[years[0]].reduce((a, b) => a + b, 0) / byYear[years[0]].length : 0;
  const yearly: Record<string, any> = {}; for (const y of years) { const avg = Math.round(byYear[y].reduce((a, b) => a + b, 0) / byYear[y].length); yearly[y] = { avg_hkd: avg, index: baseAvg ? Math.round(avg / baseAvg * 100) : 100, count: byYear[y].length }; }
  return { records: (rows as any[]).map((r) => (typeof r.data === "string" ? JSON.parse(r.data) : r.data)), tableTotal: Number(cnt[0]?.c ?? 0), yearly };
}

export type FavoriteSummaryQuery = {
  id: string;
  filters: {
    categories: string[];
    subVarieties: string[];
    year3Varieties: string[];
    year8Varieties?: string[];
    ratings: string[];
    scores: string[];
  };
};

export async function queryMarketIndexFavoriteSummaries(queries: FavoriteSummaryQuery[]) {
  if (!queries.length) return [];
  const db: any = await getDb();
  if (!db) throw new Error("資料庫未連接");
  await ensureRecordsTable(db);

  const summaries = [];
  for (const query of queries) {
    const { filters } = query;
    const subFilters = filters.subVarieties.map((sub) => {
      if (sub === "袁大頭3年") {
        if (!filters.year3Varieties.length) return sql`1 = 0`;
        return sql`(sub = ${sub} AND variety IN (${sql.join(filters.year3Varieties.map((value) => sql`${value}`), sql`, `)}))`;
      }
      if (sub === "袁大頭8年") {
        const year8Varieties = filters.year8Varieties ?? [];
        if (!year8Varieties.length) return sql`1 = 0`;
        return sql`(sub = ${sub} AND variety IN (${sql.join(year8Varieties.map((value) => sql`${value}`), sql`, `)}))`;
      }
      return sql`(sub = ${sub} AND variety = '')`;
    });
    const categoryFilter = filters.categories.length
      ? sql`category IN (${sql.join(filters.categories.map((value) => sql`${value}`), sql`, `)})`
      : sql`1 = 0`;
    const ratingFilter = filters.ratings.length
      ? sql`rating IN (${sql.join(filters.ratings.map((value) => sql`${value}`), sql`, `)})`
      : sql`1 = 0`;
    const scoreFilter = scoreCondition(filters.scores);
    const subFilter = subFilters.length ? sql`(${sql.join(subFilters, sql` OR `)})` : sql`1 = 0`;
    const [rows]: any = await db.execute(sql`
      SELECT dedup_key, record_date
      FROM market_index_records
      WHERE ${categoryFilter} AND ${ratingFilter} AND ${scoreFilter} AND ${subFilter}
      GROUP BY dedup_key, record_date
    `);
    const uniqueRows = new Map<string, string>();
    for (const row of (rows ?? []) as Array<{ dedup_key: string; record_date: string | null }>) {
      const key = String(row.dedup_key ?? "");
      if (!key || uniqueRows.has(key)) continue;
      uniqueRows.set(key, String(row.record_date ?? ""));
    }
    const validDates = Array.from(uniqueRows.values())
      .filter((date) => date && Number.isFinite(Date.parse(date)))
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    summaries.push({
      id: query.id,
      count: uniqueRows.size,
      latestDate: validDates.at(-1) ?? null,
    });
  }
  return summaries;
}
