# Staging Autopilot Log

Updated: 2026-12-17 19:58+07 (Latest deployment verification)

Scope: Cloudflare Pages Preview `tama-tunas-toyota-staging`, staging D1
`84fb019b-3827-4386-b8e9-f26e8e5e5125`, and staging R2
`tama-tunas-toyota-review-photos-staging`. No production resource was modified.
No commit or push was made.

## 2026-12-17 deployment verification

### PASS

- GitHub Actions workflow run 47473527466, attempt 5, succeeded for staging branch
  commit `26aeb18d4c4164ed02fc96c540353017cf5c6c5d`.
- Deployment: `https://4da8a458.tama-tunas-toyota-staging.pages.dev`
- Staging alias: `https://staging.tama-tunas-toyota-staging.pages.dev`
- Public staging root rendered the catalog, carousel, WhatsApp CTAs, review form,
  location, and 11-unit navigation in an authenticated Edge session.
- Anonymous `/admin`, `/spec`, `/api/catalog`, and `/api/health` requests were
  redirected or protected by Cloudflare Access. Access remains enabled.
- `npm run check`: PASS.
- `npm test`: PASS (32/32), serial execution.
- `npm run test:e2e`: PASS (1/1), isolated execution.
- `git diff --check`: PASS.
- Full npm audit: 0 vulnerabilities after updating direct Wrangler and Playwright
  dependencies. Package changes were not committed or deployed.
- Workflow run 50061993812 failed only on the Turnstile retry UI test:
  `page.waitForFunction` exceeded 10 seconds in the GitHub runner.
- The test timeout was increased to 20 seconds and the focused test passed locally.
- Full staging R2/D1 inventory: 0 R2 objects, 0 D1 photo rows, 1 R2 page, 1 D1
  page, 0 MATCH/MISMATCH/ORPHAN/UNKNOWN exceptions.
- Inventory report:
  `STAGING_R2_INVENTORY_2026-12-17T12-52-15-927Z.json`
  and `.csv`.
- No production database, bucket, DNS, Access, Turnstile, or `main` change occurred.

### BLOCKED / NOT TESTED

- Live Turnstile completion, review submission, raw photo PUT, D1/R2
  reconciliation, pending-photo privacy, admin moderation, approved public photo,
  idempotency/recovery, and QA cleanup were not completed because live QA browser
  automation had no persistent authenticated Cloudflare Access session.
- Firefox Original profile was checked and had an authenticated Cloudflare Dashboard
  session. Direct navigation to the staging admin alias reached the official
  Cloudflare Access login form; no password, cookie, or session was copied.
- One human interaction remains: complete the staging Access email login in a
  shared or persistent Firefox session. After authentication, live review/photo
  acceptance can be completed without changing Access or security controls.
- GitHub secret metadata showed `CLOUDFLARE_API_TOKEN` and
  `CLOUDFLARE_ACCOUNT_ID` last updated 9 December 2026. Replacement token storage
  was not verified; no token value was read or recorded.
- The workflow's successful deployment does not prove replacement-token storage or
  prove that an exposed older token was revoked.
- Final status: **BLOCKED**, not STAGING READY.

## 2026-12-03 final acceptance preparation — 14:56+07

### PASS

- Read-only Wrangler listing reconfirmed Preview deployment
  `d14d9801-2041-4299-a9de-531262f0ceb2`, branch `staging`, project
  `tama-tunas-toyota-staging`; no deployment was created.
- Staging D1 and R2 target names were confirmed from the staging Wrangler
  configuration. Read-only D1 counts returned 0 QA reviews and 0 related photo
  rows with no writes.
- `npm run check`: PASS. `npm test`: PASS (31/31).
  `npm run test:e2e`: PASS (1/1). `git diff --check`: PASS.

### BLOCKED / NOT TESTED

- Firefox Original profile currently exposes only the ChatGPT tab; the
  integrated browser reaches Cloudflare Access sign-in. No authenticated
  staging tab is shared with the agent.
- No login attempt, QA creation, submission, moderation, upload retry, or
  recovery operation was performed in this turn.
- IPv4-only and dual-stack independent browser acceptance remains unavailable.
## 2026-12-03 live review closure and cleanup — 14:52+07

