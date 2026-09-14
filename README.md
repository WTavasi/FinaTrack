# FinaTrack

A one-stop hub for tracking all your financial accounts in a single, beautiful iOS app. Built with UIKit as a personal project to learn Swift and iOS development.

<!-- Add a screenshot or short demo GIF here, e.g.: -->
<!-- ![FinaTrack screenshot](screenshots/dashboard.png) -->

## About

Most people juggle multiple types of financial accounts, which include checking, savings, stocks, and more, spread across different apps and statements. FinaTrack is designed to bring all of that into one place, so a person can see their total balance, drill into individual accounts, and make more informed financial decisions from a single screen.

This project started as a way to learn Swift and iOS development, so the current focus has been on building a clean, native UIKit interface. Data persistence and syncing are the next major milestones (see [Roadmap](#roadmap) below).

## Features

- Unified view of total balance across multiple account types
- Support for different account categories (Checking, Savings, Stocks, etc.)
- Clean, native UIKit interface designed for clarity at a glance
- Individual account drill-down for detailed tracking

## Tech Stack

- **Language:** Swift
- **UI Framework:** UIKit
- **Testing:** XCTest (`FinaTrackTests`, `FinaTrackUITests`)
- **Project format:** Xcode project (`.xcodeproj`)

## Project Status

FinaTrack currently runs entirely on local, in-memory data. It is not yet connected to a persistent database or backend. Building that persistence layer, along with a UI migration, is the next phase of work.

## Roadmap

- [ ] Migrate UI from UIKit to SwiftUI
- [ ] Connect the app to a persistent data store (e.g. Core Data / a backend service)
- [ ] Add meaningful unit and UI test coverage
- [ ] Support for adding, editing, and removing accounts and transactions
- [ ] Charts/visualizations for spending and balance trends over time

## Getting Started

### Prerequisites

- Xcode (latest stable version recommended)
- iOS Simulator or a physical iOS device

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/WTavasi/FinaTrack.git
   ```
2. Open `FinaTrack.xcodeproj` in Xcode.
3. Select a simulator or connected device as the run target.
4. Build and run (`Cmd + R`).

## Testing

Unit and UI tests live in `FinaTrackTests` and `FinaTrackUITests` respectively. Run them from Xcode with `Cmd + U`, or via `xcodebuild test` from the command line.

## Author

**Wyclef Tavasi Wasike**
[GitHub](https://github.com/WTavasi)
