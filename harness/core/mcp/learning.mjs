// Read-only proposal inspection exposes the same calibrated proof that the UI and ADR draft display.
import { proposalsOf } from '../ui/data.mjs';

export const LEARNING_TOOL = {
  name: 'learn_proposals',
  description: 'Inspect learned regex/AST proposals, rejected candidates and historical counterfactual evidence',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      limit: { type: 'integer', minimum: 1, maximum: 100 },
    },
  },
};

export function learningProposals(root, { limit = 20 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid proposal limit');
  return { proposals: proposalsOf(root).slice(0, limit) };
}
