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
