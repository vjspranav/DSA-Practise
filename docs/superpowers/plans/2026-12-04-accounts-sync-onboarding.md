# Accounts, Sync, Onboarding and Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the following to the existing DSA practice app:
- a settings store and a two-pane Settings page;
- a single track row with a grouped track menu, replacing two drawer toggle rows;
- a 4-step onboarding;
- a sync client with merge rules;
- an AWS Lambda backend for GitHub and Google sign-in, sync and content requests.

**Architecture:** Front end first; every front-end task ships and works with no backend configured, because
`VITE_API_URL` is unset. Then a pure merge module and a sync client, then the SAM backend (API Gateway HTTP API,
one Node 20 Lambda, DynamoDB, SSM). Last, the GitHub Actions deploy and the end-to-end wiring once the owner's AWS
and OAuth setup exists.

**Tech Stack:** React/Vite (existing), Monaco, `node --test` for pure modules, AWS SAM, Node 20 Lambda, AWS SDK v3
(`@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@aws-sdk/client-ssm`), GitHub Actions with OIDC.

**Spec:** `docs/superpowers/specs/2026-12-04-accounts-sync-onboarding-design.md`. Read it in full, including
"Settled after the builder check". The visual reference is `docs/mockups/v7/onboard-settings.html`, with routes
`#app-revise-tmenu`, `#onboard`, `#onboard-saved-cloud`, `#settings`, `#settings-dark`. Ignore the mockup's editor
file tab and its "C++17" label.

## Global Constraints

- **Keep the app shell.** The drawer, stages, editor, help rail and ⋯ menu stay unchanged, except for:
  - the track row (replacing the C++|Rust and Learn|Revise rows);
  - a "Settings" item in the ⋯ menu;
  - one account row at the bottom of the drawer.
- **Signed out, or with `VITE_API_URL` unset,** the app behaves exactly as today. All account UI is hidden when
  `VITE_API_URL` is unset.
- **Synced keys** are exactly `dsa-foundations`, `dsa-rust`, `dsa-cpp-learn`, `dsa-code`, `dsa-status` and
  `dsa-settings`. Device-local keys include `dsa-onboarded` and `dsa-sync-meta`.
- **Never lose a pass.** A merge keeps the earliest `passedAt`. A merge never drops non-empty code unless the user
  chose "Use my account", "Use this browser" or "Start fresh", and those auto-download a backup first.
- **Editor accept key.**
  - Enter (default): `acceptSuggestionOnEnter: 'on'`, `tabCompletion: 'off'`.
  - Tab: `acceptSuggestionOnEnter: 'off'`, `tabCompletion: 'on'`.
- **Theme.** `dsa-settings.theme` is one of `'light' | 'dark' | 'system'`. It is migrated once from
  `dsa-foundations.theme`.
- **Limits.**
  - 300 KB per synced value; above that, show "Saved code is too large to sync (n KB). Export a backup instead."
  - 2 MB per user.
  - Request text up to 1000 characters.
  - Requests: 10 per IP per day signed out, 30 per user per day signed in.
  - API throttling: 20 requests per second, bursts up to 40.
- **Session cookie.** `HttpOnly; Secure; SameSite=Lax`. The prod cookie domain is the API host
  `api.dsa.vjspranav.dev`. The session lasts 60 days, refreshed on use.
- **AWS.**
  - Region `ap-south-1`.
  - No long-lived AWS keys in GitHub (deploy uses OIDC).
  - Secrets live only in SSM SecureString under `/dsa/<stage>/…`.
  - The Lambda never logs request bodies or code.
  - No em dashes in AWS resource names or descriptions.
- **UI.**
  - White cards and the blue palette (green only for done), with 8px corners.
  - No cross-fades; motion only in answer to an action.
  - Light and dark of equal quality.
- **Content and protected code.**
  - Do not change lesson data.
  - Do not touch `app/src/runtime/**` or `app/src/workbench/runner.js`.
- **Regressions must pass:** `node scripts/browser-selftest.mjs`,
  `node scripts/browser-selftest-cpp-learn.mjs --stage 1`, `node scripts/browser-selftest-rust.mjs r --limit 3`, and
  `npm run build`.
- **Commits** go on branch `accounts`, with messages ending in
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A browser with today's data and no `dsa-settings`.** The theme carries over, the track row shows the
   current track, and nothing resets. (Task 1 test `migrates theme`; Task 2 self-test case "existing user".)
