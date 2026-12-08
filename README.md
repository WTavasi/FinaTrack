# FinaTrack

**All your money in one place.** FinaTrack brings M-Pesa, bank and online accounts
together on one screen, so you can see your total balance, move money in and out of
each account, and keep track of the goals you are saving towards.

<table>
<tr>
<td align="center"><img src="docs/images/screens/login.png" width="190" alt="The FinaTrack log in screen"></td>
<td align="center"><img src="docs/images/screens/home.png" width="190" alt="Home, with the total balance and every account"></td>
<td align="center"><img src="docs/images/screens/account-detail.png" width="190" alt="One account, with deposit and withdraw"></td>
<td align="center"><img src="docs/images/screens/goals.png" width="190" alt="The list of savings goals"></td>
</tr>
<tr>
<td align="center"><sub>Log in</sub></td>
<td align="center"><sub>Every account and the total</sub></td>
<td align="center"><sub>Move money in and out</sub></td>
<td align="center"><sub>Keep track of goals</sub></td>
</tr>
</table>

A personal project, built with Swift and UIKit to learn iOS development. Balances are
shown in Kenyan shillings (Kshs).

## How it works

```mermaid
flowchart LR
    A[Log in<br>or sign up] --> B[Home:<br>total balance<br>and accounts]
    B -->|tap +| C[Add an<br>account]
    B -->|tap an account| D[Account:<br>deposit, withdraw,<br>lock, delete]
    D -->|balance changes| B
    B --- E[Goals:<br>add and remove]
    B --- F[Profile:<br>details and log out]
```

1. **Log in**, or create an account first. Sign up checks every field before it lets you in.
2. **Home** adds up every account into one total balance and lists each account with its own balance.
3. **Tap an account** to deposit, withdraw, lock its savings or delete it. The total on Home updates straight away.
4. **Goals** keeps a list of what you are saving for. Add one with **+** and swipe left to remove it.
5. **Profile** shows who is signed in and how many accounts they have, and is where you log out.

## Getting in

<table>
<tr>
<td align="center"><img src="docs/images/screens/login.png" width="190" alt="Log in with email and password"><br><sub>1. Log in</sub></td>
<td align="center"><img src="docs/images/screens/signup.png" width="190" alt="The sign up form"><br><sub>2. Or create an account</sub></td>
</tr>
</table>

**Log in** asks for an email and password. Leaving either one empty, or entering details
that are not on record, shows an error that points the user to sign up.

**Sign up** asks for a name, email, password (typed twice), date of birth and national
ID number. It checks that:

- every field is filled in
- the email looks like an email address
- the two passwords match
- the ID number is exactly 9 digits, the length of a Kenyan national ID
- the date of birth is not in the future

Once everything passes, the user is taken back to log in.

## Home: every account at a glance

<table>
<tr>
<td align="center"><img src="docs/images/screens/home.png" width="190" alt="Home with four accounts"><br><sub>1. Total balance and accounts</sub></td>
<td align="center"><img src="docs/images/screens/add-account.png" width="190" alt="Adding a new account"><br><sub>2. Add an account with +</sub></td>
</tr>
</table>

Home greets the user, shows the **total balance across every account**, and lists each
account on its own card with its name and balance. The app starts with four sample
accounts (M-Pesa, Equity Bank, KCB and PayPal) so there is something to explore straight away.

Tapping **+** opens a dialog for a new account's name and opening balance. The new
account appears in the list and the total updates at once.

## An account: moving money

<table>
<tr>
<td align="center"><img src="docs/images/screens/account-detail.png" width="190" alt="An account's detail screen"><br><sub>1. One account</sub></td>
<td align="center"><img src="docs/images/screens/deposit.png" width="190" alt="Depositing money"><br><sub>2. Deposit an amount</sub></td>
</tr>
</table>

Tapping an account opens it on its own screen, with its name and current balance.

| Button | What it does |
| --- | --- |
| **Deposit** | Asks for an amount and adds it to the balance |
| **Withdraw** | Asks for an amount and takes it off, refusing if there are not enough funds |
| **Lock Savings** | Confirms that the savings are locked for the set period |
| **Delete** (red ✕, top right) | Removes the account and returns to Home |

Amounts must be numbers above zero. Every deposit and withdrawal is recorded against
the account, and Home's total updates as soon as the user goes back.

## Goals: what you are saving for

<table>
<tr>
<td align="center"><img src="docs/images/screens/goals.png" width="190" alt="The goals list"><br><sub>1. Your goals</sub></td>
<td align="center"><img src="docs/images/screens/add-goal.png" width="190" alt="Adding a goal"><br><sub>2. Write a new goal</sub></td>
</tr>
</table>

