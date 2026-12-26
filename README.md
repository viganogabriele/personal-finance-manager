<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/logo-dark.svg">
  <img src=".github/readme/logo-light.svg" width="72" height="72" alt="Quadra logo">
</picture>

# Quadra

**A local-first personal finance manager for iPhone, Android and the web.**

Fast expense entry, clear spending analysis and a 30-day cash-flow forecast.
No account or subscription. Your financial records stay on your device by default.

[![Expo SDK 58](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)](https://docs.expo.dev/versions/v58.0.0/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](frontend/tsconfig.json)
[![Platforms](https://img.shields.io/badge/platforms-iOS%20%7C%20Web%20%7C%20Android-8B7CF6)](#platforms)
[![Local-first](https://img.shields.io/badge/storage-local--first-2EA043)](#privacy-and-security)
[![End-to-end encrypted sync](https://img.shields.io/badge/sync-end--to--end%20encrypted-555)](backend/README.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/desktop-home-dark.png">
  <img src=".github/readme/desktop-home-light.png" alt="Quadra home screen on desktop: December spending by category around a donut chart, total balance, month pace and upcoming payments">
</picture>

<p align="center"><sub>All screenshots use the built-in demo profile with synthetic data and follow your GitHub light or dark theme.</sub></p>

## Overview

Quadra is a personal finance app built as a replacement for 1Money after a move from Android to iOS. It covers the day-to-day workflow of a manual expense tracker, imports an existing 1Money history, and adds the planning and analysis features that were missing.

Quadra uses one Expo codebase running natively on **iPhone, Android and the web**:

- **iOS:** Liquid Glass native tab bar, App Intents and Siri, Apple Pay capture, WidgetKit widgets, and on-device Apple Vision receipt scanning.
- **Android:** Material 3 native tab bar and FAB, DayNight widgets (light/dark Quadra palette with Android 12+ corner radius), launcher shortcuts, Quick Settings tile, Share target, biometric lock with Recents/screenshot privacy, and on-device ML Kit receipt scanning.
- **Web:** dedicated multi-column sidebar layout from 1024 px, installable offline PWA, keyboard shortcuts, and Tesseract.js receipt scanning.

## Features

| Area | What it does |
| --- | --- |
| **Quick entry** | Numeric keypad with a built-in calculator, category grid, notes and `#tags`, split expenses, drafts for later review. Full keyboard support on desktop. |
| **Analysis** | Spending by category, month-over-month trend, income vs. expenses vs. savings, monthly budgets with remaining amounts. |
| **Forecast** | Recurring income, bills and subscriptions on a calendar, with a 30-day projected balance and the lowest point highlighted. What-if scenarios. |
| **Accounts** | Grouped accounts, net worth over time, reconciliation, transfers, archived accounts. |
| **Multi-currency** | ISO 4217 currencies with correct precision, ECB exchange rates with source and date, net worth in any currency. |
| **Investments** | Savings bonds, term deposits and ETFs with contributions, current value and gross return. |
| **Debts and refunds** | Loans given and taken, partial repayments, money owed back to you. |
| **Receipts** | Capture or upload a receipt photo (on-device Apple Vision on iOS, ML Kit on Android, Tesseract.js on Web); Quadra reads the amount and you confirm it. |
| **Import** | 1Money CSV import with duplicate protection. |
| **Security** | App lock with Face ID/Touch ID on iOS, fingerprint/biometrics and Recents/screenshot privacy on Android, and a 6-digit passcode on Web; encrypted backups, optional end-to-end encrypted sync. |
| **System integrations** | iOS Siri and Shortcuts, Apple Pay capture, WidgetKit; Android Quick Settings tile, launcher shortcuts, Share target (receipt images and pre-filled movement text), DayNight widgets, and `quadra://draft` deep links. |

## Screenshots

<table>
  <tr>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/mobile-home-dark.png">
        <img src=".github/readme/mobile-home-light.png" alt="Home on mobile">
      </picture>
      <br><sub><b>Home</b></sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/mobile-movement-dark.png">
        <img src=".github/readme/mobile-movement-light.png" alt="New expense on mobile">
      </picture>
      <br><sub><b>New expense</b></sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/mobile-analysis-dark.png">
        <img src=".github/readme/mobile-analysis-light.png" alt="Analysis on mobile">
      </picture>
      <br><sub><b>Analysis</b></sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/mobile-accounts-dark.png">
        <img src=".github/readme/mobile-accounts-light.png" alt="Accounts on mobile">
      </picture>
      <br><sub><b>Accounts</b></sub>
    </td>
  </tr>
</table>

<details>
<summary><b>More desktop screenshots</b></summary>
<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/desktop-analysis-dark.png">
  <img src=".github/readme/desktop-analysis-light.png" alt="Analysis on desktop: monthly totals, spending trend against the previous month and category budgets">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/desktop-investments-dark.png">
  <img src=".github/readme/desktop-investments-light.png" alt="Investments on desktop: value over time, gross return and cash vs. investments split">
</picture>

</details>

## Platforms

| Platform | Status | Notes |
| --- | --- | --- |
| **iOS** | Primary target | Expo Go for development; EAS builds and TestFlight for native features (Liquid Glass native tabs, Face ID/Touch ID, Apple Vision OCR, Apple Pay capture, Siri and Shortcuts, WidgetKit). |
| **Web** | Supported | Sidebar navigation and multi-column layouts from 1024 px; installable offline PWA with keyboard shortcuts. |
| **Android** | Supported | APK preview and CI emulator tests, Material 3 native tabs, ML Kit OCR, DayNight widgets, launcher shortcuts, Quick Settings tile, Share target, local signing script and `/android-download` homelab page. |

Every screen is verified at 390 px and 1280 px, in both dark and light themes. The interface is available in Italian and English.

## Getting started

**Requirements:** Node.js 22 and pnpm.

```bash
cd frontend
pnpm install --frozen-lockfile

pnpm web                     # run in the browser
pnpm exec expo start --go    # or scan the QR code with Expo Go on iPhone or Android
```

**Android APK:** preview APKs are built via CI (`gh workflow run quadra-ci.yml -f native=true`) or EAS (`android-preview`). Signed production APKs are built locally with `frontend/scripts/build-signed-apk.sh` (the signing key stays with the owner, so no signed APK is published on GitHub Releases) and distributed from your homelab's `/android-download` page — see [ANDROID.md](project-docs/personal-finance-manager/ANDROID.md).

On the empty home screen, choose **Try demo data** to load three years of synthetic transactions across multiple currencies, with investments, budgets, loans and subscriptions. You can switch back to your own data from Settings at any time.

To try the importer, go to **Settings → Import from 1Money** and select the [synthetic fixture](project-docs/personal-finance-manager/fixtures/1money-sample-it.csv).

## Architecture

```text
.
├── frontend/            Expo app (iOS, web, Android)
│   ├── src/app/         Screens and routing (Expo Router)
│   ├── src/domain/      Ledger core: balances, transactions, currencies (pure TypeScript)
│   ├── src/features/    Import, budgets, forecast, receipts, sync, app lock, …
│   ├── src/ui/          Design system: tokens, components, charts, formatting
│   └── tests/           Unit and integration tests (node:test)
├── backend/             Optional end-to-end encrypted sync server (Node.js + PostgreSQL)
├── project-docs/        Implementation plan, design spec, roadmap, research, fixtures
└── .github/             CI workflow and Playwright end-to-end tests
```

**Design decisions**

- **Integer money.** Amounts are stored as integers in minor units with an explicit currency. Expenses, income and transfers are never summed together.
- **Local-first storage.** SQLite on device, IndexedDB on the web. The app is fully functional without a network connection or a server.
- **One codebase, two layouts.** Responsive layouts are built with shared components in `src/ui/` rather than separate platform screens.
- **Zero running cost.** No paid APIs or services. Every external service has a free tier and a manual fallback.

## Privacy and security

- **No sign-up.** Data lives on the device by default.
- **Encrypted backups.** Backups are exported as encrypted JSON files that stay under your control.
- **Optional sync.** The self-hosted sync server stores only AES-256-GCM encrypted envelopes. The recovery key never leaves your devices. See the [backend README](backend/README.md).
- **Synthetic data only.** This repository contains no real financial data. Real exports belong in `personal-data/`, which is git-ignored.

## Development

```bash
cd frontend
pnpm exec tsc --noEmit   # type check
pnpm test                # test suite
pnpm build:web           # static web export to dist/
```

Screenshots at 390 px and 1280 px are generated from the demo profile with `scripts/screenshots.cjs`. Detailed instructions, including native builds and release, are in the [frontend README](frontend/README.md).

The **Quadra CI** workflow runs only when started by hand (`gh workflow run quadra-ci.yml --ref <branch>`, add `-f native=true` for the Android and iOS builds). Follow the [local release checks](project-docs/personal-finance-manager/RILASCIO.md#riprodurre-i-controlli) and the [homelab deployment guide](project-docs/personal-finance-manager/HOMELAB.md) to verify and publish from a local checkout.

Contributors and coding agents should start with [AGENTS.md](AGENTS.md). Project documentation is written in Italian.

## Roadmap

Work follows an ordered queue in the [implementation plan](project-docs/personal-finance-manager/PIANO_IMPLEMENTAZIONE.md#coda-dal-13-dicembre-2026).

- [x] **P1** Feature parity with 1Money and complete visual redesign
- [x] **P2, P4, P6** Upcoming payments, sync status, starter categories, data-protection guide, WCAG 2.1 AA accessibility
- [x] **P7-01** App lock with Face ID or passcode
- [x] **P7** Split transactions across categories, tag analysis, weekly summary, natural-language entry *(code complete; pending real-device verification)*
- [x] **P3** Native iOS: Apple Pay capture, Shortcuts and Siri, widgets, Liquid Glass tabs, TestFlight *(code complete; pending owner signing and real-device verification)*
- [x] **P6** Self-hosted web app, per-member accounts, key rotation and recovery, release pipeline *(code complete; pending first `v*` release tag)*
- [x] **P5** Android: Material 3 tabs, ML Kit OCR, widgets, shortcuts, Quick Settings tile, Share target, local signing and `/android-download` *(code complete; pending owner signing and real-device verification)*
- [x] **P8** Shared household spaces and live security prices *(code complete; pending real-device verification)*
