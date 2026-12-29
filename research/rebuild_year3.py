import urllib.request,ssl,re,html,json,time,collections,datetime
ctx=ssl._create_unverified_context();H={'User-Agent':'Mozilla/5.0'}
def get(u):
 req=urllib.request.Request(u,headers=H)
 with urllib.request.urlopen(req,timeout=30,context=ctx) as r:return r.read().decode('utf-8','ignore')
def text(s):return html.unescape(re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',s)))
VAR=[('三角圓',['triangle yuan','triangle dollar']),('修肩',['recut shoulder','recut stars']),('大星',['large star','big star']),('中星',['medium star']),('雙O版',['double o','two o']),('淺O',['shallow o']),('O版',[' o variety','1914-o']),('竹節花',['bamboo']),('山東大扣',['shandong']),('新疆版',['sinkiang','xinjiang']),('大耳朵',['large ear','big ear']),('湖南捲髮',['hunan']),('甘肅加字版',['kansu','gansu']),('軍閥',['military issue']),('開口貝',['open shell']),('福建版',['fukien','fujian']),('雲南版',['yunnan']),('武昌版',['wuchang']),('燕子版',['bird reverse','swallow']),('三年八背',['open leaf']),('小嘉禾',['small grain','small wheat']),('T字邊',['t edge']),('鷹洋邊',['eagle edge','mexican edge']),('簽字版樣幣',['giorgi','pattern dollar']),('七分臉',['plumed hat','three-quarter']),('蘇維埃加蓋',['soviet']),('錯體',['error','off-centre','off-center','double strike']),('半精制',['prooflike','semi-proof','specimen'])]
BAD=['detail','details','group of','pair of','set of','lot of','collection of','50 cents','20 cents','10 cents','5 cents']
cards={}
for kw in ['silver+dollar+Year+3+1914','Yuan+Shih+Kai+dollar+1914','Fatman+dollar+1914','triangle+Yuan','Kansu+dollar','Yunnan+dollar+1914','Sinkiang+dollar']:
 for p in range(1,16):
  try:s=get(f'https://spink.com/search/index?keyword={kw}&dp-1-page={p}')
  except Exception as e:print('search err',kw,p,e);break
  parts=re.split(r'/lot/([A-Z]{2,4}[0-9]{2,3}[A-Z]?[0-9]{6})',s)
  found=0
  for i in range(1,len(parts)-1,2):
   code=parts[i];chunk=text(parts[i+1][:3000]);found+=1
   if code not in cards:cards[code]=chunk
  print('spink search',kw,p,found,len(cards))
  if not found:break
  time.sleep(.2)
auction_date={}
def adate(code):
 auc=code[:-6]
 if auc in auction_date:return auction_date[auc]
 d=''
 try:
  t=text(get('https://spink.com/auction/'+auc))
  m=re.search(r'(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(20\d{2})',t)
  if m:d=datetime.datetime.strptime(m.group(1)+' '+m.group(2)+' '+m.group(3),'%d %b %Y').strftime('%Y-%m-%d')
 except Exception as e:print('auction err',auc,e)
 auction_date[auc]=d;return d
recs=[];skip=collections.Counter();dbg=0
for code,chunk in cards.items():
 try:s=get('https://spink.com/lot/'+code)
 except:skip['fetch']+=1;continue
 t=text(s);low=t.lower();title=''
 m=re.search(r'<title[^>]*>(.*?)</title>',s,re.S|re.I)
 if m:title=text(m.group(1))
 if '1914' not in title and 'year 3' not in title.lower():skip['notyear3']+=1;continue
 if any(b in title.lower() for b in BAD):skip['badtitle']+=1;continue
 pm=re.search(r'(HK\$|US\$|\$|£)\s*([0-9][0-9,]*)',chunk) or re.search(r'(?:Price Realised|Realised|Sold)[^0-9£$]{0,30}(HK\$|US\$|\$|£)\s*([0-9][0-9,]*)',t)
 if not pm:
  skip['noprice']+=1
  if dbg<3:print('NOPRICE',code,title,'CHUNK',chunk[:400],'TEXT',t[:600]);dbg+=1
  continue
 cur={'HK$':'HKD','US$':'USD','$':'USD','£':'GBP'}[pm.group(1)];amt=int(pm.group(2).replace(',',''))
 if amt<50:skip['tiny']+=1;continue
 hkd=round(amt*{'HKD':1,'USD':7.8,'GBP':10}[cur])
 gm=re.search(r'(PCGS|NGC|ANACS|ICG|GBCA|ACG)\s*[- ]?\s*(MS|AU|XF|VF|EF|UNC|SP|PR|F|G)\s?(\d{2})?',title,re.I)
 grade=(gm.group(1).upper()+' '+gm.group(2).upper()+(gm.group(3) or '')) if gm else '未評級'
 var='普通版'
 for name,keys in VAR:
  if any(k in low for k in keys):var=name;break
 if var=='普通版' and any(k in title.lower() for k in ['variety','variant','bold leaves','tick']):skip['uncertain']+=1;continue
 imgs=[]
 for u in re.findall(r'https?://[^"\' ]+\.(?:jpg|jpeg|png)',s,re.I):
  u=html.unescape(u)
  if code in u and u not in imgs:imgs.append(u)
 d=adate(code)
 if not d:skip['nodate']+=1;continue
 if int(d[:4])<2006:skip['old']+=1;continue
 recs.append({'variety':var,'grade':grade,'house':'Spink','lot':str(int(code[-6:])),'url':'https://spink.com/lot/'+code,'date':d,'published_price':amt,'currency':cur,'hammer_hkd':hkd,'price':hkd,'photos':imgs,'photo':imgs[0] if imgs else '','note':'Spink Price Realised；'+title[:180]})
 time.sleep(.1)
print('spink recs',len(recs),'skip',dict(skip))
print(collections.Counter(r['variety'] for r in recs));print(collections.Counter(r['date'][:4] for r in recs))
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
print('total',len(allr),'normal',len(normal),'varieties',len(varieties));print(collections.Counter(r['house'] for r in allr))
