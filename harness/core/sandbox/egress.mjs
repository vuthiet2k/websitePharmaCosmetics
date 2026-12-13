// Pin DNS results before connecting; redirects are returned, never followed with host credentials.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { isEventStream } from './proxy-headers.mjs';

const privateNetworks = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
])
  privateNetworks.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
]) {
  privateNetworks.addSubnet(address, prefix, 'ipv6');
}

export function privateAddress(address) {
  const family = isIP(address);
  return !family || privateNetworks.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

export async function egressDestination(value, policy, lookup = dns.lookup) {
  const url = new URL(value);
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const loopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  if (
    url.username ||
    url.password ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && policy.allowHttpLoopback && loopback))
  )
    throw new Error('EGRESS_PROTOCOL_DENIED');
  const allowed = (policy.allowDomains ?? []).some((domain) => {
    const name = domain.toLowerCase();
    return name.startsWith('*.') ? hostname.endsWith(name.slice(1)) && hostname !== name.slice(2) : hostname === name;
  });
  if (!allowed) throw new Error('EGRESS_DOMAIN_DENIED');
  const records = isIP(hostname)
    ? [{ address: hostname, family: isIP(hostname) }]
    : await lookup(hostname, { all: true, verbatim: true });
  if (
    !records.length ||
    records.some(
      (record) =>
        privateAddress(record.address) && !(policy.allowPrivateNetworks || (policy.allowHttpLoopback && loopback)),
    )
  )
    throw new Error('EGRESS_ADDRESS_DENIED');
  return { url, hostname, records };
}

export function forwardEgress(
  destination,
  request,
  { timeoutMs = 120000, active, maxBytes = 16 * 1024 * 1024, onHead, onChunk, signal } = {},
) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('EGRESS_STREAM_ABORTED'));
    const transport = destination.url.protocol === 'https:' ? https : http;
    const headers = { ...request.headers, host: destination.url.host };
    delete headers['content-length'];
    delete headers['transfer-encoding'];
    headers['content-length'] = String(request.body.length);
    const outgoing = transport.request(
      destination.url,
      {
        method: request.method,
        headers,
        lookup: (_host, options, done) =>
          options.all
            ? done(null, destination.records)
            : done(null, destination.records[0].address, destination.records[0].family),
      },
      (incoming) => {
        const streaming = Boolean(onHead && onChunk && isEventStream(incoming.headers));
        let size = 0;
        const chunks = [];
        let settled = false;
        const fail = (err) => {
          if (settled) return;
          settled = true;
          outgoing.destroy(err);
          reject(err);
        };
        let chain = Promise.resolve();
        if (streaming) {
          incoming.pause();
          chain = chain
            .then(() => onHead({ status: incoming.statusCode, headers: incoming.headers }))
            .then(() => {
              if (!settled && !outgoing.destroyed) incoming.resume();
            })
            .catch(fail);
        }
        incoming.on('data', (chunk) => {
          size += chunk.length;
          if (size > maxBytes) return fail(new Error('EGRESS_RESPONSE_TOO_LARGE'));
          if (!streaming) return chunks.push(chunk);
          incoming.pause();
          chain = chain
            .then(() => onChunk(chunk))
            .then(() => {
              if (!settled && !outgoing.destroyed) incoming.resume();
            })
            .catch(fail);
        });
        incoming.on('end', () => {
          chain
            .then(() => {
              if (settled) return;
              settled = true;
              if (streaming) {
                resolve({ status: incoming.statusCode, headers: incoming.headers, streamed: true, totalBytes: size });
              } else {
                resolve({ status: incoming.statusCode, headers: incoming.headers, body: Buffer.concat(chunks) });
              }
            })
            .catch(fail);
        });
        incoming.on('error', fail);
      },
    );
    const onAbort = () => outgoing.destroy(new Error('EGRESS_STREAM_ABORTED'));
    signal?.addEventListener('abort', onAbort, { once: true });
    active?.add(outgoing);
    outgoing.once('close', () => {
      active?.delete(outgoing);
      signal?.removeEventListener('abort', onAbort);
    });
    outgoing.on('error', reject);
    outgoing.setTimeout(timeoutMs, () => outgoing.destroy(new Error('EGRESS_TIMEOUT')));
    outgoing.end(request.body);
  });
}
