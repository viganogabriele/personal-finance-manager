# Personal Finance Manager - Project Context

## Goal

Build a personal finance manager to replace 1Money after moving from Android to iPhone.

The [November 2026 roadmap](./PRODUCT_ROADMAP.md) has the proposed release order and technical decisions to validate. The [competitive research](./COMPETITIVE_RESEARCH.md) records the sources and why they matter.

Platform priority:

1. iOS: primary target and daily driver.
2. Web: second target for easier data entry, review, and analysis.
3. Android: third target for cross-platform completeness and future users.

Frontend stack:

- Expo.
- React Native.
- React Native Web.
- Expo Router.
- TypeScript, already configured in the starter.

The checked-in project is an Expo SDK 57 starter. SDK 58 is the proposed upgrade before building the app. The backend is a package skeleton.

Develop iOS first and deliver the shared product on iOS, Web, and Android. Keep a local mode usable without sign-up or a subscription and plan optional sync for a shared archive. Share the ledger, draft review and categorization logic across platforms. Keep the dark-first Quadra design original.

## Payment capture and categorization

- On iPhone, test a user-configured Shortcuts Transaction automation calling a Swift App Intent in a native build. Record supported events as local drafts with provenance. Confirm on a real iPhone which cards, fields, online payments and device states are supported.
- Manual entry and CSV imports serve all platforms. Drafts can be reviewed across platforms when sync is enabled. Confirming or matching a draft must account for the purchase exactly once.
- Use local merchant rules first. An optional classifier can suggest an existing category ID or abstain. Keep account, money fields, duplicate matching and ledger writes outside the classifier. Prefer on-device processing. External processing requires opt-in and minimal inputs.

## Development Mode

The user has chosen agent-led implementation. Use the [product proposal](./QUADRA_PROPOSTA.pdf) to agree scope, then implement and verify one usable increment at a time. The material below records the earlier tutoring approach.

## Previous Learning Context

Current knowledge:

- HTML.
- CSS.
- JavaScript in progress.

To learn through the project:

- React.
- React Native.
- Expo.
- State management.
- Styling, likely NativeWind/Tailwind when useful.
- Local persistence.
- CSV parsing.
- Backend.
- Auth.
- Offline/online sync.
- Deployment and app publishing.

Method:

- No vibe-coding.
- The assistant should act as a tutor.
- Explain concepts before implementation.
- Use small steps.
- Ask the user to write code when useful.
- Keep generated code limited and explained.
- Distinguish learning prototypes from production code.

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

## Suggested MVP Order

1. Align the starter with Expo SDK 58 and verify the baseline.
2. Verify the data model by checking spend, income and transfers with synthetic inputs.
3. Write and test the CSV parser and derived balances using only synthetic inputs.
4. Save movements atomically in SQLite and build a preview, import report and undo.
5. Show accounts, balances, timeline and basic reconciliation on iPhone.
6. Verify export and restore, including a portable encrypted backup before regular use with real data.
7. Add fast offline transaction entry and measure it on iPhone.
8. Complete the 1Money baseline and the agreed reimbursement workflow.
9. Add Wallet capture and review after validating the intent on iPhone. Reuse the review flow for Web and Android. Prototype sync after the local workflows are reliable.

## Backend Direction

The backend choice follows the local MVP. Compare custom Node/Postgres with a PowerSync/Postgres prototype. Supabase can provide Postgres and auth. Validate persistence, write semantics and conflict handling on iOS and the Web, and decide on the sync encryption model before committing to a service.

Discuss after the local model is clear:

- local data model;
- sync requirements;
- local-only mode;
- E2E encryption tradeoffs;
- custom Node/Postgres vs Supabase vs local-first sync solutions.

Guiding principle:

The client works offline and keeps a local-only mode available. The sync backend is optional for daily use.