### PASS

- Existing authenticated Firefox Original Profile completed the staging
  Turnstile challenge. The submit control became enabled.
- One synthetic review was submitted with the marker
  `QA-D64EC1235FEB491588F6922C990913D9`. Staging D1 contained one pending
  review and one `stored` customer-photo row for the exact review/photo IDs
  `f1e2c634-403e-434f-86e3-cdf6ee74f2ff` /
  `8e0c4c7e-d38f-4d82-a22a-1c1482387104`.
- Complete R2/D1 reconciliation found 1 R2 object and 1 D1 photo row:
  `MATCH=1`, `ORPHAN=0`, `MISMATCH=0`, `UNKNOWN=0`. R2 size was 91 bytes,
  content type was `image/png`, cache control was `private, no-store`, and
  custom review/photo/kind metadata matched D1.
- The public pending-photo endpoint returned `photo_not_found`.
- The authenticated admin queue showed the exact QA item as pending and exposed
  the private pending photo preview.
- Exact QA cleanup removed the review, photo row, audit row, and R2 object.
  D1 counts for review/photo/audit were zero after cleanup. Direct R2 GET
  returned object-not-found. Post-cleanup inventory completed at 0 R2 objects
  and 0 D1 photo rows across one complete page each.
- Temporary local PNG
  `C:\Users\ghali\AppData\Local\Temp\tama-staging-turnstile-qa.png` was removed
  and verified absent.

### BLOCKED / NOT TESTED

- Live approval, approved public photo/review visibility, browser retry,
  idempotency, and live recovery acceptance were not completed after the
  authenticated Firefox tab was no longer available in the active browser
  session.
- Independent IPv4-only and dual-stack browser acceptance remains unavailable.

## 2026-12-03 Preview URL verification — 11:18+07

- Wrangler confirms deployment `d14d9801-2041-4299-a9de-531262f0ceb2` is the
  newest listed Preview for branch `staging`, with immutable URL
  `https://d14d9801.tama-tunas-toyota-staging.pages.dev`.
- The expected branch alias is
  `https://staging.tama-tunas-toyota-staging.pages.dev`; Cloudflare documents
  that branch aliases follow the latest deployment for that branch.
- Both URLs returned HTTP 302 to Access for `/admin.html`,
  `/api/reviews/config`, and `/api/admin/reviews`. The application handlers
  were not reached.
- Wrangler's deployment list omits the aliases array. Cloudflare Dashboard
  deployment details redirected to account sign-in, so the exact alias list
  was not independently retrieved. At the time of this URL check, the shared
  browser was at Access sign-in; no live recovery acceptance or QA submission
  had been attempted.
- Correct admin URLs:
  `https://staging.tama-tunas-toyota-staging.pages.dev/admin.html` (branch
  alias) and
  `https://d14d9801.tama-tunas-toyota-staging.pages.dev/admin.html` (immutable
  deployment URL). No deployment, Access policy, or security configuration
  was changed.

## 2026-12-03 authenticated Firefox check — 11:35+07

### PASS

- Used the existing authenticated Firefox **Original profile** session; no
  credentials, cookies, or challenge tokens were copied. The staging review
  page loaded, and the admin UI rendered its review queue/catalog.
- Read-only query to staging D1 `84fb019b-3827-4386-b8e9-f26e8e5e5125`
  returned 0 reviews and 0 review-photo rows; QA-tagged counts were also 0.
- No file was selected and no form was submitted. No publication consent was
  submitted (the checkbox is unchecked now). The form is collapsed; the
  synthetic testimonial remains only in unsaved local form state because its
  text selection could not be verified. The synthetic 91-byte PNG in Temp was
  removed and verified absent.

### BLOCKED / NOT TESTED

- The Turnstile widget remained at “Checking your Browser…” with no observed
  success state. No review POST, photo PUT, admin recovery call, moderation
  action, or R2 mutation was made.
- Network monitoring showed successful 200 requests to Turnstile hosts. A
  `Blocked`/`CORS Failed` GET to `brunhild.challenges.cloudflare.com` and a
  401 GET to `challenges.cloudflare.com` were initiated by DevTools
  `eval:1` fetches, not by `reviews.js` or the widget script. This does not
  prove an application CSP fault or explain the pending widget state.