2. **The same lesson passed on device A with code edited later on device B.** The merge keeps the pass *and* B's newer
   code. (Task 5 test `keeps pass and newer code`.)
3. **Sync offline, or the API returning 500.** The app keeps working, Settings shows "Offline, changes will sync
   later", and local changes are pushed when it is back. (Task 6 test `queues while offline`.)
4. **A stale `baseRev` from two tabs pushing.** The client pulls that key, merges and retries once, with no data loss
   and no loop. (Task 6 test `retries once on conflict`; Task 7 API test `cas conflict`.)
5. **Onboarding "Skip for now" and a reload mid-onboarding.** Skip sets `dsa-onboarded`, and a reload mid-flow resumes
   at step 1 without corrupting progress. (Task 4 self-test cases.)

---

### Task 1: Settings store, migration, and applying settings

**Files:**
- Create: `app/src/settings/settings.js`. It is pure, with no React or browser imports beyond the storage passed in.
- Create: `app/src/settings/useSettings.js`.
- Create: `app/tests/settings.test.mjs`.
- Modify: `app/src/workbench/CodeEditor.jsx`, to read editor options from settings.
- Modify: `app/src/App.jsx`, to provide settings and apply the theme, including `system` through `matchMedia`.
- Modify: `app/src/foundations/useFoundationsStore.js`. `setTheme` now writes through to settings; the existing
  `theme` field is still read, for the migration only.
- Modify: `app/package.json`, adding the script `"test": "node --test tests/"`.

**Interfaces (produces):**
- `DEFAULT_SETTINGS = { v: 1, theme: 'system', fontSize: 14, autocomplete: true, acceptKey: 'enter', tracks: [{ id: 'cpp', show: true, opens: 'learn' }, { id: 'rust', show: true }], goals: [] }`
- `loadSettings(storage) -> Settings`. It reads `dsa-settings`, fills in missing fields from the defaults, and
  migrates `theme` from `dsa-foundations` when `dsa-settings` is absent.
- `saveSettings(storage, settings) -> void`
- `editorOptions(settings) -> { fontSize, quickSuggestions, acceptSuggestionOnEnter, tabCompletion }`
- `useSettings() -> [settings, update(patch)]`, through a React context `SettingsProvider` in `useSettings.js`.

**Steps:**

- [ ] **Step 1: Write the failing tests** in `app/tests/settings.test.mjs`:
  - `migrates theme`: with `dsa-foundations` set to `{"theme":"dark"}` and no `dsa-settings`, `loadSettings` returns
    `theme === 'dark'`.
  - `defaults`: empty storage returns `DEFAULT_SETTINGS`, deep-equal.
  - `fills missing fields`: `{"v":1,"theme":"light"}` gives `acceptKey === 'enter'` and `autocomplete === true`.
  - `editor options for enter`: `{acceptSuggestionOnEnter:'on', tabCompletion:'off'}`.
  - `editor options for tab`: `{acceptSuggestionOnEnter:'off', tabCompletion:'on'}`.
  - `autocomplete off`: `quickSuggestions` is `false`.
- [ ] **Step 2: Run the tests and see them fail.** Run `cd app && npm test`. Expected: FAIL, because the module is not
  found.
- [ ] **Step 3: Implement `settings.js` and `useSettings.js`, then wire them up.** `CodeEditor` merges
  `editorOptions(settings)` over its `OPTIONS`. The theme `system` follows `prefers-color-scheme` live.
- [ ] **Step 4: Run every check.**
  - `npm test`: PASS.
  - `npx eslint src/settings src/App.jsx src/workbench/CodeEditor.jsx`: clean.
  - The Global Constraints regressions: pass.
- [ ] **Step 5: Commit.**

### Task 2: Track row and grouped track menu (replacing two toggle rows)

**Files:**
- Create: `app/src/workbench/TrackMenu.jsx`, holding `TrackRow` and `TrackMenu`.
- Modify: `app/src/workbench/DrawerParts.jsx`. Remove the usage of `TrackSwitch` and `PathSwitch` from the drawers;
  the exports may stay unused.
- Modify: `app/src/foundations/Drawer.jsx`, `app/src/workbench/Track.jsx`, `app/src/rust/RustTrack.jsx` and
  `app/src/cpp-learn/CppLearnTrack.jsx`. Render `TrackRow` in place of the switches and the Foundations overall line.
