# Facebook 代理出價（網站委託）— UAT 一帖試驗

設計已由 Yee 於 2026-12-28 定案。只限 UAT；production 未開通，未揀 production 試驗帖，未出 Facebook 帖。

## 規則摘要

1. 主綁定（Yee 2026-12-28 改）：一次性「Facebook 用戶名 + 手機驗證碼」，唔使個人檔案連結；
   一個手機只綁一個用戶名、一個用戶名只綁一個網站帳戶；之後可改用戶名，手機收碼重新驗證，
   修改紀錄商戶後台可睇。官方綁定/留言驗證碼後端保留，UI 唔再做主入口。
2. 公開顯示登記人數同「🔥 代理競投中」，有登記嘅貨喺列表優先顯示；
   商戶後台睇到登記人、Facebook 名、上限、狀態、執行紀錄；登記頁寫明商戶可睇上限；
   商戶唔可以登記買自己貨，唔可以改用戶上限，查閱留紀錄（`merchant_viewed` 事件）。
3. 多個代理系統內部競價，只出最後領先者同領先價；只加到領先；同額早登記者優先；上限跟加價階梯。
4. 未用過可降低或取消；已執行價有效唔可取消；內部競價已推高領先價都算已用；改價用新時間排先後。
5. 公開只顯示人數，唔公開名同上限。
6. 代理留言格式：`代理出價：<姓名> $<價>（網站委託）｜下口 $<下一口>+`，身分 Davis Yee。
   **UAT 預設 dry-run，唔會真出留言**；真留言權限／身分未驗證，`FB_PROXY_COMMENT_MODE=live`
   目前會停並通知，唔會亂出。
7. 留言失敗隔 3 分鐘重試一次（重試前查留言防重複），再失敗停並記錄通知事件；
   倒數期間失敗唔遲到留言，0 Cut 後用登記／改價時間＋上限同倒數前人手出價結算，公布寫清。
8. 三重門 feature flag：`FB_PROXY_ENABLED=true` + `FB_PROXY_AUCTION_ID=<單一 auction id>`
   + 商戶後台開通該帖 campaign；一鍵停用即關 campaign。預設全關，唔影響其他拍賣。
9. 22:00 截標帖：代理登記／改價／取消 21:30 停止（截標前半小時），已登記照常執行。
   提醒加行文案由 `fbProxy.reminderLine` 產生（只限開代理帖）：
   20:00 同 21:00 都係「代理出價登記及修改將於今晚9時半停止」（21:00 未截止，唔寫已停止）。
   現有提醒流程喺 repo 外，接入時拎呢個文案加喺提醒第三行，唔好改 production cron。
10. 成本 US$0：用現有 Railway/GitHub/DB，冇新增付費服務。

## UAT 開通步驟（要 Yee 批准先做）

1. 將呢個 branch 推上 GitHub `uat`（Railway UAT 監察 `uat` branch，`uat.hongxcollections.com`）。
   唔好推 `main`（會觸發 production）。
2. Railway UAT service 設定環境變數（只限 UAT，唔好設 production）：
   - `FB_PROXY_ENABLED=true`
   - `FB_PROXY_AUCTION_ID=<UAT 展示型拍品 id>`
   - `FB_PROXY_COMMENT_MODE=dry-run`（預設，可唔設）
   - Facebook 官方綁定需要 UAT 已有 `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET`，
     同埋喺 Meta App 設定加 redirect URI：
     `https://uat.hongxcollections.com/api/fb-proxy/bind/facebook/callback`
3. 商戶後台 `/merchant-auctions` →「Facebook 代理出價（試驗）」→ 揀帖 → 開通。
4. 用真帳戶行一次：綁定 → 登記 → Facebook 留言核對 ID → 餵入人手出價
   （`fbProxy.ingestManualBids`）→ 睇 dry-run 留言紀錄 → 取消／改價 → 21:30 截止。
5. 驗證通過先再同 Yee 揀 production 試驗帖；production 開通後要再問 Yee 先出 Facebook 測試帖。

## 程式位置

- `server/fbProxy/engine.ts` — 純競價邏輯（計算、取消／降低、截止、重試、結算、文案）
- `server/fbProxy/service.ts` — DB 表（冪等建立）、身分綁定、登記、留言 adapter（dry-run）、重試 cron、商戶後台資料
- `server/fbProxy/router.ts` — tRPC `fbProxy.*`
- `server/fbProxy/routes.ts` — Facebook 官方綁定 OAuth
- `server/fbProxy.test.ts` — 自動測試
- `client/src/pages/FbProxyRegister.tsx` — 登記頁 `/auctions/:id/proxy`
- `client/src/components/FbProxyMerchantPanel.tsx` — 商戶後台
- `client/src/components/AuctionCard.tsx` — 列表標籤同登記掣；`server/db.ts` getAuctions 出人數同優先排序

## 用戶體驗（2026-12-28 更新）

- 通知：代理執行領先／被超越／結算得標，經現有 Web Push（免費）+
  電郵後備（現有 Resend，受通知設定同用戶 opt-in 把關），唔用收費 SMS；
  `proxy_notified` 事件 dedupeKey 去重，同一事件只通知一次。
- 登記／提高上限前確認彈窗：「已執行嘅價錢有效，唔可以取消；取消只停之後
  自動追價。」同意時間記入 `fbProxyRegistrations.consentAt` 同事件 detail。
- Popup「你嘅代理狀態」時間線：只顯示自己嘅登記／改價／執行／被超越／
  得標／取消事件，唔洩漏其他人上限。
