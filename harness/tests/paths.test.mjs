// paths.test.mjs — 6 kịch bản di động (docs/10): đổi ổ, đổi máy, vault vắng, sai vaultId, env, cache.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkVaultRoot, findProjectRoot, normalizeDrivePath, relPath, resolveVault } from '../paths.mjs';

let tmp;
const mkVault = (name, vaultId) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.agent-hdd'), JSON.stringify({ vaultId }));
  return dir;
};
const project = { vaultId: 'v-1' };

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-'));
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('paths', () => {
  it('1. dự án chuyển ổ: root tìm theo marker, không theo đường dẫn ghi sẵn', () => {
    const proj = path.join(tmp, 'moved', 'proj');
    fs.mkdirSync(path.join(proj, '.agent', 'sub'), { recursive: true });
    fs.writeFileSync(path.join(proj, 'harness.config.json'), '{}');
    fs.writeFileSync(path.join(proj, '.agent', 'project.json'), '{}');
    expect(findProjectRoot(path.join(proj, '.agent', 'sub'))).toBe(proj);
  });
  it('2. máy mới: vault tìm được bằng quét', () => {
    const v = mkVault('scan', 'v-1');
    expect(resolveVault({ project, machine: null, env: {}, scanRoots: [v] })).toEqual({ root: v, source: 'scan' });
  });
  it('3. vault vắng: trả none để ghi spool', () => {
    expect(resolveVault({ project, machine: null, env: {}, scanRoots: [] }).source).toBe('none');
  });
  it('4. sai vaultId bị loại', () => {
    const v = mkVault('other', 'v-2');
    expect(checkVaultRoot(v, 'v-1')).toBe(false);
  });
  it('5. env HANESS_VAULT ưu tiên nhất', () => {
    const a = mkVault('env', 'v-1');
    const b = mkVault('mach', 'v-1');
    const machine = { vaults: { 'v-1': { candidates: [b] } } };
    expect(resolveVault({ project, machine, env: { HANESS_VAULT: a }, scanRoots: [] }).source).toBe('env');
  });
  it('6. cache lastVaultRoot dùng khi machine không có', () => {
    const c = mkVault('cache', 'v-1');
    expect(resolveVault({ project, machine: {}, env: {}, cache: { lastVaultRoot: c }, scanRoots: [] }).source)
      .toBe('cache');
  });
  it('relPath trả null khi ngoài root, dùng dấu /', () => {
    expect(relPath(tmp, path.join(tmp, 'a', 'b.js'))).toBe('a/b.js');
    expect(relPath(path.join(tmp, 'a'), tmp)).toBeNull();
  });
  it('normalizeDrivePath vá thiếu dấu phân cách', () => {
    expect(normalizeDrivePath(['X', ':haness'].join(''))).toBe(['X', ':\\haness'].join(''));
  });
});
