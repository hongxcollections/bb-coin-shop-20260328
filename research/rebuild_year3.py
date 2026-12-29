import urllib.request,ssl,re,html,json,time,collections,datetime,concurrent.futures
ctx=ssl._create_unverified_context();H={'User-Agent':'Mozilla/5.0'}
def get(u):
 req=urllib.request.Request(u,headers=H)
 with urllib.request.urlopen(req,timeout=12,context=ctx) as r:return r.read().decode('utf-8','ignore')
def text(s):return html.unescape(re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',s)))
VAR=[('三角圓',['triangle']),('修肩',['recut']),('大星',['large star','big star']),('中星',['medium star']),('雙O版',['double o']),('淺O',['shallow o']),('竹節花',['bamboo']),('山東大扣',['shandong']),('新疆版',['sinkiang','xinjiang']),('大耳朵',['large ear','big ear']),('湖南捲髮',['hunan']),('甘肅加字版',['kansu','gansu']),('軍閥',['military']),('開口貝',['open shell']),('福建版',['fukien','fujian']),('雲南版',['yunnan']),('武昌版',['wuchang']),('燕子版',['bird reverse','swallow']),('三年八背',['open leaf']),('小嘉禾',['small grain']),('簽字版樣幣',['giorgi','pattern']),('七分臉',['plumed hat']),('蘇維埃加蓋',['soviet']),('半精制',['prooflike','specimen'])]
BAD=['detail','group of','pair of','set of','lot of','50 cents','20 cents','10 cents','5 cents','gold']
cards={}
for kw in ['silver+dollar+Year+3+1914','Yuan+Shih+Kai+dollar+1914','triangle+Yuan','Kansu+dollar']:
 for p in range(1,16):
  try:s=get(f'https://spink.com/search/index?keyword={kw}&dp-1-page={p}')
  except Exception as e:print('search err',kw,p,e);break
  parts=re.split(r'/lot/([A-Z]{2,4}[0-9]{2,3}[A-Z]?[0-9]{6})',s);new=0
  for i in range(1,len(parts)-1,2):
   if parts[i] not in cards:cards[parts[i]]=text(parts[i+1][:4000]);new+=1
  print('search',kw,p,'new',new,'total',len(cards),flush=True)
  if new==0:break
def work(item):
 code,chunk=item
 try:s=get('https://spink.com/lot/'+code)
 except:return ('fetch',None)
 m=re.search(r'<title[^>]*>(.*?)</title>',s,re.S|re.I);title=text(m.group(1)) if m else ''
 if '1914' not in title:return ('not1914',None)
 if any(b in title.lower() for b in BAD):return ('bad',None)
 pm=re.search(r'Price Realised\s*(HK\$|US\$|\$|£)\s*([0-9][0-9,]*)',chunk)
 if not pm:return ('noprice:'+chunk[:250],None)
 cur={'HK$':'HKD','US$':'USD','$':'USD','£':'GBP'}[pm.group(1)];amt=int(pm.group(2).replace(',',''))
 dm=re.search(r'(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(20\d{2})',chunk)
 if not dm:return ('nodate:'+chunk[:250],None)
 d=datetime.datetime.strptime(dm.group(1)+' '+dm.group(2)+' '+dm.group(3),'%d %b %Y').strftime('%Y-%m-%d')
 if int(d[:4])<2006 or int(d[:4])>2026:return ('date'+d,None)
 gm=re.search(r'(PCGS|NGC|ANACS|ICG|GBCA|ACG)\s*[- ]?\s*(MS|AU|XF|VF|EF|UNC|SP|PR|F|G)\s?(\d{2})?',title,re.I)
 grade=(gm.group(1).upper()+' '+gm.group(2).upper()+(gm.group(3) or '')) if gm else '未評級'
 var='普通版'
 for name,keys in VAR:
  if any(k in title.lower() for k in keys):var=name;break
 if var=='普通版' and any(k in title.lower() for k in ['variety','variant','bold','tick','error']):return ('uncertain',None)
 imgs=[]
 for u in re.findall(r'https?://[^"\' ]+\.(?:jpg|jpeg|png)',s,re.I):
  u=html.unescape(u)
  if code in u and u not in imgs:imgs.append(u)
 hkd=round(amt*{'HKD':1,'USD':7.8,'GBP':10}[cur])
 return ('ok',{'variety':var,'grade':grade,'house':'Spink','lot':str(int(code[-6:])),'url':'https://spink.com/lot/'+code,'date':d,'published_price':amt,'currency':cur,'hammer_hkd':hkd,'price':hkd,'photos':imgs,'photo':imgs[0] if imgs else '','note':'Spink Price Realised；'+title[:180]})
recs=[];skip=collections.Counter()
with concurrent.futures.ThreadPoolExecutor(8) as ex:
 for status,r in ex.map(work,cards.items()):
  if r:recs.append(r)
  else:skip[status[:40]]+=1
print('spink',len(recs),dict(skip));print(collections.Counter(r['variety'] for r in recs));print(collections.Counter(r['date'][:4] for r in recs))
json.dump(recs,open('research/year3_spink.json','w'),ensure_ascii=False,indent=1)
try:manual=json.load(open('research/year3_manual.json'))
except:manual=[]
seen={}
for r in recs+manual:seen[r['url']]=r
allr=sorted(seen.values(),key=lambda r:r['date'],reverse=True)
normal=[r for r in allr if r['variety']=='普通版'];varieties=[r for r in allr if r['variety']!='普通版']
grades={}
for r in normal:grades.setdefault(r['grade'],{'records':[]})['records'].append(r)
json.dump({'grades':grades},open('client/src/data/marketIndexData.json','w'),ensure_ascii=False,indent=1)
json.dump({'records':varieties},open('client/src/data/marketIndexYear3Varieties.json','w'),ensure_ascii=False,indent=1)
print('total',len(allr),'normal',len(normal),'varieties',len(varieties),collections.Counter(r['house'] for r in allr))
