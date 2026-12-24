// Gộp tiêu chí nghiệm thu: mỗi lần lập kế hoạch lại / Agent PM xoay hướng chỉ thêm ý mới, ý cũ được diễn đạt lại
// thì thay tại chỗ bằng bản mới (chống phình như F-001 pharma: 32 tiêu chí, phần lớn là cùng một ý).

// Hai câu cùng ý khi trùng ≥ 50% tập từ (Jaccard) hoặc câu ngắn gần như nằm trọn trong câu dài (≥ 85%).
const JACCARD_MIN = 0.5;
const CONTAIN_MIN = 0.85;

/** Tập từ khoá đã bỏ dấu tiếng Việt, chữ thường, bỏ từ 1 ký tự. */
export function criterionTokens(text) {
  const plain = String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
  return new Set(plain.split(/[^a-z0-9]+/).filter((w) => w.length > 1));
}

/** Hai tiêu chí có phải cùng một ý (diễn đạt lại) không. */
export function sameCriterion(a, b) {
  const A = criterionTokens(a);
  const B = criterionTokens(b);
  if (!A.size || !B.size) return String(a).trim() === String(b).trim();
  let shared = 0;
  for (const w of A) if (B.has(w)) shared += 1;
  const jaccard = shared / (A.size + B.size - shared);
  const contain = shared / Math.min(A.size, B.size);
  return jaccard >= JACCARD_MIN || contain >= CONTAIN_MIN;
}

/**
 * Nối các danh sách theo thứ tự; tiêu chí sau trùng ý với tiêu chí đã có thì thay tại chỗ (bản sau thường
 * cụ thể hơn), không thì thêm cuối. Gọi với 1 danh sách để dọn danh sách đã phình.
 * @param {...Array<string>} lists
 * @returns {string[]}
 */
export function mergeCriteria(...lists) {
  const out = [];
  for (const raw of lists.flat()) {
    const item = String(raw ?? '').trim();
    if (!item) continue;
    const at = out.findIndex((x) => sameCriterion(x, item));
    if (at < 0) {
      out.push(item);
      continue;
    }
    out[at] = item;
    // Bản mới có thể trùng ý với nhiều bản cũ: giữ một vị trí, bỏ các bản còn lại.
    for (let j = out.length - 1; j > at; j -= 1) if (sameCriterion(out[j], item)) out.splice(j, 1);
  }
  return out;
}

/** Thêm tiêu chí suy luận (mặc định chung chung) chỉ khi chưa có ý tương đương; không thay tiêu chí đã có. */
export function addMissingCriteria(base, extra = []) {
  const out = mergeCriteria(base);
  for (const raw of extra) {
    const item = String(raw ?? '').trim();
    if (item && !out.some((x) => sameCriterion(x, item))) out.push(item);
  }
  return out;
}
