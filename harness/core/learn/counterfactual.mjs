// Proposed rules are admitted only after actual matching against accepted Git snapshots and historical failures.
import { git, fileAtBase, isGitRepo } from '../verify/git.mjs';
import { matchAny } from '../util/glob.mjs';
import crypto from 'node:crypto';
import { structuralPatterns } from '../ast/patterns.mjs';
import { languageOf } from '../ast/polyglot.mjs';

export function cleanHistory(root, { replayCommits = 50, isSource = () => true, refs = ['HEAD'] } = {}) {
  if (!Number.isInteger(replayCommits) || replayCommits < 1 || replayCommits > 500)
    throw new Error('Invalid replay budget');
  if (!isGitRepo(root)) return [];
  const seen = new Set();
  const commits = [];
  for (const ref of refs) {
    if (!ref || git(root, ['rev-parse', '--verify', ref], { allowFail: true }).code !== 0) continue;
    for (const sha of git(root, ['rev-list', '--first-parent', `--max-count=${replayCommits}`, ref])
      .stdout.trim()
      .split('\n')
      .filter(Boolean)) {
      if (!seen.has(sha) && commits.length < replayCommits) {
        seen.add(sha);
        commits.push(sha);
      }
    }
  }
  let bytes = 0;
  return commits.map((commit) => {
    const files = git(root, ['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', commit])
      .stdout.split('\0')
      .filter((file) => file && isSource(file));
    if (files.length > 200) throw new Error('Historical replay file budget exceeded');
    const sources = {};
    let size = 0;
    for (const file of files) {
      const code = fileAtBase(root, commit, file);
      if (code === null) continue;
      size += Buffer.byteLength(code);
      bytes += Buffer.byteLength(code);
      if (bytes > 64 * 1024 * 1024) throw new Error('Reduce replayCommits to fit the historical source budget');
      if (size > 16 * 1024 * 1024) throw new Error('Historical replay source budget exceeded');
      sources[file] = code;
    }
    return { commit, sources };
  });
}

async function matches(proposal, sources, env, cache) {
  for (const [file, code] of Object.entries(sources)) {
    if (proposal.type === 'astPattern') {
      const key = `${languageOf(file)}:${crypto.createHash('sha256').update(code).digest('hex')}`;
      if (!cache.has(key)) {
        if (cache.size >= 10000) throw new Error('Structural replay cache budget exceeded');
        cache.set(key, new Set((await structuralPatterns(code, file, env)).map((item) => item.fingerprint)));
      }
      if (cache.get(key).has(proposal.rule.fingerprint)) return true;
    }
    if (
      proposal.type === 'bannedPattern' &&
      matchAny(file, proposal.rule.appliesTo) &&
      new RegExp(proposal.rule.regex).test(code)
    )
      return true;
  }
  return false;
}

export async function replayProposal(
  proposal,
  { clean, failed, maxFalsePositiveRate = 0, env, astCache = new Map() } = {},
) {
  if (!Number.isFinite(maxFalsePositiveRate) || maxFalsePositiveRate < 0 || maxFalsePositiveRate > 1)
    throw new Error('Invalid false-positive threshold');
  const evidence = [];
  let falsePositives = 0;
  let caught = 0;
  for (const item of clean) {
    const matched = await matches(proposal, item.sources, env, astCache);
    if (matched) falsePositives += 1;
    evidence.push({ kind: 'clean', id: item.commit, matched });
  }
  for (const item of failed) {
    const matched = await matches(proposal, item.sources ?? {}, env, astCache);
    if (matched) caught += 1;
    evidence.push({ kind: 'failed', id: item.name ?? item.taskId, matched, provenance: item.provenance ?? {} });
  }
  const falsePositiveRate = clean.length ? falsePositives / clean.length : null;
  const catchRate = failed.length ? caught / failed.length : 0;
  return {
    accepted: falsePositiveRate !== null && falsePositiveRate <= maxFalsePositiveRate && caught > 0,
    cleanCommits: clean.length,
    failedDiffs: failed.length,
    falsePositives,
    caught,
    falsePositiveRate,
    catchRate,
    maxFalsePositiveRate,
    evidence,
  };
}

export async function calibrateProposals(proposals, options) {
  const accepted = [];
  const rejected = [];
  const astCache = new Map();
  for (const proposal of proposals) {
    if (proposal.type === 'rubric') {
      accepted.push(proposal);
      continue;
    }
    const counterfactual = await replayProposal(proposal, { ...options, astCache });
    (counterfactual.accepted ? accepted : rejected).push({ ...proposal, counterfactual });
  }
  return { accepted, rejected };
}