- Modify: `app/src/workbench/workbench.css`.
- Create: `app/scripts/browser-selftest-shell.mjs`, a CDP self-test modelled on `browser-selftest-cpp-learn.mjs`,
  run against `npm run dev`.

**Interfaces:**
- Consumes: `useSettings()` (Task 1); `settings.tracks` sets the order and visibility; `opens` is the default C++ mode.
- Produces:
  - `TrackRow({ track, path, progress, onPick })` and the menu inside it.
  - `onPick({ track: 'cpp' | 'rust', path?: 'learn' | 'revise' })` calls the existing `switchTrack` and
    `switchPath` in `App.jsx`.
  - Progress comes from each store's done count, shown as "Learn 59 of 203 · Revise 34 of 78" and "12 of 210 lessons".

**Steps:**

- [ ] **Step 1: Write the self-test cases** in `browser-selftest-shell.mjs`. Seed localStorage, load the app and
  assert:
  - `existing user`: `dsa-track=cpp`, `dsa-cpp-path=revise` and progress present. The row text contains
    `C++ · Revise`, and no element has the text `Learn` and `Revise` as two separate toggle buttons outside the menu.
  - `menu switches`: open the row, click the C++ `Learn` segment. `dsa-cpp-path` becomes `learn`, the menu closes,
    and the stage list shows "First programs".
  - `rust`: click the Rust group. `dsa-track` becomes `rust`.
  - `hidden track`: `dsa-settings.tracks` has Rust `show:false`. The menu has no Rust group.
  - `problems`: switch to Problems. There is no track row.
  - `hover is not selection`: hover the non-active group. It has no `aria-current` or check.
- [ ] **Step 2: Run the self-test and see it fail.** Run `node scripts/browser-selftest-shell.mjs`. Expected: it fails
  on `existing user`.
- [ ] **Step 3: Implement the track row and menu to match the mockup** (`#app-revise-tmenu`):
  - Use `role="menu"` and keyboard support: Esc closes, arrows move between groups.
  - Clicking outside closes the menu.
  - There is a footer link "Edit tracks in Settings", which opens Settings on the learning section (Task 3 provides
    the route; until then the link calls `openSettings('learning')`, which is a no-op).
- [ ] **Step 4: Run the shell self-test and the regressions.** Expected: all pass. Take light and dark screenshots of
  the menu open and save them to the session scratchpad.
- [ ] **Step 5: Commit.**

### Task 3: Settings page (two panes)

**Files:**
- Create: `app/src/settings/SettingsPage.jsx`, plus section files `LearningSection.jsx`, `EditorSection.jsx`,
  `SyncSection.jsx` and `settings.css`.
- Create: `app/src/settings/RequestBox.jsx`. It is shared with Task 4.
- Modify: `app/src/workbench/BackupMenu.jsx`, adding a "Settings" item. Export and import move into
  `SyncSection`, but stay in the menu too.
- Modify: `app/src/App.jsx`, adding `openSettings(section?)` and rendering `SettingsPage` full-page over the shell.
  Done or Back returns to the same lesson.

**Interfaces:**
- Consumes: `useSettings()`.
- Produces:
  - `openSettings(section: 'learning' | 'editor' | 'sync')`.
  - `RequestBox({ goals })`. It calls `sendRequest(text, goals)` from `app/src/sync/api.js`; this task creates the
    stub `sendRequest`, which returns `{ ok: false, reason: 'offline' }` when `VITE_API_URL` is unset, and the box
    then shows "Requests need the app's server, which isn't set up yet."
  - `SyncSection` renders account UI only when `import.meta.env.VITE_API_URL` is set. Otherwise it shows only
    export and import.

**Steps:**

- [ ] **Step 1: Add settings cases to `browser-selftest-shell.mjs`:**
  - `open from menu`: ⋯ › Settings shows the heading `Settings`.
  - `accept key`: set Tab, reload. `dsa-settings.acceptKey === 'tab'`. The Monaco option is read through
    `window.__monacoOptions`, a dev-only hook exposing the last options object.
  - `theme system`: picking "System" with an emulated dark media query gives a dark body background.
  - `hide rust`: toggling Rust off in Learning removes it from the track menu.
  - `opens in revise`: set C++ "Opens in" to Revise. Then picking the C++ group (not a segment) opens Revise.
  - `done returns`: after Done, the same lesson title is visible.
- [ ] **Step 2: Run the self-test and see these cases fail.**
- [ ] **Step 3: Implement the page to match the mockup** (`#settings`, `#settings-dark`). Every setting has its
  one-line explanation, recommended choices are marked, changes apply at once, and there is no save button.
