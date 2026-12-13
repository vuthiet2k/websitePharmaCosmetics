// Spec-Test commits the protected baseline while the original integration base still binds evidence and PRs.
import { git, headCommit } from '../verify/git.mjs';
import { identityArgs } from '../committer.mjs';
import { startTask } from '../pipeline.mjs';
import { callProvider } from './execution.mjs';
import { proveReproduction } from '../healing/reproduction.mjs';

export async function specTests(oc, task, wt) {
  if (!oc.providers.specTest) {
    if (task.healing) throw new Error('Healing requires a Spec-Test provider');
    return;
  }
  const generate = async () => {
    const result = await callProvider(oc, oc.providers.specTest, 'spec-test', task, wt);
    if (result.failure || result.exitCode !== 0) throw new Error('Spec-Test provider failed');
  };
  if (task.healing) await proveReproduction(oc, task, wt, generate);
  else await generate();
  git(wt.dir, ['add', '-A', '--', 'tests/']);
  if (git(wt.dir, ['diff', '--cached', '--name-only']).stdout.trim())
    git(wt.dir, [...identityArgs(wt.dir), 'commit', '-q', '-m', `${task.id}: spec tests (golden)`]);
  if (!task.healing) wt.base = headCommit(wt.dir);
  startTask(oc.root, task.id, { workRoot: wt.dir, config: oc.config, runId: oc.runId });
}
