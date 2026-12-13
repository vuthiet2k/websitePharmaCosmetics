// Cryptographically verified GitHub & Sentry webhook receivers with idempotency keys (ADR-0022).
import crypto from 'node:crypto';

function timingSafeHex(a, b) {
  const left = Buffer.from(String(a ?? ''), 'utf8');
  const right = Buffer.from(String(b ?? ''), 'utf8');
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

export function signGitHubWebhook(rawBody, secret) {
  const digest = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return `sha256=${digest}`;
}

export function verifyGitHubSignature(rawBody, header, secret) {
  if (!secret || !header) return false;
  return timingSafeHex(header, signGitHubWebhook(rawBody, secret));
}

export function signSentryWebhook(rawBody, secret) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function verifySentrySignature(rawBody, header, secret) {
  if (!secret || !header) return false;
  return timingSafeHex(String(header).toLowerCase(), signSentryWebhook(rawBody, secret));
}

export async function handleGitHubWebhook({ rawBody, headers, secret, store, onRework } = {}) {
  const sig = headers['x-hub-signature-256'];
  if (!verifyGitHubSignature(rawBody, sig, secret)) {
    return { status: 401, body: { ok: false, error: 'INVALID_GITHUB_SIGNATURE' } };
  }
  const event = String(headers['x-github-event'] ?? 'unknown');
  const deliveryId =
    String(headers['x-github-delivery'] ?? '') || crypto.createHash('sha256').update(rawBody).digest('hex');
  const payload = JSON.parse(Buffer.from(rawBody).toString('utf8'));
  const recorded = store.recordWebhookDelivery({ deliveryId, source: 'github', event, payload });
  if (recorded.duplicate) {
    return { status: 200, body: { ok: true, duplicate: true, deliveryId } };
  }
  let triggered = null;
  const isChangesRequested =
    event === 'pull_request_review' && payload.action === 'submitted' && payload.review?.state === 'changes_requested';
  const isReworkComment =
    event === 'issue_comment' &&
    payload.action === 'created' &&
    /\/haness\s+rework/i.test(String(payload.comment?.body ?? ''));

  if (isChangesRequested || isReworkComment) {
    const info = {
      deliveryId,
      event,
      repo: payload.repository?.full_name ?? null,
      prNumber: payload.pull_request?.number ?? payload.issue?.number ?? null,
      reviewer: payload.review?.user?.login ?? payload.comment?.user?.login ?? 'unknown',
      comment: payload.review?.body ?? payload.comment?.body ?? '',
    };
    triggered = 'pr-rework';
    store.appendAudit({
      actor: info.reviewer,
      role: 'webhook',
      action: 'github.rework',
      target: String(info.prNumber),
      detail: info,
    });
    if (onRework) await onRework(info);
  } else {
    store.appendAudit({
      actor: 'github',
      role: 'webhook',
      action: `github.${event}`,
      target: deliveryId,
      detail: { event },
    });
  }
  return { status: 202, body: { ok: true, duplicate: false, deliveryId, event, triggered } };
}

export async function handleSentryWebhook({ rawBody, headers, secret, store, onHeal } = {}) {
  const sig = headers['sentry-hook-signature'];
  if (!verifySentrySignature(rawBody, sig, secret)) {
    return { status: 401, body: { ok: false, error: 'INVALID_SENTRY_SIGNATURE' } };
  }
  const payload = JSON.parse(Buffer.from(rawBody).toString('utf8'));
  const event = String(headers['sentry-hook-resource'] ?? payload.action ?? 'event_alert');
  const deliveryId =
    String(headers['request-id'] ?? payload.data?.event?.event_id ?? payload.event_id ?? '') ||
    crypto.createHash('sha256').update(rawBody).digest('hex');
  const recorded = store.recordWebhookDelivery({ deliveryId, source: 'sentry', event, payload });
  if (recorded.duplicate) {
    return { status: 200, body: { ok: true, duplicate: true, deliveryId } };
  }
  store.appendAudit({
    actor: 'sentry',
    role: 'webhook',
    action: 'sentry.heal-enqueue',
    target: deliveryId,
    detail: { event },
  });
  const job = store.upsertJob({
    id: `HEAL-${deliveryId.slice(0, 12)}`,
    kind: 'heal-incident',
    status: 'QUEUED',
    payload: { deliveryId, event, incident: payload },
  });
  if (onHeal) await onHeal({ deliveryId, event, payload, job });
  return { status: 202, body: { ok: true, duplicate: false, deliveryId, jobId: job.id } };
}
