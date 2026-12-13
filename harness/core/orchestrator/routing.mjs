// Router trong outer loop (ADR-0011): chọn builder theo telemetry, fallback khi provider lỗi môi trường.
import { loadFeatureList, saveFeatureList } from '../state.mjs';
import { selectProfile, PROFILE_ORDER } from '../profiles.mjs';
import { route } from '../router/index.mjs';

/** Router (nếu bật): chọn builder theo telemetry; nâng profile bằng cách ghim `task.profile` (không bao giờ hạ). */
export function routeBuilder(oc, task) {
  if (!oc.router) return { provider: oc.providers.builder, fallback: [] };
  const choice = route({ task, config: oc.config, rows: oc.telemetryRows, spent: oc.spent, exclude: [...oc.excluded] });
  oc.emit({ type: 'route', taskId: task.id, ...choice });
  const current = selectProfile(task, oc.config).name;
  if (PROFILE_ORDER.indexOf(choice.profile) > PROFILE_ORDER.indexOf(current)) {
    const fl = loadFeatureList(oc.root);
    fl.tasks.find((t) => t.id === task.id).profile = choice.profile;
    saveFeatureList(oc.root, fl);
  }
  return { provider: oc.pool[choice.provider] ?? oc.providers.builder, fallback: choice.fallback };
}

export function nextFallback(oc, routed) {
  const name = routed.fallback.find((p) => !oc.excluded.has(p) && oc.pool[p]);
  if (!name) return null;
  routed.fallback = routed.fallback.filter((p) => p !== name);
  return oc.pool[name];
}
