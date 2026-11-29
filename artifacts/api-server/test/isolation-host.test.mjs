import assert from "node:assert/strict";
import test from "node:test";
import { canonicalizePostgresHost, postgresHostMatches } from "./isolation-host.mjs";

test("canonicalizes PostgreSQL host addresses with full-width inet prefixes", () => {
  assert.equal(canonicalizePostgresHost("127.0.0.1/32"), "127.0.0.1");
  assert.equal(canonicalizePostgresHost("::1/128"), "::1");
  assert.equal(canonicalizePostgresHost("[2001:0DB8:0:0::1]"), "2001:db8::1");
});

test("matches only the configured IP address after canonicalization", () => {
  assert.equal(postgresHostMatches("127.0.0.1", "127.0.0.1/32"), true);
  assert.equal(postgresHostMatches("2001:db8::1", "2001:0db8:0:0::1/128"), true);
  assert.equal(postgresHostMatches("127.0.0.1", "127.0.0.2/32"), false);
  assert.equal(postgresHostMatches("localhost", "127.0.0.1/32"), true);
  assert.equal(postgresHostMatches("localhost", "192.168.1.1/32"), false);
});

test("rejects network prefixes that include more than one address", () => {
  assert.throws(() => canonicalizePostgresHost("127.0.0.1/24"), /non-host network prefix/);
  assert.throws(() => canonicalizePostgresHost("127.0.0.1/31"), /non-host network prefix/);
  assert.throws(() => canonicalizePostgresHost("2001:db8::1/64"), /non-host network prefix/);
  assert.throws(() => canonicalizePostgresHost("::1/127"), /non-host network prefix/);
});

test("rejects malformed or non-IP host identities", () => {
  assert.throws(() => canonicalizePostgresHost("localhost/32"), /not an IP address/);
  assert.throws(() => canonicalizePostgresHost("127.0.0.1/abc"), /invalid network prefix/);
  assert.throws(() => canonicalizePostgresHost(""), /missing/);
});
