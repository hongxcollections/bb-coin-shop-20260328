import urllib.request,ssl,re,html,json,time,collections,datetime,urllib.parse
ctx=ssl._create_unverified_context();H={'User-Agent':'Mozilla/5.0'}
def get(u):
 for i in range(3):
  try:
   req=urllib.request.Request(u,headers=H)
   with urllib.request.urlopen(req,timeout=15,context=ctx) as r:return r.read().decode('utf-8','ignore')
  except Exception:
   if i==2:raise
   time.sleep(2)
def text(s):return html.unescape(re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',s)))
VAR=[('三角圓',['triangle']),('修肩',['recut']),('大星',['large star','big star']),('中星',['medium star']),('雙O版',['double o']),('淺O',['shallow o']),('竹節花',['bamboo']),('山東大扣',['shandong']),('新疆版',['sinkiang','xinjiang']),('大耳朵',['large ear','big ear']),('湖南捲髮',['hunan']),('甘肅加字版',['kansu','gansu']),('軍閥',['military']),('開口貝',['open shell']),('福建版',['fukien','fujian']),('雲南版',['yunnan']),('武昌版',['wuchang']),('燕子版',['bird reverse','swallow']),('三年八背',['open leaf']),('小嘉禾',['small grain']),('簽字版樣幣',['giorgi','pattern']),('七分臉',['plumed hat']),('蘇維埃加蓋',['soviet']),('半精制',['prooflike','specimen'])]
BAD=['detail','group of','pair of','set of','lot of','50 cents','20 cents','10 cents','5 cents']
codes=[]
for kw in ['silver+dollar+Year+3+1914','Yuan+Shih+Kai+dollar+1914','triangle+Yuan']:
 for p in range(1,16):
  s=get(f'https://spink.com/search/index?keyword={kw}&dp-1-page={p}')
  found=re.findall(r'/lot/([A-Z]{2,4}[0-9]{2,3}[A-Z]?[0-9]{6})',s);new=[c for c in dict.fromkeys(found) if c not in codes];codes+=new
  print('search',kw,p,len(new),len(codes),flush=True)
  if not new:break
  time.sleep(.3)
MONTHS='January|February|March|April|May|June|July|August|September|October|November|December'
adates={}
def adate(code):
 auc=code[:-6]
 if auc not in adates:
  d=''
  try:
   t=text(get('https://spink.com/auction/'+auc))
   ms=re.findall(r'(\d{1,2})(?:st|nd|rd|th)?\s+('+MONTHS+r')\s+(20\d{2})',t)
   for day,mon,yr in ms:
    if 2006<=int(yr)<=2026:d=datetime.datetime.strptime(day+' '+mon+' '+yr,'%d %B %Y').strftime('%Y-%m-%d');break
  except Exception as e:print('adate err',auc,e)
  adates[auc]=d;time.sleep(.2)
 return adates[auc]
recs=[];skip=collections.Counter()
for code in codes:
 try:s=get('https://spink.com/lot/'+code)
 except:skip['fetch']+=1;continue
 t=text(s);hm=re.search(r'<title[^>]*>(.*?)</title>',s,re.S|re.I);title=text(hm.group(1)) if hm else ''
 if '1914' not in title:skip['not1914']+=1;continue
 if any(b in title.lower() for b in BAD):skip['bad']+=1;continue
 pm=re.search(r'Sold\s+for\s+(HK\$|US\$|\$|£)\s*([0-9][0-9,]*)',t)
 if not pm:skip['noprice']+=1;continue
 cur={'HK$':'HKD','US$':'USD','$':'USD','£':'GBP'}[pm.group(1)];amt=int(pm.group(2).replace(',',''))
 d=adate(code)
 if not d:skip['nodate']+=1;continue
 gm=re.search(r'(PCGS|NGC|ANACS|ICG|GBCA|ACG)\s*[- ]?\s*(MS|AU|XF|VF|EF|UNC|SP|PR|F|G)\s?(\d{2})?',title,re.I)
 grade=(gm.group(1).upper()+' '+gm.group(2).upper()+(gm.group(3) or '')) if gm else '未評級'
 var='普通版'
 for name,keys in VAR:
  if any(k in title.lower() for k in keys):var=name;break
 if var=='普通版' and any(k in title.lower() for k in ['variety','variant','bold','tick','error']):skip['uncertain']+=1;continue
 imgs=[]
 for u in re.findall(r'[^"\'<> ]*'+code+r'[^"\'<> ]*\.(?:jpg|jpeg|png)',s,re.I):
  u=urllib.parse.urljoin('https://spink.com/lot/'+code,html.unescape(u))
  if u not in imgs:imgs.append(u)
 hkd=round(amt*{'HKD':1,'USD':7.8,'GBP':10}[cur])
 recs.append({'variety':var,'grade':grade,'house':'Spink','lot':str(int(code[-6:])),'url':'https://spink.com/lot/'+code,'date':d,'published_price':amt,'currency':cur,'hammer_hkd':hkd,'price':hkd,'photos':imgs,'photo':imgs[0] if imgs else '','note':'Spink Sold for；'+title[:180]})
 time.sleep(.25)
print('spink',len(recs),dict(skip));print(collections.Counter(r['variety'] for r in recs));print(collections.Counter(r['date'][:4] for r in recs));print('photos',sum(len(r['photos']) for r in recs))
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
