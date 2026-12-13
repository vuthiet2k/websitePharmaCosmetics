// pre-bash-guard (docs/05 §1.2): heuristic chặn lệnh shell nguy hiểm/lách luật. L-Gate là chốt cuối.
const ALWAYS = [
  {
    re: /\bgit\s+(commit|push|reset|clean|checkout|rebase|merge|switch|restore|stash\s+drop|worktree\s+remove)\b/,
    why: 'git ghi lịch sử/nhánh là việc của Committer (P2)',
  },
  {
    re: new RegExp(
      [
        '\\brm\\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\\b',
        '\\bRemove-Item\\b.*-Recurse',
        '\\b(rmdir|rd)\\s+\\/s\\b',
      ].join('|'),
      'i',
    ),
    why: 'xoá đệ quy bị cấm',
  },
  { re: /\bsudo\b|\brunas\b/, why: 'nâng quyền bị cấm' },
  { re: /\b(curl|wget|Invoke-WebRequest|iwr)\b/i, why: 'tải mạng bị cấm (dùng người/approve)' },
  { re: /\bsed\s+(-[a-zA-Z]*i|--in-place)\b/, why: 'sed -i lách pre-edit-guard — dùng công cụ Edit' },
  { re: /\b(npm|pnpm|yarn|bun)\s+(install|add|i)\b/, why: 'thêm dependency phải qua người' },
  {
    re: /\bnode\s+(-e|--eval|-p|--print)\b[\s\S]*(writeFile|appendFile|createWriteStream|rmSync|unlink)/,
    why: 'node -e ghi file lách pre-edit-guard',
  },
  { re: /\b(chmod|chown|icacls|takeown)\b/, why: 'đổi quyền file bị cấm' },
  { re: /--no-verify\b|\bHARNESS_ROLE\s*=|\$env:HARNESS_ROLE/, why: 'không được tự đổi vai / bỏ hook' },
];

const REDIRECT_OK = /^(\/dev\/null|NUL|nul|&\d|\$null)$/;

/** Bỏ thân heredoc và nội dung trong nháy (mã JS inline như `(s) => s` không phải chuyển hướng shell). */
export function shellSkeleton(cmd) {
  return cmd
    .replace(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1\s*(?=\n|$)/g, '<<HEREDOC')
    .replace(/'[^']*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
}

function redirectTargets(raw) {
  const out = [];
  const cmd = shellSkeleton(raw);
  const re = /(?:^|[^0-9&<>=-])(>>?|\|\s*tee(?:\s+-a)?)\s*([^\s;&|]+)/g;
  let m;
  while ((m = re.exec(cmd))) out.push(m[2]);
  const cp = /\b(cp|copy|mv|move|Copy-Item|Move-Item|Set-Content|Out-File|New-Item)\b\s+(.+)/i.exec(cmd);
  if (cp)
    out.push(
      cp[2]
        .trim()
        .split(/\s+/)
        .pop()
        .replace(/^["']|["']$/g, ''),
    );
  return out.filter((t) => t && !REDIRECT_OK.test(t));
}

function interpreterRules(config) {
  const deny = new Set(config.fileTypes?.denyCreate ?? []);
  const rules = [];
  if (deny.has('.py'))
    // Chỉ khớp ở vị trí lệnh (không khớp trong tên file như `python-go.test.mjs` hay đường dẫn `py/`).
    rules.push({
      re: /(?<![\w./\\-])(python3?|py|pip3?|uv|pipx|poetry)(?![\w./\\-])/,
      why: 'trình thông dịch Python ngoài stack',
    });
  if (deny.has('.sh')) rules.push({ re: /\b(bash|sh|zsh)\s+\S+\.sh\b/, why: 'script .sh ngoài stack' });
  if (deny.has('.ps1')) rules.push({ re: /\.ps1\b/, why: 'script .ps1 ngoài stack' });
  return rules;
}

function isConfiguredCommand(cmd, config) {
  const cmds = Object.entries(config.commands ?? {}).filter(([k, v]) => k !== 'testEnv' && typeof v === 'string');
  return cmds.some(([, v]) => cmd.trim() === v.trim());
}

/**
 * @param {string} cmd
 * @param {{config:object, role?:string}} ctx
 * @returns {{decision:'allow'|'block', reason?:string}}
 */
export function checkBash(cmd, ctx) {
  const role = ctx.role ?? 'builder';
  if (role === 'human' || role === 'harness') return { decision: 'allow' };
  const text = String(cmd ?? '');
  if (isConfiguredCommand(text, ctx.config)) return { decision: 'allow' };
  for (const rule of [...ALWAYS, ...interpreterRules(ctx.config)]) {
    if (rule.re.test(text)) return { decision: 'block', reason: `[GUARDRAIL BASH] ${rule.why}: ${text.slice(0, 160)}` };
  }
  const targets = redirectTargets(text);
  if (targets.length) {
    return {
      decision: 'block',
      reason: `[GUARDRAIL BASH] tạo/ghi file qua shell (${targets.join(', ')}) — dùng Write/Edit để hook kiểm`,
    };
  }
  return { decision: 'allow' };
}
