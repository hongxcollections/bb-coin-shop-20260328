import urllib.request,ssl,re,html,json,time,collections,datetime
ctx=ssl._create_unverified_context()
H={'User-Agent':'Mozilla/5.0'}
def get(u):
 req=urllib.request.Request(u,headers=H)
 with urllib.request.urlopen(req,timeout=30,context=ctx) as r:return r.read().decode('utf-8','ignore')
def text(s):return html.unescape(re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',s)))
VAR=[('三角圓',['triangle yuan','triangle dollar']),('修肩',['recut shoulder','recut stars']),('大星',['large star','big star']),('中星',['medium star']),('雙O版',['double o','two o']),('淺O',['shallow o']),('O版',[' o variety',' o mintmark','1914-o','1914 o ']),('竹節花',['bamboo']),('山東大扣',['shandong']),('新疆版',['sinkiang','xinjiang']),('大耳朵',['large ear','big ear']),('湖南捲髮',['hunan']),('甘肅加字版',['kansu','gansu']),('軍閥',['military issue']),('開口貝',['open shell']),('福建版',['fukien','fujian']),('雲南版',['yunnan']),('武昌版',['wuchang']),('燕子版',['bird reverse','swallow']),('三年八背',['open leaf','year 8 reverse']),('小嘉禾',['small grain','small wheat']),('T字邊',['t edge','lettered edge t']),('鷹洋邊',['eagle edge','mexican edge']),('簽字版樣幣',['giorgi','pattern dollar','signed']),('七分臉',['plumed hat','three-quarter','3/4 facing']),('蘇維埃加蓋',['soviet']),('錯體',['error','off-centre','off-center','double strike']),('半精制',['prooflike','semi-proof','specimen'])]
BAD=['detail','details','group of','pair of','set of','lot of','collection of','x silver','2x','3x','4x','5x','and year','year 9','year 10','year 8 (1919)','50 cents','20 cents','10 cents','5 cents','gold','pattern set']
# collect spink lot codes
codes=[]
for kw in ['silver+dollar+Year+3+1914','Yuan+Shih+Kai+dollar+1914','Fatman+dollar+1914']:
 for p in range(1,16):
  try:s=get(f'https://spink.com/search/index?keyword={kw}&dp-1-page={p}')
  except Exception as e:print('search err',kw,p,e);break
  found=re.findall(r'/lot/([A-Z]{2,4}[0-9]{2,3}[A-Z]?[0-9]{6})',s)
  new=[c for c in dict.fromkeys(found) if c not in codes];codes+=new
  print('spink search',kw,p,len(found),len(codes))
  if not found:break
  time.sleep(.2)
auction_date={}
def adate(code):
 auc=re.match(r'([A-Z]+[0-9]+[A-Z]?)0*[0-9]+$',code)
 # auction code is prefix before lot number: try removing last 6 digits
 auc=code[:-6]
 if auc in auction_date:return auction_date[auc]
 d=''
 try:
  s=get('https://spink.com/auction/'+auc);t=text(s)
  m=re.search(r'(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(20\d{2})',t)
  if m:d=datetime.datetime.strptime(m.group(0),'%d %b %Y').strftime('%Y-%m-%d') if len(m.group(2))==3 else ''
  if not d:
   m=re.search(r'(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s+(20\d{2})',t)
   if m:d=datetime.datetime.strptime(m.group(1)+' '+m.group(2)+' '+m.group(3),'%b %d %Y').strftime('%Y-%m-%d')
 except Exception as e:print('auction err',auc,e)
 auction_date[auc]=d;return d
recs=[];skip=collections.Counter()
for code in codes:
 try:s=get('https://spink.com/lot/'+code)
 except Exception as e:skip['fetch']+=1;continue
 t=text(s);low=t.lower()
 title=''
 m=re.search(r'<title[^>]*>(.*?)</title>',s,re.S|re.I)
 if m:title=text(m.group(1))
 if 'year 3' not in low and '1914' not in low:skip['notyear3']+=1;continue
 if any(b in title.lower() for b in BAD):skip['badtitle']+=1;continue
 pm=re.search(r'Price Realised\s*(HK\$|US\$|\$|£)\s*([0-9,]+)',t)
 if not pm:skip['noprice']+=1;continue
 cur={'HK$':'HKD','US$':'USD','$':'USD','£':'GBP'}[pm.group(1)];amt=int(pm.group(2).replace(',',''))
 rate={'HKD':1,'USD':7.8,'GBP':10.0}[cur];hkd=round(amt*rate)
 gm=re.search(r'\[(PCGS|NGC|ANACS|ICG|GBCA|ACG|PCGS|NGC)[^\]]*?\]',title) or re.search(r'(PCGS|NGC|ANACS|ICG)\s+(MS\d{2}|AU\d{2}|XF\d{2}|VF\d{2}|UNC|AU|XF|VF|FINE|GOOD)',title,re.I)
 grade='未評級'
 if gm:
  g=re.search(r'(MS|AU|XF|VF|EF|UNC|F|G)\s?(\d{2})?',title[gm.start():gm.start()+30],re.I)
  grade=(gm.group(1).upper()+' '+(g.group(0).upper().replace(' ','' ) if g else '')).strip()
 if 'detail' in grade.lower():skip['detail']+=1;continue
 var='普通版'
 for name,keys in VAR:
  if any(k in low for k in keys):var=name;break
 # uncertain variant words not mapped
 if var=='普通版' and any(k in title.lower() for k in ['variety','variant','bold leaves','bold letter','tick','hua']):skip['uncertain']+=1;continue
 imgs=[]
 for u in re.findall(r'https?://[^"\' ]+\.(?:jpg|jpeg|png)',s,re.I):
  u=html.unescape(u)
  if code in u and u not in imgs:imgs.append(u)
 lot=str(int(code[-6:]))
 d=adate(code)
 if not d:skip['nodate']+=1;continue
 if int(d[:4])<2006:skip['old']+=1;continue
 recs.append({'variety':var,'grade':grade,'house':'Spink','lot':lot,'url':'https://spink.com/lot/'+code,'date':d,'published_price':amt,'currency':cur,'hammer_hkd':hkd,'price':hkd,'photos':imgs,'photo':imgs[0] if imgs else '','note':'Spink Price Realised；'+title[:180]})
 time.sleep(.15)
print('spink recs',len(recs),'skip',dict(skip))
print(collections.Counter(r['variety'] for r in recs))
print(collections.Counter(r['date'][:4] for r in recs))
json.dump(recs,open('research/year3_spink.json','w'),ensure_ascii=False,indent=1)
# merge with manual file if exists
try:manual=json.load(open('research/year3_manual.json'))
except:manual=[]
allr=recs+manual
# dedupe by url
seen={};
for r in allr:seen[r['url']]=r
allr=sorted(seen.values(),key=lambda r:r['date'],reverse=True)
normal=[r for r in allr if r['variety']=='普通版'];varieties=[r for r in allr if r['variety']!='普通版']
grades={}
for r in normal:grades.setdefault(r['grade'],{'records':[]})['records'].append(r)
json.dump({'grades':grades},open('client/src/data/marketIndexData.json','w'),ensure_ascii=False,indent=1)
json.dump({'records':varieties},open('client/src/data/marketIndexYear3Varieties.json','w'),ensure_ascii=False,indent=1)
print('total',len(allr),'normal',len(normal),'varieties',len(varieties))
print(collections.Counter(r['house'] for r in allr))