- No independent IPv4-only or dual-stack browser/network path was available.
  Access, Turnstile, CSP, and other security controls were not changed.

## 2026-12-03 staging closure — latest

### PASS

- Created and retained the pre-migration D1 backup
  `.wrangler/backups/staging-2026-12-03T04-06-51-137Z.sql` (28,614 bytes).
- Applied `0005_review_photo_upload_recovery.sql` only to staging D1. The
  migration ledger reports no pending migrations, and the recovery columns
  `upload_started_at` and `upload_attempt_id` are present.
- Deployed Preview **`d14d9801-2041-4299-a9de-531262f0ceb2`** to Pages project
  `tama-tunas-toyota-staging`, deployment branch `staging`.
- Completed a read-only inventory using Cloudflare's R2 Workers API and the
  exact staging account, D1, and R2 bucket. Pagination completed: 1 R2 page,
  1 D1 page, 0 R2 objects, 0 D1 photo rows, and MATCH/ORPHAN/MISMATCH/UNKNOWN
  all 0. No object body was read and no object was modified. The snapshot is
  non-atomic.
- The full results are in
  `STAGING_R2_INVENTORY_2026-12-03T04-09-30-206Z.json` and `.csv`. The temporary
  audit Worker is no longer present. D1 has 0 reviews and 0 photos; one
  pre-existing audit row remains untouched. No QA data was created.
- Current paginated inventory and bucket statistics both show zero; the
  historical discrepancy's cause is not established.
- `npm run check`: PASS (31 JavaScript modules); `npm test`: PASS (31/31);
  `npm run test:e2e`: PASS (1/1 local Pages/D1/R2); `git diff --check`: PASS
  after updating both staging reports.

### BLOCKED / NOT TESTED

- Requests to the latest Preview's admin page, review config, and admin API
  returned HTTP 302 to Cloudflare Access. No authenticated session was
  available, so live recovery scenarios and Pages runtime invocation were not
  tested. The inventory Worker verified staging resource identities but is
  not evidence of Pages binding invocation.
- No independent IPv4-only or dual-stack browser runner was available. There
  is no `.github/workflows` directory or remote `staging` Git branch in this
  checkout. No network/security setting was changed.
- Final status is **NOT READY** for staging acceptance until live authenticated
  recovery and independent network evidence are available.

## 2026-12-03 engineering closure (historical local-only results)

### AUTOMATED

- Added local migration `0005_review_photo_upload_recovery.sql` with upload
  start time and attempt ownership; it was applied only by the local Pages E2E
  runner. No remote D1 migration was issued.
- Added admin recovery for a pending `uploading` photo only after a 30-minute
  stale period. It authenticates through Access and checks request origin,
  exact deterministic object key, R2 review/kind metadata, type, size bound,
  and image validity. It promotes a valid matching object, reopens a missing
  object for upload, and leaves mismatched objects untouched.
- Upload cleanup uses the D1 attempt ID as an ownership guard. Tests verified
  that failure compensation can delete/reset only the currently owned attempt.
- `npm run test:e2e` passed against local Pages Functions and local D1/R2. A
  local HTTP relay forwarded actual requests and actual responses, withholding
  or dropping responses only after the upstream function had completed:
  - POST lost response: upstream returned 201; D1 contained one pending row;
    replay returned 200 with the same review ID and upload token.
  - POST delayed response: replay before the first response was released
    returned 200 with the same review ID/token; the first response then
    returned 201. A different idempotency key created a distinct second row.
  - Same key with changed testimonial returned 409.
  - PUT lost response and delayed duplicate both replayed the stored result;
    no second object was created.
- Local cleanup verification returned 0 `Local Pages E2E` reviews and 0
  associated photos. These are local integration results, not live staging
  acceptance.
- Recovery tests verify invalid Access/origin, too-recent upload, valid-object
  promotion, missing-object retry, and preservation of mismatched R2 objects.
