# Tama Tunas Toyota

Responsive automotive showroom for Tunas Toyota Kiaracondong, built for Cloudflare Pages.

## Requirements

- Node.js 22.23.5 (pinned in `.nvmrc` and `package.json`)
- npm 10.8.2
- Wrangler 4.x
- Cloudflare account only for remote resource setup and deployment

Wrangler 4 does not support Node.js 20. Use Node.js 22.23.5 for installs, scripts,
checks, tests, and local Pages development. `.npmrc` enables strict engine checks.
`npm ci` restores the exact dependencies in `package-lock.json`.

### Windows / VS Code

The workspace terminal prepends the existing Node.js 22.23.5 installation without
removing Node 20.18.0. Close all VS Code windows and restart VS Code after changing the
user PATH; an already-running VS Code process retains its inherited PATH. Check the
active terminal with `node --version` and `where.exe node`.

The `npm.cmd` shim in the Node 20 installation may itself invoke that installation's
`node.exe`. To ensure even the npm CLI runs under Node 22.23.5, use:

```powershell
$node22 = Join-Path $env:LOCALAPPDATA 'Programs\node-v22\node_modules\node\bin\node.exe'
$npmCli = Join-Path $env:LOCALAPPDATA 'Programs\node-v22\node_modules\npm\bin\npm-cli.js'
$env:PATH = "$(Split-Path $node22);$env:PATH"
& $node22 --version
& $node22 $npmCli --version
& $node22 $npmCli ci
& $node22 $npmCli run check
& $node22 $npmCli test
```

Expected versions are Node `v22.23.5` and npm `10.8.2`. The Node 20 installation is
left intact.

## Environments

Keep local, staging, and production bindings, secrets, and Turnstile keys separate.
Staging must use its own Cloudflare resources and real Turnstile keys; it uses the strict
hostname and action checks, just like production.

| Environment | `TURNSTILE_MODE` | Turnstile configuration |
| --- | --- | --- |
| Local development | `development` | Development site key and secret; configure the local hostname and `review_submission` action. |
| Local E2E testing | `testing` | Official Cloudflare testing keypair; accepted only for requests to loopback hosts, with Siteverify's `example.com` hostname and missing action behavior. |
| Staging | `staging` | Staging-specific real keypair and hostname; strict hostname and action validation. |
| Production | `production` | Production keypair and hostname; strict hostname and action validation. |

Testing mode rejects non-loopback requests and requires the exact official testing
keypair. Development, staging, and production reject those testing keys. A production
deployment must never use `TURNSTILE_MODE=testing`.

Run local development and tests in a terminal where `node --version` is `v22.23.5`.
On Windows, use the direct Node 22 invocation above if the terminal still resolves
Node 20.

## Local development and tests

```sh
npm ci
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

The local launcher stages public files and creates a temporary Wrangler config; it
removes both when the server stops. Local D1 and R2 state is stored by Wrangler under
`.wrangler/state`. The sample bindings in `wrangler.local.jsonc` are for local use only;
in particular, its all-zero D1 identifier must not be used remotely.

For regular local form development, copy `.dev.vars.example` to `.dev.vars`, set
`TURNSTILE_MODE=development`, and provide a real development keypair configured for the
local hostname. To try the official test widget locally, instead set
`TURNSTILE_MODE=testing`, use Cloudflare's official test site key and secret, and set
`TURNSTILE_ALLOWED_HOSTNAMES=example.com`. The official test keys are public testing
credentials, not production credentials. The review config endpoint returns only the
public site key; it never returns the secret.

The automated local Pages E2E test uses the official test keypair, local D1 and R2, and
Cloudflare Siteverify. It needs network access to `challenges.cloudflare.com`. It applies
pending local migrations, starts Pages Functions, submits a review, uploads a photo,
checks that pending content is private, then checks approved/rejected visibility. It
removes its own local review and R2 object afterward.

```sh
npm run check
npm test
npm run test:e2e
```

`npm test` includes the E2E test. The separate `test:e2e` command is useful when
investigating the local Pages/Cloudflare integration.

## Environment variables and secrets

For local Pages development, use `.dev.vars` (ignored by Git). `.env.example` is a
reference only; the local launcher does not load it automatically.

| Name | Type | Purpose |
| --- | --- | --- |
| `TURNSTILE_MODE` | Variable | `development`, `testing`, `staging`, or `production`. |
| `TURNSTILE_SITE_KEY` | Variable | Public widget key. |
| `TURNSTILE_ALLOWED_HOSTNAMES` | Variable | Comma-separated hostname allowlist checked against Siteverify. |
| `TURNSTILE_SECRET` | Secret | Server-side Siteverify credential; never expose it to browser code. |
| `CF_ACCESS_TEAM_DOMAIN` | Variable | Access team domain, without `https://`. |
| `CF_ACCESS_AUD` | Variable | Audience/tag from the Cloudflare Access application. |
| `ADMIN_EMAILS` | Variable | Comma-separated administrator email allowlist. |
| `UPLOAD_TOKEN_SECRET` | Secret | Random signing key for scoped photo-upload tokens; at least 32 characters. |
| `RATE_LIMIT_SALT` | Secret | Independent random salt for hashed client rate-limit identifiers; at least 16 characters. |

