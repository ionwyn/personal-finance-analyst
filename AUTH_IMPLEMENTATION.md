# Passkey Sign-in: Stage 1 Plan

Replaces GitHub sign-in with passkeys, adds recovery, and asks for a passkey again before sensitive
actions. Planned on 25 December 2026 against `main` at `cadabca`. Nothing here is built yet.

**In this stage:** passkeys, recovery, sessions, a Security section, removing GitHub and NextAuth.

**Not in this stage:** invite links, email, sign-up, onboarding, the tour, account deletion, a
brokerage login per person.

---

## What stays the same

`main` already decides who may use the app, and that logic doesn't depend on GitHub:

- `getAccessRole()` checks the person's email on every request, so removing someone works at once.
- `ADMIN_EMAILS`, `OWNER_EMAIL`, roles, the Team page and separate workspaces all stay.
- Existing `User` rows keep their IDs, so linked banks, habits and usage choices stay attached.

Only the proof of identity changes: a passkey instead of a GitHub account.

---

## Decisions

| Topic            | Decision                                                                         |
| ---------------- | -------------------------------------------------------------------------------- |
| Library          | `better-auth` and `@better-auth/passkey`, same exact version, 1.7.32 or later    |
| Sign-in methods  | Passkeys only. No password, social, SMS or email sign-in is switched on          |
| Passkey settings | Face, fingerprint or the device's own passcode always required                   |
| Passkey domain   | `finance.ionwyn.com`, in its own setting, separate from the app's address        |
| Session length   | 24 hours from sign-in, never extended                                            |
| Idle limit       | 1 hour without a key press, click, tap or scroll                                 |
| Fresh check      | Sensitive actions need a passkey used in the last 5 minutes                      |
| Recovery         | One recovery code, replaced after each use, plus a setup link made on the server |
| History          | Sign-ins and security changes kept for 180 days, the same as usage records       |

The session limits follow NIST SP 800-63B-4 for AAL2. The library's defaults differ: sessions last 7
days and extend with use, a sign-in counts as fresh for a day, and user verification is only
preferred. All of these must be set explicitly.

**One recovery code, not a list.** It holds 125 random bits, so it can't be guessed and a plain
SHA-256 hash is enough to store it. NIST asks for a new code after each use, which makes a list
unnecessary.