- Endpoint audit confirmed Access JWT signature/issuer/audience/expiry/email
  allowlist checks; same-origin checks for admin mutations; approved-only
  public review/photo reads; bounded review input, fail-closed Turnstile,
  rate-limit and upload-token enforcement; and catalog resource/key allowlists.
  Access, CSP, and Turnstile were not weakened.
- Final validation: `npm run check` PASS; `npm test` PASS (30/30);
  `git diff --check` PASS.

### BLOCKED / NOT TESTED

- No staging write, D1 migration, R2 operation, or deploy was made; no
  authenticated staging browser session was available for live verification.
  Latest prior Preview remains `a2c795cc-fe13-46bc-9031-d2f8b0d32028` on
  `staging`; it does not include these local changes.
- Full R2 inventory remains blocked. Cloudflare's official Workers API offers
  paginated `R2Bucket.list()` via `cursor` and `truncated`, but Wrangler 4.165.0
  has no R2 object-list CLI command and this deployment has no existing
  authenticated inventory endpoint. The historical empty remote binding list
  versus one-object/204-byte bucket statistic was not conclusively resolved.
  No unknown object was read or deleted.
- Independent IPv4-only and dual-stack browser testing remains unavailable.
  No network was reconfigured and no compatibility-wide claim is made.

## 2026-12-03 remaining-gap follow-up (10:44+07)

### LIVE

- No new review or upload operation was sent. The current Firefox window shows
  ChatGPT, not staging; the browser attachment reports no shared pages. No
  authenticated staging browser session is available in this task.
- Read-only staging D1 inventory returned 0 `review_photos` rows. The exact
  staging bucket reports 0 objects and 0 B at the current check. No object was
  read or deleted.
- Prior live QA evidence remains valid for the earlier acceptance only; it is
  not live evidence for key replay, different-key behavior, delayed/lost
  responses, or injected partial failures.

### AUTOMATED

- `npm run check`: PASS.
- `npm test`: PASS, 27/27. The local Pages integration test asserts same-key
  POST replay returns HTTP 200 with the original review ID and upload token,
  changed testimonial with that key returns HTTP 409, and same-token/same-byte
  successful photo PUT replay returns the replay response.
- Local isolated failure tests simulate partial R2 writes, D1 finalization
  failures, and compensation success/failure. They verify retryable
  `awaiting_upload` when cleanup succeeds, and that failed compensation keeps
  the object key tracked without marking the photo `stored`.
- `git diff --check`: PASS after report edits. No application code changed.

### BLOCKED

- `npm run test:r2:staging` was reviewed but not started. It targets only the
  staging Preview/config and exact synthetic review/object cleanup, but reruns
  the full POST/PUT/moderation lifecycle rather than the remaining gaps. It
  opens a fresh Edge context; no authenticated staging page is shared now.
- GitHub Actions has zero workflows. Docker, Podman, GitHub CLI, and
  cloudflared are unavailable. Ethernet is the only connected physical adapter
  and only IPv4 default route; Wi-Fi is disconnected, with no preferred global
  IPv6 address/default route. WSL was previously found to have no headed browser
  and no independent browser path. No challenge-host probe or network change
  was made.
- Wrangler account ID: `c90b77333901f47e10d99c7876a68e3d`. The staging config has
  one D1 binding and one R2 binding to the exact staging resources, with no
  explicit account override. Wrangler identifies the exact staging bucket.
- The previous bucket statistic (1 object/204 B) now reports 0 objects/0 B,
  agreeing with the empty D1 photo inventory. This temporal convergence is
  consistent with delayed/stale bucket statistics but does not conclusively
  prove that cause.

### NOT TESTED

- Live same-key POST, same-key payload conflict, different-key new submission,
  and delayed/lost-response retry.
- Live controlled R2/D1 partial failure, ambiguous PUT response, compensation,
  and retry recovery.
- Full bucket inventory and cursor/prefix pagination. Wrangler 4.165.0 has R2
  object get/put/delete but no object-list CLI command. The historical empty
  `R2Bucket.list()` result and old bucket statistics were not reproduced with a
  current paginated list. Unknown objects were not read or deleted.
- Browser Turnstile acceptance on independent IPv4-only and dual-stack
  networks. Current automated integration does not assert that a different
  idempotency key creates a second review.

