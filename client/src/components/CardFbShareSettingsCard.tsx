import { useState, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { useConfirm } from "@/components/ui/confirm-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Save, Loader2, CheckCircle2, AlertCircle, Share2, Trash2, Plug,
  ChevronDown, ChevronUp, Unlink, RefreshCw
} from "lucide-react";

interface CardFbShareSettingsCardProps {
  mode: "merchant" | "admin";
}

const INPUT_STYLE: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #E5E5E5",
  borderRadius: "12px",
};

const FacebookIconWhite = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 fill-white" aria-hidden="true">
    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
  </svg>
);

export default function CardFbShareSettingsCard({ mode }: CardFbShareSettingsCardProps) {
  const isMerchant = mode === "merchant";
  const confirmDialog = useConfirm();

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
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [pickToken, setPickToken] = useState<string | null>(null);

  const applyConfigToForm = (cfg: {
    pageName?: string | null;
    pageId?: string | null;
    autoShareEnabled?: boolean;
    autoShareListing?: boolean;
    autoShareWtb?: boolean;
    postMode?: string;
    customTemplate?: string | null;
  }) => {
    setPageName(cfg.pageName ?? "");
    setPageId(cfg.pageId ?? "");
    setAutoShareEnabled(Boolean(cfg.autoShareEnabled));
    setAutoShareListing(cfg.autoShareListing !== false);
    setAutoShareWtb(cfg.autoShareWtb !== false);
    setPostMode(cfg.postMode === "photo" ? "photo" : "link");
    setCustomTemplate(cfg.customTemplate ?? "");
    setInitialized(true);
  };

  // Handle OAuth callback query params cleanly
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("fb_page_connected");
    const connectedName = params.get("fb_page_name");
    const fbError = params.get("fb_page_error");
    const pick = params.get("fb_page_pick");

    if (!connected && !fbError && !pick) return;

    if (connected === "1") {
      toast.success(connectedName ? `已成功連結 Facebook 專頁：${connectedName}` : "已成功連結 Facebook 專頁");
      refetch().then((r) => {
        if (r.data) applyConfigToForm(r.data);
      });
    } else if (fbError) {
      toast.error(fbError, { duration: 7000 });
    } else if (pick) {
      setPickToken(pick);
    }

    params.delete("fb_page_connected");
    params.delete("fb_page_name");
    params.delete("fb_page_error");
    params.delete("fb_page_pick");
    const qs = params.toString();
    const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", cleanUrl);
  }, [refetch]);

  const pendingPagesQuery = trpc.cardTrading.getPendingFbPages.useQuery(
    { pickToken: pickToken ?? "", mode },
    { enabled: Boolean(pickToken) }
  );

  const selectPendingMut = trpc.cardTrading.selectPendingFbPage.useMutation({
    onSuccess: (res) => {
      toast.success(`已成功連結 Facebook 專頁：${res.pageName}`);
      setPickToken(null);
      if (res.config) {
        applyConfigToForm(res.config);
      }
      refetch();
    },
    onError: (err) => toast.error(err.message || "連結專頁失敗"),
  });

  const disconnectMut = trpc.cardTrading.disconnectCardFbPage.useMutation({
    onSuccess: () => {
      toast.success("已解除 Facebook 專頁連結");
      setPageName("");
      setPageId("");
      setPageAccessToken("");
      setAutoShareEnabled(false);
      setClearToken(false);
      refetch();
    },
    onError: (err) => toast.error(err.message || "解除連結失敗"),
  });

  useEffect(() => {
    if (!data || initialized) return;
    applyConfigToForm(data);
  }, [data, initialized]);

  const merchantSaveMut = trpc.cardTrading.saveMyCardFbShareConfig.useMutation({
    onSuccess: (saved) => {
      toast.success("CardZx Facebook 專頁設定已儲存");
      setPageAccessToken("");
      setClearToken(false);
      if (saved) applyConfigToForm(saved);
      refetch();
    },
    onError: (err) => toast.error(err.message || "儲存失敗"),
  });

  const adminSaveMut = trpc.cardTrading.adminSaveCardFbShareConfig.useMutation({
    onSuccess: (saved) => {
      toast.success("全站 CardZx Facebook 專頁設定已儲存");
      setPageAccessToken("");
      setClearToken(false);
      if (saved) applyConfigToForm(saved);
      refetch();
    },
    onError: (err) => toast.error(err.message || "儲存失敗"),
  });

  const merchantVerifyMut = trpc.cardTrading.verifyMyCardFbPage.useMutation({
    onSuccess: (res) => {
      if (res.pageName && !pageName.trim()) {
        setPageName(res.pageName);
      }
      toast.success(`連線正常！專頁名稱：${res.pageName || res.pageId}`);
    },
    onError: (err) => toast.error(err.message || "驗證失敗"),
  });

  const adminVerifyMut = trpc.cardTrading.adminVerifyCardFbPage.useMutation({
    onSuccess: (res) => {
      if (res.pageName && !pageName.trim()) {
        setPageName(res.pageName);
      }
      toast.success(`連線正常！專頁名稱：${res.pageName || res.pageId}`);
    },
    onError: (err) => toast.error(err.message || "驗證失敗"),
  });

  const isSaving = isMerchant ? merchantSaveMut.isPending : adminSaveMut.isPending;
  const isVerifying = isMerchant ? merchantVerifyMut.isPending : adminVerifyMut.isPending;

  const handleConnectFacebook = () => {
    window.location.href = `/api/auth/facebook-page/start?mode=${mode}`;
  };

  const handleDisconnect = async () => {
    const ok = await confirmDialog({
      title: "確定解除 Facebook 專頁連結？",
      description: "解除後會同步關閉自動分享，之後隨時可再次一鍵連結。",
      confirmText: "確定解除",
      tone: "danger",
    });
    if (!ok) return;
    disconnectMut.mutate({ mode });
  };

  const handleSave = () => {
    const effectivePageName = showAdvanced
      ? (pageName.trim() || null)
      : (pageName.trim() || data?.pageName?.trim() || null);
    const effectivePageId = showAdvanced
      ? (pageId.trim() || null)
      : (pageId.trim() || data?.pageId?.trim() || null);

    const payload = {
      pageName: effectivePageName,
      pageId: effectivePageId,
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
  const pendingPages = pendingPagesQuery.data ?? [];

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
              已連結專頁
            </Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              尚未連結
            </Badge>
          )}
        </div>
        <CardDescription className="text-xs leading-relaxed">
          {isMerchant
            ? "一鍵授權連結你的 Facebook 專頁後，卡牌市場的分享選單會為你顯示專屬發佈按鈕（僅商戶本人可見），亦可開啟上架自動分享。"
            : "一鍵授權連結官方 Facebook 專頁並開啟自動分享後，全站任何用戶在 CardZx 上架出售卡牌或徵收（WTB）皆會自動發佈到該專頁。"}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {isLoading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          </div>
        ) : (
          <>
            {/* 多專頁選擇器（授權後若帳號有多個專頁） */}
            {pickToken && (
              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-blue-900">請選擇要連結的 Facebook 專頁</p>
                  <button
                    type="button"
                    onClick={() => setPickToken(null)}
                    className="text-xs text-blue-700 hover:underline"
                  >
                    取消
                  </button>
                </div>
                {pendingPagesQuery.isLoading ? (
                  <div className="flex items-center gap-2 text-xs text-blue-700 py-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    載入專頁清單中...
                  </div>
                ) : pendingPages.length === 0 ? (
                  <p className="text-xs text-red-600">專頁選擇已過期，請重新點選「一鍵連結 Facebook 專頁」。</p>
                ) : (
                  <div className="space-y-2">
                    {pendingPages.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={selectPendingMut.isPending}
                        onClick={() => selectPendingMut.mutate({ pickToken, mode, pageId: p.id })}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg bg-white border border-blue-200 hover:border-blue-400 hover:bg-blue-50/50 text-left transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {p.pictureUrl ? (
                            <img src={p.pictureUrl} alt={p.name} className="w-8 h-8 rounded-full object-cover shrink-0" />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 text-xs font-bold shrink-0">
                              FB
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                            <p className="text-[11px] text-muted-foreground font-mono">{p.id}</p>
                          </div>
                        </div>
                        <span className="text-xs font-medium text-blue-600 shrink-0">
                          {selectPendingMut.isPending ? "連結中..." : "選擇"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 一鍵授權主區塊 */}
            {data?.configured ? (
              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="text-sm font-semibold text-emerald-950 truncate">
                        {data.pageName || "Facebook 專頁"}
                      </span>
                    </div>
                    <p className="text-xs text-emerald-800/80 font-mono">
                      專頁編號：{data.pageId}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleVerify}
                      disabled={isVerifying}
                      className="h-8 text-xs bg-white border-emerald-200 text-emerald-700 hover:bg-emerald-50 gap-1"
                    >
                      {isVerifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plug className="w-3.5 h-3.5" />}
                      測試連線
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleConnectFacebook}
                      className="h-8 text-xs bg-white border-blue-200 text-blue-700 hover:bg-blue-50 gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      切換專頁
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleDisconnect}
                      disabled={disconnectMut.isPending}
                      className="h-8 text-xs bg-white border-red-200 text-red-600 hover:bg-red-50 gap-1"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      解除連結
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-blue-50/60 border border-blue-100 p-4 text-center space-y-2.5">
                <p className="text-xs text-gray-700 leading-relaxed">
                  點一下下方按鈕登入 Facebook 並勾選你的專頁，系統會自動完成專頁連結與權杖設定，完全無需手動複製 ID 或 Token。
                </p>
                <Button
                  type="button"
                  onClick={handleConnectFacebook}
                  className="bg-[#1877F2] hover:bg-[#166FE5] text-white border-0 gap-2 px-5"
                >
                  <FacebookIconWhite />
                  一鍵連結 Facebook 專頁
                </Button>
              </div>
            )}

            {/* 自動分享開關 */}
            <div className="rounded-xl bg-gray-50/80 border border-gray-200/80 p-3 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label className="text-sm font-semibold text-gray-900">
                    啟用上架自動分享至 Facebook 專頁
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {isMerchant
                      ? "開啟後，你每次在 CardZx 上架卡牌或發佈徵收時，會自動背景發帖到已連結專頁。"
                      : "開啟後，各用戶在 CardZx 上架卡牌或發佈徵收時，均會自動背景發帖到已連結專頁。"}
                  </p>
                </div>
                <Switch checked={autoShareEnabled} onCheckedChange={setAutoShareEnabled} />
              </div>

              {autoShareEnabled && (
                <div className="flex flex-wrap gap-4 pt-2 border-t border-gray-200/80">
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

            {/* 發帖方式 + 自訂文案模板 */}
            <div className="space-y-3">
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
            </div>

            {/* 進階設定（預設收合，保留手動輸入備用） */}
            <div className="border-t border-gray-100 pt-2">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-gray-800 transition-colors"
              >
                {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                進階設定：手動輸入 Page ID / Token（選用）
              </button>

              {showAdvanced && (
                <div className="mt-3 space-y-3 rounded-xl bg-gray-50 border border-gray-200/70 p-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor={`card-fb-name-${mode}`} className="text-xs font-medium">
                        專頁顯示名稱
                      </Label>
                      <input
                        id={`card-fb-name-${mode}`}
                        type="text"
                        value={pageName}
                        onChange={(e) => setPageName(e.target.value)}
                        placeholder="例：hongX Collections"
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
                        placeholder="例：100054307897484"
                        maxLength={100}
                        className="w-full px-3 py-2 text-sm outline-none font-mono"
                        style={INPUT_STYLE}
                      />
                    </div>
                  </div>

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
                      placeholder={data?.hasToken ? "留空則維持現有 Token，或貼上新 Token 覆蓋" : "貼上 EAA 開頭的 Page Access Token"}
                      className="w-full px-3 py-2 text-sm outline-none font-mono"
                      style={INPUT_STYLE}
                      autoComplete="off"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 儲存按鈕 */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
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
