# Accounts, cross-device sync, onboarding and settings — design

**Date:** 2026-12-04. Status: draft. Waiting on the owner's approval of this document and of mockup v7.

## Why

The owner switches browsers and devices and wants progress to follow them. They also want new users, starting with a
friend, to get a guided start. In the owner's words:

- "a status tracker so we can do across devices (github login and google login) using AWS Lambdas"
- "settings that guides you"
- "there has to be an onboarding/startup page on first login which can help set up"
- If the browser already has saved progress, "we suggest based on what's saved, and choose whether to keep or not"
- If a user wants something the app lacks, "allow them to request (we will consider adding later)"

## Decisions already made by the owner

- **The app shell stays as it is.** That means the left drawer, the stages, the editor, the help rail and the ⋯ menu.
  Do not change major decisions taken so far. (Shown three shell redesigns, the owner chose none.)
  - **One change, which the owner asked for** ("way too many toggles"): the drawer keeps only the Foundations | Problems
    toggle. The C++ | Rust and Learn | Revise rows become one low **track row**, a card showing e.g.
    "C++ · Revise 34 of 78" with a 3px bar. It replaces the old overall-progress line in Foundations and is hidden in
    Problems.
  - Clicking the row opens a menu **grouped by language**:
    - **C++:** a Learn | Revise segmented control, plus quiet text "Learn 59 of 203 · Revise 34 of 78".
    - **Rust:** "12 of 210 lessons".
  - Only the active group and segment look selected (a left accent, a check and a filled segment). Hover is only a
    faint tint. Picking applies at once and closes the menu. A footer link reads "Edit tracks in Settings".
- **Onboarding** is the 4-step page of mockup v6 option A. The first step names the real tracks, and "Something else"
  sends a request.
- **Settings** is the two-pane page of mockup v6 option C. Profile and account are a section of it.
- **Mockup:** `docs/mockups/v7/onboard-settings.html` is the visual reference (screens: app with the track menu open at `#app-revise-tmenu`, `#onboard`, `#settings`). Ignore its editor file tab and "C++17" label: the real editor stays as it is.
- **Backend:** our own sign-in on AWS Lambda (chosen over Cognito and Firebase, "because cooler"), with GitHub and
  Google sign-in.
- **Editor setting:** "Accept a suggestion with: Enter (default) / Tab". Enter is the default today, set in
  `app/src/workbench/CodeEditor.jsx`.
- **Owner's taste, unchanged:**
  - white cards and the blue palette (green only for pass/done), with 8px corners;
  - motion only in answer to an action, never a cross-fade;
  - light and dark of equal quality;
  - little text by default.

## Goals, non-goals, anti-goals

- **Goals:**
  - Sign in with GitHub or Google. Progress, saved code and settings sync across devices.
  - A first-run onboarding that sets goals and preferences and handles progress already in the browser.
  - A guided settings page.
  - A way to request new content.
- **Non-goals:**
  - Social features and leaderboards.
  - Email or password accounts.
  - A mobile app.
  - Payment.
  - An admin UI. The owner reads requests with a script.
  - Real-time multi-tab collaboration.
- **Anti-goals:**
  - The app must keep working fully signed out and offline, exactly as today. Sync is an extra.
  - Never lose progress. A merge must never drop a pass or a non-empty piece of code without the user choosing to.
  - No long-lived AWS keys in GitHub. No OAuth client secret or signing key in the browser bundle.
  - Revise, Learn, Rust and Problems behave the same when nothing is configured.

## Approaches considered (backend)

1. **Own OAuth flow in Lambda, with DynamoDB.** Chosen. One small Lambda API does the GitHub and Google code exchange
   and issues our own session. The API Gateway HTTP API, the DynamoDB on-demand table and SSM parameters cost
   effectively nothing at this scale.
2. **Cognito user pool.** Google works natively. GitHub is not an OIDC provider, so it needs an extra adapter. The
   result is the same, with more moving parts.
3. **Firebase or Supabase.** Least work, but not AWS Lambda.

## Architecture

```
dsa.vjspranav.dev (GitHub Pages, static)  ──fetch, credentials: include──▶  dsa-api.vjspranav.dev
                                                                         (API Gateway HTTP API, custom domain)
                                                                                    │
                                                                              Lambda (Node 20)
                                                                              ├── DynamoDB table "dsa" (on-demand)
                                                                              └── SSM SecureString: GitHub/Google
                                                                                  client secrets, session signing key
```

