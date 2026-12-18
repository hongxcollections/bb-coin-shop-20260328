export function isBigBBMerchantApplication(
  application: { merchantName?: string | null; status?: string | null } | null | undefined
): boolean {
  const normalizedName = String(application?.merchantName ?? "").replace(/[®™\s]/g, "").trim();
  return application?.status === "approved" && normalizedName === "大BB錢幣店";
}

export function canManageKnowledgeBase(
  user: { role?: string | null },
  application: { merchantName?: string | null; status?: string | null } | null | undefined
): boolean {
  return user.role === "admin" || isBigBBMerchantApplication(application);
}
