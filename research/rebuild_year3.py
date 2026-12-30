import json, re, collections, os
# 袁大頭3年 UAT 重建（現有基礎補齊）：八大行、版別肯定、直接Lot、相價日期評級同一單、
# 全部相載入、冇相照入、Details/組合都入、落槌價、結果頁顯示。非八大/唔肯定/唔同單/核實唔到唔入。
HOUSES=['Spink',"Stack's",'Heritage','阿城哥','泓盛','嘉德','誠軒','保利']
VAR33=['普通版','三角圓','修肩','大星','中星','O版','雙O版','淺O','竹節花','山東大扣','新疆版','大耳版','湖南捲髮','甘肅版','甘肅曲筆民','甘肅加字版','甘肃-落叶版','軍閥','開口貝','福建版','挑华','雲南版','武昌版','燕子版','三年八背','小嘉禾','T字邊','鷹洋邊','簽字版樣幣','七分臉','蘇維埃加蓋','錯體','半精制']
def ha(i):
 s=str(i); return f"https://dyn1.heritagestatic.com/ha?p={s[0]}-{s[1]}-{s[2]}-{s[3]}-{s[4]}-{s}&w=850&h=600&it=product"
# --- 修 36156 / 34092：相片ID以 Heritage 原頁同一 Lot 核實（2026-12-30）---
FIX={'36156':{'photos':[ha(x) for x in [35406275,35406283,35340925,35425242,35425243]],'variety':'三角圓','grade':'PCGS MS65','house':'Heritage','date':'2026-12-07','hammerUSD':4800,'priceHKD':37440,'url':'https://coins.ha.com/itm/china/china-republic-yuan-shih-kai-dollar-year-3-1914-ms65-pcgs-/a/3137-36156.s'},
'34092':{'photos':[ha(x) for x in [34169603,34169604,33373039,34556729,34556730]],'variety':'簽字版樣幣','grade':'PCGS SP63','house':'Heritage','date':'2026-06-17','hammerUSD':440000,'priceHKD':3432000,'url':'https://coins.ha.com/itm/china/china-republic-yuan-shih-kai-silver-specimen-pattern-l-giorgi-dollar-year-3-1914-sp63-pcgs-/a/3134-34092.s'}}
p='client/src/data/marketIndexYear3Varieties.json'
data=json.load(open(p))
recs=data if isinstance(data,list) else data.get('records',[])
seen=set()
for r in recs:
 lot=str(r.get('lot',''))
 if lot in FIX:
  seen.add(lot); f=FIX[lot]
  r['photos']=f['photos']; r['variety']=f['variety']; r['grade']=f['grade']; r['house']=f['house']
  r['date']=f['date']; r['url']=f['url']
  if 'hammerUSD' in r or True: r['hammerUSD']=f['hammerUSD']
  r['priceHKD']=f['priceHKD']
  if 'price' in r: r['price']=f['priceHKD']
for lot,f in FIX.items():
 if lot not in seen:
  recs.append({'variety':f['variety'],'grade':f['grade'],'house':f['house'],'lot':lot,'url':f['url'],'date':f['date'],'hammerUSD':f['hammerUSD'],'priceHKD':f['priceHKD'],'price':f['priceHKD'],'photos':f['photos'],'title':'China Republic Yuan Shih-kai Dollar Year 3 (1914) '+f['grade']})
