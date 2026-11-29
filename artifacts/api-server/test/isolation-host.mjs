import { isIP } from "node:net";

export function canonicalizePostgresHost(raw) {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new Error("PostgreSQL host identity is missing.");
  }

  let host = raw.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) {
    host = host.slice(1, -1);
  }

  const slash = host.lastIndexOf("/");
  let prefix;
  if (slash !== -1) {
    prefix = host.slice(slash + 1);
    host = host.slice(0, slash);
    if (!/^\d+$/.test(prefix)) {
      throw new Error("PostgreSQL host identity contains an invalid network prefix.");
    }
  }

  const version = isIP(host);
  if (version === 0) throw new Error("PostgreSQL host identity is not an IP address.");
  const hostPrefix = version === 4 ? 32 : 128;
  if (prefix !== undefined && prefix !== String(hostPrefix)) {
    throw new Error("PostgreSQL host identity contains a non-host network prefix.");
  }

  if (version === 4) return host;
  return new URL(`http://[${host}]/`).hostname.slice(1, -1);
}

export function postgresHostMatches(expectedHost, actualHost) {
  const actual = canonicalizePostgresHost(actualHost);
  if (expectedHost === "localhost") {
    return actual === "::1" || (isIP(actual) === 4 && actual.startsWith("127."));
  }
  return canonicalizePostgresHost(expectedHost) === actual;
}