The Goals tab is a simple list of savings targets. Tap **+** to write a new goal and
**Save** it; an empty goal is not allowed. Swipe a goal to the left to delete it.

## Profile

<table>
<tr>
<td align="center"><img src="docs/images/screens/profile.png" width="190" alt="The profile screen"><br><sub>Your details</sub></td>
</tr>
</table>

Profile shows the signed-in user's name and email and how many accounts they track (the count
updates whenever the tab is opened). **Log Out** returns to the log in screen, and
**Contact Us** gives an email address for reporting bugs.

## Everything it offers

| Feature | What it does |
| --- | --- |
| **Log in** | Email and password, with clear errors for missing or unknown details |
| **Sign up** | Name, email, password, date of birth and a 9-digit ID, all checked before submitting |
| **Total balance** | Every account added up into one figure on Home |
| **Accounts** | Add an account with an opening balance, open it, or delete it |
| **Deposit and withdraw** | Change a balance, with a check for insufficient funds |
| **Transaction record** | Each deposit and withdrawal is logged against its account |
| **Lock savings** | A placeholder for setting money aside for a period |
| **Goals** | Write savings goals and swipe to remove them |
| **Profile** | User details, account count, support contact and log out |

## What it is built with

| Part | Technology |
| --- | --- |
| Language | Swift |
| Interface | UIKit, laid out in a storyboard (`Main.storyboard`) |
| Navigation | A tab bar (Home, Goals, Profile) with a navigation stack in each tab |
| Data | Shared in-memory stores (`AccountDataManager`, `GoalDataManager`) |
| Tests | XCTest (`FinaTrackTests`, `FinaTrackUITests`) |

### Where things live

| Folder | What is in it |
| --- | --- |
| [`FinaTrack/Authentication`](legacy/uikit/FinaTrack/Authentication) | Log in and sign up |
| [`FinaTrack/Home`](legacy/uikit/FinaTrack/Home) | The home screen and adding accounts |
| [`FinaTrack/Accounts`](legacy/uikit/FinaTrack/Accounts) | The account model, its card, the detail screen and the account store |
| [`FinaTrack/Goals`](legacy/uikit/FinaTrack/Goals) | The goals list, adding a goal and the goal store |
| [`FinaTrack/Profile`](legacy/uikit/FinaTrack/Profile) | The profile screen |
| [`FinaTrack/Base.lproj`](legacy/uikit/FinaTrack/Base.lproj) | The storyboard every screen is laid out in |

## Run it

You need a Mac with Xcode (latest stable version recommended).

1. Clone the repository:
   ```bash
   git clone https://github.com/WTavasi/FinaTrack.git
   ```
2. Open `legacy/uikit/FinaTrack.xcodeproj` in Xcode (the original app, tagged `v1-uikit`).
3. Pick a simulator or a connected iPhone as the run target.
4. Build and run with **Cmd + R**.

Log in with the demo account:

| Email | Password |
| --- | --- |
| `test@example.com` | `password` |

Run the tests with **Cmd + U**, or with `xcodebuild test` from the command line.

## Project status

Everything currently lives in memory: accounts, goals and transactions reset each time
the app is closed, and the demo account is the only one that can log in. Saving data
and real sign in are the next big steps.

## Roadmap

- [ ] Save accounts, goals and transactions between launches (e.g. Core Data or a backend service)
- [ ] Real sign up and log in, so new users can access the app
- [ ] Show each account's transaction history on its screen
- [ ] Edit an account's name, and confirm before deleting one
- [ ] Track progress towards each goal with a target amount
- [ ] Charts of spending and balances over time
- [ ] Migrate the interface from UIKit to SwiftUI
- [ ] Meaningful unit and UI test coverage

## Next version

FinaTrack is being rebuilt in SwiftUI as a secure, Kenya-first home for every account:
M-Pesa, banks, SACCOs, investments and more, with live prices and multi-currency support.

| To | Read |
| --- | --- |
| Understand the design, security and data decisions | [Design document](docs/design/DESIGN.md) |
| See why each security choice was made | [Architecture Decision Records](docs/adr/README.md) |
| Contribute safely | [Rules for contributors](AGENTS.md) |

The new app lives in [`ios/`](ios), the backend services in [`backend/`](backend) and local
infrastructure in [`infra/`](infra). To run the backend zones locally (Docker required):

```bash
./infra/scripts/bootstrap-secrets.sh
docker compose up -d --build --wait
./infra/scripts/verify-zones.sh
```

Open `ios/FinaTrack.xcodeproj` and run the `FinaTrack` scheme on an iOS 26 simulator.

## Author

**Wyclef Tavasi Wasike**
[GitHub](https://github.com/WTavasi)
