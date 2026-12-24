# Property Inventory

A React website with an Express backend for the `real_estate_management` database on MongoDB Atlas.

## Run locally

1. Install Node.js 22 or newer and run `npm ci`.
2. Copy `.env.example` to `.env.development`. Fill in `MONGODB_URI` for your test cluster and set `MONGODB_DATABASE` to your test database name, which must end in `_test`. Use a database user with read access and any update access you need on the test database. Your machine must be permitted by the cluster's network access settings.
3. Run `npm run build`, then `npm start`.
4. Open <http://127.0.0.1:3000>. For frontend development, keep the backend running and run `npm run dev` in a second terminal.

The server defaults to `NODE_ENV=development`. Development and test modes read `.env.development` and listen on loopback. A record link such as `/record?collection=inspections&id=inspection-123` works directly on the same app instance. Sharing links across machines requires a shared host with authenticated access to the inventory.

## Production build

Build the frontend with `npm run build:production` using the deployment's Firebase web settings. Start the same server entry point with `NODE_ENV=production node server/index.js`. Supply `MONGODB_URI`, `MONGODB_DATABASE`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`, and `INVENTORY_ALLOWED_UIDS` through the runtime environment. If those settings are in a private env file, pass `--env-file` to Node before `server/index.js`. Express serves the production frontend and authenticated API together, and `/healthz` returns HTTP 204 when the server is running.

## Production database snapshots

Install Node.js 22+ and [MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/installation/), with `mongodump` on your PATH. Set `MONGODB_URI` and `MONGODB_DATABASE` in the project's private `.env` file. The snapshot script reads that file directly, ignoring inherited values for these two settings and `.env.development`.

Run the executable from the project root:

```sh
./scripts/snapshot-production-db.js
# Or choose another local directory:
./scripts/snapshot-production-db.js /absolute/path/to/private-backups
```

The default destination is `.db-backups/` within the project, regardless of the current working directory. This folder is ignored by Git and created automatically when needed. Each run saves a timestamped, compressed MongoDB archive with owner-only file permissions. Credentials are passed through a temporary private config file, removed on completion or failure. Failed dumps are removed. The script checks gzip integrity before reporting the saved path; it does not perform a restore verification. Archives contain BSON data, indexes, and collection options and can be restored using `mongorestore --gzip --archive=<file>` with an appropriate destination connection.

Filenames use `<date>-<environment>-<suffix>.archive.gz`, for example `2026-12-06T22-44-32-162Z-production-tZEsSU.archive.gz`. The date is a UTC timestamp including milliseconds, the environment is `production`, and the random suffix prevents filename collisions.

This script only reads production. A logical dump during writes may not represent a single point in time; coordinate a write pause or use an Atlas-managed snapshot when that consistency is required.

## Release versions

Use the `version` in `package.json` as the application version for the React frontend and Express API. Choose a patch increment for fixes, a minor increment for compatible features, or a major increment for breaking changes.

1. For a version bump, run `npm version patch --no-git-tag-version` (or use `minor` or `major`). This updates `package.json` and `package-lock.json`. Commit both files through the normal PR workflow.
2. After the release PR is merged, check out the exact commit you intend to release. Run the production build and verify the affected workflows.
3. From a clean checkout of that commit, run `npm run release:tag`. It creates a local annotated tag matching the committed version, such as `v1.0.1`. Git refuses to overwrite an existing tag.
4. Push only the new tag using the command printed by the script, for example `git push origin v1.0.1`.

For the first release, use the existing `1.0.0` version if it matches the commit you intend to release. Start at step 2 for that baseline.

## Inventory access

Production inventory access requires a verified Google sign-in and an explicitly approved Firebase user ID (UID). Set the server-only environment variable `INVENTORY_ALLOWED_UIDS` to the comma-separated UIDs of approved users from Firebase Authentication → Users. Do not prefix it with `VITE_` or commit the real UID list. Production refuses to start if the list is missing or malformed.

- Keep Google as the only enabled Firebase sign-in provider.
- In Firebase Authentication → Settings → User actions, disable self-service account creation. Keep approved existing accounts registered. Have an administrator provision and verify each new user's Google identity before adding its Firebase UID to the server allowlist.
- In Google Auth Platform → Audience, use Internal if the project belongs to the company Google Workspace organization and every intended user belongs to it. The API allowlist remains necessary regardless of the OAuth audience.
- Sign-in redirects the whole page to Google, so it also works from an iPhone home screen app. Express passes Firebase's sign-in pages (`/__/auth/`) through the app's own domain. Before deploying to a domain, add `https://<app domain>/__/auth/handler` to the authorized redirect URIs of the Firebase web client in Google Cloud, or sign-in fails with `redirect_uri_mismatch`.
- Restrict Firebase authorized domains to the active application and required Firebase auth domains.
- To remove access, remove the UID from the runtime allowlist and restart the service. Disable the Firebase user and revoke their refresh tokens if immediate account offboarding is needed. Verify approved and denied users on the deployed site after changes.

Run `npm test` to exercise the authorization behavior and the interface against in-memory fixtures. Development continues to use the loopback-only test database configuration.

## Search behavior

- Buildings and standalone units load as dropdown options. A `building_unit` relationship determines which building a unit belongs to. The inventory query runs on form submission.
- A blank unit shows records with a `property_building` link to the selected building, excluding records with a `property_unit` link to one of its units. A unit search shows records with a `property_unit` link to that unit.
- Collections with matches appear automatically. Record lists and detail headings use the stored `description` or fall back to the record ID. The details page displays the full document, including nested fields. MongoDB dates display in U.S. Eastern time with EST or EDT shown as appropriate. Existing date strings keep their stored format. Other BSON-specific values use MongoDB Extended JSON.
- Each record detail page looks up its `{ collection, id }` on either endpoint of the `relationships` collection and loads the records on the opposite endpoints. Both endpoint pairs have compound lookup indexes. Existing `references` arrays and reinspections with `initialInspectionId` still work during the transition.
