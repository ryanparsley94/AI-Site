---
name: Disposable PostgreSQL execution
description: Safety and process-lifetime constraints for isolated local database validation.
---

Keep write-capable validation on a freshly initialized, loopback-only PostgreSQL
cluster and verify its live database/role/address/port identity before schema setup.
Use process-local target configuration; never replace the shared app connection
or weaken fixture identity checks to make tests run.

**Why:** A distinct database name alone does not prove isolation. The working
application database may contain customer records, and its normal startup can
apply schema changes.

**How to apply:** For local validation, keep the server in a tracked background
shell with PostgreSQL in the foreground. A detached child started by a short
shell can disappear when that shell ends. Use a writable temporary Unix-socket
directory rather than assuming a system PostgreSQL socket directory exists.
Stop the tracked local server when validation finishes. Do not treat temporary
clusters or mocked browser passes as durable preview or production evidence.
