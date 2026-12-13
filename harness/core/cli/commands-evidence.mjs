// Key lifecycle & evidence attestation: never emits private bytes; audits rotate/revoke operations.
import path from 'node:path';
import fs from 'node:fs';
import { readJson, writeJson, isInside, exists } from '../util/fsx.mjs';
import { HarnessError, EXIT } from '../util/cli.mjs';
import { findProjectRoot } from '../paths.mjs';
import { git, isGitRepo } from '../verify/git.mjs';
import {
  generateSigningKey,
  keyDirectory,
  loadSigningKey,
  rotateSigningKey,
  revokeSigningKey,
  listKeys,
} from '../evidence/keys.mjs';
import { attestEvidence, verifyEvidence } from '../evidence/attest.mjs';
import { loadProtocol, validateDoc } from '../schema/index.mjs';
import { appendAudit } from '../governance/audit.mjs';

function requireController(ctx) {
  const role = ctx.env.HARNESS_ROLE ?? 'harness';
  if (role !== 'harness' && role !== 'human') {
    throw new HarnessError('ROLE_FORBIDDEN', 'Private-key operations require the host controller');
  }
}

function keyLocation(directory) {
  let ancestor = path.resolve(directory);
  const missing = [];
  while (!fs.existsSync(ancestor)) {
    missing.unshift(path.basename(ancestor));
    const parent = path.dirname(ancestor);
    if (parent === ancestor) throw new Error('Cannot resolve signing key directory');
    ancestor = parent;
  }
  return path.join(fs.realpathSync(ancestor), ...missing);
}

function resolveKeyDir(ctx) {
  const project = findProjectRoot(ctx.cwd, ctx.env);
  const root = project ?? (isGitRepo(ctx.cwd) ? git(ctx.cwd, ['rev-parse', '--show-toplevel']).stdout.trim() : null);
  const directory = keyLocation(keyDirectory(ctx.env));
  if (root && isInside(fs.realpathSync(root), directory))
    throw new HarnessError('KEY_LOCATION', 'Private keys must be outside the repo');
  return { root, directory };
}

function persistTrustStore(ctx, root, trustStore, activeKeyId) {
  if (ctx.args['trust-store']) {
    writeJson(path.resolve(ctx.cwd, ctx.args['trust-store']), trustStore);
    return ctx.args['trust-store'];
  }
  if (!root) return null;
  const overridesPath = path.join(root, 'harness.overrides.json');
  const overrides = exists(overridesPath) ? readJson(overridesPath, {}) : {};
  overrides.evidence = {
    ...(overrides.evidence ?? {}),
    publicKeys: trustStore,
    ...(activeKeyId ? { signingKeyId: activeKeyId } : {}),
  };
  writeJson(overridesPath, overrides);
  const cfgPath = path.join(root, 'harness.config.json');
  if (exists(cfgPath)) {
    const cfg = readJson(cfgPath);
    cfg.evidence = {
      ...(cfg.evidence ?? {}),
      publicKeys: trustStore,
      ...(activeKeyId ? { signingKeyId: activeKeyId } : {}),
    };
    writeJson(cfgPath, cfg);
  }
  return 'harness.overrides.json';
}