- **Region.** `ap-south-1` (Mumbai, near the owner).
- **Infrastructure as code.** AWS SAM, in `infra/template.yaml`, in this repo. One function, with routing inside the
  function, is fine.
- **Deploy.** A new GitHub Actions workflow, `deploy-api.yml`, runs on changes under `infra/**` and `api/**`. It
  authenticates with GitHub OIDC into an AWS role, so no stored AWS keys. A one-time bootstrap template for that role
  ships in `infra/bootstrap.yaml`; the owner runs it once by hand.
- **Same-site cookie.** The API lives on `dsa-api.vjspranav.dev`, so the session cookie is same-site with the app. It
  is `HttpOnly; Secure; SameSite=Lax`, and the JavaScript in the page never sees it. This needs:
  - an ACM certificate in ap-south-1;
  - two DNS records at the owner's DNS provider, one for certificate validation and one CNAME for api to the API
    Gateway domain.
- **CORS.** CORS allows exactly `https://dsa.vjspranav.dev`, plus the dev origin in a dev stage, with credentials.
- **Local development.** Local dev (`localhost:5173`) talks to a separate `dev` stage, using the cookie setting
  `SameSite=None; Secure`. If `VITE_API_URL` is unset, the app hides all account UI and behaves exactly as today.

## API

All responses are JSON. Errors look like `{ error: "plain sentence" }`.

| Route | Purpose |
|---|---|
| `GET /auth/{github\|google}/start?return=<path>` | Redirects to the provider. `state` is a signed, short-lived value that carries `return` and a nonce, and is also set as a cookie. |
| `GET /auth/{provider}/callback` | Verifies the state, exchanges the code, then finds or creates the user. It sets the session cookie and redirects to `https://dsa.vjspranav.dev<return>`. |
| `GET /me` | `{ user: { id, name, avatar, providers: [...] }, devices: [...] }`, or 401 when signed out. |
| `POST /auth/signout` | Clears the cookie. |
| `GET /auth/{provider}/link` | Signed in only: links a second provider to the current user. |
| `DELETE /me` | Deletes every item of the user, then signs out. |
| `GET /sync` | `{ keys: { [storageKey]: { value, rev, at } } }` |
| `PUT /sync` | Body: `{ device, changes: { [storageKey]: { value, baseRev } } }`. Compare-and-set per key. Returns the new revs, and `conflicts: [keys]` for any key whose `baseRev` is stale. |
| `POST /requests` | `{ text, goals }`. Up to 1000 characters. Allowed signed out, rate-limited per IP; tagged with the user if signed in. |

**Accounts.**

- Accounts are keyed by provider identity. The same email on two providers is not linked automatically, because that
  would be unsafe; linking is an explicit action in Settings.
- The session is a signed token (HMAC, using the SSM key) holding the user id and expiry. It lasts 60 days and is
  refreshed on use.

**Limits.**

