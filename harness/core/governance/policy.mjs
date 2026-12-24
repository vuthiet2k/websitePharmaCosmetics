// A quorum covers every required team/owner, with distinct reviewers and the strictest matched rule count.
import { matchAny } from '../util/glob.mjs';
import { identity, loadCodeowners, ownersOf } from './codeowners.mjs';
import { unmetCriteria } from '../criterion-checks.mjs';

export function approvalRequirements(root, files, config, task = {}, trustedOwners) {
  const governance = config.governance ?? {};
  const codeowners = trustedOwners ?? loadCodeowners(root, governance.codeowners);
  const owners = [...new Set(files.flatMap((file) => ownersOf(file, codeowners)))];
  const matched = (governance.rules ?? []).filter((rule) => files.some((file) => matchAny(file, rule.paths)));
  const teams = [...new Set(matched.flatMap((rule) => rule.requiredTeams ?? []).map(identity))];
  const criteriaReview = unmetCriteria(task).length > 0;
  const required = task.risk === 'high' || matched.length > 0 || owners.length > 0 || criteriaReview;
  const minApprovals = required
    ? Math.max(criteriaReview ? 1 : 0, governance.minApprovals ?? 1, ...matched.map((rule) => rule.minApprovals ?? 1))
    : 0;
  return { required, minApprovals, requiredTeams: teams, owners, matchedRules: matched.map((r) => r.id ?? r.paths) };
}

export function reviewerOf(config, name) {
  const matches = Object.entries(config.governance?.reviewers ?? {}).filter(
    ([key]) => identity(key) === identity(name),
  );
  if (matches.length > 1) throw new Error('Duplicate normalized reviewer identities in governance configuration');
  return matches[0]?.[1] ?? null;
}
