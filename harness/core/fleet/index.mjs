// Fleet Control Plane (`haness fleet`, ADR-0012): trạng thái, lỗi thời, kiểm toán, nâng cấp hàng loạt nhiều dự án
// qua registry.json của vault. Nâng cấp tạo nhánh riêng mỗi dự án + chạy verify; báo cáo tổng hợp lưu vault.
import path from 'node:path';
import { writeJson, nowIso, readJson } from '../util/fsx.mjs';
import { loadConfig } from '../config.mjs';
import { audit } from '../memory-auditor.mjs';
import { upgradeProject } from '../upgrade.mjs';
import { verify } from '../verify/index.mjs';
import { git, isGitRepo } from '../verify/git.mjs';
import { loadPacks, checkPacks } from '../packs-loader.mjs';
import { projectPaths } from '../paths.mjs';
import { fleetVaults, fleetProjects, snapshot, brainVersionOf } from './snapshot.mjs';

export { fleetVaults, fleetProjects, snapshot };

function entries(opts) {
  return fleetProjects(fleetVaults({ env: opts.env, extra: opts.vaults ?? [] }));
}

export function fleetStatus(opts) {
  const projects = entries(opts).map((e) => snapshot(e, opts));
  const reachable = projects.filter((p) => p.reachable);
  return {
    brainVersion: brainVersionOf(opts.brainRoot),
    total: projects.length,
    reachable: reachable.length,
    outdated: reachable.filter((p) => p.drift.outdated).length,
    awaiting: reachable.reduce((s, p) => s + p.tasks.awaiting.length, 0),
    avgReadiness: reachable.length
      ? Math.round(reachable.reduce((s, p) => s + p.readiness.score, 0) / reachable.length)
      : null,
    projects,
  };
}

export function fleetOutdated(opts) {
  return fleetStatus(opts).projects.filter((p) => p.reachable && p.drift.outdated);
}

export function fleetAudit(opts) {
  const results = [];
  for (const e of entries(opts).filter((x) => x.root)) {
    const config = loadConfig(e.root);
    const a = audit({ root: e.root, config });
    const names = readJson(projectPaths(e.root).project, {}).packs ?? [];
    const packs = names.length
      ? checkPacks({ packs: loadPacks(opts.brainRoot, names), adapter: config.adapter, config })
      : null;
    const snap = snapshot(e, opts);
    const issues = [...a.findings.filter((x) => x.level === 'error').map((x) => x.message), ...(packs?.errors ?? [])];
    const warnings = a.findings.filter((x) => x.level !== 'error').map((x) => x.message);
    if (snap.drift.lockDrift) issues.push(`lock lệch ${snap.drift.lockDrift} file managed`);
    const ok = a.ok && (packs?.ok ?? true) && !snap.drift.lockDrift;
    results.push({ projectId: e.projectId, slug: e.slug, ok, issues, warnings, readiness: snap.readiness });
  }
  return { ok: results.every((r) => r.ok), projects: results };
}

/**
 * @param {{brainRoot:string, env?:object, vaults?:string[], apply?:boolean}} opts
 * apply=false → dry-run (migration + khái niệm sẽ đổi); apply=true → nhánh `harness/upgrade-*` + verify, rồi quay
 * về nhánh cũ (người review nhánh nâng cấp). Báo cáo lưu `<vault>/agent-memory/fleet/reports/<thời điểm>.json`.
 */
export async function fleetUpgrade(opts) {
  const results = [];
  for (const p of fleetOutdated(opts)) {
    const root = p.root;
    if (!opts.apply) {
      try {
        const r = await upgradeProject({ brainRoot: opts.brainRoot, root, dryRun: true, env: opts.env });
        results.push({
          slug: p.slug,
          projectId: p.projectId,
          status: 'DRY_RUN',
          from: r.from,
          to: r.to,
          migrations: r.migrations,
        });
      } catch (err) {
        results.push({
          slug: p.slug,
          projectId: p.projectId,
          status: 'SKIPPED',
          error: `${err.code ?? 'ERROR'}: ${err.message}`,
        });
      }
      continue;
    }
    const original = isGitRepo(root) ? git(root, ['branch', '--show-current']).stdout.trim() : null;
    try {
      const r = await upgradeProject({ brainRoot: opts.brainRoot, root, env: opts.env });
      const report = await verify({ root, mode: 'full', env: opts.env ?? {} });
      const branch = isGitRepo(root) ? git(root, ['branch', '--show-current']).stdout.trim() : null;
      results.push({
        slug: p.slug,
        projectId: p.projectId,
        status: report.status === 'PASS' ? 'UPGRADED' : 'UPGRADED_RED',
        from: r.from,
        to: r.to,
        branch,
        verify: report.status,
        gates: report.gates.map((g) => ({ name: g.name, status: g.status })),
      });
    } catch (err) {
      results.push({
        slug: p.slug,
        projectId: p.projectId,
        status: 'FAILED',
        error: `${err.code ?? 'ERROR'}: ${err.message}`,
      });
    } finally {
      if (original) git(root, ['checkout', '-q', original], { allowFail: true });
    }
  }
  const report = {
    at: nowIso(),
    brainVersion: brainVersionOf(opts.brainRoot),
    mode: opts.apply ? 'apply' : 'dry-run',
    results,
  };
  const vault = fleetVaults({ env: opts.env, extra: opts.vaults ?? [] })[0];
  if (vault) {
    const file = path.join(vault, 'agent-memory', 'fleet', 'reports', `${report.at.replace(/[:.]/g, '')}.json`);
    writeJson(file, report);
    report.file = path.relative(vault, file).split(path.sep).join('/');
  }
  return report;
}
