import { isIP } from "node:net";

type Environment = Record<string, string | undefined>;

export type DisposableDatabaseTarget = {
  database: string;
  host: string;
  port: number;
  username: string;
};

export type DisposableDatabaseIdentity = {
  database: string;
  host: string | null;
  port: number | string | null;
  username: string;
};

type QueryClient = {
  query(sql: string): Promise<{ rows: Record<string, unknown>[] }>;
};

export class DisposableDatabaseGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DisposableDatabaseGuardError";
  }
}

function reject(message: string): never {
  throw new DisposableDatabaseGuardError(message);
}

function parsePostgresUrl(raw: string, label: string): DisposableDatabaseTarget {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return reject(`${label} is not a valid PostgreSQL URL.`);
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    return reject(`${label} must use PostgreSQL.`);
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  const username = decodeURIComponent(url.username);
  const port = Number(url.port || 5432);

  if (!host || !database || !username || !Number.isInteger(port) || port < 1 || port > 65535) {
    return reject(`${label} must identify one database, host, port, and user.`);
  }

  return { database, host, port, username };
}

function isLoopbackHost(host: string): boolean {
  if (host === "localhost") return true;
  if (isIP(host) === 4) return host.startsWith("127.");
  if (isIP(host) === 6) {
    return host === "::1" || host.toLowerCase().startsWith("::ffff:127.");
  }
  return false;
}

function isVerifiedLoopbackServerAddress(value: string): boolean {
  const cidr = /^(.*)\/(\d+)$/.exec(value);
  if (!cidr) return isLoopbackHost(value);

  const [, address, prefix] = cidr;
  const version = isIP(address);
  const fullLengthPrefix = version === 4 ? "32" : version === 6 ? "128" : null;
  return fullLengthPrefix !== null
    && prefix === fullLengthPrefix
    && isLoopbackHost(address);
}

function containsProductionLabel(value: string): boolean {
  return /(^|[._-])(prod|production|live)([._-]|$)/i.test(value);
}

function hasDisposableDatabaseLabel(database: string): boolean {
  return /(^|[_-])(test|testing|disposable)([_-]|$)/i.test(database);
}

function sameTarget(a: DisposableDatabaseTarget, b: DisposableDatabaseTarget): boolean {
  return a.host === b.host
    && a.port === b.port
    && a.username === b.username
    && a.database === b.database;
}

export function resolveDisposableDatabaseTarget(
  env: Environment,
): DisposableDatabaseTarget {
  if (env.CREWON_DISPOSABLE_TEST !== "1") {
    return reject("Set CREWON_DISPOSABLE_TEST=1 to opt in to destructive integration fixtures.");
  }
  if (env.NODE_ENV === "production") {
    return reject("Integration fixtures are disabled in production.");
  }
  if (!env.CREWON_DISPOSABLE_DATABASE_URL) {
    return reject("CREWON_DISPOSABLE_DATABASE_URL must identify the disposable test database.");
  }
  if (!env.DATABASE_URL) {
    return reject("DATABASE_URL must point to the explicitly selected disposable test database.");
  }

  const target = parsePostgresUrl(env.CREWON_DISPOSABLE_DATABASE_URL, "CREWON_DISPOSABLE_DATABASE_URL");
  const appTarget = parsePostgresUrl(env.DATABASE_URL, "DATABASE_URL");

  if (!sameTarget(target, appTarget)) {
    return reject("DATABASE_URL does not match the explicitly selected disposable test target.");
  }
  if (!isLoopbackHost(target.host)) {
    return reject("The disposable test database must use a loopback host.");
  }
  if (!hasDisposableDatabaseLabel(target.database)) {
    return reject("The database name must be explicitly labelled test, testing, or disposable.");
  }
  if ([target.host, target.database, target.username].some(containsProductionLabel)) {
    return reject("Production and live database targets are not permitted for test fixtures.");
  }

  return target;
}

export function assertDisposableDatabaseIdentity(
  expected: DisposableDatabaseTarget,
  actual: DisposableDatabaseIdentity,
): void {
  if (actual.database !== expected.database || actual.username !== expected.username) {
    return reject("The connected database identity does not match the disposable test target.");
  }

  if (!actual.host || !isVerifiedLoopbackServerAddress(actual.host)) {
    return reject("The connected PostgreSQL server is not a verified loopback target.");
  }

  if (Number(actual.port) !== expected.port) {
    return reject("The connected PostgreSQL port does not match the disposable test target.");
  }
}

export async function assertDisposableTestDatabase(
  client: QueryClient,
  env: Environment = process.env,
): Promise<void> {
  const target = resolveDisposableDatabaseTarget(env);
  const result = await client.query(
    "SELECT current_database() AS database, current_user AS username, inet_server_addr()::text AS host, inet_server_port() AS port",
  );
  const row = result.rows[0];
  if (!row) return reject("PostgreSQL did not return a database identity.");

  assertDisposableDatabaseIdentity(target, {
    database: String(row.database ?? ""),
    username: String(row.username ?? ""),
    host: typeof row.host === "string" ? row.host : null,
    port: typeof row.port === "number" || typeof row.port === "string" ? row.port : null,
  });
}