- [ ] **Step 4: Run the self-test and the regressions.** Expected: all pass. Take screenshots.
- [ ] **Step 5: Commit.**

### Task 4: Onboarding (4 steps, progress detection)

**Files:**
- Create: `app/src/onboarding/Onboarding.jsx`, `steps.jsx` and `onboarding.css`.
- Create: `app/src/onboarding/summary.js`, which is pure.
- Create: `app/tests/summary.test.mjs`.
- Modify: `app/src/App.jsx`. Show onboarding when `dsa-onboarded` is absent. On finish or skip, write `dsa-onboarded`
  and land on the chosen track.

**Interfaces:**
- Consumes: `useSettings()`, `RequestBox`, and `openSettings`.
- Produces:
  - `summarizeLocal(storage) -> { has: boolean, parts: [{ id: 'cpp-learn'|'cpp-revise'|'rust'|'problems', done, total }], lastAt: number|null }`
  - `suggest(summary) -> { goal: 'cpp-learn'|'cpp-revise'|'rust'|'problems', reason: string } | null`. The rule:
    Revise at least 60% done, or more than 5 problems solved, suggests `problems`. Learn progress suggests
    `cpp-learn`. Otherwise it returns null.
  - Step 4's account choices use `SyncChoice` from Task 6. Until then, the step renders only the browser-only branch.

**Steps:**

- [ ] **Step 1: Write the failing unit tests** in `summary.test.mjs`:
  - `empty`: `has === false`.
  - `revise heavy`: a Revise store with 50 of 78 passed suggests `problems`.
  - `learn only`: 10 Learn lessons passed suggests `cpp-learn`.
  - `counts problems`: `dsa-status` with 9 `solved` entries gives a `problems` part with `done === 9`.
- [ ] **Step 2: Run the tests and see them fail.**
- [ ] **Step 3: Add onboarding self-test cases to `browser-selftest-shell.mjs`:**
  - `first visit`: empty storage shows the heading "Welcome. Let's set things up."
  - `skip`: click "Skip for now". `dsa-onboarded` is set and the app shell is visible.
  - `multi pick`: pick Learn C++ and Rust. Step 2 asks where to start; picking Rust lands in Rust.
  - `single pick skips step 2`: pick only Problems. The next screen is Editor basics.
  - `found progress`: seed Revise with 50 passed. Step 1 shows "We found progress in this browser" and the
    suggestion. Keep it, then progress is unchanged afterwards.
  - `start fresh`: confirm. A file download is triggered (check through CDP `Browser.setDownloadBehavior`), and the
    synced keys are cleared.
  - `reload mid flow`: reload on step 3. Onboarding shows again from step 1, and progress is unchanged.
- [ ] **Step 4: Implement onboarding to match the mockup** (`#onboard`, `#onboard-saved`).
- [ ] **Step 5: Run `npm test`, the shell self-test and the regressions.** Expected: all pass.
- [ ] **Step 6: Commit.**

### Task 5: Merge module

**Files:**
- Create: `app/src/sync/merge.js`, which is pure.
- Create: `app/tests/merge.test.mjs`.
- Modify: `app/src/workbench/progress.js`. `withCode`, `withMiss` and `withPass` add `at: now()`.
- Modify: `app/src/hooks/usePracticeStore.js`. Entries written to `dsa-code` and `dsa-status` get `at`; a plain
  string or status value is wrapped as `{ v, at }`. Readers accept both the old and the new shape.

**Interfaces (produces):**
- `SYNC_KEYS = ['dsa-foundations', 'dsa-rust', 'dsa-cpp-learn', 'dsa-code', 'dsa-status', 'dsa-settings']`
- `mergeKey(key, local: {value, at}, remote: {value, at}) -> value`, where each value is the parsed JSON.
- `mergeLesson(a, b) -> rec`
- `mergeEntries(a, b) -> object`, for `dsa-code` and `dsa-status`.

**Steps:**

