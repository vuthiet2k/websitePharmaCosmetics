// The same acceptance adapter runs locally or inside the selected sandbox; HTTP services stay in that namespace.
import { runAcceptance as runLocal } from './runtime.mjs';
import { runSandboxAcceptance } from '../../sandbox/acceptance.mjs';

export { acceptanceAdapters, acceptancePreflight } from './runtime.mjs';

export async function runAcceptance(options) {
  const name = options.config.acceptance?.adapter ?? 'none';
  if (!options.config.sandbox?.enabled || name === 'none') return runLocal(options);
  return runSandboxAcceptance(options);
}
