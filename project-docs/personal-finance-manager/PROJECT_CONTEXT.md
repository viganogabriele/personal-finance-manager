# Personal Finance Manager - Project Context

## Goal

Build a personal finance manager to replace 1Money after moving from Android to iPhone.

Platform priority:

1. iOS: primary target and daily driver.
2. Web: second target for easier data entry, review, and analysis.
3. Android: third target for cross-platform completeness and future users.

Frontend stack:

- Expo.
- React Native.
- React Native Web.
- Expo Router.
- TypeScript when the project is ready for it.

The product should be developed iOS-first, while avoiding choices that unnecessarily break Web or Android.

## Learning Context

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
- amounts and currencies;
- multi-currency transfers;
- notes containing commas;
- malformed or extra rows reported without crashing;
- duplicate detection.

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

Budgets and debts stay in the long-term roadmap but should not block the first personal MVP.

## Suggested MVP Order

1. Understand the data model.
2. Keep and evolve anonymous fixtures.
3. Design the CSV parser.
4. Build iOS-first basic screens.
5. Save data locally.
6. Import 1Money CSV.
7. Show accounts, balances, and timeline.
8. Add fast manual transaction entry.
9. Add backup/export.
10. Discuss backend and sync.

## Backend Direction

Backend is not decided.

Discuss after the local model is clear:

- local data model;
- sync requirements;
- local-only mode;
- E2E encryption tradeoffs;
- custom Node/Postgres vs Supabase vs local-first sync solutions.

Guiding principle:

The client must work offline. The backend is a sync hub, not the core daily experience.
