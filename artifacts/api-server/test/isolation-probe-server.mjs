import { createRequire } from "node:module";
import { isIP } from "node:net";
import { canonicalizePostgresHost, postgresHostMatches } from "./isolation-host.mjs";

const requireFromApiServer = createRequire(import.meta.url);
const requireFromDbPackage = createRequire(new URL("../../../lib/db/package.json", import.meta.url));
const express = requireFromApiServer("express");
const { Pool } = requireFromDbPackage("pg");

const enabled = process.env.CREWON_DISPOSABLE_TEST === "1"
  && process.env.NODE_ENV !== "production";
if (!enabled) throw new Error("The isolation probe requires explicit disposable-test opt-in.");

function expectedTarget(raw) {
  const url = new URL(raw);
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  const username = decodeURIComponent(url.username);
  const port = Number(url.port || 5432);
  const loopback = host === "localhost" || (isIP(host) === 4 && host.startsWith("127."));
  if (!["postgres:", "postgresql:"].includes(url.protocol)
    || !loopback || !/(^|[_-])(test|testing|disposable)([_-]|$)/i.test(database)
    || /(^|[._-])(prod|production|live)([._-]|$)/i.test(`${host}.${database}.${username}`)
    || !username || !Number.isInteger(port)) {
    throw new Error("Refusing to start the browser preflight against a non-loopback or non-disposable database.");
  }
  return { host, database, username, port };
}

const target = expectedTarget(process.env.CREWON_DISPOSABLE_DATABASE_URL);
const appTarget = expectedTarget(process.env.DATABASE_URL);
if (JSON.stringify(target) !== JSON.stringify(appTarget)) {
  throw new Error("DATABASE_URL differs from CREWON_DISPOSABLE_DATABASE_URL.");
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const identity = async () => {
  const { rows } = await pool.query(
    "SELECT current_database() AS database, current_user AS username, inet_server_addr()::text AS host, inet_server_port() AS port",
  );
  const row = rows[0];
  const host = canonicalizePostgresHost(row?.host);
  const actual = { host, database: row?.database, username: row?.username, port: Number(row?.port) };
  const mismatches = [
    ...(!postgresHostMatches(target.host, row?.host) ? ["host"] : []),
    ...(actual.database !== target.database ? ["database"] : []),
    ...(actual.username !== target.username ? ["username"] : []),
    ...(actual.port !== target.port ? ["port"] : []),
  ];
  if (mismatches.length > 0) {
    throw new Error(`Connected PostgreSQL identity mismatch: ${mismatches.join(", ")}.`);
  }
  return actual;
};

const app = express();
app.get("/api/__test/database-identity", async (_req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.json({ marker: "crewon-disposable-preflight", identity: await identity() });
  } catch {
    res.status(503).json({ error: "Disposable database identity verification failed." });
  }
});
const port = Number(process.env.CREWON_TEST_API_PORT || 8129);
try {
  await identity();
} catch (error) {
  await pool.end();
  throw error;
}

const server = app.listen(port, "127.0.0.1", () => console.log(`isolation probe listening on 127.0.0.1:${port}`));
process.once("SIGTERM", () => {
  server.close(() => void pool.end());
});
