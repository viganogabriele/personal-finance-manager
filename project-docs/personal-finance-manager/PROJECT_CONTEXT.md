# Personal Finance Manager - Project Context

## Goal

Build a personal finance manager to replace 1Money after moving from Android to iPhone.

The [November 2026 roadmap](./PRODUCT_ROADMAP.md) has the proposed release order and technical decisions to validate. The [competitive research](./COMPETITIVE_RESEARCH.md) records the sources and why they matter.

Platform status:

1. **iOS**: primary target and daily driver (native Liquid Glass tabs, Face ID/Touch ID, Apple Vision OCR, Apple Pay capture, Siri and Shortcuts, WidgetKit).
2. **Web**: desktop multi-column layout and installable offline PWA (keyboard shortcuts, Tesseract.js OCR, 6-digit passcode).
3. **Android**: full native support (Material 3 tabs and FAB, ML Kit OCR, DayNight/Material You widgets, launcher shortcuts, Quick Settings tile, Share target, biometric lock with `FLAG_SECURE`, local signed APK distribution via `/android-download`).

Frontend stack:

- Expo.
- React Native.
- React Native Web.
- Expo Router.
- TypeScript, already configured in the starter.

The app runs on Expo SDK 58 with a tested local ledger, 1Money import, encrypted backup, optional self-hosted E2E-encrypted sync, shared household spaces, and live security prices. All planned phases (P1–P8) in the [implementation plan](./PIANO_IMPLEMENTAZIONE.md) are implemented in code for iOS, Android, and Web; remaining work consists of owner real-device testing, signing/provisioning, and the first `v*` release tag.

Deliver the shared product on iOS, Web, and Android. Keep a local mode usable without sign-up or a subscription and plan optional sync for a shared archive. Share the ledger, draft review and categorization logic across platforms. Follow [DESIGN.md](./DESIGN.md), derived from the Behance reference chosen by the owner.

## Payment capture and categorization

- On iPhone, test a user-configured Shortcuts Transaction automation calling a Swift App Intent in a native build. Record supported events as local drafts with provenance. Confirm on a real iPhone which cards, fields, online payments and device states are supported.
- Manual entry and CSV imports serve all platforms. Drafts can be reviewed across platforms when sync is enabled. Confirming or matching a draft must account for the purchase exactly once.
- Use local merchant rules first. An optional classifier can suggest an existing category ID or abstain. Keep account, money fields, duplicate matching and ledger writes outside the classifier. Prefer on-device processing. External processing requires opt-in and minimal inputs.

## Development Mode

The project owner has an Apple Developer account and no Mac. Use Expo Go on iPhone and the Web for routine previews. Use EAS cloud and TestFlight for the late iOS release candidate and for device-only checks such as the Wallet App Intent and standalone cold launch offline.

The user has chosen agent-led implementation and was unhappy that agents prioritised infrastructure (sync, Wallet, release) over the daily-use app and its look. Use the [implementation plan](./PIANO_IMPLEMENTAZIONE.md) to pick one visible P1 increment at a time and show screenshots at phone and desktop width. The [product proposal](./QUADRA_PROPOSTA.pdf) covers the experience and scope options. Explain design and engineering choices in plain Italian.

## Privacy

Real 1Money exports were inspected locally, then deleted.

Rules:

- `personal-data/` stays in `.gitignore`.
- Do not commit real financial data.
- Do not copy real transactions into docs, fixtures, prompts, examples, or replies.
- If real exports are recreated later, use them only locally and report only aggregate/anonymized structure.
- Use fake data in `project-docs/personal-finance-manager/fixtures/`.

## 1Money Import Target

Fake fixture:

- `project-docs/personal-finance-manager/fixtures/1money-sample-it.csv`

Italian CSV header:

```text
"DATA","TIPOLOGIA","DAL CONTO","AL CONTO/ALLA CATEGORIA","IMPORTO","VALUTA","IMPORTO 2","VALUTA 2","TAG","NOTE"
```

Importer should support:

- `Spesa`;
- `Entrata`;
- `Trasferimento`;
- `dd.MM.yyyy` dates;
- amounts and currencies on both sides of each source row;
- multi-currency transfers;
- notes containing commas;
- malformed or extra rows reported without crashing;
- repeat-import protection and review of uncertain matches;
- per-account deltas and explicit opening or reconciliation balances.

Actually used 1Money features:

- transaction tracking;
- accounts;
- categories;
- balances;
- notes;
- import/export.

Not used so far:

- budgets;
- debts.

The user has since confirmed that basic 1Money feature parity is the foundation. Include basic budgeting, savings, debts, reports and currency handling in the first complete iOS release. Start from the dark theme and include personal reimbursements with actual destination account and outstanding balance. Confirm the existing 1Money workaround with the user before finalizing the reimbursement workflow.

## Implementation Sequence

All phases in the [implementation plan](./PIANO_IMPLEMENTAZIONE.md) (P1 1Money parity and redesign, P2/P4/P6 platform polish and homelab sync, P3 native iOS, P5 native Android, P7 power features, and P8 shared spaces and live security prices) are implemented in code. Follow [AGENTS.md](../../AGENTS.md) for current verification checks, local builds, and remaining real-device/release steps.

## Backend Direction

The backend choice follows the local MVP. Compare custom Node/Postgres with a PowerSync/Postgres prototype. Supabase can provide Postgres and auth. Validate persistence, write semantics and conflict handling on iOS and the Web, and verify key storage, recovery, and rotation before committing to a service.

Hosting requirements confirmed by the user:

- The sync backend runs self-hosted on the user's homelab, with no paid services. Every component must have a free self-hostable edition: Postgres, a custom Node service, self-hosted Supabase, or the self-hosted PowerSync edition after checking its license.
- The server holds several users, starting with the user's family. Each user gets their own isolated archive, with separate authentication and authorization. Shared family spaces come later.
- Family sync requires end-to-end encryption with a user-held recovery key. Only authorized devices decrypt archive contents. Recovery requires the key and authorization to access the encrypted archive. The administrator still sees operational metadata.
- Reaching the homelab from phones and the Web needs HTTPS. The free options are a VPN such as Tailscale or WireGuard, or a free dynamic DNS name with Let's Encrypt.
- Free distribution is limited to the Web app (PWA) and an Android APK. Native iOS installs on family devices need the paid Apple Developer Program for TestFlight or the App Store. Without it, apps installed with a free Apple account expire after 7 days.

Discuss after the local model is clear:

- local data model;
- sync requirements;
- local-only mode;
- E2E encryption tradeoffs;
- custom Node/Postgres vs Supabase vs local-first sync solutions.

Guiding principle:

The client works offline and keeps a local-only mode available. The sync backend is optional for daily use.