Generate independent local secrets with Node.js 22.23.5, for example:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Do not use the example placeholders as credentials. Never commit `.dev.vars`, Access
credentials, production secrets, or private Wrangler configurations.

## D1 and R2

Migrations:

- `migrations/0001_reviews.sql`: reviews, photo metadata, rate limits, and moderation audit log.
- `migrations/0002_catalog.sql`: vehicles, pricelists, promotions, and catalog settings.
- `migrations/0003_turnstile_tokens.sql`: hashed, expiring Turnstile-token replay protection.

Local commands:

```sh
npm run db:migrate:local
npm run db:seed:local
```

The catalog seed uses stable keys and is safe to rerun locally. Review data is not seeded.
The Pages Functions require a D1 binding named `dealertoyotabandungDB` and a private
R2 binding named `dealertoyotabandungBucket`. Review images are restricted to JPEG, PNG,
and WebP, capped at 5 MiB, validated and sanitized before storage. Pending/rejected
images are not served publicly; only stored photos belonging to approved reviews are
returned.

Do not use remote migration, seed, or data-management commands until the target account,
database, and approval are confirmed. No production data has been changed by this
repository's local tests.

## Cloudflare setup checklist

These are instructions only. No Cloudflare resources have been created or configured by
this repository.

### Staging

Follow [STAGING_DEPLOYMENT_CHECKLIST.md](./STAGING_DEPLOYMENT_CHECKLIST.md). The staging
project, D1 database, R2 bucket, Turnstile site, and Access application use distinct
staging names/configuration. The `wrangler.staging.example.jsonc` file is a template:
copy it to the ignored `wrangler.staging.jsonc`, replace the D1 ID with the verified
staging ID (Cloudflare UUID format with hyphens is accepted; keep the value as provided), and keep the staging name/bucket/bindings unchanged.

The staging backup, migration, seed, and deployment commands validate the staging
project and D1 identifiers where applicable and require explicit confirmation. They
never use the local config for remote database operations or accept a production
project/database name. `deploy:staging` is pinned to the separate staging Pages project
and uploads only the static asset allowlist; it also checks the staging D1 configuration
before deployment. Pages runtime bindings themselves are managed in the Cloudflare
dashboard. As of 2026-11-25, the staging D1 backup, migrations, and catalog seed have
been run; no Pages deployment has been run. See
[STAGING_AUTOMATION_LOG.md](./STAGING_AUTOMATION_LOG.md) and
[STAGING_READINESS_REPORT.md](./STAGING_READINESS_REPORT.md) for verified status and
remaining blockers.

Example PowerShell commands, after the manual resources and dashboard settings are
ready:

```powershell
$node22 = Join-Path $env:LOCALAPPDATA 'Programs\node-v22\node_modules\node\bin\node.exe'
$npmCli = Join-Path $env:LOCALAPPDATA 'Programs\node-v22\node_modules\npm\bin\npm-cli.js'
$env:PATH = "$(Split-Path $node22);$env:PATH"
$env:STAGING_D1_ID = '<verified staging D1 ID (UUID)>'
$env:CONFIRM_STAGING_D1_BACKUP = 'tama-tunas-toyota-staging'
& $node22 $npmCli run db:backup:staging
Remove-Item Env:\CONFIRM_STAGING_D1_BACKUP

$env:CONFIRM_STAGING_D1_MIGRATION = 'tama-tunas-toyota-staging'
& $node22 $npmCli run db:migrate:staging
Remove-Item Env:\STAGING_D1_ID
Remove-Item Env:\CONFIRM_STAGING_D1_MIGRATION

$env:STAGING_D1_ID = '<verified staging D1 ID (UUID)>'
$env:CONFIRM_STAGING_CATALOG_SEED = 'tama-tunas-toyota-staging'
& $node22 $npmCli run db:seed:staging
Remove-Item Env:\STAGING_D1_ID
Remove-Item Env:\CONFIRM_STAGING_CATALOG_SEED

$env:CONFIRM_STAGING_DEPLOY = 'tama-tunas-toyota-staging'
$env:STAGING_D1_ID = '<verified staging D1 ID (UUID)>'
& $node22 $npmCli run deploy:staging
Remove-Item Env:\STAGING_D1_ID
Remove-Item Env:\CONFIRM_STAGING_DEPLOY
```

