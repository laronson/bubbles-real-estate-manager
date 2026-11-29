---
name: refresh-real-estate-test-db
description: Back up the production real estate MongoDB database and create or replace its local development copy. Use for a fresh production snapshot or test database refresh.
---

# Refresh the real estate test database

Read `.env` for the source and `.env.development` for the destination, both relative to the repository root. Read each file independently and get both the MongoDB URI and database name from each file. Use the configuration keys defined in `.env.example`. Ignore inherited shell settings for these connections.

Before performing a restore, verify the cluster and database for each connection. Require both names to consist of letters, digits, underscores, or hyphens so namespace filters are literal. Require the destination name to end in `_test` and differ from the source name even when compared case-insensitively. Use the production connection only for reads. Use only the development connection for restores and deletions.

Use `mongodump` and `mongorestore` to preserve BSON types, indexes, and collection options. Pass each URI through a temporary config file readable only by its owner and remove it after use. Keep credentials and records out of Git, chat, and command output. Save compressed archives in a private directory outside the repo, with distinct timestamped filenames for the production and rollback backups.

1. Dump only the configured source database using `--db`, `--archive`, and `--gzip`. Check that the command succeeds and the archive is readable. For a backup-only request, report the archive and stop. A logical dump taken during production writes may not represent a single point in time. If that consistency is required, coordinate a write pause or use a suitable Atlas-managed snapshot.
2. If the destination is absent, create it by restoring the archive. If it exists, an explicit refresh or replacement request authorizes replacement. For a create-only request, report the existing destination and stop. Before replacing, validate the incoming archive with a dry run and verify a restore into a uniquely named temporary database on the test cluster. Pause test writes before taking and verifying the rollback backup, and keep them paused through verification or recovery.
3. Restore the production archive with `--nsInclude` and `--nsFrom` set to the source database name plus `.*`, and `--nsTo` set to the configured destination name plus `.*`. Pass patterns as literal arguments. Use `--gzip`, `--archive`, and `--stopOnError`. For staging, substitute the temporary database name in the destination pattern. For a full replacement, remove only the confirmed destination database before restoring so obsolete collections are removed too.
4. Verify collection names, document counts, collection options, and index definitions against the backup or the verified staging copy. For a small inventory, compare BSON document contents too. If replacement fails after removing the destination, clear any partial restore from the confirmed destination and restore the rollback archive through the development connection, scoped to the destination namespace without remapping. Verify recovery before resuming test writes. Remove only the staging database created for this operation. Report the archive path, verification, and any recovery or incomplete work.
