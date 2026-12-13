// Persist the calibrated proposal and its review draft through the existing state/vault/spool lifecycle.
import path from 'node:path';
import { writeJson, writeText } from '../util/fsx.mjs';
import { projectPaths } from '../paths.mjs';
import { archiveContext, writeArtifact } from '../archiver.mjs';
import { renderAdrDraft } from './render.mjs';
import { loadProtocol, protocolRoot, validateDoc } from '../schema/index.mjs';

export function storeProposal(root, result, config, env, vaultDir) {
  const dir = path.join(projectPaths(root).state, 'proposals');
  const id = result.id;
  if (result.proposals.length) result.adrDraft = `proposals/${id}.md`;
  const errors = validateDoc(loadProtocol(protocolRoot(root)), 'counterfactual-proposal.schema.json', result);
  if (errors.length) throw new Error(`Invalid calibrated proposal: ${errors.join('; ')}`);
  writeJson(path.join(dir, `${id}.json`), result);
  const markdown = result.proposals.length ? renderAdrDraft(result) : null;
  if (markdown) writeText(path.join(dir, `${id}.md`), markdown);
  const ctx = archiveContext(root, { vaultDir, config });
  writeArtifact({ ...ctx, append: false }, `proposals/${id}.json`, `${JSON.stringify(result, null, 2)}\n`);
  if (markdown) writeArtifact({ ...ctx, append: false }, `proposals/${id}.md`, markdown);
  return result;
}
