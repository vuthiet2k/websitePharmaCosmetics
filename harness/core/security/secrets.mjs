// Values never leave the scanner: reports contain rule identifiers and locations, never matching credential bytes.
const PATTERNS = [
  ['aws-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/g],
  ['provider-key', /\bsk-(?:ant-[A-Za-z0-9_-]{20,}|proj-[A-Za-z0-9_-]{20,}|[A-Za-z0-9]{40,})\b/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
  ['private-key', /-----BEGIN ([A-Z ]*PRIVATE KEY)-----\r?\n[A-Za-z\d+/=\r\n]{32,}-----END \1-----/g],
  ['hardcoded-password', /\b(?:password|passwd|pwd)\s*[:=]\s*['"][^'"\r\n]{4,}['"]/gi],
];

export function entropy(value) {
  const counts = new Map();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let score = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    score -= p * Math.log2(p);
  }
  return score;
}

export function scanSecrets(text) {
  const issues = [];
  const add = (rule, index) => issues.push({ rule, line: text.slice(0, index).split('\n').length });
  for (const [rule, pattern] of PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) add(rule, match.index);
  }
  // Hex digests, public keys, module paths and ordinary sentences are not secret candidates.
  const strings = /['"]([A-Za-z0-9+/=_-]{32,512})['"]/g;
  for (const match of text.matchAll(strings)) {
    const value = match[1];
    if (/^[a-fA-F0-9]+$/.test(value) || value.startsWith('sha256')) continue;
    const integrity = /^sha(256|384|512)-([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (integrity && Buffer.from(integrity[2], 'base64').length === Number(integrity[1]) / 8) continue;
    if (/[A-Z]/.test(value) && /[a-z]/.test(value) && /[0-9]/.test(value) && entropy(value) >= 4.5) {
      add('high-entropy-secret', match.index);
    }
  }
  return issues;
}
