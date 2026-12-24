// API credentials live in the user's private HANESS directory, never in project or repository files.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { writeJson } from '../util/fsx.mjs';

const ENV_KEY_MAP = {
  'gemini-api': 'GEMINI_API_KEY',
  'anthropic-api': 'ANTHROPIC_API_KEY',
  'openai-api': 'OPENAI_API_KEY',
  'openrouter-api': 'OPENROUTER_API_KEY',
};

const secretFile = () => process.env.HANESS_SECRETS_PATH ?? path.join(os.homedir(), '.haness', 'secrets.json');

export function readSecret(name) {
  const file = secretFile();
  if (fs.existsSync(file)) {
    try {
      const secrets = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof secrets[name] === 'string' && secrets[name].trim()) return secrets[name];
    } catch {
      /* Fall back to environment variable if vault file is unreadable. */
    }
  }
  const envKey = ENV_KEY_MAP[name];
  const fromEnv = envKey ? process.env[envKey] : null;
  return typeof fromEnv === 'string' && fromEnv.trim() ? fromEnv.trim() : null;
}

export function saveSecret(name, value) {
  if (!/^(anthropic-api|openai-api|gemini-api|openrouter-api)$/.test(name))
    throw Object.assign(new Error('Nhà cung cấp API không hợp lệ.'), { status: 400 });
  if (typeof value !== 'string' || value.length < 8 || value.length > 4096)
    throw Object.assign(new Error('Khóa API cần có từ 8 đến 4096 ký tự.'), { status: 400 });
  const file = secretFile();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  let secrets = {};
  try {
    secrets = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* Initialize the private vault. */
  }
  secrets[name] = value;
  writeJson(file, secrets);
  if (process.platform !== 'win32') fs.chmodSync(file, 0o600);
  return { configured: true, suffix: value.slice(-4) };
}

export function secretStatus(name) {
  const secret = readSecret(name);
  return { configured: Boolean(secret), suffix: secret ? secret.slice(-4) : null };
}
