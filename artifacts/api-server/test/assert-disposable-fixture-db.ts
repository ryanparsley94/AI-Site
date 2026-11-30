import { pool } from "@workspace/db";

/**
 * Write tests may create fixtures only after the connection is positively
 * identified as the dedicated, unprivileged loopback disposable database.
 */
export async function assertVerifiedDisposableFixtureDatabase(): Promise<void> {
  const refuse = (): never => {
    throw new Error(
      "Quote integration fixtures are write-disabled: require the verified loopback disposable database, an unprivileged role, and explicit opt-in.",
    );
  };

  if (
    process.env.NODE_ENV === "production" ||
    process.env.REPLIT_DEPLOYMENT === "1" ||
    process.env.CREWON_ALLOW_DISPOSABLE_FIXTURES !== "YES_THIS_IS_DISPOSABLE"
  ) refuse();

  const connectionString = process.env.DATABASE_URL;
  const expectedPort = process.env.CREWON_DISPOSABLE_TEST_PORT;
  if (!connectionString || !expectedPort || !/^[0-9]{4,5}$/.test(expectedPort)) refuse();

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return refuse();
  }

  const port = Number(expectedPort);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/crewon_disposable_test" ||
    decodeURIComponent(url.username) !== "crewontest" ||
    url.port !== expectedPort ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535
  ) refuse();

  const { rows } = await pool.query<{
    database_name: string;
    database_user: string;
    server_address: string | null;
    server_port: number | null;
    is_superuser: boolean | null;
  }>(`
    SELECT current_database() AS database_name,
           current_user AS database_user,
           host(inet_server_addr()) AS server_address,
           inet_server_port() AS server_port,
           (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser
  `);
  const identity = rows[0];
  if (
    rows.length !== 1 ||
    identity.database_name !== "crewon_disposable_test" ||
    identity.database_user !== "crewontest" ||
    identity.server_address !== "127.0.0.1" ||
    identity.server_port !== port ||
    identity.is_superuser !== false
  ) refuse();
}
