import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertDisposableDatabaseIdentity,
  assertDisposableTestDatabase,
  resolveDisposableDatabaseTarget,
} from "./support/disposable-database-guard";

const env = {
  CREWON_DISPOSABLE_TEST: "1",
  CREWON_DISPOSABLE_DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:5432/crewon_disposable_test",
  DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:5432/crewon_disposable_test",
  NODE_ENV: "test",
};

test("requires explicit destructive-test opt-in", () => {
  assert.throws(
    () => resolveDisposableDatabaseTarget({ ...env, CREWON_DISPOSABLE_TEST: undefined }),
    /Set CREWON_DISPOSABLE_TEST=1/,
  );
});

test("rejects missing test database URL", () => {
  assert.throws(
    () => resolveDisposableDatabaseTarget({ ...env, CREWON_DISPOSABLE_DATABASE_URL: undefined }),
    /CREWON_DISPOSABLE_DATABASE_URL must identify/,
  );
});

test("rejects missing application database URL", () => {
  assert.throws(
    () => resolveDisposableDatabaseTarget({ ...env, DATABASE_URL: undefined }),
    /DATABASE_URL must point/,
  );
});

test("rejects malformed database URLs", () => {
  assert.throws(
    () => resolveDisposableDatabaseTarget({ ...env, CREWON_DISPOSABLE_DATABASE_URL: "not-a-url" }),
    /not a valid PostgreSQL URL/,
  );
});

test("rejects a remote database host", () => {
  assert.throws(
    () => resolveDisposableDatabaseTarget({
      ...env,
      CREWON_DISPOSABLE_DATABASE_URL: "postgres://fixture:fixture@db.example.test:5432/crewon_disposable_test",
      DATABASE_URL: "postgres://fixture:fixture@db.example.test:5432/crewon_disposable_test",
    }),
    /loopback host/,
  );
});

test("rejects production environments and production-labelled targets", () => {
  assert.throws(
    () => resolveDisposableDatabaseTarget({ ...env, NODE_ENV: "production" }),
    /disabled in production/,
  );
  assert.throws(
    () => resolveDisposableDatabaseTarget({
      ...env,
      CREWON_DISPOSABLE_DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:5432/crewon_production_test",
      DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:5432/crewon_production_test",
    }),
    /Production and live database targets/,
  );
});

test("rejects an ambiguous database name without a disposable label", () => {
  assert.throws(
    () => resolveDisposableDatabaseTarget({
      ...env,
      CREWON_DISPOSABLE_DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:5432/crewon",
      DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:5432/crewon",
    }),
    /explicitly labelled/,
  );
});

test("rejects a test target that differs from the database used by the fixtures", () => {
  assert.throws(
    () => resolveDisposableDatabaseTarget({
      ...env,
      DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:5432/crewon",
    }),
    /does not match/,
  );
});

test("accepts only a matching loopback disposable target", () => {
  assert.deepEqual(resolveDisposableDatabaseTarget(env), {
    database: "crewon_disposable_test",
    host: "127.0.0.1",
    port: 5432,
    username: "fixture",
  });
});

test("rejects a connected database identity that differs from the configured target", () => {
  const target = resolveDisposableDatabaseTarget(env);
  assert.throws(
    () => assertDisposableDatabaseIdentity(target, {
      database: "crewon_other_test",
      username: "fixture",
      host: "127.0.0.1",
      port: 5432,
    }),
    /identity does not match/,
  );
});

test("rejects a connected PostgreSQL server outside loopback", () => {
  const target = resolveDisposableDatabaseTarget(env);
  assert.throws(
    () => assertDisposableDatabaseIdentity(target, {
      database: target.database,
      username: target.username,
      host: "192.0.2.10",
      port: target.port,
    }),
    /not a verified loopback target/,
  );
});

test("accepts PostgreSQL's full-length IPv4 loopback CIDR identity", () => {
  const target = resolveDisposableDatabaseTarget(env);
  assert.doesNotThrow(() => assertDisposableDatabaseIdentity(target, {
    database: target.database,
    username: target.username,
    host: "127.0.0.1/32",
    port: target.port,
  }));
});

test("rejects non-host CIDR identities even when their address is loopback", () => {
  const target = resolveDisposableDatabaseTarget(env);
  assert.throws(
    () => assertDisposableDatabaseIdentity(target, {
      database: target.database,
      username: target.username,
      host: "127.0.0.1/8",
      port: target.port,
    }),
    /not a verified loopback target/,
  );
});

test("rejects non-loopback PostgreSQL CIDR identities", () => {
  const target = resolveDisposableDatabaseTarget(env);
  assert.throws(
    () => assertDisposableDatabaseIdentity(target, {
      database: target.database,
      username: target.username,
      host: "192.0.2.10/32",
      port: target.port,
    }),
    /not a verified loopback target/,
  );
});

test("rejects a connected PostgreSQL port mismatch", () => {
  const target = resolveDisposableDatabaseTarget(env);
  assert.throws(
    () => assertDisposableDatabaseIdentity(target, {
      database: target.database,
      username: target.username,
      host: "127.0.0.1",
      port: 5433,
    }),
    /port does not match/,
  );
});

test("rejects invalid configuration before querying PostgreSQL", async () => {
  let queryCount = 0;
  await assert.rejects(
    assertDisposableTestDatabase({
      async query() {
        queryCount += 1;
        return { rows: [] };
      },
    }, { ...env, CREWON_DISPOSABLE_TEST: undefined }),
    /Set CREWON_DISPOSABLE_TEST=1/,
  );
  assert.equal(queryCount, 0);
});

test("verifies the connected identity using a fake read-only client", async () => {
  let queryCount = 0;
  await assertDisposableTestDatabase({
    async query(sql) {
      queryCount += 1;
      assert.match(sql, /^SELECT current_database\(\)/);
      return {
        rows: [{
          database: "crewon_disposable_test",
          username: "fixture",
          host: "127.0.0.1",
          port: 5432,
        }],
      };
    },
  }, env);
  assert.equal(queryCount, 1);
});

test("rejects mismatched connected identity using a fake read-only client", async () => {
  await assert.rejects(
    assertDisposableTestDatabase({
      async query() {
        return {
          rows: [{
            database: "crewon_other_test",
            username: "fixture",
            host: "127.0.0.1",
            port: 5432,
          }],
        };
      },
    }, env),
    /identity does not match/,
  );
});