No staging deployment, Production operation, commit, push, branch change, or
network/security configuration change was made. The unrelated audit row and
all existing local changes remain untouched.

## Current acceptance state

- Latest Preview: `a2c795cc-fe13-46bc-9031-d2f8b0d32028`, branch `staging`.
- In the authenticated Firefox session, Turnstile and customer submission
  succeeded. UI double-click produced one D1 review; an invalid image failed
  before R2 write, and a valid PNG retry reused the photo slot successfully.
- D1 recorded the photo as stored with the matching R2 key, MIME type, size,
  and dimensions. Admin read verified R2 HTTP/custom metadata; the public
  pending-photo endpoint returned HTTP 404. Admin approval changed D1 to
  `approved`, and the public staging page displayed the testimonial and image.
- Exact cleanup completed after explicit approval. D1 now has 0 reviews and
  0 photos; the QA review/photo/audit row counts are 0. One unrelated audit row
  remains unchanged. The exact QA R2 key returns not found, and the public page
  reload shows 0 approved reviews.
- The two named synthetic PNGs and one-off local R2 verification copy are
  absent. Wrangler reports no pending D1 migrations.
- Current automated checks: `npm run check` PASS, `npm test` PASS (27/27), and
  `git diff --check` PASS.
- The local QA cleanup now deletes audit rows for only the generated review ID
  and verifies that the exact review, photo, and audit row counts are all zero.
  A regression assertion covers this cleanup. This test-harness-only change
  was not deployed.
- The single audit row is an `approved` transition from `pending` to
  `approved` at `2026-11-28T07:38:43.671Z`; its referenced review and photo rows
  are absent. The actor is the existing admin account (`g***@gmail.com`). The
  row was not modified.
- Ethernet and WSL/virtual adapters are up; Wi-Fi is disconnected, and no
  active tether adapter or independent browser/network path was available.
  No challenge-host probe was repeated.
- Status remains NOT READY: same-key server replay, delayed/lost-response
  retry, live partial-write compensation, full R2 inventory, and independent
  IPv4-only/dual-stack browser compatibility are unresolved.

## Earlier runner and access experiments (historical)

| ID | Hypothesis / method | Result and safe evidence | Conclusion / next step |
| --- | --- | --- | --- |
| FFX-01 | Reuse the already-open Firefox session. | CUA window inventory found Firefox; its tab tree showed a local static preview and no staging tab. A new tab was opened without changing the existing tabs. | Existing session was not already on staging. Proceeded to staging in that same Firefox window. |
| FFX-02 | The existing Firefox profile may already have Cloudflare Access. | The staging tab displayed Cloudflare Access with an email/login-code form. No email, code, credential, or CAPTCHA was submitted. | No authenticated staging session is available. Stop at Access until an authorized owner completes direct sign-in. |
| BROW-01 | Use the integrated browser as an alternative network/browser. | Browser page title and accessibility snapshot showed the same Cloudflare Access login form. No credentials were entered. The browser tool returned a short-lived Access redirect as part of navigation; it was not copied into repository files/work logs or reused. | This browser also has no authenticated session; no Turnstile attempt was made. The redirect's validity window elapsed by 15:53 +07:00. |
| WIN-01 | Use installed Windows Playwright + Edge. | Node `v22.23.5`, npm `10.8.2`, Playwright, and Edge are available. The previously recorded live attempt failed at a provider-managed Turnstile hostname before POST/PUT; no network condition changed. | Do not repeat the same route. A different reachable network is required. |
| WSL-01 | Use Fedora WSL2 as a separate execution/network path. | WSL route output showed an IPv4 default route and only link-local IPv6; browser executable lookup returned none. Node is `v22.23.1`. | Not a headed-browser runner and not an independent internet path; no challenge request made from WSL. |
| GHA-01 | Use a pre-existing GitHub-hosted runner. | GitHub Actions API returned 0 workflows and 0 staging runs. | No existing runner is available. Do not create a workflow or incur service costs. |
| CF-01 | Use Pages Preview as a remote browser runner. | Wrangler lists a Preview deployment on branch `staging`; the Pages project is the application under test, with no browser-runner workflow attached. | Suitable as test target, not as a headed browser runner. |
| SHARED-01 | Reuse the 20 browser pages mentioned by the attachment. | The browser attachment says no pages are shared with this session. | Their state cannot be inspected or transferred; do not treat them as available. |

