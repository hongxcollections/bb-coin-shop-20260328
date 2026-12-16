/**
 * 虛擬商店中文複合搜尋與排名模組
 *
 * 功能：
 * 1. 空格分隔多關鍵字（AND 邏輯）：例如「悟空 畫板」、「龍珠 1997」，每個詞都必須命中。
 * 2. 複合中文拆詞（無空格）：例如「悟空畫板」、「畫板悟空」，即使兩詞在貨品文字中不相鄰或次序相反亦能命中。
 * 3. 中英數字混合自動邊界拆詞：例如「龍珠1997」、「悟空184」、「#13」。
 * 4. 嚴防單字元誤配：多字中文詞不會降級為單字元匹配，因此「悟空不存在詞」不會誤中。
 * 5. 排名：完整字串完全符合（品名／編號優先，其次全文）> 多詞／複合詞全部命中品名 > 全部命中跨欄位。
 */

export interface SearchableVirtualShopItem {
  id: number;
  itemNumber: number;
  itemCode: string;
  name: string;
  tagLabel?: string | null;
  category: string;
  infoText?: string | null;
  caseTitle?: string | null;
}

const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const PURE_CJK_RE = /^[\u4e00-\u9fff\u3400-\u4dbf]+$/;

// Optional Intl.Segmenter for Traditional Chinese word segmentation
let _zhSegmenter: any = null;
try {
  if (typeof Intl !== "undefined" && typeof (Intl as any).Segmenter === "function") {
    _zhSegmenter = new (Intl as any).Segmenter("zh-Hant", { granularity: "word" });
  }
} catch {
  _zhSegmenter = null;
}

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u3000\t\r\n]+/g, " ")
    .replace(/[／/·•,，、]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 將單個空白分隔 token 依中／英數邊界再細分（例如「悟空184」→「悟空」「184」，「#13」→「13」）。
 */
function splitMixedScriptToken(token: string): string[] {
  const cleaned = token.replace(/^#+/, "").trim();
  if (!cleaned) return [];
  const parts: string[] = [];
  let buf = "";
  let prevIsCjk: boolean | null = null;
  for (const ch of cleaned) {
    const isCjk = CJK_RE.test(ch);
    if (prevIsCjk !== null && isCjk !== prevIsCjk && buf) {
      parts.push(buf);
      buf = ch;
    } else {
      buf += ch;
    }
    prevIsCjk = isCjk;
  }
  if (buf) parts.push(buf);
  return parts.filter(Boolean);
}

/**
 * 檢查一段連續中文詞（長度 ≥ 4）能否被完全切分為若干個長度 ≥ 2 的子詞，且每個子詞都出現於 haystack。
 * 使用 O(L²) DP，避免任何單字元誤配。
 */
function canCoverWithMin2CharChunks(cjkRun: string, haystack: string): boolean {
  const len = cjkRun.length;
  if (len < 4) return haystack.includes(cjkRun);
  // Limit DP length to keep worst-case instant
  if (len > 24) return haystack.includes(cjkRun);

  const dp = new Array<boolean>(len + 1).fill(false);
  dp[0] = true;
  for (let i = 2; i <= len; i++) {
    for (let j = 0; j <= i - 2; j++) {
      if (!dp[j]) continue;
      // Avoid trivial full-string slice so we actually require >= 2 chunks when exact match failed
      if (j === 0 && i === len) continue;
      const chunk = cjkRun.slice(j, i);
      if (haystack.includes(chunk)) {
        dp[i] = true;
        break;
      }
    }
  }
  return dp[len];
}

/**
 * 使用 Intl.Segmenter 拆詞並檢查所有詞段是否都命中 haystack（要求至少有 2 個詞且至少含一個長度 ≥ 2 的詞，避免純單字誤配）。
 */
function matchesViaSegmenter(cjkRun: string, haystack: string): boolean {
  if (!_zhSegmenter || cjkRun.length < 4) return false;
  const segs: string[] = [];
  for (const s of _zhSegmenter.segment(cjkRun)) {
    const word = String(s.segment || "").trim();
    if (word) segs.push(word);
  }
  if (segs.length < 2) return false;
  const hasMultiChar = segs.some((w) => w.length >= 2);
  if (!hasMultiChar) return false;
  // Require every single segment to appear in haystack
  return segs.every((w) => haystack.includes(w));
}

function matchSingleAtom(atom: string, haystack: string): boolean {
  if (!atom) return true;
  if (haystack.includes(atom)) return true;
  if (PURE_CJK_RE.test(atom) && atom.length >= 4) {
    if (matchesViaSegmenter(atom, haystack)) return true;
    if (canCoverWithMin2CharChunks(atom, haystack)) return true;
  }
  return false;
}

/**
 * 計算單件貨品對搜尋詞的符合分數；回傳 0 代表不符合。
 *
 * 分數等級：
 * - 400：編號完全符合（如搜尋「13」或「#13」命中 #13）或完整搜尋字串完全命中品名／編碼
 * - 300：完整搜尋字串完全命中描述／類別／展櫃名稱
 * - 250：所有關鍵字／複合中文子詞全部命中品名
 * - 200：所有關鍵字／複合中文子詞全部命中跨欄位（名稱＋類別＋描述＋展櫃名稱＋編號）
 */
export function scoreVirtualShopItemSearch(
  item: SearchableVirtualShopItem,
  rawQuery: string
): number {
  const normQuery = normalizeText(rawQuery);
  if (!normQuery) return 1;

  const numStr = String(item.itemNumber);
  const nameHay = normalizeText(`${item.name} ${item.tagLabel ?? ""}`);
  const codeHay = normalizeText(`${item.itemCode} #${numStr} ${numStr}`);
  const fullHay = normalizeText(
    `${item.itemNumber} #${item.itemNumber} ${item.itemCode} ${item.name} ${item.tagLabel ?? ""} ${item.category} ${item.infoText ?? ""} ${item.caseTitle ?? ""}`
  );

  // Exact item number match (e.g. "13" or "#13")
  const strippedNum = normQuery.replace(/^#+/, "");
  if (/^\d+$/.test(strippedNum) && strippedNum === numStr) {
    return 420;
  }

  // Tier 1: Exact full normalized query substring match
  if (nameHay.includes(normQuery) || codeHay.includes(normQuery)) {
    return 400;
  }
  if (fullHay.includes(normQuery)) {
    return 300;
  }

  // Tier 2: Multi-keyword (space-separated AND) + mixed-script + compound Chinese decomposition
  const rawTokens = normQuery.split(" ").filter(Boolean);
  const atoms = rawTokens.flatMap(splitMixedScriptToken);
  if (atoms.length === 0) return 0;

  // All atoms must match in fullHay (strict AND logic)
  const allMatchFull = atoms.every((atom) => matchSingleAtom(atom, fullHay));
  if (!allMatchFull) return 0;

  // Higher rank if all atoms match right inside the item name
  const allMatchName = atoms.every((atom) => matchSingleAtom(atom, nameHay));
  return allMatchName ? 250 : 200;
}
