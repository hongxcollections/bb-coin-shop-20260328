export function canCancelMarketIndexOrder(status: string): boolean {
  return status === "pending_payment";
}
