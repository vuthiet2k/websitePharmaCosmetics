// Cổng lint (docs/05 §2.3-5/6): chạy commands.lint của dự án qua runCommandGate (env cô lập, phân loại lỗi).
import { runCommandGate } from '../command-gate.mjs';

export const meta = { name: 'lint', defaultEnabled: true, modes: ['fast', 'full'] };

export async function run(ctx) {
  return runCommandGate('lint', ctx);
}