- Each stored value is at most 350 KB (DynamoDB's item limit is 400 KB).
- At most 2 MB per user in total.
- API Gateway throttling is on.
- The Lambda logs no request bodies and no code.

**Table design.** One table, keys `pk`, `sk`:

| Item | Keys |
|---|---|
| User profile | `USER#<id>` / `PROFILE` |
| One synced storage key | `USER#<id>` / `KEY#<storageKey>` (value, rev, at) |
| A device | `USER#<id>` / `DEVICE#<id>` (label from the user agent, lastSeen) |
| Provider identity | `IDENT#github#<ghId>` / `IDENT` (maps to the user id) |
| A content request | `REQ#<yyyy-mm>` / `<iso time>#<rand>` |

A script, `infra/scripts/requests.mjs`, lists requests for the owner.

## Sync model (local-first)

- **localStorage stays the source the app reads.** Nothing in the workbenches changes. A sync module mirrors the
  backup keys (`isBackupKey` in `app/src/workbench/backup.js`) to the server.
- **When it syncs.**
  - On load when signed in: pull, merge, write locally, push what differs.
  - After local changes: push changed keys, debounced by about 3 s.
  - On `visibilitychange` to visible: pull.
  - On a CAS conflict: pull that key, merge, retry once.
- **How keys merge.** Merging runs on the client, in a pure module `app/src/sync/merge.js` that unit tests cover. Merge
  rules by key:
  - **Lesson stores** (`dsa-foundations`, `dsa-rust`, `dsa-cpp-learn`, field `lessons`): merge lesson by lesson.
    - A pass is never lost. If either side has `passedAt`, keep the earliest `passedAt`, together with that record's
      redo schedule.
    - For `code` and `redoCode`, keep the side with the newer `at`.
    - `misses` is the maximum of the two.
    - The other fields of these stores (theme, `min`, `open`, `last`, `redoing`) are preferences, which follow the rule
      below.
  - **Problems** (`dsa-code`, `dsa-status`): merge entry by entry; the newer `at` wins.
  - **Preferences and UI state** (`dsa-mode`, `dsa-track`, `dsa-cpp-path`, folded lists, `dsa-settings`,
    last-problem): the whole key goes to whichever side was written last.
- **Timestamps.** Records today have no write time. Add an `at` (ms) field to every record that the progress helpers
  write (`withCode`, `withMiss`, `withPass` in `app/src/workbench/progress.js`, and the problems store). A record
  without `at` counts as older than any record that has one.
- **Status.** Sync status is shown in Settings ("Synced 2 min ago", "Offline, changes will sync later", "Sync failed:
  <reason>. Retry") and as a small icon on the drawer's account entry.

## Onboarding

- **When it shows.** On first visit (no `dsa-onboarded` key), and once to existing users after this ships, so the
  owner and the friend also see it, starting with "found progress". It also shows after a first sign-in on a device
  whose account has never been onboarded. "Skip for now" is always available and counts as done.
- **Step 1, "What do you want to do?"** A multi-select of:
  - Learn C++ from zero (C++ › Learn)
  - Brush up C++ (C++ › Revise)
  - Learn Rust
  - Solve problems
  - Something else (a request box)

- **Step 2, where to start.** If more than one track is picked, this step asks which to open first. With one track it
  is skipped.
- **Step 3, editor basics.** Theme, text size, autocomplete, and the accept key.
- **Step 4, sync and progress.** Sign in (optional), then the progress choice:
  - **Only the browser has progress.** Show a summary ("C++ Revise 34 of 78, …, last opened 3 days ago") and a
    suggestion derived from it (for example, most of Revise done suggests "Solve problems"). Choices: Keep it
    (recommended) or Start fresh. Start fresh asks for confirmation and first downloads a backup automatically.
  - **Both sides have progress.** Choices:
    - Keep both (merge, newer wins per lesson; recommended)
    - Use my account
    - Use this browser
  - **Only the account has progress.** "Welcome back", then load it.
- **The end of onboarding.** Onboarding writes `dsa-settings` and `dsa-onboarded`, then lands on the chosen track
  through the existing mode, track and path keys.

## Settings

The page is two-pane, as in mockup v6 C and v7. It opens from the ⋯ menu ("Settings") and from the account entry at the
bottom of the drawer. Its sections:

1. **What you're learning.** Edits the track menu, per language:
   - show it in the menu, or hide it;
   - move it up or down;
   - for C++ only, "Opens in" Learn or Revise.

   It also holds the "Something else" request box.
2. **Editor.**
   - Theme: light, dark or system.
   - Text size.
   - Autocomplete in lessons: on or off.
   - Accept a suggestion with: Enter (default) or Tab.
   Each setting shows one plain line on what it changes, and recommended choices are marked.
3. **Sync and data.** Sign in with GitHub or Google, link the other provider, sync status, devices, export progress
   and import progress (the existing functions), sign out, and delete cloud data (with confirmation).

The drawer gains one quiet row at its bottom: an avatar or "Sign in", which opens Settings on Sync and data. That is
the only addition to the shell. There is no daily target; it was dropped as unrequested.

Settings live in a synced key, `dsa-settings`. Changing a setting applies at once, with no save button.

## Owner setup, needed before the backend can deploy

1. An AWS account. Install the AWS CLI and SAM CLI (`brew install awscli aws-sam-cli`) and run `aws configure` with a
   personal admin user, used only for the one-time bootstrap.
2. Run the bootstrap stack, which creates the GitHub OIDC deploy role.
3. Create a GitHub OAuth App and a Google OAuth client. For each, the callback is
   `https://dsa-api.vjspranav.dev/auth/<provider>/callback`, plus the dev-stage URL.
4. Put the client ids and secrets in SSM (the plan gives the exact commands).
5. Add the two DNS records (certificate validation, and the CNAME for api).

## Verification

- **Unit tests** for `merge.js`, covering every merge rule above, including that a pass is never lost.
- **API tests** run against the dev stage by a script that drives the endpoints with a test session:
  - the CAS conflict path;
  - size limits;
  - `DELETE /me` removing every item.
- **Headless browser tests:**
  - onboarding in all three progress cases;
  - Settings changes that apply at once;
  - the signed-out app behaving exactly as today;
  - the existing Revise, Learn and Rust self-tests still passing.
- **Manual check** by the owner: sign in on two browsers, pass a lesson in one, and see it in the other.

## Left to the builder

- Lambda code structure.
- Exact UI copy within the mockup's tone.
- How the device label is derived.
- Retry and backoff details.

## Settled after the builder check (lead's calls)

1. **Write times and mixed keys.**
   - The sync module keeps `dsa-sync-meta` (device-local): `{ [key]: { at, rev, hash } }`.
   - On each sync pass, a key whose value hash differs from its recorded hash gets `at = now`. Workbench code is not
     changed to stamp keys.
   - Lesson stores are merged inside the key, so no storage migration is needed. `lessons` merges lesson by lesson;
     every other field of the store comes from the side whose key `at` is newer.
   - The per-record `at` (added in `progress.js` and the problems store) is used for code conflicts.
2. **What syncs: an explicit allowlist,** not the backup prefixes. These keys sync:
   - `dsa-foundations`, `dsa-rust`, `dsa-cpp-learn`
   - `dsa-code`, `dsa-status`
   - `dsa-settings`

   Everything else stays on the device: mode, track, path, last problem, folded lists, `dsa-onboarded`,
   `dsa-sync-meta`. The account-level "onboarded" flag lives on the PROFILE item. `GET /me` returns it, and
   `PATCH /me { onboarded: true }` sets it.
3. **Size.** If a key's value exceeds 300 KB, sync of that key stops. Settings › Sync shows "Saved code is too large to
   sync (n KB). Export a backup instead." There is no sharding now.
4. **The progress choices.**
   - **Use my account** first auto-downloads a backup of this browser, then replaces local values.
   - **Use this browser** asks for confirmation ("This replaces the progress saved in your account"), auto-downloads a
     backup of the account's values, then overwrites the account's copy.
   - **Start fresh** only appears when the account has no progress. It auto-downloads a backup, then clears the synced
     keys locally.
5. **Theme.** Theme moves to `dsa-settings.theme`, one of `'light' | 'dark' | 'system'`. On first load the value is
   migrated from `dsa-foundations.theme`. The old field is then left as is and ignored.
6. **DNS and local development.**
   - The owner controls DNS for `vjspranav.dev`, where `dsa.` already points at GitHub Pages.
   - Local dev stays cookie-only. Vite's dev server proxies `/api` to the dev stage, so the cookie is first-party on
     `localhost:5173`.
   - The dev stage has its own GitHub OAuth App and Google client, with callback `http://localhost:5173/api/auth/<p>/callback`.
     The dev stage's cookie is `SameSite=Lax`, with no `Domain`.
7. **The accept key in the editor.**
   - Enter (the default): `acceptSuggestionOnEnter: 'on'`, `tabCompletion: 'off'`. Tab still accepts an open
     suggestion, which is Monaco's own default.
   - Tab: `acceptSuggestionOnEnter: 'off'`, `tabCompletion: 'on'`. Enter then always inserts a newline.
8. **Request abuse.**
   - API Gateway throttling is set to 20 requests per second, with bursts up to 40.
   - `POST /requests` also keeps a per-IP counter in DynamoDB that resets daily (it expires through a TTL), at most 10
     per day. Signed-in users get 30 per day.
   - The text may be at most 1000 characters.

**API hostname change (2026-12-05).** The API lives at `dsa-api.vjspranav.dev`, not `api.dsa.vjspranav.dev`.

- **Why the change.** `dsa.vjspranav.dev` is a CNAME to `vjspranav.github.io`, and that name's CAA records allow only
  DigiCert, Let's Encrypt and Sectigo. Any name under `dsa.` inherits that CAA policy, so Amazon cannot issue a
  certificate for it; ACM validation FAILED.
- **What still holds.**
  - `dsa-api.vjspranav.dev` sits directly under `vjspranav.dev`, which has no CAA record.
  - It is still same-site with `dsa.vjspranav.dev`, since both share the registrable domain `vjspranav.dev`, so the
    `SameSite=Lax` cookie still works.
- **Certificate.** The certificate lives in its own stack, `dsa-cert` (`infra/cert.yaml`), with the export
  `dsa-api-certificate-arn`.
