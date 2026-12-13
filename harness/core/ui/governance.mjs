// Live quorum and bounded egress history are read from the same services used by commit admission.
import path from 'node:path';
import { readText } from '../util/fsx.mjs';
import { reviewStatus } from '../governance/revalidate.mjs';
import { parseJsonl } from '../memory/telemetry.mjs';

export function governanceView(root, task, config) {
  const quorum = reviewStatus(root, task.id, { config });
  const reviewers = Object.entries(config.governance?.reviewers ?? {}).map(([id, value]) => ({
    id,
    teams: value.teams,
    keyId: value.keyId,
  }));
  return {
    quorum,
    approvals: task.approvals ?? [],
    requireSignatures: Boolean(config.governance?.requireSignatures),
    reviewers,
    egress: parseJsonl(readText(path.join(root, '.agent/state/sandbox-egress.jsonl'), '')).slice(-30),
  };
}
