# Jamo

**Everything you own and owe, in one private place.** Jamo ("one" in Sheng) is a
Kenya-first personal finance app for iPhone. It is being built security-first: the
account, sign-in, device and recovery foundations come before any money data.

<table>
<tr>
<td align="center"><img src="docs/images/screens/welcome.png" width="190" alt="The Jamo welcome screen"></td>
<td align="center"><img src="docs/images/screens/home.png" width="190" alt="Home, greeting Amina, before any accounts are added"></td>
<td align="center"><img src="docs/images/screens/security-centre.png" width="190" alt="The Security Centre, listing sign-in methods, two devices and recovery codes"></td>
<td align="center"><img src="docs/images/screens/approval-request.png" width="190" alt="A sign-in request from another device, with Approve and Decline"></td>
</tr>
<tr>
<td align="center"><sub>Welcome</sub></td>
<td align="center"><sub>Home</sub></td>
<td align="center"><sub>Security Centre</sub></td>
<td align="center"><sub>Approve a new device</sub></td>
</tr>
</table>

> Looking for the original UIKit app (FinaTrack)? It lives in
> [`legacy/uikit/`](legacy/uikit/README.md), with its own README and screenshots.

## What works today

| Feature | What it does |
| --- | --- |
| **Sign up** | Email (proved with a 6-digit emailed code), a password, an authenticator app and 10 one-time recovery codes. Name, country and display currency are set here. |
| **Sign in** | Email, password and an authenticator code. Jamo never uses SMS. |
| **Device keys** | Each phone has its own key, and every request it sends is signed with it. A stolen password alone is not enough. |
| **App lock** | A 6-digit Jamo PIN (separate from the phone's passcode), with Face ID as an option. Too many wrong PINs signs the phone out. |
| **Security Centre** | Shows your sign-in methods, every device on the account and how many recovery codes are left. You can remove a device or get new recovery codes. |
| **Cooling-off for new devices** | A device added to an existing account can't change security settings for 24 hours, and your other devices can remove it. |
| **Recovery: another device** | On a new phone, enter your email and password. It shows a 6-digit code. On a device that has been on the account for at least 24 hours, confirm with your PIN or Face ID and type the code. |
| **Recovery: lost authenticator** | Use a recovery code and your password, then set up a new authenticator. |
| **Recovery: forgotten password** | Use a code sent by email and your authenticator, then choose a new password. |
| **Security emails** | You get an email when a new device signs in, a device is removed, your recovery codes change, the account is recovered or sign-in is locked. |

**Not built yet:** accounts, balances, activity, investments and search. Those tabs show
empty states for now.

## Getting started

<table>
<tr>
<td align="center"><img src="docs/images/screens/welcome.png" width="190" alt="Welcome, with Create account and Sign in"><br><sub>1. Welcome</sub></td>
<td align="center"><img src="docs/images/screens/sign-up.png" width="190" alt="Create your account: email, name, country and display currency"><br><sub>2. Create your account</sub></td>
<td align="center"><img src="docs/images/screens/pin.png" width="190" alt="Choose a six-digit PIN"><br><sub>3. Choose a PIN</sub></td>
<td align="center"><img src="docs/images/screens/home.png" width="190" alt="Home after sign-up"><br><sub>4. Home</sub></td>
</tr>
</table>

Between steps 2 and 3, sign-up confirms your email with a code, asks for a password, sets
up an authenticator app and shows your recovery codes once. Those screens hold secrets,
so they are not shown here.

## Can't sign in?

<table>
<tr>
<td align="center"><img src="docs/images/screens/sign-in.png" width="190" alt="Sign in with email, password and authenticator code"><br><sub>Sign in</sub></td>
<td align="center"><img src="docs/images/screens/recovery-choices.png" width="190" alt="Three ways back in: another device, lost authenticator, forgotten password"><br><sub>Three ways back in</sub></td>
<td align="center"><img src="docs/images/screens/approval-wait.png" width="190" alt="The new phone shows a six-digit code to enter on the other device"><br><sub>New phone shows a code</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/images/screens/approval-request.png" width="190" alt="The other device sees the request"><br><sub>Other device sees the request</sub></td>
<td align="center"><img src="docs/images/screens/approve-pin.png" width="190" alt="Confirm with the Jamo PIN"><br><sub>Confirm it's you</sub></td>
<td align="center"><img src="docs/images/screens/approve-code.png" width="190" alt="Type the code shown on the new phone"><br><sub>Type the code</sub></td>
</tr>
</table>

Approval from another device works like this:

- The code expires after 10 minutes.
- An account has only one open request at a time.
- After 5 wrong codes, the request ends.
- An approved device starts in the 24-hour cooling-off.
- If the approving device is removed before the new phone finishes, the request fails.

If you have lost your password, your authenticator and your recovery codes, Jamo can't
recover the account yet.

## How it is built

| Part | Technology |
| --- | --- |
| iPhone app | Swift 6 and SwiftUI, iOS 26. Keys are kept in the Secure Enclave and the Keychain. |
| Backend | TypeScript and NestJS services, with Prisma on PostgreSQL, plus Redis |
| Secrets | HashiCorp Vault |
| Local email | Mailpit catches every email the stack sends |
| Tests | Swift Testing and XCUITest on the app; Jest on the backend; an end-to-end script runs against the real stack |
| CI | Backend typecheck, lint and tests, and the project-rule checks. Scans: gitleaks, Semgrep, OSV and Trivy. The whole stack is started and tested end to end. The iOS app is tested locally in Xcode. |

The backend is split into trust zones. Each zone has its own Docker network and can talk
only to the zones it needs:

```mermaid
flowchart LR
    App[iPhone app] -->|signed requests| GW[gateway<br><sub>edge</sub>]
    GW --> ID[identity<br><sub>core</sub>]
    GW --> PF[portfolio<br><sub>core</sub>]
    ID --> DB[(PostgreSQL / Redis<br><sub>data</sub>)]
    PF --> DB
    ID --> INT[integrations<br><sub>integration</sub>]
    INT --> EG[egress proxy<br><sub>allowlist only</sub>]
    ID --> AU[audit-sink<br><sub>audit</sub>]
```

- **gateway**: the only public entry point. It checks every request's device signature
  and applies rate limits.
- **identity**: accounts, sign-in, devices, step-up and recovery.
- **portfolio**: where money data will live. Not built yet.
- **integrations**: the only service allowed to send anything out (email today), and only
  through the egress proxy's allowlist.
- **audit-sink**: an append-only, hash-chained record of security events.

### Where things live

| Folder | What is in it |
| --- | --- |
| [`ios/`](ios) | The Jamo app (`Jamo.xcodeproj`), with its unit and UI tests |
| [`backend/`](backend) | The services in `src/apps/`, shared contracts in `src/common/`, the crypto layer in `src/security/` and the database schema in `prisma/` |
| [`infra/`](infra) | Docker Compose, the egress allowlist, Vault and the local scripts |
| [`docs/`](docs/README.md) | Public documentation and screenshots |
| [`legacy/uikit/`](legacy/uikit/README.md) | The original FinaTrack UIKit app |

## Run it

You need a Mac with Xcode 26, Docker, Node.js and pnpm.

1. Start the backend:
   ```bash
   ./infra/scripts/bootstrap-secrets.sh
   docker compose up -d --build --wait
   ./infra/scripts/verify-zones.sh
   ```
   `bootstrap-secrets.sh` only needs to run once. It writes local secrets to
   `infra/.secrets/`, which git ignores. The gateway listens on `127.0.0.1:8080`.
2. Open `ios/Jamo.xcodeproj` and run the `Jamo` scheme on an iOS 26 simulator. Debug
   builds talk to the local gateway. Release builds have no gateway yet, so they can't
   sign in.
3. Create an account. Emails, including sign-up codes, appear in Mailpit at
   <http://127.0.0.1:8025>. Any authenticator app works.

All data in the local stack is made up. Never use real personal or financial details.

### Tests

```bash
cd backend && pnpm install && pnpm typecheck && pnpm lint && pnpm test
```

```bash
node infra/scripts/auth-flow.mjs
```

The second command runs the end-to-end check of sign-up, sign-in, devices and every
recovery path against the running stack. In Xcode, run the app's tests with **Cmd + U**.

## Design records

The design document, architecture decision records (ADRs), threat models and contributor
rules are kept privately and are not part of this repository. Comments such as `ADR-0009`
in the code refer to those records. The public documents are listed in
[`docs/README.md`](docs/README.md).

## Author

**Wyclef Tavasi Wasike**
[GitHub](https://github.com/WTavasi)
