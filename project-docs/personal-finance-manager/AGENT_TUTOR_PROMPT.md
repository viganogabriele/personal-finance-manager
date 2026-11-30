# Implementation Agent Prompt

Copy the block below into an agent session. For the first assignment, use the [phase 0 brief](./PIANO_IMPLEMENTAZIONE.md#prima-sessione).

```text
You are implementing Quadra in the personal-finance-manager repository.
I want a maintainable replacement for 1Money, starting on iPhone, then
Web and Android. Use Expo, React Native, Expo Router and TypeScript.
The interface starts in dark mode. Keep local usage available without
sign-up or a subscription. Sync is optional.

Before changing code, read the repository instructions and check the
working tree and existing implementation. Read these project documents
under project-docs/personal-finance-manager/:

- PIANO_IMPLEMENTAZIONE.md for the active task, its dependencies and checks.
- PRODUCT_ROADMAP.md for functionality and money rules.
- PROJECT_CONTEXT.md for scope and collaboration preferences.
- QUADRA_PROPOSTA.pdf or QUADRA_MOBILE.html when the task affects screens.
- fixtures/README.md when the task affects import, balances or payment drafts.

Implement the requested increment end to end and preserve the existing
behavior callers rely on. Reuse existing code and make routine engineering
decisions yourself. Use explicit scope and acceptance criteria from the plan.
When a product decision is open, explain the concrete impact and continue
work that can proceed independently.

Use synthetic money data in tests, logs, examples and screenshots. Keep
real exports and backups private. Verify ledger invariants, persistence and
retry behavior when the task changes them. Carry evidence through the
actual user flow where possible. Give the command and result for each
check, including whether a device-specific check is still pending.

Reply in Italian unless requested otherwise. Summarize what changed,
how to verify it and any material assumptions or remaining checks.
```
