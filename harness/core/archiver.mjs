// archiver (docs/02 §4–§5): nén cơ học, ghi vault hoặc spool (có trần), xả spool khi vault quay lại.
import fs from 'node:fs';
import path from 'node:path';
import {
  readText,
  writeText,
  readJson,
  exists,
  ensureDir,
  walkFiles,
  hashFile,
  nowIso,
  writeJson,
  isInside,
} from './util/fsx.mjs';
import { HarnessError, EXIT } from './util/cli.mjs';
import { projectPaths } from './paths.mjs';
import { compactProgress, splitSuperseded } from './progress-format.mjs';

const APPENDABLE = /\.(md|log|jsonl|txt)$/;

export function spoolDir(root, projectId) {
  return path.join(projectPaths(root).spool, projectId);
}

export function spoolSizeMb(root) {
  const dir = projectPaths(root).spool;
  let bytes = 0;
  for (const f of walkFiles(dir)) bytes += fs.statSync(path.join(dir, f)).size;
  return bytes / (1024 * 1024);
}

// Chặn relPath thoát khỏi base (tuyệt đối, '..', rỗng, trỏ đúng base) trước mọi thao tác ghi.
export function safeTarget(base, relPath) {
  const rel = String(relPath ?? '');
  const bad = () => new HarnessError('ARTIFACT_PATH', `Đường dẫn artifact không hợp lệ: ${rel}`);
  if (!rel.trim() || path.isAbsolute(rel) || path.win32.isAbsolute(rel)) throw bad();
  if (rel.split(/[\\/]/).includes('..')) throw bad();
  const target = path.join(base, rel);
  if (!isInside(base, target) || path.resolve(target) === path.resolve(base)) throw bad();
  return target;
}

// Chặn 1 đoạn tên (runId, taskId) rỗng, chứa dấu phân cách hoặc là '.'/'..'.
export function assertSafeSegment(name, value) {
  const v = String(value ?? '');
  if (!v.trim() || v === '.' || v === '..' || /[\\/]/.test(v)) {
    throw new HarnessError('ARTIFACT_PATH', `${name} không hợp lệ: ${v}`);
  }
}

/**
 * Ghi 1 artifact vào vault (nếu có) hoặc spool. relPath tương đối với thư mục dự án trong vault.
 * @param {{root:string, projectId:string, vaultDir?:string|null, config?:object, append?:boolean}} ctx
 */
export function writeArtifact(ctx, relPath, content) {
  const base = ctx.vaultDir ?? spoolDir(ctx.root, ctx.projectId);
  const target = safeTarget(base, relPath);
  const append = ctx.append ?? APPENDABLE.test(relPath);
  if (!ctx.vaultDir) {
    const maxMb = ctx.config?.vault?.spoolMaxMb ?? 512;
    if (spoolSizeMb(ctx.root) + Buffer.byteLength(content) / 1048576 > maxMb) {
      throw new HarnessError('SPOOL_FULL', `Spool vượt trần ${maxMb} MB`, { exit: EXIT.ENV });
    }
  }
  ensureDir(path.dirname(target));
  if (append && exists(target)) fs.appendFileSync(target, content);
  else fs.writeFileSync(target, content);
  return { target: ctx.vaultDir ? 'vault' : 'spool', relPath };
}

// Xả spool → vault: copy, kiểm hash, xoá; ghi log vào spool-flushed/.
export function flushSpool(root, vaultDir, projectId) {
  const dir = spoolDir(root, projectId);
  const files = walkFiles(dir);
  if (!files.length) return { files: 0 };
  const moved = [];
  for (const rel of files) {
    const src = path.join(dir, rel);
    const content = fs.readFileSync(src);
    const target = path.join(vaultDir, rel);
    ensureDir(path.dirname(target));
    if (APPENDABLE.test(rel) && exists(target)) {
      fs.appendFileSync(target, content);
      if (!fs.readFileSync(target).subarray(-content.length).equals(content))
        throw new Error(`Hash lệch khi xả ${rel}`);
    } else {
      fs.writeFileSync(target, content);
      if (hashFile(target) !== hashFile(src)) throw new Error(`Hash lệch khi xả ${rel}`);
    }
    moved.push({ rel, hash: hashFile(src) });
    fs.unlinkSync(src);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  const log = path.join(vaultDir, 'spool-flushed', `${nowIso().replace(/[:]/g, '')}.json`);
  writeJson(log, { flushedAt: nowIso(), files: moved });
  return { files: moved.length, log: path.basename(log) };
}

// Sau commit thành công: nén progress.txt + decisions.md, đẩy phần cũ sang archive/.
export function compact(ctx) {
  const p = projectPaths(ctx.root);
  const result = { progressArchived: 0, decisionsArchived: false };
  if (exists(p.progress)) {
    const keep = ctx.config?.orchestrator?.progressKeep ?? 5;
    const { text, archived, overflowDigest } = compactProgress(readText(p.progress), { keep });
    for (const a of archived) writeArtifact(ctx, `archive/progress/${a.month}.md`, `${a.text}\n\n`);
    if (overflowDigest.length)
      writeArtifact(ctx, 'archive/progress/digest-overflow.md', `${overflowDigest.join('\n')}\n`);
    writeText(p.progress, text);
    result.progressArchived = archived.length;
  }
  if (exists(p.decisions)) {
    const { text, superseded } = splitSuperseded(readText(p.decisions));
    if (superseded) {
      writeArtifact(ctx, 'archive/decisions/superseded.md', `${superseded}\n\n`);
      writeText(p.decisions, text);
      result.decisionsArchived = true;
    }
  }
  return result;
}

// Lưu artifact của 1 run: transitions.log, verdict, session files, failed diff.
export function archiveRun(ctx, runId, { failedDiff, taskId } = {}) {
  assertSafeSegment('runId', runId);
  if (failedDiff) assertSafeSegment('taskId', taskId);
  const p = projectPaths(ctx.root);
  const out = [];
  if (exists(p.transitions)) {
    out.push(writeArtifact({ ...ctx, append: false }, `sessions/${runId}/transitions.log`, readText(p.transitions)));
  }
  for (const f of walkFiles(p.session)) {
    out.push(
      writeArtifact({ ...ctx, append: false }, `sessions/${runId}/${f}`, fs.readFileSync(path.join(p.session, f))),
    );
  }
  if (failedDiff)
    out.push(writeArtifact({ ...ctx, append: false }, `failed-diffs/${taskId}-${runId}.patch`, failedDiff));
  return out;
}

export function archiveContext(root, { vaultDir = null, config } = {}) {
  const project = readJson(projectPaths(root).project);
  return { root, projectId: project.projectId, vaultDir, config };
}
