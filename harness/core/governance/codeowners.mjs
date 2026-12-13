// GitHub search order and last matching rule; unsupported patterns fail closed instead of losing ownership.
import fs from 'node:fs';
import path from 'node:path';
import { matchAny } from '../util/glob.mjs';
import { isInside } from '../util/fsx.mjs';

export const identity = (value) =>
  String(value ?? '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase();

function patternsFor(pattern) {
  const anchored = pattern.startsWith('/');
  const value = pattern.replace(/^\//, '');
  if (value.endsWith('/')) return [`${anchored ? '' : '**/'}${value}**`];
  if (value.includes('/')) return [value, `${value}/**`];
  const prefix = anchored ? '' : '**/';
  return [`${prefix}${value}`, `${prefix}${value}/**`];
}

export function parseCodeowners(text) {
  if (Buffer.byteLength(text) > 3 * 1024 * 1024) throw new Error('CODEOWNERS exceeds 3 MB');
  const rules = [];
  for (const [offset, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    const parts = (raw.match(/(?:\\.|[^\s])+/g) ?? []).map((s) => s.replace(/\\ /g, ' '));
    const comment = parts.findIndex((s) => s.startsWith('#'));
    if (comment >= 0) parts.splice(comment);
    const [pattern, ...owners] = parts;
    if (!pattern) continue;
    if (/^!|[\[\]]|^\\#/.test(pattern)) throw new Error(`Unsupported CODEOWNERS pattern at line ${offset + 1}`);
    rules.push({ pattern, patterns: patternsFor(pattern), owners: owners.map(identity), line: offset + 1 });
  }
  return rules;
}

export function loadCodeowners(root, file) {
  const candidates = file ? [file] : ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'];
  for (const relative of candidates) {
    const target = path.resolve(root, relative);
    if (!isInside(root, target)) throw new Error('CODEOWNERS must stay inside the project');
    if (fs.existsSync(target)) return parseCodeowners(fs.readFileSync(target, 'utf8'));
  }
  return [];
}

export function ownersOf(file, rules) {
  return rules.filter((rule) => matchAny(file, rule.patterns)).at(-1)?.owners ?? [];
}
