// guard-bash.mjs — quyết định cho hook pre-bash-guard: danh sách lệnh cấm (CLAUDE.md "Cấm tuyệt đối").

export const BLOCKED = [
  { id: 'B01', re: /\bnpm\s+(install|i|add|ci|uninstall|update)\b|\b(pnpm|yarn)\s+(add|install|remove)\b/,
    why: 'cài/gỡ dependency phải do người làm' },
  { id: 'B02', re: /\bgit\s+(commit|push|reset|clean|checkout|rebase|merge|switch|restore)\b/,
    why: 'thao tác git ghi lịch sử/nhánh phải do người làm' },
  { id: 'B03', re: /\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|Remove-Item\b.*-Recurse/i, why: 'xoá đệ quy' },
  { id: 'B04', re: /\bsudo\b/, why: 'không dùng sudo' },
  { id: 'B05', re: /\b(curl|wget|Invoke-WebRequest|iwr)\b/i, why: 'không tải từ mạng' },
  { id: 'B06', re: /\bsed\s+(-[a-zA-Z]*i|--in-place)/, why: 'sửa file phải qua Edit để hook kiểm' },
  { id: 'B07', re: /\bpython3?\b|\bpy\s/, why: 'không chạy python tuỳ ý' },
  { id: 'B08', re: /\bnode\s+(-e|--eval|--input-type)\b.*\b(writeFile|appendFile|rmSync|unlink|renameSync)/,
    why: 'không ghi file bằng node -e' },
  { id: 'B09', re: />{1,2}\s*["']?[\w./-]+\.(m?js|ts|vue|bwt|css|json|md)\b/,
    why: 'không chuyển hướng ghi vào file mã' }
];

/** allowList: chuỗi tiền tố lệnh được phép tuyệt đối (config.bashAllow). */
export function decideBash(command, { allowList = [], role = 'builder' } = {}) {
  const cmd = String(command ?? '').trim();
  if (role === 'human') return { allow: true, hits: [] };
  if (allowList.some((p) => cmd === p || cmd.startsWith(`${p} `))) return { allow: true, hits: [] };
  const hits = BLOCKED.filter((b) => b.re.test(cmd)).map(({ id, why }) => ({ id, why }));
  return { allow: hits.length === 0, hits };
}

export function formatBashBlock(hits) {
  return ['[GUARDRAIL] Lệnh bị chặn:', ...hits.map((h) => `- ${h.id}: ${h.why}`),
    'Nếu thật sự cần, dừng lại và nhờ người chạy tay.'].join('\n');
}
