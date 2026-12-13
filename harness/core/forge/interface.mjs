// Runtime contract shared by GitHub and future forge implementations; no network action occurs on validation.
export const FORGE_METHODS = Object.freeze([
  'getPull',
  'openPull',
  'updatePull',
  'reviewComments',
  'issueComments',
  'createComment',
  'updateComment',
  'branchHead',
  'publishCommit',
]);

export function assertForge(adapter) {
  if (!adapter || typeof adapter.name !== 'string') throw new TypeError('Forge adapter requires a name');
  for (const name of FORGE_METHODS) {
    if (typeof adapter[name] !== 'function') throw new TypeError(`Forge adapter missing ${name}`);
  }
  return adapter;
}

export function pullNumber(value) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new TypeError('Invalid pull request number');
  return number;
}