**The passkey domain is a separate setting.** A passkey belongs to a domain for good, but the app's
address will change one day. Keeping the two apart lets existing passkeys work at a new address (see
[Changing the address later](#changing-the-address-later)). `ionwyn.com` would also cover a move to
another `ionwyn.com` address with no extra steps, but every other site there, the demo included, could
then ask for these passkeys.

**No period with both sign-ins running.** NextAuth and Better Auth both want `/api/auth`. The safety
net is the previous Vercel deployment, where GitHub sign-in keeps working because PR 2 doesn't change
its tables or settings.

---

## How it works

### Setup link

`npm run auth:setup-link` makes a one-time link for the owner, or for `--email someone@example.com`
if that address already has access. It lasts 15 minutes. Whoever can reach the database can run it,
and they could already read everything, so it grants nothing new.

1. The link is `/setup#<token>`. The part after `#` is never sent to the server, so it stays out of
   logs.
2. The page posts the token once and gets a short-lived, HttpOnly cookie. The library's own `context`
   option isn't used, because it puts the value in a URL.
3. The person creates a passkey. The token is used up only when that works.
4. The page shows the recovery code, then offers a second passkey.

Recovery uses the same steps, and invite links can too in a later stage.

### Recovery

1. `/recover` takes the recovery code and gives the same kind of short-lived cookie.
2. The code only allows adding a passkey. It doesn't show any finances by itself.
3. Once the new passkey works, the code is used up, every other session ends, and a new code is shown.
4. The page lists the older passkeys, so a lost one can be removed.

If the code is lost too, run the setup link command.

### Sessions

- `getSession()` in `src/lib/session.ts` becomes the only way to read a session. It checks the 24-hour
  limit, the idle limit, then the person's role.
- Idle time is measured from real input, reported at most every 5 minutes. It can't be measured from
  requests: the Supply Chain quota meter calls the server every 30 seconds and would keep an unattended
  tab signed in forever.
- When the idle limit passes, the page leaves for `/signin`, so figures don't stay on screen.
- The session cookie is signed with `AUTH_SECRET`. A copy of the database isn't enough to sign in.

### Installed app

Passkeys use what the device already has: Face ID or Touch ID on Apple devices, a fingerprint or face on
Android, Windows Hello on a PC. If that fails, the device's passcode or password works instead. The app
never sees any of it. It only gets a signature.

- **Opening a locked app** shows one **Unlock** button, then the device's prompt. It always starts from
  a button, because Safari can refuse a prompt that no one asked for.
- **On an iPhone, the installed app uses the same passkey as Safari.** A setup link opens in Safari, so
  finish there first. An app added to the Home Screen while signed in can open already signed in (seen on
  2026-12-25). After that, each may ask for its own sign-in.
- **Check the idle limit when the app comes back to the front**, not only with a timer. Phones pause
  apps in the background. Hide the figures until the check passes.
- **Creating a passkey twice on one device** may be reported as "cancelled" in an installed iPhone app.
  Don't tell the person they cancelled.
- **On a Mac, an app installed with Chrome can't use passkeys kept in Apple Passwords.** Chrome's source
  still skips them on purpose. Use a passkey kept in Google Password Manager there, or install the app
  from Safari with **Add to Dock**. When no passkey is found, the page suggests this.

| Where                          | Status                                                         |
| ------------------------------ | -------------------------------------------------------------- |
| Safari on iPhone and Mac       | Supported by Apple                                             |
| Installed app on iPhone        | Works in one developer's test on iOS 27.2.1. Test on our phone |
| Added to the Dock from Safari  | Uses Apple Passwords. Test on our Mac                          |
| Chrome tab on a Mac            | Works with Apple Passwords and Google Password Manager         |
| Installed from Chrome on a Mac | Not Apple Passwords. Google's should work. Test on our Mac     |

### Offline copies

**Settings → App & Offline** can keep copies of the dashboard, holdings and calendar on the device. It's
off by default. Today those copies open at `/offline` without signing in, and signing out leaves them
there. A passkey on the front door doesn't protect them.

- **PR 2:** delete them when someone signs out, or when a different person signs in. Until PR 3, a locked
  app's copies can still be opened without signing in.
- **PR 3:** encrypt them, so opening them needs Face ID, a fingerprint or the device's passcode.

How the encryption works:

1. Turning the setting on asks for a passkey, which produces an encryption key on the device (the
   WebAuthn PRF extension: iOS 18.4, macOS 15.4 and current Chrome).
2. The app makes a key pair. The public key saves new copies without asking for anything. The private key
   is stored locked by the passkey's key.
3. Opening the copies asks for the same passkey. Without it, or if that passkey is gone, they can't be
   read. Turning the setting off and on again starts over.

The encryption uses the browser's own Web Crypto functions, not our own. **Devices that don't support
this lose offline copies.** The setting is switched off there and says why.

"Sign out everywhere" can't reach copies on a device that is offline.

### Fresh check

The server answers `403` with the code `PASSKEY_REQUIRED`. The page then shows a "Confirm it's you"
dialog, and its button starts the passkey prompt (Safari needs a click to allow one).

| Action                                                    | Fresh passkey?                             |
| --------------------------------------------------------- | ------------------------------------------ |
| Link a bank: `POST /api/plaid/link-token`                 | Yes                                        |
| Finish linking: `POST /api/plaid/exchange-public-token`   | No. The bank's own sign-in can take longer |
| Remove a bank: `DELETE /api/plaid/items/[itemId]`         | Yes                                        |
| Link a brokerage: `POST /api/snaptrade/login`             | Yes                                        |
| Remove a brokerage: `DELETE /api/snaptrade/connections/…` | Yes                                        |
| Transactions export, backup, habits export                | Yes                                        |
| Add or remove a passkey, make a new recovery code         | Yes                                        |
| Change the team: `/api/admin/team`                        | Yes                                        |
| Sync, refresh, reconnect an existing bank                 | No                                         |
| Sign out, here or everywhere                              | No. It should always be quick              |

Exports are ordinary download links, so the page checks freshness first and then starts the download.
The server still refuses an export that isn't fresh. The demo has no sign-in and skips the check.

---

## Gaps in the library we must close

Found by reading the 1.7.32 passkey source:

- **Removing a passkey needs no fresh check.** We add one, and refuse to remove the last passkey.
- **Setup links switch off the fresh check for adding passkeys.** Allowing registration without a
  session (`requireSession: false`) drops it for signed-in people too. We put it back.
- **Confirming again creates a second session** and leaves the first one valid. We delete the first.
- **Unused features still have web addresses.** Our route passes on only the six passkey calls it needs
  and sign-out. Everything else returns 404.
- **Rate limits are kept in memory by default.** We keep them in the database.

The November 2026 release fixed a passkey bug where required user verification wasn't enforced. Our
tests cover it, so an upgrade can't bring it back unnoticed.

---

## Database

PR 2 only adds things, so the previous deployment keeps working.

| New table          | Holds                                                                       |
| ------------------ | --------------------------------------------------------------------------- |
| `Passkey`          | Public key, name, device type, created date. No secret                      |
| `AuthSession`      | Session, last active time, device and IP address                            |
| `AuthVerification` | Passkey challenges, each used once                                          |
| `AuthAccount`      | Required by the library. Stays empty                                        |
| `AuthRateLimit`    | Request counts                                                              |
| `EnrollmentTicket` | Hash of a setup or recovery token, whose it is, when it expires or was used |
| `RecoveryCode`     | Hash of the current code, one per person                                    |
| `AuthEvent`        | Sign-ins, failures, passkey and recovery changes, exports                   |

`User` gains `createdAt`, `updatedAt` and a true/false `emailConfirmed`. The library expects
`emailVerified` to be true/false, but NextAuth stores a date there, so it's mapped to the new column.

Read the generated migration before keeping it. Prisma may add unrelated `DROP COLUMN` lines for
columns that exist in a database but not in the schema. The uncommitted transaction-location
migration adds seven of those, such as `latitude`, so keep it out of this work.

---

## Settings

| Variable                          | Change                                                          |
| --------------------------------- | --------------------------------------------------------------- |
| `APP_URL`                         | New. The app's exact address. Replaces `NEXTAUTH_URL`           |
| `PASSKEY_DOMAIN`                  | New. `finance.ionwyn.com`. Stays the same if `APP_URL` changes  |
| `AUTH_SECRET`                     | New value from `npm run secrets`. Don't reuse `NEXTAUTH_SECRET` |
| `ADMIN_EMAILS`, `OWNER_EMAIL`     | Unchanged                                                       |
| `NEXTAUTH_URL`, `NEXTAUTH_SECRET` | Kept until PR 4, so rolling back works                          |
| `GITHUB_ID`, `GITHUB_SECRET`      | Kept until PR 4, so rolling back works                          |

The private app refuses to start sign-in without `APP_URL` and `PASSKEY_DOMAIN`. The demo needs none of the
new settings.

---

## Pull requests

Start from an up-to-date `main`. Each one updates its guides in the same change.

### PR 1: One way to read a session

Nothing visible changes.

- [x] Replace the direct `getServerSession` calls with `getSession()`: `src/app/page.tsx`,
      `src/app/signin/page.tsx`, `src/lib/http.ts` (two), and the assistant chat, search and
      transactions export routes
- [x] Define our own session type, and use it in `src/lib/tenant.ts` and `session-app-shell.tsx`
- [x] Point the tests that fake `next-auth` at `@/lib/session`: http, experiments, habits, tips, consent
- [x] Read `APP_URL` first and `NEXTAUTH_URL` second in `src/lib/env.ts` and `src/lib/origin.ts`

**Done when** all tests pass and GitHub sign-in works as before.

### PR 2: Passkeys, sessions and recovery

This is the switch.

- [x] Add the tables, library and settings above
- [x] Rewrite `src/lib/auth.ts`, and replace the NextAuth route with one that allows listed calls only
- [x] Add the setup link command, `/setup`, `/recover` and a new `/signin`
- [x] Add the 24-hour and idle limits, and the page that locks itself, including when an installed app
      comes back to the front
- [x] Delete offline copies on sign-out and when a different person signs in
- [x] Before merging, test passkeys at a temporary address on a real iPhone, a Mac and in the installed
      apps listed above. Tested by the owner 2026-12-25, who found nothing wrong. The server saw a passkey
      created in iPhone Safari and a sign-in from a Mac in Safari or its Dock app. The passkey prompt also
      worked on a test page in Mac Chrome and from the iPhone Home Screen. It didn't see anyone sign in
      to the app itself from the iPhone Home Screen or from Chrome, so try those first after the switch
- [x] Add the fresh check for adding and removing passkeys, and protect the last passkey
- [x] Record sign-ins and security events; clear old ones in the daily job, next to `pruneUsage()`
- [x] Limit recovery attempts to 5 per address in 15 minutes. No overall limit: the code can't be guessed
      anyway, and it would let a stranger block recovery for everyone
- [x] Update "sign out everywhere" and `src/lib/access/team.ts` to use the new session table
- [x] Turn the auth route off in the demo, and update the secret check in `/api/health/ready`
- [x] Remove the NextAuth packages, the GitHub button and the GitHub addresses in `src/proxy.ts`
- [x] Change the Team page's wording. Until invites exist, adding someone also means sending them a
      setup link
- [x] Update the guides (new `signing-in.md`, privacy and security, data sources), the terms, privacy
      and security pages, `README.md`, `SECURITY.md`, `CLAUDE.md` and `.env.example`. The privacy page
      must mention IP addresses and devices

**Done when** the tests below pass and the switch-over checklist is complete.

Differences from the plan above: setup and recovery tickets are deleted when used, not marked as used;
when nobody is set as the owner, nobody can sign in, even people on the team; and Settings → Data &
Account has a "Sign out" for one device, because phones had none.
### PR 3: Fresh checks and the Security section

- [x] Add `requireFreshPasskey()` to the routes in the table above
- [x] Add the "Confirm it's you" dialog to the bank, brokerage, export, backup, habits and team controls
- [x] Add **Settings → Security**: passkeys (add, rename, remove), recovery code, signed-in devices,
      recent activity
- [x] First, check on a real iPhone that the passkey prompt works in the installed app with no connection.
      Offline copies depend on it. Tested 2026-12-25 with a small test page added to the Home Screen
      (Safari 26.6): the prompt works in Airplane Mode and gives the same encryption key as online
- [x] Encrypt offline copies, and delete any saved before this change
- [x] On devices that can't encrypt them, switch the setting off and explain why
- [x] Leave "sign out everywhere" where it is, in Data & Account, and link to it
- [x] Update the settings, accounts, transactions, habits, getting around and privacy guides

**Done when** every "Yes" in the table is refused without a fresh passkey, on the server, and offline
copies can't be read without one.

Added beyond the plan: downloads are listed in recent activity, and the offline page's own scripts are
now stored with it, so it can open without a connection. Opened copies lock again after an hour.

- [ ] Check on a real iPhone: turn on offline copies, then open them in Airplane Mode from the Home Screen
- [ ] Check on a real iPhone: add a second passkey after confirming it's you

### PR 4: Clean up

At least a week after the switch, once rolling back is no longer needed.

- [ ] First check that preview builds use their own database. `npm run build` applies migrations, so
      this one could otherwise drop live tables before it's merged
- [ ] Take a backup with `npm run db:backup`
- [ ] Drop `Account`, `Session`, `VerificationToken` and `User.emailVerified`; clear GitHub picture links
- [ ] Remove the old settings from the code and Vercel, and delete the GitHub OAuth app

**Done when** nothing in the code or settings mentions NextAuth or GitHub sign-in.

---

## Tests

They run in `npm run test:db` against a real database, using a small software passkey.

- [x] A sign-in response can't be used twice
- [x] A response made for another website is refused
- [x] A response without face, fingerprint or PIN is refused
- [x] A setup token fails when expired or used, and only one of two simultaneous uses works
- [x] A recovery code fails the second time, and using it ends other sessions
- [x] A cancelled passkey prompt doesn't use up the token or code
- [x] A session ends after 24 hours, and after 1 idle hour even while requests continue
- [x] Losing access ends the session on the next request, as it does today
- [x] Every action marked "Yes" is refused without a fresh passkey
- [x] The last passkey can't be removed
- [x] Confirming again leaves one session, not two
- [x] A database session token without a signed cookie doesn't sign in
- [x] An auth address that isn't on the list returns 404
- [x] After sign-in, the app only returns to its own pages
- [x] With `APP_URL` and `PASSKEY_DOMAIN` on different hosts, only the address in `APP_URL` is accepted
- [x] Signing out leaves no offline copies
- [x] Saved offline copies contain no readable names or amounts, and a different passkey can't open them
- [x] A device that can't encrypt offline copies never saves one
- [x] The demo still opens without signing in, and its auth route returns 404

Also check by hand in every place listed under [Installed app](#installed-app).

---

## Switch-over checklist

1. Set `PASSKEY_DOMAIN` to `finance.ionwyn.com`. Changing it later means everyone makes a new passkey.
2. Add it, `APP_URL` and `AUTH_SECRET` in Vercel, then merge PR 2.
3. On your computer, run the setup link command against the live database.
4. Create a passkey, then save the recovery code somewhere other than where that passkey is kept.
5. Add a second passkey kept somewhere else, such as a hardware key. Passkeys synced through one
   account count as one. If you use the app installed from Chrome on a Mac, keep one in Google Password
   Manager.
6. Test signing out and in, signing in on your phone, and one full recovery.
7. If something fails, roll back to the previous deployment in Vercel and sign in with GitHub.

---

## Changing the address later

Existing passkeys can keep working at a new address. Chrome and Edge 128, Safari 18 and Firefox 152, or
later, support this. It hasn't been confirmed in an installed iPhone app, so test that before moving.

1. Keep `finance.ionwyn.com` and its certificate running. It has to serve one small file,
   `/.well-known/webauthn`, that lists the new address. Everything else there can redirect.
2. Change `APP_URL` to the new address. Leave `PASSKEY_DOMAIN` alone.
3. Change `PLAID_WEBHOOK_URL` if it's set, and tell Plaid the new address for every bank already linked.
   The app has no code for that yet.
4. Everyone signs in again and reinstalls the app from the new address. Offline copies and settings kept
   on the device don't move. New copies may not open offline there, because the browser has to read the
   file from step 1 first.

To stop depending on the old address, change `PASSKEY_DOMAIN` too and send everyone a setup link for a new
passkey. For a few people that takes minutes, and it's the cleaner choice. Don't let the old domain
expire before then.

---

## Known limits

- **Preview deployments can't be signed in to**, because passkeys belong to one address.
- **Local development needs its own passkey.** Run the setup link command against the local database.
- **Test scripts that sign in with a database token stop working.** Use a browser's virtual passkey
  instead.
- **Moving to another server** doesn't affect passkeys if the address stays the same. Check then which
  header carries the visitor's real IP address, because rate limits depend on it.
- **There are no email alerts yet.** Until email is added, new sign-ins show only in Settings.

---

## Sources

- [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html): session limits, recovery codes
- [Better Auth passkey plugin](https://better-auth.com/docs/plugins/passkey) and
  [sessions](https://better-auth.com/docs/concepts/session-management)
- [Better Auth November 2026 security release](https://vercel.com/kb/bulletin/better-auth-november-2026-security-release)
- [Face ID and Touch ID for the web](https://webkit.org/blog/11312/meet-face-id-and-touch-id-for-the-web/):
  prompts must start from a tap or click
- [Passkeys in an installed iPhone app](https://github.com/adityaamitra/orbitloom/pull/3): one
  developer's test
- [Chromium issue 364926914](https://issues.chromium.org/issues/364926914): Apple passkeys in apps
  installed from Chrome on a Mac
- [PRF support](https://www.corbado.com/blog/passkeys-prf-webauthn): which devices can encrypt offline
  copies
- [WebAuthn Level 3, related origins](https://www.w3.org/TR/webauthn-3/) and
  [browser support](https://passkeys.dev/device-support/)
