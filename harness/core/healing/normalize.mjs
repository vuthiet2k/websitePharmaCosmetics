// Sentry events/issues and OTLP exception events normalize into bounded, credential-redacted incident frames.
import { scanSecrets } from '../security/secrets.mjs';

const safeMessage = (value) => {
  const text = String(value ?? 'Production exception').slice(0, 8192);
  return scanSecrets(text).length ? '[REDACTED: credential-like production error]' : text;
};

export function stackFrames(stack) {
  const frames = [];
  for (const raw of String(stack ?? '')
    .split('\n')
    .slice(0, 512)) {
    const python = /File "([^"]+)", line (\d+)(?:, in (.+))?/.exec(raw);
    if (python) {
      frames.push({ filename: python[1], line: Number(python[2]), function: python[3] ?? null });
      continue;
    }
    const line = raw
      .trim()
      .replace(/^at\s+/, '')
      .replace(/\s+\+0x[\da-f]+.*$/i, '');
    const wrapped = /^(.*?)\s*\((.+?):(\d+)(?::(\d+))?\)$/.exec(line);
    const plain = /^(.+?):(\d+)(?::(\d+))?$/.exec(line);
    if (wrapped) frames.push({ filename: wrapped[2], line: Number(wrapped[3]), function: wrapped[1] || null });
    else if (plain) frames.push({ filename: plain[1], line: Number(plain[2]), function: null });
  }
  return frames;
}

function attributes(items) {
  if (!Array.isArray(items)) return items ?? {};
  return Object.fromEntries(
    items.map((item) => [item.key, item.value?.stringValue ?? item.value?.intValue ?? item.value]),
  );
}

function otel(payload) {
  const spans =
    payload.resourceSpans?.flatMap((resource) =>
      (resource.scopeSpans ?? resource.instrumentationLibrarySpans ?? []).flatMap((scope) => scope.spans ?? []),
    ) ??
    payload.spans ??
    (payload.events ? [payload] : []);
  const frames = [];
  const messages = [];
  for (const span of spans.slice(0, 1000))
    for (const event of (span.events ?? []).slice(0, 100)) {
      const attrs = attributes(event.attributes);
      if (event.name !== 'exception' && !attrs['exception.stacktrace']) continue;
      frames.push(...stackFrames(attrs['exception.stacktrace']));
      messages.push(attrs['exception.message'] ?? attrs['exception.type']);
    }
  return { source: 'otel', message: safeMessage(messages.filter(Boolean).join('; ')), frames: frames.slice(0, 512) };
}

export function normalizeIncident(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('Observability payload must be an object');
  if (payload.resourceSpans || payload.spans || payload.events) return otel(payload);
  const event = payload.data?.event ?? payload.event ?? payload.data?.issue?.latestEvent ?? payload;
  const issue = payload.data?.issue ?? payload.issue ?? {};
  const values = event.exception?.values ?? [];
  const frames = values
    .flatMap((item) => item.stacktrace?.frames ?? [])
    .map((frame) => ({
      filename: frame.filename ?? frame.abs_path,
      line: frame.lineno,
      function: frame.function ?? null,
    }));
  frames.push(...stackFrames(event.stacktrace ?? issue.stacktrace));
  const metadata = issue.metadata ?? event.metadata;
  if (!frames.length && metadata?.filename)
    frames.push({ filename: metadata.filename, line: metadata.lineno, function: metadata.function ?? null });
  return {
    source: 'sentry',
    message: safeMessage(event.message ?? values.at(-1)?.value ?? issue.title ?? event.title),
    frames: frames.slice(-512),
  };
}
