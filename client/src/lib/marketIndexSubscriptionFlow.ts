export type MarketIndexSubscriptionOrder = {
  orderNo?: string | null;
  status?: string | null;
} | null | undefined;

export function marketIndexSubscriptionEntryStep(
  isAuthenticated: boolean,
  hasActiveSubscription: boolean,
): 1 | 2 | null {
  if (!isAuthenticated) return 1;
  return hasActiveSubscription ? null : 2;
}

export function pendingMarketIndexOrderToCancel(
  order: MarketIndexSubscriptionOrder,
): string | null {
  return order?.status === "pending_payment" && order.orderNo
    ? order.orderNo
    : null;
}

export function hasPendingMarketIndexConfirmation(
  order: MarketIndexSubscriptionOrder,
): boolean {
  return order?.status === "pending_confirmation";
}
