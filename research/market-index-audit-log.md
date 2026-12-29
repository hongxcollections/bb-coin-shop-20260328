# 市場行情指數全面核對日誌（uat/main 同步）

原則：每單來源連結直接 lot 頁；打開同一相、同一成交價、同一 lot；唔吻合修正或移除。泓盛/阿城哥無相例外，但連結到該單。八大拍賣行：Spink、Stack's Bowers、Heritage、北京阿城哥 ACG、上海泓盛、中國嘉德、北京誠軒、北京保利。US$0，付費前停。

## 2026-12-27 盤點
- JSON seed 294 單、192 個唯一 URL；TS 額外 40 個連結（帆船/廣東龍銀等內嵌）。
- 品種：袁大頭三年 76、八年 10、九年 49、十年 32、三年版別 71、孫小頭 56；另 TS 內嵌帆船 21/22/23、廣東龍銀等待逐批核對。
- 初步抓取（欄位未修正版）：price_found 21、http_403 115、price_not_found 158；已修正 published_price 字串、GBK 解碼、直接 lot 分類、相片檢查後重跑。


## 逐批抓取核對（修正版，2026-12-27T12:59Z）
- 總計 294 單：price_found 131、http_403 115、price_not_found 37、http_429 11。
- 連結類型：lot-like 57、article 116（泓盛/阿城哥為主）、secondary 115（PCGS/CoinArchives/NumisBids 等）、other 6。
- 袁大頭三年 Data 76：found 48、403 18、not_found 7、429 3。
- 孫小頭 Sun 27：403 27。
- 袁大頭十年 Year10 37：found 25、403 9、not_found 3。
- 袁大頭三年版別 Year3Varieties 88：found 22、429 8、403 43、not_found 15。
- 袁大頭八年 Year8 21：found 7、not_found 9、403 5。
- 袁大頭九年 Year9 45：found 29、403 13、not_found 3。
- 無相：泓盛 70、阿城哥各寫法 27（例外）；其他 Heritage 21、Stack's 25、誠軒 16、Spink 4、嘉德 1、保利 1，待 lot 頁補相或移除。
- 下一步：render 全部 192 URL，抽 Original Lot 換直接 lot 頁，再逐批修正/移除，之後同步 main。

## Apply 2026-12-27T14:15:08.161Z
```json
{
  "generated": "2026-12-27T14:15:08.161Z",
  "total": 294,
  "byAction": {
    "keep_direct_blocked_price_unverified": 12,
    "keep_article_exception": 67,
    "replace_original": 38,
    "remove": 176,
    "keep_direct": 1
  },
  "byFileAction": {
    "marketIndexData.json": {
      "keep_direct_blocked_price_unverified": 1,
      "keep_article_exception": 29,
      "replace_original": 12,
      "remove": 33,
      "keep_direct": 1
    },
    "marketIndexSun.json": {
      "keep_direct_blocked_price_unverified": 1,
      "remove": 26
    },
    "marketIndexYear10.json": {
      "keep_article_exception": 13,
      "keep_direct_blocked_price_unverified": 2,
      "replace_original": 10,
      "remove": 12
    },
    "marketIndexYear3Varieties.json": {
      "remove": 67,
      "keep_direct_blocked_price_unverified": 4,
      "replace_original": 5,
      "keep_article_exception": 12
    },
    "marketIndexYear8.json": {
      "keep_article_exception": 5,
      "remove": 13,
      "keep_direct_blocked_price_unverified": 3
    },
    "marketIndexYear9.json": {
      "replace_original": 11,
      "remove": 25,
      "keep_article_exception": 8,
      "keep_direct_blocked_price_unverified": 1
    }
  },
  "byHouseAction": {
    "Heritage HA": {
      "keep_direct_blocked_price_unverified": 4,
      "remove": 12,
      "keep_direct": 1
    },
    "上海泓盛": {
      "keep_article_exception": 55,
      "remove": 15
    },
    "Spink": {
      "replace_original": 38,
      "remove": 3,
      "keep_direct_blocked_price_unverified": 1
    },
    "北京阿城哥": {
      "keep_article_exception": 5,
      "remove": 6
    },
    "Stack's Bowers": {
      "remove": 95
    },
    "北京誠軒拍賣": {
      "remove": 3
    },
    "Heritage": {
      "keep_direct_blocked_price_unverified": 7,
      "remove": 13
    },
    "北京阿城哥 ACG": {
      "keep_article_exception": 3,
      "remove": 2
    },
    "Stack's Bowers (via PCGS Auction Prices)": {
      "remove": 5
    },
    "北京誠軒": {
      "remove": 13
    },
    "北京阿城哥ACG": {
      "keep_article_exception": 4,
      "remove": 7
    },
    "中國嘉德": {
      "remove": 1
    },
    "北京保利": {
      "remove": 1
    }
  }
}
```

