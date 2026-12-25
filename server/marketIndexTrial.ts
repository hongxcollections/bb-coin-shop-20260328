export const MARKET_INDEX_TRIAL_DAYS = 30;

export type MarketIndexTrialStatus = "available" | "active" | "used" | "unavailable";

export type MarketIndexTrialRecord = {
  startedAt: Date | string;
  expiresAt: Date | string;
};

export type MarketIndexPaidAccess = {
  tier: "basic" | "pro";
  expiresAt: Date | string;
};

export type MarketIndexAccess = {
  active: boolean;
  isTrial: boolean;
  tier: "basic" | "pro";
  expiresAt: Date | string | null;
  trialStatus: MarketIndexTrialStatus;
};

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export function getMarketIndexTrialStatus(
  trial: MarketIndexTrialRecord | null,
  now = new Date(),
): MarketIndexTrialStatus {
  if (!trial) return "available";
  const expiresAt = asDate(trial.expiresAt);
  return Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() > now.getTime()
    ? "active"
    : "used";
}

export function resolveMarketIndexAccess(
  paidAccess: MarketIndexPaidAccess | null,
  trial: MarketIndexTrialRecord | null,
  now = new Date(),
): MarketIndexAccess {
  const trialStatus = getMarketIndexTrialStatus(trial, now);
  if (paidAccess) {
    return {
      active: true,
      isTrial: false,
      tier: paidAccess.tier,
      expiresAt: paidAccess.expiresAt,
      trialStatus,
    };
  }
  if (trialStatus === "active" && trial) {
    return {
      active: true,
      isTrial: true,
      tier: "basic",
      expiresAt: trial.expiresAt,
      trialStatus,
    };
  }
  return { active: false, isTrial: false, tier: "basic", expiresAt: null, trialStatus };
}

export function isDuplicateTrialError(error: unknown): boolean {
  let candidate = error;
  for (let depth = 0; depth < 4 && candidate && typeof candidate === "object"; depth += 1) {
    const details = candidate as { code?: unknown; errno?: unknown; cause?: unknown; message?: unknown };
    if (
      details.code === "ER_DUP_ENTRY" ||
      Number(details.errno) === 1062 ||
      (typeof details.message === "string" && /duplicate entry|unique constraint/i.test(details.message))
    ) {
      return true;
    }
    candidate = details.cause;
  }
  return false;
}

export type MarketIndexTrialClaimResult =
  | { status: "claimed" | "already-active" | "already-used"; trial: MarketIndexTrialRecord }
  | { status: "paid-active"; expiresAt: Date | string };

export type MarketIndexTrialRepository = {
  getActivePaidAccess(): Promise<MarketIndexPaidAccess | null>;
  getTrial(): Promise<MarketIndexTrialRecord | null>;
  createTrial(trial: MarketIndexTrialRecord): Promise<void>;
};

function existingTrialResult(
  trial: MarketIndexTrialRecord,
  now: Date,
): MarketIndexTrialClaimResult {
  return {
    status: getMarketIndexTrialStatus(trial, now) === "active" ? "already-active" : "already-used",
    trial,
  };
}

/**
 * The database's unique userId key is the final concurrency guard. A second
 * request can never replace or extend the original 30-day trial.
 */
export async function claimMarketIndexTrial(
  repository: MarketIndexTrialRepository,
  now = new Date(),
): Promise<MarketIndexTrialClaimResult> {
  const paidAccess = await repository.getActivePaidAccess();
  if (paidAccess) return { status: "paid-active", expiresAt: paidAccess.expiresAt };

  const existing = await repository.getTrial();
  if (existing) return existingTrialResult(existing, now);

  const trial = {
    startedAt: new Date(now),
    expiresAt: new Date(now.getTime() + MARKET_INDEX_TRIAL_DAYS * 24 * 60 * 60 * 1000),
  };
  try {
    await repository.createTrial(trial);
    return { status: "claimed", trial };
  } catch (error) {
    if (!isDuplicateTrialError(error)) throw error;
    const createdByConcurrentRequest = await repository.getTrial();
    if (!createdByConcurrentRequest) throw error;
    return existingTrialResult(createdByConcurrentRequest, now);
  }
}

export function formatMarketIndexTrialExpiry(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = asDate(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
