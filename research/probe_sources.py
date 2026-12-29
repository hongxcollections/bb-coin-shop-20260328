import urllib.request, ssl, re
ctx=ssl._create_unverified_context()
urls=[
('heritage','https://coins.ha.com/c/search/results.zx?term=1914+Yuan+Shih-kai+dollar&si=1&dept=1909&archive_state=5327&sold_status=1526&sb=1&mode=archive'),
('spink','https://spink.com/search/index?keyword=Yuan+Shih+Kai+Year+3'),
('stacks','https://auctions.stacksbowers.com/search?query=1914+Yuan+Shih-kai+dollar'),
('hosane','https://www.hosane.com/auction/detail/A24112004'),
('acg','https://www.acgauction.com/index.html'),
('guardian','https://www.cguardian.com/'),
('chengxuan','https://www.chengxuan.com/'),
('poly1','https://www.polyauction.cn/'),
('poly2','http://www.polyauction.com.cn/'),
]
for name,u in urls:
    try:
        req=urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0'})
        with urllib.request.urlopen(req,timeout=30,context=ctx) as r:
            b=r.read(); s=b.decode('utf-8','ignore')
            t=re.search(r'<title[^>]*>(.*?)</title>',s,re.S|re.I)
            print(name,r.status,len(b),r.geturl(),(t.group(1).strip()[:120] if t else ''))
            for pat in [r'Yuan',r'袁',r'/lot/',r'/itm/',r'Sold For',r'成交',r'api']:
                print(' ',pat,len(re.findall(pat,s)))
            print(re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',s))[:500])
    except Exception as e:
        print(name,'ERR',repr(e))