- 2026-12-27T14:24:26.730Z complete-probe: total=0 photosDist={} tsUrls=27 direct=0 article=0 hits=0 (probe only, no data change)

- 2026-12-27T14:38:53.360Z complete-probe total=118 photosDist={"0":74,"1":7,"2":1,"4":36} tsExtra=40 direct=18 article=116 hits=0

- 2026-12-27T15:14:30.349Z complete-probe total=117 photosDist={"0":73,"1":7,"2":1,"4":36} tsExtra=40 direct=18 article=116 hits=0

- 2026-12-27T15:14:34.426Z lot33099 hits=0 rows= numisbidsBlocked=true nbPhotos=0

- 2026-12-27T15:15:45.415Z complete-batch 0-100/117 actions={"photos_same":6,"blocked_no_photo":58,"photos_updated":32,"no_imgs_found":4} photosDistNow={"0":70,"1":7,"4":9,"5":2,"8":28,"16":1}

- 2026-12-27T16:35:57.506Z lot33099 hits=0 rows= numisbidsBlocked=true nbPhotos=0

- 2026-12-27T17:07:05.848Z complete-batch 120-120/117 actions={} photosDistNow={"0":70,"1":7,"4":9,"5":2,"8":28,"16":1}

- 2026-12-27T17:07:58.256Z complete-batch 240-240/117 actions={} photosDistNow={"0":70,"1":7,"4":9,"5":2,"8":28,"16":1}

- 2026-12-27T17:31:36.979Z complete-probe total=117 photosDist={"0":70,"1":7,"4":9,"5":2,"8":28,"16":1} tsExtra=40 direct=18 article=116 hits=0

- 2026-12-27T17:43:24.667Z complete-batch 0-50/117 actions={"photos_same":14,"blocked_no_photo":35,"no_imgs_found":1} photosDistNow={"0":70,"1":7,"4":9,"5":2,"8":28,"16":1}

- 2026-12-27T18:35:37.793Z complete-direct want=18 found=0 removed=0 actions={}

- 2026-12-27T18:36:13.002Z complete-article want=116 found=0 removed=0 actions={}

- 2026-12-27T19:11:16.951Z photos-final {"generatedAt":"2026-12-27T19:11:16.949Z","keptTotal":117,"removed":0,"photosDist":{"0":70,"1":7,"4":9,"5":2,"8":28,"16":1},"multi":40,"noPhoto":70,"batchActions":{"photos_same":47,"no_photo_found":70},"tsTotal":40,"tsActions":{"ts_blocked_keep":27,"ts_verified_no_imgs":12,"ts_verified_photos":1},"directDecisions":12,"directFound":0,"directActions":{},"articleDecisions":67,"articleFound":0,"articleActions":{},"frontendThumbnails":"","lot33099Hits":0}

- 2026-12-27T19:47:04.731Z photos-final {"generatedAt":"2026-12-27T19:47:04.730Z","keptTotal":117,"removed":1,"photosDist":{"0":27,"1":7,"4":9,"5":2,"8":55,"9":1,"10":2,"11":3,"12":4,"15":1,"16":1,"20":4,"21":1},"multi":83,"noPhoto":27,"batchActions":{"photos_same":47,"no_photo_found":70},"tsTotal":40,"tsActions":{"ts_blocked_keep":27,"ts_verified_no_imgs":12,"ts_verified_photos":1},"directDecisions":12,"directFound":11,"directActions":{"direct_blocked_keep_unverified":11},"articleDecisions":67,"articleFound":67,"articleActions":{"article_verified_keep":58,"article_blocked_keep_unverified":3,"article_mismatch_remove":3,"article_partial_keep":3},"frontendThumbnails":"","lot33099Hits":0}

## Heritage manual 2026-12-29T07:11:29.784Z updated=0 inserted33099=0 photos=36158:0,37136:0,32206:0,38265:0,38209:0,34125:0,34131:0,33085:0,30210:0,32205:0,34135:0,30207:0,33099:0 27 Acheng exception kept

## Heritage manual map 2026-12-29T07:47:25.370Z updated=11 inserted33099=0 photos=30207:4,30210:4,32205:4,32206:4,33085:6,33099:4,34125:6,34131:4,34135:6,36158:4,37136:4,38209:4,38265:4 27 Acheng exception kept