### Production

1. Create or identify the production Pages project, D1 database, private R2 bucket,
   Turnstile application, and Access application in the intended Cloudflare account.
   The `wrangler pages project create`, `wrangler d1 create`, and `wrangler r2 bucket
   create` commands are optional setup instructions; do not run them without explicit
   approval.
2. Configure the existing Pages production binding `dealertoyotabandungDB` to the
   existing database `dealertoyotabandung_db`, and `dealertoyotabandungBucket` to the
   existing bucket `dealertoyotabandung-bucket`. Keep the bucket private: do not enable
   public R2 URLs or a public custom domain. Do not copy these production resource names
   or identifiers into local or staging configs.
3. Set `TURNSTILE_MODE=production`, `TURNSTILE_SITE_KEY` to the public site key, the
   production hostname allowlist, Access team domain, Access audience, and approved
   administrator emails. Store `TURNSTILE_SECRET`, the upload-token secret, and
   rate-limit salt as Pages secrets. Generate independent secrets for production; do not
   copy local or staging values.
4. Create a Cloudflare Access self-hosted application covering `/admin.html`,
   `/admin*`, and `/api/admin/*`. Restrict it to approved identities. Set
   `CF_ACCESS_AUD` to that application's audience and `ADMIN_EMAILS` to the same approved
   email identities. The API verifies the Access JWT signature, issuer, audience,
   validity period, and email allowlist; it does not trust identity headers alone.
5. Review and back up the target D1 database, then apply migrations using a private
   Wrangler config containing the production database ID:

   ```powershell
   $node22 = Join-Path $env:LOCALAPPDATA 'Programs\node-v22\node_modules\node\bin\node.exe'
   $wrangler = '.\node_modules\wrangler\bin\wrangler.js'
   & $node22 $wrangler d1 migrations apply <production-d1-name> --remote --config <private-production-wrangler-config>
   ```

   Do not point remote commands at `wrangler.local.jsonc`. Review catalog seed data and
   obtain separate approval before inserting it into production.
6. Configure preview and production Pages variables/bindings independently. Verify
   Turnstile, Access, public APIs, admin moderation, photo privacy, security headers,
   and rollback procedures in staging before production deployment.

### Deployment and rollback

The repository does not deploy automatically. The staging deploy command is pinned to
`tama-tunas-toyota-staging`; no generic production deployment or migration script is
provided. Do not create a staging config by copying production resource IDs.

Before a migration or release, capture a backup of the intended database and record the
current Pages deployment and migration state. If application code must be rolled back,
use the Cloudflare Pages deployment rollback controls after verifying compatibility with
the current database schema. Do not attempt to roll back an applied D1 migration by
deleting production data; use a reviewed forward migration or an explicitly approved
database restore. Keep a tested backup/restore procedure and confirm the target account
before any recovery command.

## Admin and review security

- Customer submissions require same-origin writes, consent, Turnstile Siteverify,
  rate limiting, validated input, and a pending moderation state.
- Turnstile action and hostname are strict outside local testing mode. Token timestamps
  and hashed one-time token reservations are checked server-side.
- Admin routes require Cloudflare Access JWT verification and same-origin writes.
- Public review and photo APIs return approved content only. Pending photos are
  available only through the authenticated admin-photo endpoint.
- Review deletion removes associated R2 objects and database metadata.

## Troubleshooting

- **Wrangler rejects Node:** check `node --version`; use the pinned Node.js 22.23.5 and
  restart the terminal/VS Code process if its PATH still selects Node 20.
- **Form reports unavailable:** check D1/R2 bindings, Turnstile mode, keypair, hostname
  allowlist, and upload/rate-limit secrets. The public config API intentionally disables
  the form when required bindings/configuration are missing.
- **Testing key rejected:** use the official test pair only with
  `TURNSTILE_MODE=testing` on `localhost`, `127.0.0.1`, or loopback IPv6, and allow
  `example.com`. Test mode cannot be used from a deployed hostname.
- **Turnstile verification unavailable:** ensure the Pages runtime can reach Siteverify,
  verify the secret belongs to the configured site key, and check the Pages environment.
- **Admin returns 401/403:** confirm Access protects the requested route, forwards a
  valid `cf-access-jwt-assertion`, and that the JWT audience and email match the server
  configuration.
- **Local migration appears applied but data is missing:** local D1 state is per project
  under `.wrangler/state`; verify the Wrangler config and local database name before
  seeding.

## Production status

Production readiness depends on Cloudflare dashboard configuration and operator
approval. This repository has not created Cloudflare resources, configured production
secrets, migrated production data, deployed, committed, or pushed.