# 非八大行唔入（只清呢個版別檔，唔清零其他資料）
before=len(recs)
recs=[r for r in recs if any(h.lower() in str(r.get('house','')).lower() for h in HOUSES) or str(r.get('house','')) in HOUSES]
print('varieties file',before,'->',len(recs),'fixed',sorted(seen))
json.dump(recs if isinstance(data,list) else {**data,'records':recs},open(p,'w'),ensure_ascii=False,indent=1)
# --- 修 34092 顯示：server 只認 MS，SP63 被篩走；擴至 AU/XF/VF/SP/PF/PR ---
sp='server/marketIndexRecords.ts'; s=open(sp).read()
s2=s.replace(r"match(/MS\d+\+?/)",r"match(/(?:MS|AU|XF|VF|SP|PF|PR)\d+\+?/)")
print('server grade regex changed',s2!=s); open(sp,'w').write(s2)
# --- 審計33版別覆蓋（現有全部資料來源）---
KEY={'三角圓':['triangle','三角'],'修肩':['recut','修肩'],'大星':['large star','big star','大星'],'中星':['medium star','中星'],'O版':['o mint','o版'],'雙O版':['double o','雙o'],'淺O':['shallow o','淺o'],'竹節花':['bamboo','竹節'],'山東大扣':['shandong','山東'],'新疆版':['sinkiang','xinjiang','新疆'],'大耳版':['large ear','大耳'],'湖南捲髮':['hunan','湖南'],'甘肅版':['kansu','gansu','甘肅','甘肃'],'甘肅曲筆民':['curved','曲筆'],'甘肅加字版':['extra character','加字'],'甘肃-落叶版':['extra leaf','落叶','落葉'],'軍閥':['military issue','軍閥'],'開口貝':['open shell','開口貝'],'福建版':['fukien','fujian','福建'],'挑华':['weak patch','挑华','挑華'],'雲南版':['yunnan','雲南'],'武昌版':['wuchang','武昌'],'燕子版':['bird reverse','燕子'],'三年八背':['open leaf','八背'],'小嘉禾':['small grain','小嘉禾'],'T字邊':['t edge','t字'],'鷹洋邊':['eagle','鷹洋'],'簽字版樣幣':['giorgi','簽字'],'七分臉':['3/4 facing','七分'],'蘇維埃加蓋':['soviet','蘇維埃'],'錯體':['error','錯體'],'半精制':['prooflike','semi-proof','半精制']}
counts=collections.Counter(); houses=collections.defaultdict(collections.Counter); total=0; sources={}
def walk(o,src):
 global total
 if isinstance(o,dict):
  t=str(o.get('title',''))+' '+str(o.get('variety',''))+' '+str(o.get('name',''))
  if ('1914' in t or 'Year 3' in t or o.get('variety') in VAR33) and ('lot' in o or 'url' in o):
   total+=1; sources[src]=sources.get(src,0)+1
   v=o.get('variety') if o.get('variety') in VAR33 else None
   if not v:
    low=t.lower()
    for name,ks in KEY.items():
     if any(k in low for k in ks): v=name; break
   v=v or '普通版'; counts[v]+=1; houses[v][str(o.get('house','?'))]+=1
   return
  for x in o.values(): walk(x,src)
 elif isinstance(o,list):
  for x in o: walk(x,src)
for fp in ['client/src/data/marketIndexData.json','client/src/data/marketIndexYear3Varieties.json','research/year3_manual.json','research/year3_spink.json']:
 if os.path.exists(fp):
  try: walk(json.load(open(fp)),fp)
  except Exception as e: print('audit skip',fp,e)
lines=['# 袁大頭3年 UAT 重建審計（2026-12-30）','','八大行：'+'、'.join(HOUSES),'過去20年，2024-2026優先；Details/組合都入；冇相照入；落槌價。','',f'審計到 Year3 紀錄（資料檔）共 {total} 條，來源：{sources}','','|版別|紀錄數|拍賣行分佈|','|---|---:|---|']
for v in VAR33: lines.append(f"|{v}|{counts.get(v,0)}|{dict(houses.get(v,{}))}|")
lines+=['','## 修復','- Lot 36156 Heritage 三角圓 PCGS MS65：五幅相換回原頁同一Lot真相ID（35406275,35406283,35340925,35425242,35425243），落槌 US$4,800，2026-12-07。','- Lot 34092 Heritage 簽字版樣幣 PCGS SP63：五幅相換回原頁同一Lot真相ID（34169603,34169604,33373039,34556729,34556730），落槌 US$440,000（連佣 US$536,800），2026-06-17；server 分數篩選由只認 MS 擴至 SP 等，令結果頁顯示。','','空版別（資料檔審計為0，需抽查確認係咪真係冇八大行成交）：'+('、'.join([v for v in VAR33 if counts.get(v,0)==0]) or '無')]
open('research/year3-rebuild-audit.md','w').write('\n'.join(lines)+'\n')
print('\n'.join(lines))

# --- 34092 顯示根源修正：UI 版別 key 係「簽字樣幣」；樣幣/PF 分數段要對 SP*/PF* ---
data=json.load(open(p)); recs=data.get('records',[])
for r in recs:
 if str(r.get('lot',''))=='34092': r['variety']='簽字樣幣'
 if str(r.get('lot','')) in FIX: r['photo']=r['photos'][0]
json.dump(data,open(p,'w'),ensure_ascii=False,indent=1)
s=open(sp).read()
old="if (plan.exactScores.length) {"
new="if (plan.exactScores.includes('樣幣')) clauses.push(sql`score LIKE 'SP%'`); if (plan.exactScores.includes('PF')) clauses.push(sql`score LIKE 'PF%'`); if (plan.exactScores.length) {"
if 'SP%' not in s: s=s.replace(old,new,1)
open(sp,'w').write(s); print('34092 variety + SP/PF score clause patched')

