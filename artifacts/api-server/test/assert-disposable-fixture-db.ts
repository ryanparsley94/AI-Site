import { pool } from "@workspace/db";

/**
 * Defence in depth for write-capable end-to-end tests.
 * No fake customers or company rows are inserted until this proves we're
 * connected to the intentionally created loopback disposable database.
 *
 * Replit must separately prove browser -> API -> database routing before
 * running browser tests. This only guards the API test's own DB writes.
 */
export async function assertVerifiedDisposableFixtureDatabase(): Promise<void> {
  const refuse = () => {
    throw new Error(
      "CREWON integration tests are write-disabled: use a positively verified " +
      "loopback disposable database, an unprivileged test role and explicit opt-in.",
    );
  };

  if (process.env.NODE_ENV === "production" ||
      process.env.REPLIT_DEPLOYMENT === "1" ||
      process.env.CREWON_ALLOW_DISPOSABLE_FIXTURES !== "YES_THIS_IS_DISPOSABLE") refuse();

  const value = process.env.DATABASE_URL;
  const expectedPortString = process.env.CREWON_DISPOSABLE_TEST_PORT;
  if (!value || !expectedPortString || !/^[0-9]{4,5}$/.test(expectedPortString)) refuse();

  let parsed: URL;
  try { parsed = new URL(value); } catch { refuse(); return; }

  // Exact identity, NOT a loose substring or a promise made by a script name.
  const expectedDb = "crewon_disposable_test";
  const expectedRole = "crewontest";
  const expectedHost = "127.0.0.1";
  const expectedPort = Number(expectedPortString);
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) ||
      parsed.hostname !== expectedHost ||
      parsed.pathname !== `/${expectedDb}` ||
      decodeURIComponent(parsed.username) !== expectedRole ||
      parsed.port !== expectedPortString ||
      expectedPort < 1024 || expectedPort > 65535) refuse();

  const actual = await pool.query<{
    database_name: string;
    database_user: string;
    server_address: string | null;
    server_port: number | null;
    is_superuser: boolean;
  }>(`SELECT current_database() AS database_name,
            current_user AS database_user,
            host(inet_server_addr()) AS server_address,
            inet_server_port() AS server_port,
            (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser`);

  if (actual.rows.length !== 1 ||
      actual.rows[0].database_name !== expectedDb ||
      actual.rows[0].database_user !== expectedRole ||
      actual.rows[0].server_address !== expectedHost ||
      actual.rows[0].server_port !== expectedPort ||
      actual.rows[0].is_superuser !== false) refuse();
}
