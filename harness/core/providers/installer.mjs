// Install only official, fixed-name CLI packages after an explicit Studio action.
import { runWithTreeTimeout } from '../proc-utils.mjs';

const PACKAGES = {
  'claude-code': '@anthropic-ai/claude-code',
  'gemini-cli': '@google/gemini-cli',
  'codex-cli': '@openai/codex',
};

export async function installCliProvider(name, options = {}) {
  const packageName = PACKAGES[name];
  if (!packageName)
    throw Object.assign(new Error('Chỉ hỗ trợ cài Claude Code, Gemini CLI hoặc Codex CLI.'), {
      status: 400,
      code: 'PROVIDER_INSTALL_UNSUPPORTED',
    });
  const windows = (options.platform ?? process.platform) === 'win32';
  const args = ['install', '--global', '--no-fund', '--no-audit', packageName];
  const command = windows ? `npm.cmd ${args.join(' ')}` : 'npm';
  const result = await (options.executor ?? runWithTreeTimeout)(command, windows ? [] : args, {
    shell: windows,
    timeoutMs: options.timeoutMs ?? 180000,
    maxOutputBytes: 1024 * 1024,
    label: `provider-install:${name}`,
  });
  if (result.code !== 0) {
    throw Object.assign(new Error(installFailure(result)), {
      status: 502,
      code: result.timedOut ? 'INSTALL_TIMEOUT' : 'INSTALL_FAILED',
      provider: name,
      exitCode: result.code,
      detail: `${result.stderr}\n${result.stdout}`.trim().slice(-2000),
      fixHint: 'Kiểm tra mạng và quyền cài npm. HANESS không tự nâng quyền quản trị.',
    });
  }
  return {
    provider: name,
    package: packageName,
    installed: true,
    restartRecommended: true,
    message: `${name} đã cài. Khởi động lại Studio để nhận PATH mới, rồi kiểm tra kết nối.`,
  };
}

function installFailure(result) {
  if (result.timedOut) return 'Cài đặt quá thời gian chờ. Hãy kiểm tra mạng rồi thử lại.';
  if (/EACCES|EPERM|permission denied/i.test(`${result.stderr}\n${result.stdout}`))
    return 'Windows từ chối quyền cài. Chạy Studio trong hồ sơ người dùng có quyền cài npm rồi thử lại.';
  return 'Không cài được CLI. Mở chi tiết lỗi để xem phản hồi npm.';
}