export const evidenceCommands = {
  async keygen(ctx) {
    requireController(ctx);
    const { directory } = resolveKeyDir(ctx);
    const { keyId, publicKey } = generateSigningKey({ env: ctx.env, keyId: ctx.args['key-id'], directory });
    const prefix = ctx.env.HANESS_KEY_DIR ? 'HANESS_KEY_DIR' : '~/.haness/keys';
    return { exit: EXIT.OK, result: { algorithm: 'ed25519', keyId, publicKey, keyRef: `${prefix}/${keyId}.pem` } };
  },
  async key(ctx) {
    const [sub, targetId] = ctx.args._;
    if (!['list', 'rotate', 'revoke'].includes(sub)) {
      throw new HarnessError('USAGE', 'key list | rotate [--key-id id] [--expires-days n] | revoke <keyId> --reason r');
    }
    const root = findProjectRoot(ctx.cwd, ctx.env);
    const trustPath = ctx.args['trust-store'] ? path.resolve(ctx.cwd, ctx.args['trust-store']) : null;
    const config = root ? ctx.config() : {};
    const trustStore = trustPath ? readJson(trustPath, {}) : (config.evidence?.publicKeys ?? {});
    if (sub === 'list') {
      return { exit: EXIT.OK, result: { keys: listKeys(trustStore, config.evidence?.signingKeyId ?? null) } };
    }
    requireController(ctx);
    if (sub === 'rotate') {
      const { directory } = resolveKeyDir(ctx);
      const rotated = rotateSigningKey({
        trustStore,
        keyId: ctx.args['key-id'],
        expiresDays: ctx.args['expires-days'],
        env: ctx.env,
        directory,
      });
      const target = persistTrustStore(ctx, root, rotated.trustStore, rotated.keyId);
      if (root) {
        appendAudit(
          root,
          { type: 'key-rotate', keyId: rotated.keyId, retiredKeys: rotated.retiredKeys, expiresAt: rotated.expiresAt },
          { env: ctx.env },
        );
      }
      return {
        exit: EXIT.OK,
        result: {
          keyId: rotated.keyId,
          publicKey: rotated.publicKey,
          validFrom: rotated.validFrom,
          expiresAt: rotated.expiresAt,
          retiredKeys: rotated.retiredKeys,
          updated: target,
        },
      };
    }
    const revoked = revokeSigningKey({
      trustStore,
      keyId: targetId ?? ctx.args['key-id'],
      reason: ctx.args.reason,
      revokedAt: ctx.args.at,
    });
    const target = persistTrustStore(ctx, root, revoked.trustStore, null);
    if (root) {
      appendAudit(
        root,
        { type: 'key-revoke', keyId: revoked.keyId, revokedAt: revoked.revokedAt, reason: revoked.reason },
        { env: ctx.env },
      );
    }
    return {
      exit: EXIT.OK,
      result: { keyId: revoked.keyId, revokedAt: revoked.revokedAt, reason: revoked.reason, updated: target },
    };
  },
  async evidence(ctx) {
    const [sub, file] = ctx.args._;
    if (!['sign', 'verify'].includes(sub) || !file) throw new HarnessError('USAGE', 'evidence sign|verify <file>');
    const root = ctx.projectRoot();
    const config = ctx.config();
    const protocol = loadProtocol(ctx.brainRoot());
    const document = readJson(path.resolve(ctx.cwd, file));
    const errors = validateDoc(protocol, 'evidence-bundle.schema.json', document);
    if (errors.length) return { exit: EXIT.FAIL, result: { ok: false, errors } };
    if (sub === 'sign') {
      requireController(ctx);
      const signer = loadSigningKey({
        env: ctx.env,
        keyId: ctx.args['key-id'] ?? config.evidence?.signingKeyId,
        trustStore: config.evidence?.publicKeys,
      });
      const envelope = attestEvidence(document, signer);
      const output = path.resolve(
        root,
        ctx.args.out ?? `.agent/state/evidence/${document.taskId}-${document.runId}.json`,
      );
      if (!isInside(root, output))
        throw new HarnessError('EVIDENCE_SCOPE', 'Evidence output must stay inside the project');
      writeJson(output, envelope);
      return {
        exit: EXIT.OK,
        result: { ok: true, keyId: signer.keyId, file: path.relative(root, output).split(path.sep).join('/') },
      };
    }
    const trust = ctx.args['trust-store']
      ? readJson(path.resolve(ctx.cwd, ctx.args['trust-store']))
      : config.evidence?.publicKeys;
    const checked = verifyEvidence(document, trust, {
      expectedDiffHash: ctx.args['diff-hash'],
      requireEd25519: config.evidence?.requireSigning || ctx.args['require-ed25519'],
      signedAt: ctx.args['signed-at'],
    });
    if (checked.ok) {
      const decodedErrors = validateDoc(protocol, 'evidence-bundle.schema.json', checked.bundle);
      if (decodedErrors.length) return { exit: EXIT.FAIL, result: { ok: false, errors: decodedErrors } };
    }
    const { bundle, ...result } = checked;
    return { exit: checked.ok ? EXIT.OK : EXIT.FAIL, result: { ...result, taskId: bundle?.taskId } };
  },
};
