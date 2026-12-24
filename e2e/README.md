# Dashboard browser smoke test

Drives a real browser through the whole dashboard against a running stack:

1. signup (email → code → name + password; the code step needs `E2E_API_LOG` unless the api runs with `ENVFRONT_EMAIL_VERIFICATION=false`, the dev.sh default) → user key (recovery key) → new project (client keygen + self-grant)
2. draft → Publish v1 / v2 (signed in the browser; unlock modal) → CDN check → client-side chain verify → Setup SDK page
3. **key rotation wizard**: generate → re-grant → "deployed" checkbox → activate → retire old → Publish v3 with the new key → chain still verifies
4. **webhooks**: starts a local receiver (`Bun.serve`), adds a signed endpoint, "Send test", verifies `X-Envfront-Signature` HMAC, reads the deliveries table
5. account + tokens pages
6. **M3**: members + invite flow (second browser context signs up as the invitee and accepts; on a free-plan org the 402 `plan_limit` notice is asserted instead unless `E2E_PLAN_BUMP=1`), key passphrase change, **forgot passphrase → recovery key** (old recovery key refused, new one resets, publish with the recovered passphrase), **lost both → user key reset** (impact flags the project for rotation, grants deleted, new keypair, rotate on the keys page, publish v5 with the new signing key), usage page, audit CSV export, billing + SSO pages
7. reload wipes key material
8. **M4b**: login password change on the account page (session kept); with `E2E_API_LOG` set, logout → "Forgot password?" → reset link read from the api log → new password → link reuse refused, old password refused

Requires api (:51528), delivery (:45089), **worker** (for webhook delivery) and the dashboard dev server.

```sh
cd e2e && bun add -d playwright && bunx playwright install chromium
DASH_URL=http://localhost:44665 CDN_URL=http://localhost:45089 SHOT_DIR=/tmp bun smoke.ts
```

| Env             | Default                     | Meaning                                                                                                                                                                                              |
| --------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DASH_URL`      | `http://localhost:44665`    | dashboard                                                                                                                                                                                            |
| `CDN_URL`       | `http://localhost:45089`    | delivery                                                                                                                                                                                             |
| `SHOT_DIR`      | `.`                         | screenshots go to `$SHOT_DIR/pw/*.png`                                                                                                                                                               |
| `E2E_WEBHOOK`   | `1`                         | `0` skips the webhook step (no worker running)                                                                                                                                                       |
| `E2E_HOOK_HOST` | `127.0.0.1`                 | host the worker uses to reach the receiver (`host.docker.internal`)                                                                                                                                  |
| `E2E_M3`        | `1`                         | `0` skips invites/usage/audit-export/billing/sso (M2 backend)                                                                                                                                        |
| `E2E_INVITE`    | `1`                         | `0` skips only the invite flow                                                                                                                                                                       |
| `E2E_PLAN_BUMP` | unset                       | plan bump to `team` so invites work: automatic through the billing page's dev button when the api runs with `ENVFRONT_DEV_PLAN_SWITCH=true` (dev.sh default); `1` falls back to `mongosh`; `0` skips |
| `E2E_MONGO_URI` | `mongodb://localhost:27017` | used with `E2E_PLAN_BUMP`                                                                                                                                                                            |
| `E2E_MONGO_DB`  | `envfront`                  | used with `E2E_PLAN_BUMP`                                                                                                                                                                            |
| `E2E_API_LOG`   | unset                       | path of the api log (`ENVFRONT_MAIL_URL=log://`); enables the password-reset-by-mail step                                                                                                            |

Not part of `bun test`; exit code 1 on any failure.

## A stack of its own: `e2e-ci.sh`

`./e2e-ci.sh` starts `../../dev.sh`'s stack on a database of its own (`envfront_e2e_<time>_<pid>`), runs `smoke.ts` against it with the api log wired in (so the password-reset-by-mail step runs), then `twofactor.ts` and the operator console's `../../admin/e2e/smoke.ts`, takes the stack down and drops the database, whatever the result. Its exit code is that of the first test that fails. Set `ENVFRONT_MONGO_URI` (or `ENVFRONT_TEST_MONGO_URI`) for a MongoDB other than `localhost:27017`. It refuses to run where a dev stack of the same checkout is up, because it would take that stack down: use another checkout or a test machine.

## Two-factor authentication: `twofactor.ts`

Uses Chromium's virtual authenticator as the passkey device and its own TOTP. It turns two-factor on with a passkey, adds an authenticator app, accepts the recovery key of the user key (a wrong one first), and signs in every way there is: password + passkey, password + code (a wrong one first), the passkey alone, a recovery code (twice: the second time it is refused), the recovery key of the user key. Then the confirmation before a dangerous action, new recovery codes, the encrypted key being downloaded once for two unlocks, an organization that requires two-factor, and turning it off by removing the last factor.

```sh
DASH_URL=http://localhost:44665 E2E_API_LOG=../.dev/logs/api.log SHOT_DIR=/tmp bun e2e/twofactor.ts
```

`E2E_API_LOG` is needed when the api verifies email (the code is read from the log). `E2E_DARK=1` and `E2E_PHONE=1` take the screenshots in the dark theme and at phone width. Two runs at once from one address run into the limit of 30 sign-ins a minute.

## The Setup SDK steps: `stacks.ts`

The Setup SDK tab shows whole files to paste (`src/lib/stacks.ts`). `stacks.ts` pastes them: for each stack it makes a bare app, installs the packages from npm, writes the tab's files as they are, type-checks, builds, and opens the result in a browser. The page must show the published value, take over a second release without a reload, and, where the Vite plugin embeds a release, start with the delivery server gone. It signs releases itself and serves them from a small delivery server, so it needs no envfront stack; it does need the network, for npm. About a minute, three stacks at a time. Run it after changing `src/lib/stacks.ts` or publishing SDK packages.

```sh
bun e2e/stacks.ts              # every stack
bun e2e/stacks.ts next node    # only these
```

## Screenshot tour

`tour.ts` is for looking at the UI, not for asserting behaviour. It signs up a throwaway account, sets up its key, makes a project, a webhook, a saved draft and three releases, then writes a full-page PNG of every screen (plus the unlock modal, the account menu and the 404) to `$OUT/<light|dark>-<1440|390>/<nn>-<name>.png`. It needs a running stack with email verification off, takes about two and a half minutes, and exits 1 on any page error or console error. A line ending in `(scrolls sideways by Npx)` is a layout bug.

```sh
DASH_URL=http://localhost:44665 OUT=/tmp/tour bun e2e/tour.ts
TOUR_PASSES=light-390 TOUR_ONLY='draft|releases' DASH_URL=… OUT=… bun e2e/tour.ts   # only some
```
