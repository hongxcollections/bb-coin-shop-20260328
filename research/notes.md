# Research Notes: Yuan Datou Year 8 PCGS public sales

**Status:** Updated audit complete; pending UAT push.
**Scope:** User-selected original repository baseline of 17 rows; only the eight named auction houses and PCGS MS61–MS70; public freely accessible sources; explicit hammer only.

## Final data
- Active rows: 21; grades: MS61=2, MS62=3, MS63=8, MS64=8, MS65=0, MS66=0, MS67=0, MS68=0, MS69=0, MS70=0.
- Houses: Spink=0, Stack's Bowers=2, Heritage=3, 北京阿城哥ACG=8, 上海泓盛=4, 中國嘉德=0, 北京誠軒=4, 北京保利=0.
- Varieties: 普通版=18, 牛口造=0, 缺口造=0, 缺口中(名譽版)=0, 廠點年(田華、小扁口)=0, T點年=0, 豎點年=1, 下5珠 5Dots=1, 結上點 Ribbon Dots=0, 開口貝(實心葉)=0, 空心葉=1.
- Original 17 reviewed; 9 rejected for evidence/price-basis mismatch; 8 kept, 5 earlier public records added, plus 8 newly verified sales in this update.
- RMB1=HKD1.09 and USD1=HKD7.8 are fixed project conversion rates, not auction-day rates.

## Newly verified public sources
- ACG Spring 2024: http://coin.shouxi.com/news/market/2024/0623/11449.html (three Year 8 PCGS hammer records).
- Hongsheng Autumn 2024: http://coin.shouxi.com/news/market/2024/1106/12047.html (one MS63 hammer record).
- Chengxuan Autumn 2023: http://coin.shouxi.com/news/market/2023/1204/10718.html (MS63 and MS64 hammer records).
- Chengxuan Autumn 2018: http://coin.shouxi.com/news/market/2018/1123/4992.html (MS63 hammer record).
- Chengxuan Autumn 2016: http://coin.shouxi.com/news/market/2016/1114/2932.html (MS64 hammer record).

## Exclusions and limitations
- Original rejected rows and reasons stay in marketIndexYear8.json audit_excluded.
- No qualifying active rows for Spink, China Guardian, or Beijing Poly were verified in this search pass; zero does not mean no historical sales exist.
- Heritage 2017 lot 37148 has only a two-day auction range, not a precise sale date; Heritage 2021 lot 34072 shows a premium-inclusive total but the sale-specific premium was not verified. Both remain excluded.
- No production database access or changes. No migrations, schema changes, or new paid data service.

## Local generated artifacts
- research/market-index-year8-audit.md
- research/year8-audited-records.csv
- research/year8-distribution.csv

## UAT push status
- Local uat commit 956c7ac3281f854cc5bde26a96a62cf4009d0870; ahead three commits.
- Non-force GitHub push failed because the secure proxy reports no accessible GitHub connection. No deployment triggered.
- Local main remains 4103b8f76011c0ad94ffc4d0c43d235a1c25d5c5. Use the Replit Git panel to push uat; do not push main.
