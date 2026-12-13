// Host-owned reproduction proof: tests must pass before generation, fail afterwards, and remain byte-identical.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readJson, writeJson } from '../util/fsx.mjs';
import { changedFiles, headCommit } from '../verify/git.mjs';
import { executeCommand } from '../sandbox/execute.mjs';
import { incidentFile } from './ingest.mjs';

const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

export function updateIncident(root, id, patch) {
  const file = incidentFile(root, id);
  const incident = readJson(file);
  const next = { ...incident, ...patch, updatedAt: new Date().toISOString() };
  writeJson(file, next);
  return next;
}

export async function testIncident(oc, wt) {
  if (!oc.config.sandbox?.enabled) throw new Error('Healing requires an enabled execution sandbox');
  if (!oc.config.commands?.test) throw new Error('Healing requires a real regression test command');
  const result = await executeCommand(oc.config.commands.test, {
    root: wt.dir,
    config: oc.config,
    env: oc.env,
    timeoutMs: oc.config.healing?.testTimeoutMs ?? 120000,
  });
  if (result.timedOut || result.aborted || result.outputLimitExceeded || result.code === null || result.error)
    throw new Error('Reproduction execution environment failed');
  return {
    exitCode: result.code,
    outputHash: digest(`${result.stdout ?? ''}\n${result.stderr ?? ''}`),
    durationMs: result.durationMs ?? null,
  };
}

export async function proveReproduction(oc, task, wt, generate) {
  const { incidentId, testFile } = task.healing;
  const prior = readJson(incidentFile(oc.root, incidentId));
  if (prior.reproduction?.testHash) {
    assertGolden(oc.root, task, wt);
    return;
  }
  if (!/^tests\/protected\/[\w.-]+$/.test(testFile)) throw new Error('Invalid protected reproduction path');
  if (fs.existsSync(path.join(wt.dir, testFile))) throw new Error('Reproduction test must be new');
  const base = headCommit(wt.dir);
  updateIncident(oc.root, incidentId, { phase: 'REPRODUCING' });
  const baseline = await testIncident(oc, wt);
  if (baseline.exitCode !== 0) throw new Error('Healing baseline must be GREEN before reproduction generation');
  await generate();
  const unauthorized = changedFiles(wt.dir, base).filter(
    (file) => file.path !== testFile && !file.path.startsWith('.agent/'),
  );
  if (unauthorized.length) throw new Error('Reproduction generation changed application files');
  const file = path.join(wt.dir, testFile);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile() || fs.statSync(file).size < 20)
    throw new Error('Spec-Test did not create a meaningful reproduction test');
  const testHash = digest(fs.readFileSync(file));
  const red = await testIncident(oc, wt);
  if (red.exitCode === 0) throw new Error('Reproduction must be RED before Builder can repair the incident');
  if (digest(fs.readFileSync(file)) !== testHash) throw new Error('Test execution modified its reproduction');
  updateIncident(oc.root, incidentId, {
    phase: 'RED_PROVEN',
    reproduction: { baseCommit: base, testFile, testHash, baseline, red },
  });
}

export function assertGolden(root, task, wt) {
  const incident = readJson(incidentFile(root, task.healing.incidentId));
  const proof = incident.reproduction;
  const file = path.join(wt.dir, task.healing.testFile);
  if (!proof?.testHash || !fs.existsSync(file) || digest(fs.readFileSync(file)) !== proof.testHash)
    throw new Error('Protected reproduction changed after RED proof');
  return proof;
}

export async function proveRepair(oc, task, wt) {
  const proof = assertGolden(oc.root, task, wt);
  const green = await testIncident(oc, wt);
  assertGolden(oc.root, task, wt);
  if (green.exitCode !== 0) throw new Error('Repair must pass the full regression command');
  return updateIncident(oc.root, task.healing.incidentId, {
    phase: 'GOLDEN_LOCKED',
    reproduction: { ...proof, green, goldenLocked: true },
  });
}
