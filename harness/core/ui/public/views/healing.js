// Read-only incident timeline shows the actual RED/GREEN command results and protected Golden Test binding.
import { get, h, pill } from '../api.js';

export async function healingCards(project) {
  const { incidents } = await get(`/api/projects/${project}/healing`);
  return h(
    'section',
    {},
    h('h3', {}, 'Production healing'),
    ...incidents.map((incident) => {
      const proof = incident.reproduction;
      const lock = proof?.goldenLocked ? 'locked' : 'pending';
      return h(
        'div',
        { class: 'card' },
        h('strong', {}, incident.id),
        pill(incident.phase),
        h('p', {}, incident.message),
        h('p', { class: 'mono' }, incident.frames.map((f) => `${f.file}:${f.line} ${f.symbol}`).join(', ')),
        h('p', {}, `Owners: ${incident.owners?.join(', ') || 'unassigned'}`),
        proof
          ? h(
              'p',
              {},
              `Baseline ${proof.baseline.exitCode}; RED ${proof.red.exitCode}; ` +
                `GREEN ${proof.green?.exitCode ?? 'pending'}; Golden ${lock}`,
            )
          : null,
        proof ? h('code', {}, `${proof.testFile} sha256:${proof.testHash}`) : null,
        incident.pullRequest?.url ? h('a', { href: incident.pullRequest.url }, 'Review draft PR') : null,
        incident.failure ? h('p', {}, incident.failure) : null,
      );
    }),
  );
}
