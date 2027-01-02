/**
 * 複式選號邏輯：參與者提名號碼全部優先入選（按票數／提名先後排序，
 * 最多 N 個），電腦隨機補號只補餘下 N - 提名數 個位；
 * 補號同提名重複嘅跳過。回傳排序後顯示次序。
 * 例：提名 [8,49,36,11] + 補號 [23,24,27,33]，N=7
 *     → 提名全入 + 補號頭3個 → [8,11,23,24,27,36,49]（33 落選，唔係 49）
 */
export function selectMultipleNumbers(
  nominationNumbers: readonly number[] | null | undefined,
  fillNumbers: readonly number[] | null | undefined,
  multipleCount: number,
): number[] {
  const count = Math.max(0, Math.floor(multipleCount || 0));
  if (count === 0) return [];
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 49;
  const picked: number[] = [];
  const seen = new Set<number>();
  for (const raw of nominationNumbers ?? []) {
    const n = Number(raw);
    if (!valid(n) || seen.has(n) || picked.length >= count) continue;
    seen.add(n);
    picked.push(n);
  }
  for (const raw of fillNumbers ?? []) {
    const n = Number(raw);
    if (!valid(n) || seen.has(n) || picked.length >= count) continue;
    seen.add(n);
    picked.push(n);
  }
  return picked.sort((a, b) => a - b);
}

/** 實際用咗嘅電腦補號：提名入選後餘下位先用補號，唔顯示多餘儲存補號 */
export function usedFillNumbers(
  nominationNumbers: readonly number[] | null | undefined,
  fillNumbers: readonly number[] | null | undefined,
  multipleCount: number,
): number[] {
  const count = Math.max(0, Math.floor(multipleCount || 0));
  if (count === 0) return [];
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 49;
  const seen = new Set<number>();
  let picked = 0;
  for (const raw of nominationNumbers ?? []) {
    const n = Number(raw);
    if (!valid(n) || seen.has(n) || picked >= count) continue;
    seen.add(n); picked += 1;
  }
  const used: number[] = [];
  for (const raw of fillNumbers ?? []) {
    const n = Number(raw);
    if (!valid(n) || seen.has(n) || picked >= count) continue;
    seen.add(n); picked += 1; used.push(n);
  }
  return used;
}

/** 我哋複式中獎號碼：複式 ∩ 六個攪出號碼；特別號碼分開計 */
export function multipleHits(
  multipleNumbers: readonly number[] | null | undefined,
  drawnNumbers: readonly number[] | null | undefined,
  extraNumber?: number | null,
): { hits: number[]; specialHit: boolean } {
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 49;
  const drawn = new Set((drawnNumbers ?? []).map(Number).filter(valid));
  const hits = [...new Set((multipleNumbers ?? []).map(Number).filter(valid))]
    .filter((n) => drawn.has(n)).sort((a, b) => a - b);
  const extra = Number(extraNumber);
  const specialHit = valid(extra) && (multipleNumbers ?? []).map(Number).includes(extra);
  return { hits, specialHit };
}

export interface BettingSetPlan { count: number; cost: number }
export interface BettingPlan {
  sets: BettingSetPlan[];
  computer: number;
  leftover: number;
  totalSlots: number;
  /** 第一組號碼數（舊顯示兼容） */
  multipleCount: number;
}

/** 半注複式成本：C(count,6) 注 × $5。count 7..49 */
export function halfMultipleCost(count: number): number {
  const n = Math.floor(count || 0);
  if (n < 7 || n > 49) return 0;
  let combinations = 1;
  for (let i = 1; i <= 6; i++) combinations = (combinations * (n - 6 + i)) / i;
  return Math.round(combinations) * 5;
}

/**
 * 投注理念（簡單直接）：複式買半注，盡量買多啲號碼，擴大中獎機會。
 * 總額先買最大一組半注複式，餘額再買下一組最大半注複式，如此類推；
 * 餘額唔夠7個號碼複式（$35）先買電腦飛，每條$10。
 * 例：$21,000 → 14($15,015)+12($4,620)+10($1,050)+8($140)+8($140)+7($35)，電腦飛0條。
 * 例：$80 → 7($35)+7($35)+電腦飛1條($10)。
 */
export function bettingPlanFromTotal(totalAmount: number): BettingPlan {
  let remaining = Math.max(0, Math.floor(totalAmount || 0));
  const sets: BettingSetPlan[] = [];
  while (remaining >= halfMultipleCost(7)) {
    let count = 7;
    while (count < 49 && halfMultipleCost(count + 1) <= remaining) count += 1;
    const cost = halfMultipleCost(count);
    sets.push({ count, cost });
    remaining -= cost;
  }
  const computer = Math.floor(remaining / 10);
  remaining -= computer * 10;
  return {
    sets,
    computer,
    leftover: remaining,
    totalSlots: sets.reduce((sum, s) => sum + s.count, 0),
    multipleCount: sets[0]?.count ?? 0,
  };
}

/**
 * 提名號碼按票數（傳入已按票數排序）輪流分配入各組，最高票先入第一組；
 * 提名唔夠位先用電腦補號。全部49個號碼用晒仍有位，先由最高票號碼開始重複，
 * 同一組內唔重複。available 唔夠 min(總位,49) 時 missing > 0，即仲要電腦補號。
 */
export function allocateBettingSets(
  nominationNumbers: readonly number[] | null | undefined,
  fillNumbers: readonly number[] | null | undefined,
  sets: readonly BettingSetPlan[],
): { sets: number[][]; usedFill: number[]; missing: number; complete: boolean } {
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 49;
  const nominations: number[] = [];
  const seen = new Set<number>();
  for (const raw of nominationNumbers ?? []) {
    const n = Number(raw);
    if (!valid(n) || seen.has(n)) continue;
    seen.add(n); nominations.push(n);
  }
  const fills: number[] = [];
  for (const raw of fillNumbers ?? []) {
    const n = Number(raw);
    if (!valid(n) || seen.has(n)) continue;
    seen.add(n); fills.push(n);
  }
  const sequence = [...nominations, ...fills];
  const totalSlots = sets.reduce((sum, s) => sum + s.count, 0);
  const missing = Math.max(0, Math.min(totalSlots, 49) - sequence.length);
  const allocated: number[][] = sets.map(() => []);
  const usedFill: number[] = [];
  if (totalSlots === 0 || sequence.length === 0) {
    return { sets: allocated, usedFill, missing, complete: totalSlots === 0 };
  }
  // 輪流派入各組（跳過已滿組別）；派完一輪49個先重複最高票號碼
  let cursor = 0;
  let assigned = 0;
  const target = Math.min(totalSlots, sequence.length >= 49 ? totalSlots : sequence.length);
  while (assigned < target) {
    let progressed = false;
    for (let i = 0; i < sets.length && assigned < target; i++) {
      if (allocated[i].length >= sets[i].count) continue;
      // 同組唔重複：搵下一個未入呢組嘅號碼
      let n = sequence[cursor % sequence.length];
      let guard = 0;
      while (allocated[i].includes(n) && guard < sequence.length) {
        cursor += 1; guard += 1;
        n = sequence[cursor % sequence.length];
      }
      if (allocated[i].includes(n)) continue;
      allocated[i].push(n);
      if (fills.includes(n) && !usedFill.includes(n)) usedFill.push(n);
      cursor += 1;
      assigned += 1;
      progressed = true;
    }
    if (!progressed) break;
  }
  for (const set of allocated) set.sort((a, b) => a - b);
  return { sets: allocated, usedFill, missing, complete: missing === 0 && assigned >= totalSlots };
}
