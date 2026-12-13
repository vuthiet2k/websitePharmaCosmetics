// Cổng typecheck (docs/05 §2.3-5/6): chạy commands.typecheck của dự án qua runCommandGate (env cô lập, phân loại lỗi).
import { runCommandGate } from '../command-gate.mjs';

export const meta = { name: 'typecheck', defaultEnabled: true, modes: ['fast', 'full'] };

export async function run(ctx) {
  return runCommandGate('typecheck', ctx);
}
