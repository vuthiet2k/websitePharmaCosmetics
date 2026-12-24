// Read-only proposal inspection reads calibrated proposals directly from .agent/state/proposals.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, exists } from '../util/fsx.mjs';
import { projectPaths } from '../paths.mjs';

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

function readProposals(root) {
  const dir = path.join(projectPaths(root).state, 'proposals');
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()
    .map((f) => readJson(path.join(dir, f), null))
    .filter(Boolean);
}

export function learningProposals(root, { limit = 20 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid proposal limit');
  return { proposals: readProposals(root).slice(0, limit) };
}
