import { useParams } from "wouter";
import { FbProxyPanel } from "@/components/FbProxyPanel";

/** Facebook 代理出價登記頁（/auctions/:id/proxy）— 後備連結入口，內容同拍賣卡 popup 一樣。 */
export default function FbProxyRegister() {
  const params = useParams<{ id: string }>();
  return (
    <div className="mx-auto w-full max-w-md px-4 py-6">
      <FbProxyPanel auctionId={Number(params.id)} />
    </div>
  );
}