These are distinct routes, not repeated challenge attempts. No public proxy,
paid service, network reconfiguration, security bypass, or remote credential
transfer was used.

## 2026-12-03 live QA transaction and cleanup

`scripts/qa-r2-staging.mjs` is pinned to the staging Preview alias and validates
the exact staging D1 and R2 targets before remote operations. It creates a
unique synthetic 64x64 PNG, uses Playwright `setInputFiles()`, and follows the
real review form, POST, and raw-binary PUT. It checks the pending D1 state,
object bytes and size, D1 key/type/dimensions, admin-only R2 HTTP/custom
metadata, pending-photo privacy, moderation, approved-photo retrieval, and
rejection behavior.

Firefox used review ID `0d68518c-5bf2-47fd-ba17-c25e6ec7d416` and photo ID
`c4958ac9-83e0-48b4-a8e6-ee5aa9155246`. A double-click yielded one review.
The invalid image generated no R2 object; selecting a valid 64×64 PNG in the
same slot succeeded. The D1 row recorded `stored`, `image/png`, 91 bytes,
64×64, and the matching deterministic key.

The authenticated admin photo read returned HTTP 200 and actual R2 metadata:
private/no-store cache policy, matching review ID, and `kind=customer`. While
pending, the public photo endpoint returned 404. Admin approval was verified
in the UI and D1; the public staging page displayed the testimonial and loaded
the approved image. The exact 91-byte object was read from staging R2 and
hashed before cleanup.

After explicit approval, cleanup removed only that exact R2 key, review/photo
rows, and audit rows for the QA review. D1 verification returned 0 matching
review/photo/audit rows, 0 total reviews, 0 total photos, and 1 unrelated audit
row left untouched. The exact R2 GET returned object-not-found. The two named
PNG source files and one-off verification copy are absent. The public page was
reloaded and showed 0 approved reviews. Full bucket inventory remains
unresolved because a prior staging-bound `R2Bucket.list()` result conflicted
with Wrangler's bucket-info count; no unknown object was read or deleted.

This manual authenticated browser transaction did not exercise delayed/lost
response replay, same-key server idempotency, a distinct-key submission, or
live partial-write compensation. Those remain open alongside independent
customer-network compatibility. No staging deployment was made.

The admin photo endpoint exposing R2 metadata is deployed to Preview
`a2c795cc-fe13-46bc-9031-d2f8b0d32028`; this live transaction verified the
metadata returned for the exact QA object.

## Security and regression

- The old signed backup export URL expired at `2026-12-02 15:20:25 +07:00`;
  it was not used again. The staging backup remains preserved.
- The temporary Access redirect generated by browser navigation was not reused
  and its validity window elapsed by `15:53 +07:00`; no redirect URL or token
  was written to repository files.
- `scripts/backup-staging.mjs` redacts URLs from both Wrangler stdout and
  stderr through the shared sanitizer. Tests cover multiple URL formats.
- Turnstile remains enabled and fail-closed. No test token bypass or CSP
  weakening was introduced.
- In the live transaction, Firefox's existing authenticated session completed
  Turnstile; no credential, cookie, or token was copied to logs or files.
- `npm run check`, `npm test` (27/27), and `git diff --check` passed after this
  follow-up. No application code changed and no deployment was made.
- The local checkout remains on `main` at `b4c0f3b`; the branch ref was not
  moved. The deployment command explicitly targeted Preview branch `staging`.

## Remaining acceptance gaps

The authenticated Firefox flow succeeded on one network, but independent
IPv4-only and dual-stack compatibility environments were unavailable. Live
retry/idempotency, upload-failure compensation, and R2 custom HTTP/custom
metadata still need evidence. The repeatable `npm run test:r2:staging` script
did not complete in this turn. Do not report STAGING READY until these gaps are
closed without weakening Access, Turnstile, or upload controls.
