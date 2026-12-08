// config.mjs — nạp harness.config.json (generated) + mặc định tối thiểu. Spec haness 1.0.0, docs/06.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULTS = Object.freeze({
  adapter: 'generic',
  runtime: { nodeMin: 22 },
  sourceRoots: { code: [], tests: [], serviceLayer: [], staticData: [], uiLibrary: null },
  fileTypes: {
    scan: ['.js', '.mjs', '.ts'], sourceExt: ['.js', '.mjs', '.ts'], denyCreate: [], denyCreatePatterns: []
  },
  limits: { lineLimits: { default: 300 }, maxLineLength: 120, minFileLines: 12, minFileLinesExempt: [] },
  rules: { noNestedTernary: true, hardcodeLiteralThreshold: 4, forbidAbsolutePaths: true, bannedPatterns: [] },
  protectedPaths: [],
  riskPatterns: [],
  riskPaths: [],
  checkPorts: [],
  minFreeDiskMb: 1024,
  cacheDirs: [],
  commands: { lint: null, typecheck: null, test: null, build: null, testEnv: {} },
  quality: { jscpdThreshold: 5, mutationThreshold: null },
  budget: { maxChangedFiles: 12, maxNewFiles: 5, maxDiffLines: 1200, stopGateMaxBlocks: 3 },
  vault: { required: false, spoolMaxMb: 512, subdirs: [] },
  portability: { forkSuspectHours: 24 },
  bashAllow: [],
  errorPatterns: []
});

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Merge sâu: object theo key, mảng/giá trị lớp trên thay thế lớp dưới. */
export function deepMerge(base, top) {
  const out = structuredClone(base);
  for (const [key, val] of Object.entries(top ?? {})) {
    if (key.startsWith('$')) continue;
    if (isObj(val) && isObj(out[key])) out[key] = deepMerge(out[key], val);
    else out[key] = structuredClone(val);
  }
  return out;
}

export function loadConfig(cwd, readFile = fs.readFileSync) {
  const file = path.join(cwd, 'harness.config.json');
  let raw = {};
  try {
    raw = JSON.parse(readFile(file, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error(`harness.config.json hỏng: ${err.message}`);
  }
  return deepMerge(DEFAULTS, raw);
}

/** Giới hạn dòng theo đuôi file, rơi về default. */
export function lineLimitFor(config, file) {
  const limits = config.limits.lineLimits;
  const ext = path.extname(file).toLowerCase();
  return limits[ext] ?? limits.default ?? Infinity;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cfg = loadConfig(process.cwd());
  process.stdout.write(JSON.stringify(cfg, null, process.argv.includes('--pretty') ? 2 : 0) + '\n');
}
