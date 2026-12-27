# 市場行情指數全面核對日誌（uat/main 同步）

原則：每單來源連結直接 lot 頁；打開同一相、同一成交價、同一 lot；唔吻合修正或移除。泓盛/阿城哥無相例外，但連結到該單。八大拍賣行：Spink、Stack's Bowers、Heritage、北京阿城哥 ACG、上海泓盛、中國嘉德、北京誠軒、北京保利。US$0，付費前停。

## 逐批抓取核對（2026-12-27）
- JSON seed 294 單、192 唯一 URL；TS 額外 40 連結（帆船 21/22/23、廣東龍銀等）。
- 總計：price_found 131、http_403 115、price_not_found 37、http_429 11。
- 連結：lot-like 57、article 116、secondary 115、other 6。
- 袁大頭三年 76：found 48、403 18、not_found 7、429 3；孫小頭 27：403 27；袁大頭十年 37：found 25、403 9、not_found 3；三年版別 88：found 22、403 43、429 8、not_found 15；八年 21：found 7、403 5、not_found 9；九年 45：found 29、403 13、not_found 3。
- 無相例外以外：Heritage 21、Stack's 25、誠軒 16、Spink 4、嘉德 1、保利 1。
- Render 全部 URL 抽 Original Lot 運行中（Actions run #5 queued），完成後逐批修正/移除再同步 seed 到 main。