- [ ] **Step 1: Write the failing tests** in `merge.test.mjs`:
  - `keeps pass and newer code`:
    - a: `{passedAt: 100, code: 'old', at: 100}`
    - b: `{passedAt: null, code: 'new', at: 200}`
    - result: `passedAt === 100` and `code === 'new'`
  - `earliest pass wins with its redo`: `passedAt` 300 against 100 gives 100, with redo from the 100 side.
  - `misses max`: 2 and 5 give 5.
  - `record without at is older`: a record with no `at` loses its code to one with `at: 1`, but the pass is kept.
  - `lesson only on one side is kept`.
  - `store prefs from newer key`: the `open`/`last` fields of `dsa-foundations` come from the side with the larger
    key `at`.
  - `entries newer wins`: `dsa-code` `{p1:{v:'a',at:1}}` against `{p1:{v:'b',at:2}}` gives `'b'`, and keys from both
    sides are kept.
  - `old string entry`: `{p1:'a'}` against `{p1:{v:'b',at:2}}` gives `'b'`.
  - `settings whole key`: the newer `at` wins.
  - `never drops non-empty code`: when the newer side has `code: null` and the older side has non-empty code, the
    result keeps the non-empty code.
- [ ] **Step 2: Run `npm test` and see it fail.**
- [ ] **Step 3: Implement the merge module and the `at` stamping.**
- [ ] **Step 4: Run `npm test`. Run the regression self-tests too,** because the stores changed shape.
- [ ] **Step 5: Commit.**

### Task 6: Sync client and the account UI (front end, against a fake API)

**Files:**
- Create: `app/src/sync/api.js`. It wraps fetch with `credentials: 'include'`, base `import.meta.env.VITE_API_URL`,
  and replaces Task 3's stub.
- Create: `app/src/sync/syncClient.js`, `app/src/sync/useSync.js` and `app/src/sync/SyncChoice.jsx`.
- Create: `app/tests/syncClient.test.mjs`, using a fake API object and in-memory storage.
- Create: `app/src/workbench/AccountRow.jsx`, the drawer's bottom row.
- Modify: `SyncSection.jsx` and onboarding step 4.

**Interfaces:**
- `api = { me(), signOut(), deleteMe(), patchMe(body), getSync(), putSync({device, changes}), sendRequest(text, goals), signInUrl(provider, returnPath), linkUrl(provider) }`.
  Each method resolves to data or throws `ApiError{status, message}`.
- `createSyncClient({ api, storage, now, deviceId }) -> { pullMergePush(): Promise<Status>, schedulePush(), status(): Status }`
  - `Status = { state: 'idle'|'syncing'|'offline'|'error'|'toolarge', at?, message? }`
  - It uses `dsa-sync-meta` for the per-key `{at, rev, hash}`, and `mergeKey` from Task 5.
- `useSync() -> { user, status, signIn(provider), signOut(), syncNow() }`
- `SyncChoice({ local, remote, onDone })` renders the three choices from the spec, with backups as specified.

**Steps:**

- [ ] **Step 1: Write the failing tests** in `syncClient.test.mjs`:
  - `pull merges and pushes local-only keys`.
  - `retries once on conflict`: the fake `putSync` returns `conflicts: ['dsa-rust']` once. The client pulls, merges,
    pushes again, and calls `putSync` exactly twice.
  - `queues while offline`: `putSync` throws a network error, so the state is `offline` and the meta keeps the dirty
    hash. The next call succeeds and pushes.
  - `too large`: a 301 KB `dsa-code` gives state `toolarge` and the message `Saved code is too large to sync (301 KB). Export a backup instead.`,
    and other keys are still pushed.
  - `unchanged keys not pushed`.
- [ ] **Step 2: Run `npm test` and see it fail.**
- [ ] **Step 3: Implement the client, the hook and the UI.**
  - Sync on load when signed in, on a 3 s debounce after storage changes (the stores dispatch a `dsa-storage` window
    event after writing; add that dispatch to the store writers), and on `visibilitychange`.
  - `AccountRow`, `SyncSection` and onboarding step 4 follow the mockup.
  - All of it is hidden when `VITE_API_URL` is unset.
- [ ] **Step 4: Run `npm test`, the regressions and a build.**
  - Build twice: once with `VITE_API_URL` unset (the shell self-test passes and no account row exists), and once with
    `VITE_API_URL=http://localhost:9` (the account row shows "Sign in").
- [ ] **Step 5: Commit.**

### Task 7: Backend (SAM, Lambda, DynamoDB) with tests

**Files:**
- Create: `infra/template.yaml`. Parameters `Stage` (`dev` | `prod`), `ApiDomain` and `AppOrigin`. Resources: HTTP API
  with throttling, the Lambda (Node 20, arm64, 256 MB, 10 s timeout), a DynamoDB table `dsa-<stage>` (on-demand, TTL
  attribute `ttl`, PITR on), the custom domain and its ACM certificate (prod only, DNS validation), and IAM scoped to
  the table plus `ssm:GetParameter` on `/dsa/<stage>/*`.