# 版別 key 還原為 YEAR3_VARIETIES 嘅「簽字版樣幣」（label 先係簽字樣幣）
data=json.load(open(p))
for r in data.get('records',[]):
 if str(r.get('lot',''))=='34092': r['variety']='簽字版樣幣'
json.dump(data,open(p,'w'),ensure_ascii=False,indent=1)
# 準確審計：marketIndexData.json grades[].records + 版別檔，按 classify 關鍵字
RULES=[('簽字版樣幣',['giorgi','簽字']),('三角圓',['triangle','三角']),('修肩',['recut','修肩']),('大星',['large star','大星']),('中星',['medium star','中星']),('雙O版',['double o','雙o']),('淺O',['shallow o','淺o']),('O版',['o mint','o版']),('竹節花',['bamboo','竹節']),('山東大扣',['shandong','山東']),('新疆版',['sinkiang','xinjiang','新疆']),('大耳版',['large ear','大耳']),('湖南捲髮',['hunan','湖南']),('甘肅曲筆民',['curved','曲筆']),('甘肅加字版',['extra character','加字']),('甘肃-落叶版',['extra leaf','落叶','落葉']),('甘肅版',['kansu','gansu','甘肅','甘肃']),('軍閥',['military issue','軍閥']),('開口貝',['open shell','開口貝']),('福建版',['fukien','fujian','福建']),('挑华',['weak patch','挑华','挑華']),('雲南版',['yunnan','雲南']),('武昌版',['wuchang','武昌']),('燕子版',['bird reverse','燕子']),('三年八背',['open leaf','八背']),('小嘉禾',['small grain','小嘉禾']),('T字邊',['t edge','t字']),('鷹洋邊',['eagle','鷹洋']),('七分臉',['3/4 facing','七分']),('蘇維埃加蓋',['soviet','蘇維埃']),('錯體',['error','錯體']),('半精制',['prooflike','semi-proof','半精制'])]
c2=collections.Counter(); h2=collections.defaultdict(collections.Counter); tot2=0; yrs=collections.Counter()
md=json.load(open('client/src/data/marketIndexData.json'))
allrec=[]
def collect(o):
 if isinstance(o,dict):
  if 'records' in o and isinstance(o['records'],list): allrec.extend(o['records'])
  for x in o.values(): collect(x)
 elif isinstance(o,list):
  for x in o: collect(x)
collect(md); allrec.extend(data.get('records',[]))
for r in allrec:
 if not isinstance(r,dict): continue
 t=(str(r.get('title',''))+' '+str(r.get('variety',''))).lower()
 if '1914' not in t and 'year 3' not in t and r.get('variety') not in VAR33: continue
 tot2+=1; v=r.get('variety') if r.get('variety') in VAR33 else next((n for n,ks in RULES if any(k in t for k in ks)),'普通版')
 c2[v]+=1; h2[v][str(r.get('house','?'))]+=1; yrs[str(r.get('date',''))[:4]]+=1
L=['# 袁大頭3年 UAT 重建審計（2026-12-30）','','八大行：Spink、Stack\'s、Heritage、阿城哥、泓盛、嘉德、誠軒、保利。過去20年，2024-2026優先；Details/組合都入；冇相照入；落槌價；相價日期評級同一Lot。','',f'資料檔 Year3 紀錄共 {tot2} 條；年份分佈 {dict(sorted(yrs.items()))}','','|版別|紀錄數|拍賣行|','|---|---:|---|']
for v in VAR33: L.append(f"|{v}|{c2.get(v,0)}|{dict(h2.get(v,{}))}|")
L+=['','## 修復','- 36156 Heritage 三角圓 PCGS MS65 五幅真相ID 35406275/35406283/35340925/35425242/35425243，落槌US$4,800，2026-12-07。','- 34092 Heritage 簽字版樣幣 PCGS SP63 五幅真相ID 34169603/34169604/33373039/34556729/34556730，落槌US$440,000，2026-06-17；server認SP、樣幣段對SP*，結果頁顯示。','','資料檔為0版別：'+('、'.join(v for v in VAR33 if c2.get(v,0)==0) or '無')+'（DB seed 另有手入紀錄，抽查以UAT結果頁為準）']
open('research/year3-rebuild-audit.md','w').write('\n'.join(L)+'\n'); print('\n'.join(L))
