// Mission Control exposes only bounded normalized incidents, never original production payloads or secrets.
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from '../util/fsx.mjs';

export function listIncidents(root) {
  const directory = path.join(root, '.agent/state/healing');
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory)
    .filter((file) => /^H-[a-f0-9]{16}\.json$/.test(file))
    .slice(-200)
    .map((file) => readJson(path.join(directory, file), null))
    .filter(Boolean)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