- Create: `api/package.json` (type module), `api/src/handler.js` (router) and `api/src/routes/{auth,me,sync,requests}.js`.
- Create: `api/src/lib/{session,oauth,db,cors,errors}.js`.
- Create: `api/tests/*.test.mjs`, using `node --test` with an injected fake DB and fake OAuth fetch.
- Create: `api/scripts/api-smoke.mjs`, for a deployed stage, given `API_URL` and a `SESSION` cookie that
  `api/scripts/mint-session.mjs` creates from SSM for a test user.

**Interfaces (produces):** the routes and bodies exactly as in the spec's API table, plus
`PATCH /me { onboarded: true }`. `GET /me` includes `onboarded`.

**Steps:**

- [ ] **Step 1: Write the failing tests:**
  - `session round-trip and expiry`.
  - `state mismatch rejected`.
  - `github callback creates user and identity`, using a fake token and user endpoints.
  - `google callback links when signed in via /link`.
  - `cas conflict`: a stale `baseRev` returns that key in `conflicts` and leaves it unchanged.
  - `size limits`: a 301 KB value gives 413, as does a user total over 2 MB.
  - `delete me removes all items`.
  - `requests rate limit`: the 11th request from an IP within a day gives 429.
  - `cors only app origin`.
  - `no body logging`: spy on `console`, and assert no request text appears.
- [ ] **Step 2: Run `cd api && npm test` and see it fail.**
- [ ] **Step 3: Implement the backend.**
  - Session: HMAC-SHA256 over a JSON payload, base64url, key from SSM `/dsa/<stage>/session-key`.
  - OAuth: plain `fetch` to the GitHub and Google endpoints. Client ids and secrets come from
    `/dsa/<stage>/{github,google}-{id,secret}`.
- [ ] **Step 4: Run `npm test` and `sam validate --lint`.** (Install SAM with `brew install aws-sam-cli` if it is
  missing.) Expected: all pass.
- [ ] **Step 5: Commit.**

### Task 8: Deploy pipeline, owner setup guide, dev proxy

**Files:**
- Create: `infra/bootstrap.yaml`. It holds the GitHub OIDC provider and a role trusted only for
  `repo:vjspranav/DSA-Practise:ref:refs/heads/main`, with permissions to deploy this stack.
- Create: `.github/workflows/deploy-api.yml`. It runs on pushes to main touching `infra/**` or `api/**`, runs the api
  tests, then `sam deploy` for prod.
- Modify: `.github/workflows/deploy.yml`, to pass `VITE_API_URL=https://api.dsa.vjspranav.dev` to the build.
- Modify: `app/vite.config.js`, adding a dev proxy from `/api` to the dev stage URL in `DSA_DEV_API`.
- Create: `docs/accounts-setup.md`. It gives exact owner steps and commands:
  - `brew install aws-sam-cli`
  - deploying the bootstrap stack
  - creating the GitHub OAuth apps (prod and dev)
  - creating the Google clients
  - `aws ssm put-parameter --type SecureString` for each secret, with the session key from `openssl rand -base64 48`
  - the dev `sam deploy`
  - the two DNS records, with exact names read from the stack outputs
  - verification

**Steps:**

- [ ] **Step 1: Run `sam validate --lint` on both templates, and `actionlint` if it is available.**
- [ ] **Step 2: Do a dry-run `sam build`.**
- [ ] **Step 3: Commit.**

### Task 9: End to end (after the owner completes `docs/accounts-setup.md`)

- [ ] **Step 1: Deploy the dev stage and run `node api/scripts/api-smoke.mjs`.** Expected: all routes ok, CAS conflict
  ok, delete ok.
- [ ] **Step 2: Start the app with `DSA_DEV_API` set.** In headless Chrome, check: sign in is reachable (the OAuth page
  itself is done manually by the owner), sync status shows, and onboarding step 4 shows all three progress cases.
- [ ] **Step 3: The owner checks two browsers.** Pass a lesson in one; after a reload it shows in the other.
- [ ] **Step 4: Run all checks.** Expected: everything passes.
- [ ] **Step 5: Merge to main and deploy.** The API deploys through its workflow and the site through the existing
  one. Confirm the live bundle contains "Edit tracks in Settings" and that `https://api.dsa.vjspranav.dev/me` returns
  401.
