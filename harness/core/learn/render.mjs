// Bản nháp ADR từ proposal của Failure Miner — đầu vào cho prompts/90-change-brain.md.

const fence = '```';

export function renderAdrDraft(p) {
  const lines = [
    `# ADR-DRAFT ${p.id} — Đề xuất từ Failure Miner`,
    '- Trạng thái: Proposed (chờ người duyệt)',
    `- Ngày: ${p.createdAt.slice(0, 10)} · Spec dự án: ${p.specVersion ?? '?'}`,
    '',
    '## Bối cảnh',
    `Nguồn: ${p.sources.transitions} chuyển trạng thái, ${p.sources.failures} lỗi, ` +
      `${p.sources.failedDiffs} diff thất bại.`,
    '',
    '| Cụm | Loại | Cổng | Lần | Task | Chữ ký |',
    '|---|---|---|---|---|---|',
    ...p.clusters.map(
      (c) => `| ${c.id} | ${c.kind} | ${c.gate ?? '—'} | ${c.count} | ${c.tasks.join(', ')} | \`${c.signature}\` |`,
    ),
    '',
    '## Quyết định đề xuất',
  ];
  for (const x of p.proposals) {
    if (x.type === 'bannedPattern') {
      lines.push(
        `- **${x.id}** cấm mẫu \`${x.support.sample}\` (${x.support.tasks.length} task, ${x.support.occurrences} lần)`,
        `  - regex \`${x.rule.regex}\` · áp cho ${x.rule.appliesTo.map((a) => `\`${a}\``).join(', ')}`,
      );
    } else if (x.type === 'rubric') {
      lines.push(
        `- **${x.id}** thêm mục rubric Evaluator: ${x.item} (cụm ${x.support.cluster}, ${x.support.count} lần)`,
      );
    } else if (x.type === 'astPattern') {
      lines.push(`- **${x.id}** AST ${x.rule.language}/${x.rule.nodeType}: \`${x.rule.fingerprint}\``);
    }
    if (x.counterfactual) {
      const c = x.counterfactual;
      lines.push(
        '',
        '| Replay | Samples | Matched | Rate |',
        '| --- | --- | --- | --- |',
        `| Clean commits | ${c.cleanCommits} | ${c.falsePositives} | ${c.falsePositiveRate} FPR |`,
        `| Failed diffs | ${c.failedDiffs} | ${c.caught} | ${c.catchRate} catch |`,
        '',
      );
    }
  }
  if (p.overridesPatch) {
    lines.push(
      '',
      '## Áp dụng thử ở dự án (`harness.overrides.json`)',
      `${fence}json`,
      JSON.stringify(p.overridesPatch, null, 2),
      fence,
    );
  }
  lines.push(
    '',
    '## Hệ quả',
    '- (+) Builder bị chặn sớm ở pre-edit-guard (G10) thay vì tốn attempt ở cổng test/Evaluator.',
    '- (−) Regex có thể bắt nhầm; kiểm bằng `haness verify` trên lịch sử trước khi nâng thành luật brain.',
    '',
    '## Migration',
    'Nếu chấp nhận ở brain: thêm vào base/adapter qua prompts/90 (MINOR), migration ghi rule mới.',
    '',
  );
  return lines.join('\n');
}
