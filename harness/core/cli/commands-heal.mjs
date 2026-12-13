// Observability ingestion is offline; running a repair explicitly authorizes the configured provider and draft PR.
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from '../util/fsx.mjs';
import { EXIT, HarnessError } from '../util/cli.mjs';
import { ingestIncident } from '../healing/ingest.mjs';
import { runHealing } from '../healing/run.mjs';
import { providersFromConfig } from './commands-orchestrator.mjs';

export const healingCommands = {
  async heal(ctx) {
    const [sub, argument] = ctx.args._;
    const root = ctx.projectRoot();
    const config = ctx.config();
    if (!['human', 'harness'].includes(ctx.env.HARNESS_ROLE ?? 'harness'))
      throw new HarnessError('ROLE_FORBIDDEN', 'Healing requires the host controller');
    if (sub === 'ingest' && argument) {
      const file = path.resolve(ctx.cwd, argument);
      if (fs.statSync(file).size > 2 * 1024 * 1024) throw new Error('Observability payload budget exceeded');
      const incident = await ingestIncident(root, readJson(file), config, { env: ctx.env });
      return { exit: incident.questions.length ? EXIT.HUMAN : EXIT.OK, result: incident };
    }
    if (sub === 'run' && argument) {
      const { providers } = providersFromConfig(config, { cwd: ctx.cwd });
      const incident = await runHealing({ root, incidentId: argument, config, env: ctx.env, providers });
      return { exit: EXIT.HUMAN, result: incident };
    }
    throw new HarnessError('USAGE', 'heal ingest <sentry-or-otel.json> | heal run <incidentId>');
  },
};
