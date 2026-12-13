// Stable marker permits a single controller-owned Evidence Card to be updated without comment spam.
export const CARD_MARKER = '<!-- haness:evidence-card:v1 -->';
const cell = (value) =>
  String(value ?? '—')
    .replace(/[|\r\n<>]/g, ' ')
    .slice(0, 300);

export function evidenceCard({
  bundle,
  verified,
  quorum,
  costUsd = bundle.costEstimateUsd ?? 'unavailable',
  published = true,
}) {
  const rows = (bundle.gateResults ?? []).map((g) => `| ${cell(g.name)} | ${cell(g.status)} |`);
  const algorithm = verified.ok ? cell(verified.algorithm) : 'INVALID';
  const key = verified.keyId ? ` (${cell(verified.keyId)})` : '';
  const teams = cell(quorum.requiredTeams?.join(', '));
  return [
    CARD_MARKER,
    '### HANESS Evidence',
    '',
    `Task **${cell(bundle.taskId)}** · profile ${cell(bundle.profile)} · ${cell(bundle.specVersion)}`,
    '',
    '| Gate | Status |',
    '| --- | --- |',
    ...rows,
    '',
    `Attestation: **${algorithm}**${key}`,
    `Diff: \`${cell(bundle.diffHash)}\``,
    `Mutation score: ${cell(bundle.mutation?.score)} · architecture: ${cell(bundle.architecture?.status)}`,
    `Approval quorum: **${quorum.count}/${quorum.minApprovals}** · required teams: ${teams}`,
    `Attempts: ${cell(bundle.attempts)} · estimated cost USD: ${cell(costUsd)}`,
    `Publication: **${published ? 'head verified against GitHub' : 'LOCAL CHANGES — remote head not synchronized'}**`,
    '',
    'Approval signatures are invalidated whenever the task diff changes.',
  ].join('\n');
}

export async function upsertCard(forge, number, body, knownId) {
  if (!body.startsWith(CARD_MARKER)) throw new Error('Invalid Evidence Card marker');
  if (knownId) return forge.updateComment(knownId, body);
  // Existing comments are deliberately not trusted as controller identity. Persist the ID after the first create.
  return forge.createComment(number, body);
}
