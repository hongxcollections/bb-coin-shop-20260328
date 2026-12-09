import { useState, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Save, Loader2, CheckCircle2, AlertCircle, Share2, Trash2, Plug } from "lucide-react";

interface CardFbShareSettingsCardProps {
  mode: "merchant" | "admin";
}

const INPUT_STYLE: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #E5E5E5",
  borderRadius: "12px",
};

export default function CardFbShareSettingsCard({ mode }: CardFbShareSettingsCardProps) {
  const isMerchant = mode === "merchant";

  const merchantQuery = trpc.cardTrading.getMyCardFbShareConfig.useQuery(undefined, {
    enabled: isMerchant,
  });
  const adminQuery = trpc.cardTrading.adminGetCardFbShareConfig.useQuery(undefined, {
    enabled: !isMerchant,
  });

  const data = isMerchant ? merchantQuery.data : adminQuery.data;
  const isLoading = isMerchant ? merchantQuery.isLoading : adminQuery.isLoading;
  const refetch = isMerchant ? merchantQuery.refetch : adminQuery.refetch;

  const [initialized, setInitialized] = useState(false);
  const [pageName, setPageName] = useState("");
  const [pageId, setPageId] = useState("");
  const [pageAccessToken, setPageAccessToken] = useState("");
  const [clearToken, setClearToken] = useState(false);
  const [autoShareEnabled, setAutoShareEnabled] = useState(false);
  const [autoShareListing, setAutoShareListing] = useState(true);
  const [autoShareWtb, setAutoShareWtb] = useState(true);
  const [postMode, setPostMode] = useState<"link" | "photo">("link");
  const [customTemplate, setCustomTemplate] = useState("");

  useEffect(() => {
    if (!data || initialized) return;
    setPageName(data.pageName ?? "");
    setPageId(data.pageId ?? "");
    setAutoShareEnabled(Boolean(data.autoShareEnabled));
    setAutoShareListing(data.autoShareListing !== false);
    setAutoShareWtb(data.autoShareWtb !== false);
    setPostMode(data.postMode === "photo" ? "photo" : "link");
    setCustomTemplate(data.customTemplate ?? "");
    setInitialized(true);
  }, [data, initialized]);

  const merchantSaveMut = trpc.cardTrading.saveMyCardFbShareConfig.useMutation({
    onSuccess: () => {
      toast.success("CardZx Facebook 專頁設定已儲存");
      setPageAccessToken("");
      setClearToken(false);
      refetch();
    },
    onError: (err) => toast.error(err.message || "儲存失敗"),
  });

  const adminSaveMut = trpc.cardTrading.adminSaveCardFbShareConfig.useMutation({
    onSuccess: () => {
      toast.success("全站 CardZx Facebook 專頁設定已儲存");
      setPageAccessToken("");
      setClearToken(false);
      refetch();
    },
    onError: (err) => toast.error(err.message || "儲存失敗"),
  });

  const merchantVerifyMut = trpc.cardTrading.verifyMyCardFbPage.useMutation({
    onSuccess: (res) => {
      if (res.pageName && !pageName.trim()) {
        setPageName(res.pageName);
      }
      toast.success(`連線成功！專頁名稱：${res.pageName || res.pageId}`);
    },
    onError: (err) => toast.error(err.message || "驗證失敗"),
  });

  const adminVerifyMut = trpc.cardTrading.adminVerifyCardFbPage.useMutation({
    onSuccess: (res) => {
      if (res.pageName && !pageName.trim()) {
        setPageName(res.pageName);
      }
      toast.success(`連線成功！專頁名稱：${res.pageName || res.pageId}`);
    },
    onError: (err) => toast.error(err.message || "驗證失敗"),
  });

  const isSaving = isMerchant ? merchantSaveMut.isPending : adminSaveMut.isPending;
  const isVerifying = isMerchant ? merchantVerifyMut.isPending : adminVerifyMut.isPending;

  const handleSave = () => {
    const payload = {
      pageName: pageName.trim() || null,
      pageId: pageId.trim() || null,
      pageAccessToken: pageAccessToken.trim() || null,
      clearToken,
      autoShareEnabled,
      autoShareListing,
      autoShareWtb,
      postMode,
      customTemplate: customTemplate.trim() || null,
    };
    if (isMerchant) {
      merchantSaveMut.mutate(payload);
    } else {
      adminSaveMut.mutate(payload);
    }
  };

  const handleVerify = () => {
    const payload = {
      pageId: pageId.trim() || undefined,
      pageAccessToken: pageAccessToken.trim() || undefined,
    };
    if (isMerchant) {
      merchantVerifyMut.mutate(payload);
    } else {
      adminVerifyMut.mutate(payload);
    }
  };

  const recentLogs = (data?.recentLogs ?? []).slice(0, 5);

  return (
    <Card className={isMerchant ? "border-blue-200/80" : undefined}>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base flex items-center gap-2">
            <Share2 className="w-4 h-4 text-blue-600" />
            {isMerchant ? "CardZx Facebook 專頁分享設定" : "CardZx 全站預設 Facebook 專頁自動分享"}
          </CardTitle>
          {data?.configured ? (
            <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50">
              已連線專頁
            </Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              尚未設定
            </Badge>
          )}
        </div>
        <CardDescription className="text-xs leading-relaxed">
          {isMerchant
            ? "設定你自己的 Facebook Fan Page 後，卡牌市場的分享選單會為你顯示專屬「發佈至 Facebook 專頁」按鈕（只限商戶本人可見），亦可開啟上架自動分享。"
            : "開啟後，全站任何用戶在 CardZx 上架出售卡牌或徵收（WTB）時，系統會自動發佈到預設官方 Facebook Fan Page。若商戶已設定相同專頁 ID，系統會自動去重。"}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {isLoading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          </div>
        ) : (
          <>
            {/* 自動分享總開關 */}
            <div className="rounded-xl bg-blue-50/60 border border-blue-100 p-3 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label className="text-sm font-semibold text-gray-900">
                    啟用上架自動分享至 Facebook 專頁
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {isMerchant
                      ? "開啟後，你每次在 CardZx 上架卡牌或發佈徵收時，會自動背景發帖到下方預設專頁。"
                      : "開啟後，各用戶在 CardZx 上架卡牌或發佈徵收時，均會自動背景發帖到下方預設專頁。"}
                  </p>
                </div>
                <Switch checked={autoShareEnabled} onCheckedChange={setAutoShareEnabled} />
              </div>

              {autoShareEnabled && (
                <div className="flex flex-wrap gap-4 pt-2 border-t border-blue-100">
                  <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
                    <Switch checked={autoShareListing} onCheckedChange={setAutoShareListing} />
                    自動分享出售上架（Listing）
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
                    <Switch checked={autoShareWtb} onCheckedChange={setAutoShareWtb} />
                    自動分享徵收（WTB）
                  </label>
                </div>
              )}
            </div>

            {/* 專頁名稱 + Page ID */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor={`card-fb-name-${mode}`} className="text-xs font-medium">
                  專頁顯示名稱（選填）
                </Label>
                <input
                  id={`card-fb-name-${mode}`}
                  type="text"
                  value={pageName}
                  onChange={(e) => setPageName(e.target.value)}
                  placeholder="例：大BB卡牌專頁"
                  maxLength={120}
                  className="w-full px-3 py-2 text-sm outline-none"
                  style={INPUT_STYLE}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={`card-fb-id-${mode}`} className="text-xs font-medium">
                  Facebook Page ID
                </Label>
                <input
                  id={`card-fb-id-${mode}`}
                  type="text"
                  value={pageId}
                  onChange={(e) => setPageId(e.target.value)}
                  placeholder="例：102938475612345"
                  maxLength={100}
                  className="w-full px-3 py-2 text-sm outline-none font-mono"
                  style={INPUT_STYLE}
                />
              </div>
            </div>

            {/* Page Access Token */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={`card-fb-token-${mode}`} className="text-xs font-medium">
                  Facebook Page Access Token
                </Label>
                {data?.hasToken && !clearToken && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-emerald-700 font-mono">
                      已儲存（{data.tokenHint ?? "••••"}）
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setClearToken(true);
                        setPageAccessToken("");
                      }}
                      className="text-[11px] text-red-600 hover:underline flex items-center gap-0.5"
                    >
                      <Trash2 className="w-3 h-3" />清除
                    </button>
                  </div>
                )}
                {clearToken && (
                  <span className="text-[11px] text-amber-700">儲存後將會清除現有 Token</span>
                )}
              </div>
              <input
                id={`card-fb-token-${mode}`}
                type="password"
                value={pageAccessToken}
                onChange={(e) => {
                  setPageAccessToken(e.target.value);
                  if (clearToken) setClearToken(false);
                }}
                placeholder={data?.hasToken ? "留空則維持現有 Token，或貼上新 Token 覆蓋" : "貼上具備 pages_manage_posts 權限的 Page Access Token"}
                className="w-full px-3 py-2 text-sm outline-none font-mono"
                style={INPUT_STYLE}
                autoComplete="off"
              />
            </div>

            {/* 發帖模式 */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">發帖方式</Label>
              <Select value={postMode} onValueChange={(v) => setPostMode(v === "photo" ? "photo" : "link")}>
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="link">連結預覽貼文（點擊卡片直入網站商品頁）</SelectItem>
                  <SelectItem value="photo">圖片＋文案貼文（直接上載卡牌圖片）</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 自訂文案模板 */}
            <div className="space-y-1.5">
              <Label htmlFor={`card-fb-tpl-${mode}`} className="text-xs font-medium">
                自訂發帖文案模板（選填，留空則使用系統預設格式）
              </Label>
              <Textarea
                id={`card-fb-tpl-${mode}`}
                rows={3}
                value={customTemplate}
                onChange={(e) => setCustomTemplate(e.target.value)}
                placeholder={"可用變數：{game} {cardName} {rarity} {setName} {price} {url}"}
                maxLength={2000}
                className="text-sm bg-white"
              />
            </div>

            {/* 操作按鈕 */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={handleVerify}
                disabled={isVerifying || isSaving}
                className="gap-1.5 border-blue-200 text-blue-700 hover:bg-blue-50"
              >
                {isVerifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plug className="w-4 h-4" />}
                驗證專頁連線
              </Button>
              <Button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className="bg-blue-600 hover:bg-blue-700 text-white border-0 gap-1.5"
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                儲存設定
              </Button>
            </div>

            {/* 最近發佈紀錄 */}
            {recentLogs.length > 0 && (
              <div className="pt-3 border-t border-gray-100 space-y-2">
                <p className="text-xs font-semibold text-gray-700">最近分享紀錄</p>
                <div className="space-y-1.5">
                  {recentLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-start justify-between gap-2 text-xs px-2.5 py-2 rounded-lg bg-gray-50 border border-gray-100"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {log.status === "success" ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          )}
                          <span className="font-medium text-gray-800">
                            {log.itemType === "wtb" ? `徵收 #${log.itemId}` : `上架 #${log.itemId}`}
                          </span>
                          <Badge variant="outline" className="text-[10px] py-0 px-1.5">
                            {log.triggerMode === "auto" ? "自動" : "手動"}
                          </Badge>
                        </div>
                        {log.errorMessage && (
                          <p className="text-[11px] text-red-600 break-all">{log.errorMessage}</p>
                        )}
                      </div>
                      <span className="text-[10px] text-muted-foreground shrink-0">
                        {log.createdAt ? new Date(log.createdAt).toLocaleString("zh-HK", { hour12: false }) : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
