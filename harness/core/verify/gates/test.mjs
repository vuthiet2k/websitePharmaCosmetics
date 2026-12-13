// Cổng test (docs/05 §2.3-5/6): chạy commands.test của dự án qua runCommandGate (env cô lập, phân loại lỗi).
import { runCommandGate } from '../command-gate.mjs';

export const meta = { name: 'test', defaultEnabled: true, modes: ['full'] };

export async function run(ctx) {
  return runCommandGate('test', ctx, { retryFlaky: true });
}
