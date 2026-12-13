// Reserve host-policy estimates BEFORE forwarding. Client-supplied price hints never influence admission.
export function createAdmission(policy = {}) {
  const maxRequests = policy.maxRequests ?? 64;
  const maxCostUsd = policy.maxCostUsd ?? 1;
  const requestCostUsd = policy.requestCostUsd ?? 0.05;
  if (
    !Number.isInteger(maxRequests) ||
    maxRequests < 1 ||
    maxRequests > 10000 ||
    !Number.isFinite(maxCostUsd) ||
    maxCostUsd < 0 ||
    maxCostUsd > 1000000 ||
    !Number.isFinite(requestCostUsd) ||
    requestCostUsd < 0 ||
    requestCostUsd > 1000000
  ) {
    throw new Error('Invalid host proxy admission limits');
  }
  const ceiling = BigInt(Math.floor(maxCostUsd * 1000000));
  const reserve = BigInt(Math.ceil(requestCostUsd * 1000000));
  let cost = 0n;
  let requests = 0;
  return {
    reserve() {
      if (requests >= maxRequests || cost + reserve > ceiling) throw new Error('EGRESS_BUDGET_DENIED');
      cost += reserve;
      requests += 1;
      return this.status();
    },
    status() {
      return { requests, reservedCostUsd: Number(cost) / 1000000, maxCostUsd, maxRequests };
    },
  };
}
