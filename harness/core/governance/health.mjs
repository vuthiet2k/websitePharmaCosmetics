// Read-only checks for enterprise prerequisites and authenticated audit history; private bytes never enter reports.
import { verifyAudit } from './audit.mjs';
import { publicKeyOf, keyIdOf, loadSigningKey } from '../evidence/keys.mjs';
import { probeDocker } from '../sandbox/docker.mjs';

export async function governanceHealth(root, config, env = process.env) {
  const checks = [];
  if (config.sandbox?.enabled && config.sandbox.driver === 'docker') {
    const probe = await probeDocker();
    checks.push({
      name: 'sandbox-docker',
      ok: probe.available || Boolean(config.sandbox.allowNativeFallback),
      detail: { liveDocker: probe.liveDocker, available: probe.available, version: probe.version },
    });
  }
  if (config.evidence?.requireSigning) {
    try {
      const keys = config.evidence.publicKeys ?? {};
      if (!Object.keys(keys).length) throw new Error('Provision organization public keys');
      for (const key of Object.values(keys)) publicKeyOf(key);
      const signer = loadSigningKey({ env, keyId: config.evidence.signingKeyId });
      if (!keys[signer.keyId] || keyIdOf(signer.privateKey) !== keyIdOf(keys[signer.keyId]))
        throw new Error('Controller signing key is not trusted');
      checks.push({ name: 'evidence-trust', ok: true, detail: { algorithm: 'ed25519', keyId: signer.keyId } });
    } catch (error) {
      checks.push({ name: 'evidence-trust', ok: false, detail: error.message });
    }
  }
  if (config.audit?.enabled || config.governance?.requireImmutableAudit) {
    for (const stream of ['governance-audit', 'sandbox-egress']) {
      const result = verifyAudit(root, { env, stream });
      checks.push({ name: `audit:${stream}`, ok: result.ok, detail: result });
    }
  }
  return checks;
}
