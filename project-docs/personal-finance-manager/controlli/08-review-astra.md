# Quadra review

## Summary at the Phase 1 baseline

The Web build, type check, 264 frontend tests and Chromium release journey passed at `2ce6d42`.<br>
The largest risk is a silent currency change across devices. A €12.99 charge became ¥1,299.<br>
Two offline balance checks can double a correction even when both devices report the same real balance.<br>
Overlapping imports can post a second debit, both locally and after sync.<br>
I recommend addressing these three risks first. No application changes were made.

## Findings

Paths start at `frontend/src/`. Abbreviations in the table are **L** for `features/local-ledger`, **S** for `features/sync`, **A** for `features/accounts`, **I** for `features/insights` and **D** for `domain/ledger`. S means one focused change, M means several related paths, L means a reconciliation policy and integration work. Verification refers to the observed behavior. A model reproduction does not establish native UI behavior.

| ID | Severity | Area | File:line | What happens (steps to reproduce) | Proposed fix | Estimated cost | Verified? | Status |
|---|---|---|---|---|---|---|---|---|
| S-01 | High | Sync, currency | S/merge.ts:132, L/archive.ts:647 | Share an empty EUR investment account. Offline, A changes it to JPY and B records a €12.99 valuation and a €12.99 monthly charge. Merge and restore succeed. Both amounts are now 1,299 JPY. Each local operation alone is valid. | Compare currency changes with dependent writes on the opposite branch before merging. Require review for newly attached amounts in the old currency, including goals. Test both merge directions. | L | yes: SQLite merge and restore | fixed in #83 |
| S-02 | High | Sync, balances | L/archive.ts:1502, S/merge.ts:136 | From a shared zero balance, both devices use Bilancio to declare €100 on the same day as an adjustment. Each creates its own IDs. The restored balance is €200. | Detect concurrent reconciliations of the same account and date. Coalesce only equivalent checks against the same starting balance, otherwise ask for review. Preserve unrelated deposits. | L | yes: SQLite, two balanceAccount calls and restore | fixed in #83 |
| S-03 | High | Sync, imports | S/merge.ts:6, L/archive.ts:956 | Start with one shared account. Import the same €10 expense offline on each device, with a final newline on only one CSV. Different file hashes and movement IDs survive the merge. One account ends at −€20. | Compare newly recorded import fingerprints across independent batches. Surface overlaps before committing the combined archive. Preserve legitimate identical purchases. | L | yes: merged SQLite balance −2,000 cents | fixed in #83 |
| D-01 | High | Categories, budgets | L/archive.ts:480, D/planning.ts:53 | Set an ongoing €100 food limit in January and €50 café limit from February. Merge food into café. The dialog promises to sum limits. February shows €50 instead of €150 because only identical start months are combined. | Split the timelines at every start and end month, sum active limits per currency, coalesce adjacent equal intervals and write atomically. | M | yes: SQLite and budgetsForMonth returned 5,000 cents | fixed in #83 |
| I-01 | High | 1Money | L/archive.ts:106, features/import-one-money/preview.ts:162 | Import a €10 expense with secondary fields 10.00 and EUR. Re-export the same row with both optional fields blank. Preview finds zero overlaps, confirmation writes another expense. | Compare the posting amount for non-transfers even if secondary metadata differs. Keep both transfer legs. Support stored fingerprints from older imports and allow explicit acceptance. | M | yes: prepareImport and confirmImport | fixed in #83 |
| S-04 | High | Local attachments | L/archive.ts:1122,1613 | A saves a receipt draft with a local photo. B confirms the synced draft. On A the sync replacement deletes the draft photo and the new movement has none. Local confirmation would retain it. | During sync, transfer the local attachment to the confirmed or matched movement before pruning old owners. Never include the photo in the payload. | M | yes: receiptPhoto returned undefined for both owners after applySyncCheckpoint | fixed in #83 |
| N-01 | High | Net worth | D/investments.ts:51,150, A/totals.ts:68 | An investment account with only a €5 fee and no valuation gives a total of −€5, investments €0 and liquidity −€5 even with no liquid account. The series allows negatives before the first valuation while the summary floors them. | Apply one valuation rule to both series and summary. Calculate liquidity from liquid accounts and test the identity across dates. | M | yes: netWorth with a synthetic snapshot | fixed in #83 |
| S-05 | Medium | Sync, budgets | S/merge.ts:114, L/backup.ts:312 | Independently create the same expense category on two devices. Only the local copy has a budget. Name adoption rewrites category_id but leaves the old category in the composite budget ID. Validation stops sync. | Rebuild the budget ID after remapping. Check collisions before indexing rows so differing limits cannot silently overwrite one another. | M | yes: merge raised an invariant conflict | fixed in #83 |
| S-06 | Medium | Sync, drafts | S/merge.ts:52,128 | Share a pending receipt and confirm it offline on both devices with the same previously absent category. Both create the same expense but different category IDs. De-duplication runs before name adoption and reports a payment_drafts conflict. | Canonicalize references before checking expense equivalence. Retain the guards for different details and linked movements. | M | yes: two resolveDraft calls and merge | fixed in #83 |
| S-07 | Medium | Sync, interest | S/merge.ts:121, D/preferences.ts:17 | Create the same income category on two devices. A marks it and a second category as interest. After adopting B’s ID, the stored list still contains A’s deleted ID. Income from it stops counting. | Remap each interest_categories member, remove duplicates and restrict scalar remaps to the relevant preference keys. | S | yes: merged IDs s,c with preference l,c | fixed in #83 |
| D-02 | Medium | Category merge | L/archive.ts:462,505 | Record €5 in an interest category. Merge that category into another income category. The preference still points to the deleted source. Interest received falls from €5 to zero. | Explain the effect when flags differ, let the user choose the resulting classification and update the preference in the same transaction. | M | yes: SQLite and interestReceived | fixed in #83 |
| N-02 | Medium | Exchange rates | A/totals.ts:49, A/investments-screen.tsx:97 | With EUR selected and no USD quote, value a zero-balance USD investment at $175. The missing-rate list is empty. With $100 paid it reports $100 excluded. The account itself correctly shows $175. | Use the as-of valuation for missing investments and dated balances for cash. Disclose incomplete totals on both screens. | M | yes: netWorth returned [] and then $100 | fixed in #83 |
| N-03 | Medium | Accounts breakdown | A/accounts-screen.tsx:445 | Create Titoli demo with zero paid and a €175 valuation. The desktop headline includes €175 but the allocation card omits the account entirely. It reads ledger balances, including future postings. | Share dated, converted per-account values with the headline. Use them for slices, debt rows and shares. | M | yes: [desktop](08-screenshot/desktop-light__accounts.png) | fixed in #83 |
| N-04 | Medium | Investment history | A/account-detail.tsx:78 | Record valuations in January and December without any cash postings. In December All covers only 30 days. January’s value becomes the initial level and its date cannot be reached in the chart. | Include the account’s earliest valuation when deriving the range, and distinguish dates before any observation from observed zeroes. | S | yes: range expression and investmentValueSeries repro | fixed in #83 |
| N-05 | Medium | Analysis | I/analysis-screen.tsx:43, L/use-local-snapshot.ts:49 | Open Analysis in two tabs. Create a €2,400 overall budget in B and return to A. A still offers Create budget. Reloading A reveals €2,400. The separate budget read depends only on archive identity and navigation focus. | Refresh planning on archive revision changes, guard stale results and show a retry state when planning fails. | M | yes: Chromium [A](08-screenshot/desktop_budget_stale.png) and [B](08-screenshot/desktop_budget_saved.png) | fixed in #83 |
| R-01 | Medium | Receipt review | features/receipts/parser.ts:43, app/movement.tsx:219 | Parse four lines Bar, Currency USD, Coffee 4.00, TOTAL 4.00. The parser rates 400 as high confidence. With a EUR account available the form treats that as €4 and considers the total checked. | Detect explicit foreign currency evidence before assigning EUR. Require currency and amount confirmation if unsupported or ambiguous. | M | yes: parser repro and form trace, OCR engine bypassed | fixed in #83 |
| N-06 | Medium | Investment allocation | A/investments-screen.tsx:194 | With €100 invested and −€50 liquidity the center reads 200% while the ring renders only positive assets. At −€100 liquidity the same full ring reads 0%. | Use a single denominator for the ring and label, show liabilities separately and omit an undefined net percentage. | S | yes: formula repro | fixed in #83 |
| CI-01 | Medium | Dependency validation | frontend/package.json:7–41 | After a frozen install, pnpm exec expo install --check rejects eight versions. Both Linux runs stop before backend and sync checks. | With owner approval, align SDK dependencies and lockfile together, including frozen App Intents. Revalidate Web and sync. | M | yes: [A](https://github.com/viganogabriele/personal-finance-manager/actions/runs/48992633511) and [B](https://github.com/viganogabriele/personal-finance-manager/actions/runs/48993147194) | open |
| N-07 | Low | Accounts | A/accounts-screen.tsx:317 | Start the month at zero and add €100. The nonzero change displays +0% because the zero denominator falls back to zero. | Display the absolute change or a new-balance label when the opening balance is zero. | S | yes: formula repro | fixed in #83 |
| N-08 | Low | Movement chart | I/movement-list.ts:204 | Use a January 1926 to December 2026 range with a December 2026 expense. The final bucket is December 2025. The 1,200-month loop stops before the requested end, then takes the last 24 of that prefix. | Walk backward from the requested end for at most 24 months and reverse once. | S | yes: flowBars repro | fixed in #83 |
| U-01 | Low | Accessibility | A/account-detail.tsx:202,474 | Open an account at 390 px. The chart range controls have a 30-point hit height and no extra hit area. DESIGN requires 44. | Keep the visual pill, enlarge the surrounding press target and check that adjacent targets do not overlap. | S | yes: [phone](08-screenshot/mobile__accounts__Conto_Corrente.png) and style trace | fixed in #84 |

## UX improvements

These are optional product changes. References point to [DESIGN.md](../DESIGN.md).

| ID | Screen and evidence | Suggested improvement | Design principle | Status |
|---|---|---|---|---|
| UX-01 | [Movements, phone](08-screenshot/mobile_movements.png) | Label the second currency block with its ISO code. Two sets of three figures are hard to distinguish when currencies share a symbol. | Amount and hierarchy | fixed in #84 |
| UX-02 | [Forecast, desktop](08-screenshot/desktop-light_forecast.png) | Offer Add due date in the empty right panel so the next step stays beside the empty schedule. Use the same action as the calendar. | EmptyState and desktop layout | fixed in #84 |
| UX-03 | [Sync, desktop](08-screenshot/desktop_sync.png) | Put joining an existing archive and preparing the first device in adjacent cards with a short explanation of who needs each. | Desktop grid and progressive disclosure | fixed in #84 |
| UX-04 | [Investments, desktop](08-screenshot/desktop__investments.png) | Show “<1%” for small positive shares. The visible €175 investment currently rounds to 0% of the portfolio. | Chart and precise figures | fixed in #84 |
| UX-05 | [Receipt, phone Web](08-screenshot/mobile-light_receipt.png) | Lead with choosing a file on touch devices. Keep drag and drop as the desktop instruction. | One primary action and device-specific layout | fixed in #84 |
| UX-06 | [Account detail, phone](08-screenshot/mobile__investments_Titoli_demo.png) | Distinguish the first valuation from the zero baseline. One recorded value of €175 produces a 30-day average of €5.83 with 29 inferred zeroes. Show the observation interval. | Charts with real data and clear periods | fixed in #84 |

## Merged PR review

The links preserve the original titles on GitHub. Titles below are shortened English translations. “Yes” means the stated implementation is present in the diff and supported by current code, tests or captures. “Partly” indicates an outstanding behavior, superseded scope or a device-only check. IDs relate to the behavior under review and do not necessarily identify the commit that introduced it.

| PR | Title | What it claimed | Verified? | Regressions or leftovers |
|---|---|---|---|---|
| [#53](https://github.com/viganogabriele/personal-finance-manager/pull/53) | V2-01 design system | Shared tokens, themes, tab bar and section registry | partly | Both themes and navigation visible. Native blur and safe areas remain open. |
| [#54](https://github.com/viganogabriele/personal-finance-manager/pull/54) | V2-02 picker and components | Shared mobile sheet, desktop popover and controls | partly | Web flows pass. Native keyboard, drag and focus need device checks. |
| [#55](https://github.com/viganogabriele/personal-finance-manager/pull/55) | V2-03 Categories | Home grid, chart, persisted colors and category actions | partly | Color migration and grid present. D-01 affects the merge action. |
| [#56](https://github.com/viganogabriele/personal-finance-manager/pull/56) | V2-04 expense entry | Account/category selection, date chips, split and keypad | yes | Split saved in both viewports. Desktop decimal styling deferred here was addressed in #65. |
| [#57](https://github.com/viganogabriele/personal-finance-manager/pull/57) | V2-05 Movements | Scrollable filters, grouped days and row actions | partly | Grouped rows plus a side detail now replace the proposed full table. N-08 affects later monthly bars. |
| [#58](https://github.com/viganogabriele/personal-finance-manager/pull/58) | V2-06 Analysis | Period comparisons, spending curve and budgets | partly | Later KPI layout supersedes the gradients. N-05. |
| [#59](https://github.com/viganogabriele/personal-finance-manager/pull/59) | V2-08 Accounts | Converted total, missing rates, grouping and detailed history | partly | Later investment data exposes N-02, N-04 and N-07. U-01. |
| [#60](https://github.com/viganogabriele/personal-finance-manager/pull/60) | V2-07 Commitments | Summary, person detail, loans, subscriptions and empty states | yes | Confirmed a €42 receivable through the person link. Later redesign reduced the empty shortcuts. |
| [#61](https://github.com/viganogabriele/personal-finance-manager/pull/61) | V2-09 states and polish | Loading placeholders, retry and destructive confirmations | partly | Release journey exercises confirmations. Planning errors bypass archive retry in N-05. |
| [#62](https://github.com/viganogabriele/personal-finance-manager/pull/62) | V2-10 investment placeholder | Preference, navigation and segment | yes | Placeholder superseded by #71. Segment visible after account creation. |
| [#63](https://github.com/viganogabriele/personal-finance-manager/pull/63) | V2-11 receipts and drafts | Local OCR, draft review, local photos, v19 compatibility | partly | S-04, S-06 and R-01. Local confirmation and remote confirmation differ. |
| [#64](https://github.com/viganogabriele/personal-finance-manager/pull/64) | V2-13 functional fixes | Eleven fixes for filters, refunds, defaults, edits and balances | yes | Regression suite passes. Previously documented exceptions below. |
| [#65](https://github.com/viganogabriele/personal-finance-manager/pull/65) | V2-12 remaining polish | Desktop decimals, density, forecast dates and compact headers | partly | Current forecast crosses into January correctly. Native header and input behavior remain open. |
| [#66](https://github.com/viganogabriele/personal-finance-manager/pull/66) | V2-11 Apple Vision | Local recognition through a native module | partly | Adapter tests pass. No native build or real camera verification. |
| [#67](https://github.com/viganogabriele/personal-finance-manager/pull/67) | I0 investment plan | Data model, valuation rules and staged implementation | yes | Documentation only. |
| [#68](https://github.com/viganogabriele/personal-finance-manager/pull/68) | I1 investment account type | Account kind, grouping and backup round trip | yes | Tested account survives restore. Separate section now owns enabled investments. |
| [#69](https://github.com/viganogabriele/personal-finance-manager/pull/69) | I2 maturity and valuation data | Appended migration, v20 backup, v19 restore, sync keys | partly | Round trips pass. S-01 crosses the account and valuation tables. |
| [#70](https://github.com/viganogabriele/personal-finance-manager/pull/70) | I3 net worth | Separate liquidity and investment values, exclude investments from forecast | partly | Forecast exclusion present. N-01 and N-02. |
| [#71](https://github.com/viganogabriele/personal-finance-manager/pull/71) | I4 investment overview | Portfolio, gross gain, history and allocation | partly | Populated views captured. N-02 and N-06. |
| [#72](https://github.com/viganogabriele/personal-finance-manager/pull/72) | I5 valuation editor | Keypad, date, gain preview and account fields | yes | Creation and sheet verified. Atomicity subsequently improved in #81. |
| [#73](https://github.com/viganogabriele/personal-finance-manager/pull/73) | I6 investment detail | Valuations, maturity, deposits and withdrawals | partly | N-04. The detail can omit earlier valuation dates from All. |
| [#74](https://github.com/viganogabriele/personal-finance-manager/pull/74) | I7 interest | Income category flags and annual receipts | partly | D-02 and S-07. The stored selection does not follow all ID changes. |
| [#75](https://github.com/viganogabriele/personal-finance-manager/pull/75) | Expo SDK 58 patches | Patch-level dependency and lockfile updates | yes | Frozen install and Web build succeeded on the newer #82 dependency set. |
| [#76](https://github.com/viganogabriele/personal-finance-manager/pull/76) | Logic and backend review | Contributions, forecast, quote order, CSV variants, arithmetic and operation fingerprints | partly | Covered paths pass. I-01 remains outside the delimiter fix. PostgreSQL was not run here. |
| [#77](https://github.com/viganogabriele/personal-finance-manager/pull/77) | UX, shared period and drag | Shared period, caching, overlays, responsive layouts and sorting | partly | N-05 and N-08. Native scrolling and cache performance remain unmeasured. |
| [#78](https://github.com/viganogabriele/personal-finance-manager/pull/78) | Period navigation | Reset day filter, preserve week links and open full history | yes | Cross-year and invalid-date tests pass. Account link requests all movements. N-04 concerns chart extent separately. |
| [#79](https://github.com/viganogabriele/personal-finance-manager/pull/79) | Retry Web artifact download | One delayed retry and cleanup on failure | partly | Conditional retry present. Frozen workflow inspected only. |
| [#80](https://github.com/viganogabriele/personal-finance-manager/pull/80) | Desktop redesign | Allocation chart, period panel, account currency, history and keyboard behavior | partly | N-03, N-04, N-07 and U-01. Do not double-count #78 and #79 in this diff. |
| [#81](https://github.com/viganogabriele/personal-finance-manager/pull/81) | Functional audit fixes | Atomic investment writes, currency guards, projected spend, interest and annual costs | partly | Local guard works. S-01 bypasses it across devices. N-02 concerns the excluded amount, separate from the corrected account row. |
| [#82](https://github.com/viganogabriele/personal-finance-manager/pull/82) | Preserve synced archives | Canonical backups, same-name adoption, linked deletion, drafts and decimal import | partly | S-01 through S-07 and I-01. The ordinary same-name case passes. Dependent records still need coverage. |

### Review evidence and limits

- Retrieved 30 descriptions and diffs through GitHub CLI. A full-file and hunk scan covered 360 distinct paths and 1,572 hunks. Compared each file inventory with the corresponding merge against its first parent. No missing paths or newly added TODO, FIXME or skipped-test markers surfaced. I used automated full-diff scans and targeted manual reading of changed logic, tests and current callers. I did not manually read every line of the larger mixed diffs.
- #76 changes the expected CSV acceptance set. #77 replaces month-only tests with period tests and removes expectations for retired observation types. #80 updates palette expectations. #81 changes invalid calculator input from silently stripped to editable and cuts interest off at today. #82 replaces two foreign-key rejection expectations with successful deletion and dependent-state checks. I found no evidence of a test simply being disabled to pass.
- The most useful missing tests are independent offline edits from one common backup (S-01 to S-07), interval merging and preference cleanup (D-01, D-02), optional secondary CSV fields (I-01), negative and unpriced investment values (N-01 to N-04), and cross-tab budget refresh (N-05). Keep the existing distinct-purchase, different-draft and protected-payment cases as controls.
- A frozen dependency install, one frontend type check, one frontend test run (264 passed, zero skipped), Web export and one Chromium release end-to-end run passed. The SQLite probes used in-memory databases. Minimal one-account databases from schema versions 1 through 24 upgraded to 25 and round-tripped. The version number of the portable backup is independent of SQLite's version.
- Sync probes invoked the actual merge, checkpoint and restore paths locally. Backend review covered sealed writes, receipt replay, revision checks and pairing. Client review covered authenticated archive/revision context, retry and merge. No live server, native build, device or GitHub workflow was used. No new cryptographic defect was established.
- The repository tests for direct Intl and locale formatting, amount parsing and literal English translations pass. TabList remains directly inside Tabs. Dynamic labels and native rendering still require device verification. I found no additional reproducible issue in the 30-day projection or the tested month, leap-day and year boundaries.

## Already known

- [06, unresolved rows](06-bug-funzionali.md) documents the unused month-start preference, uncategorized bulk filter and future-dated balance convention. The account editor now filters through today. The account detail still reads the full balance.
- [07, coverage](07-audit-funzionale.md) records the WebKit multi-tab limitation and pending iPhone verification. N-05 was reproduced separately in Chromium.
- [03](03-import-1money.md) and [04](04-regole-repo.md) describe historical decimal and Hermes checks. Current tests cover the previously reported literal-key and formatting cases. [V2 audit](../ridisegno-v2/AUDIT.md) tracks earlier screen defects including AGG-10, MOV-08 and DET-03. These are not new findings.

## To check on a real iPhone

1. In Expo Go, cold-start and resume across midnight and a month boundary. Check the five tab positions, safe areas, blur, long names, reduced motion and VoiceOver in both themes.
2. Enter, duplicate and split expenses with the Italian and English keyboards, including JPY and KWD. Check sheet focus, date picker, dismissal, destructive dialogs and Undo.
3. Drag categories and accounts while scrolling. Inspect charts by touch. Follow a week from Analysis to Movements across New Year and return to the original period.
4. Check camera and gallery permissions, manual review, attachment retention and offline reconnection. Apple Vision requires a separately authorized native build and cannot be verified in Expo Go.
5. Check native SQLite refresh after sync, account currency warnings, default-account readability, valuation entry, interest, backup restore and conflict recovery with two synthetic devices.

## Screenshot index

The [capture directory](08-screenshot/) contains 108 PNGs. The base matrix covers 22 routes, excluding the two layout files. The extra states cover a populated portfolio, investment detail, valuation form and Accounts after adding the investment. Four desktop comparison images show N-05. The repository script imported the synthetic demo CSV. Temporary harness copies added a €42 split with Marta and a €175 valuation for Titoli demo, then followed the real links. No harness changes are in the repository. The taller Accounts captures include the allocation card. A reference quote arrived during one capture, so the USD conversion differs between independent sessions. Compare amounts within the same capture.

| Screen or state | 390 dark | 390 light | 1280 dark | 1280 light |
|---|---|---|---|---|
| Categories home | [View](08-screenshot/mobile_.png) | [View](08-screenshot/mobile-light_.png) | [View](08-screenshot/desktop_.png) | [View](08-screenshot/desktop-light_.png) |
| Accounts with investment | [View](08-screenshot/mobile__accounts.png) | [View](08-screenshot/mobile-light__accounts.png) | [View](08-screenshot/desktop__accounts.png) | [View](08-screenshot/desktop-light__accounts.png) |
| Account detail | [View](08-screenshot/mobile__accounts__Conto_Corrente.png) | [View](08-screenshot/mobile-light__accounts__Conto_Corrente.png) | [View](08-screenshot/desktop__accounts__Conto_Corrente.png) | [View](08-screenshot/desktop-light__accounts__Conto_Corrente.png) |
| Person detail | [View](08-screenshot/mobile__commitments_Marta.png) | [View](08-screenshot/mobile-light__commitments_Marta.png) | [View](08-screenshot/desktop__commitments_Marta.png) | [View](08-screenshot/desktop-light__commitments_Marta.png) |
| Portfolio with data | [View](08-screenshot/mobile__investments.png) | [View](08-screenshot/mobile-light__investments.png) | [View](08-screenshot/desktop__investments.png) | [View](08-screenshot/desktop-light__investments.png) |
| Investment detail | [View](08-screenshot/mobile__investments_Titoli_demo.png) | [View](08-screenshot/mobile-light__investments_Titoli_demo.png) | [View](08-screenshot/desktop__investments_Titoli_demo.png) | [View](08-screenshot/desktop-light__investments_Titoli_demo.png) |
| Update value | [View](08-screenshot/mobile__investments_Titoli_demo__Aggiorna_valore.png) | [View](08-screenshot/mobile-light__investments_Titoli_demo__Aggiorna_valore.png) | [View](08-screenshot/desktop__investments_Titoli_demo__Aggiorna_valore.png) | [View](08-screenshot/desktop-light__investments_Titoli_demo__Aggiorna_valore.png) |
| Accounts | [View](08-screenshot/mobile_accounts.png) | [View](08-screenshot/mobile-light_accounts.png) | [View](08-screenshot/desktop_accounts.png) | [View](08-screenshot/desktop-light_accounts.png) |
| Analysis | [View](08-screenshot/mobile_analysis.png) | [View](08-screenshot/mobile-light_analysis.png) | [View](08-screenshot/desktop_analysis.png) | [View](08-screenshot/desktop-light_analysis.png) |
| Archive | [View](08-screenshot/mobile_archive.png) | [View](08-screenshot/mobile-light_archive.png) | [View](08-screenshot/desktop_archive.png) | [View](08-screenshot/desktop-light_archive.png) |
| Categories | [View](08-screenshot/mobile_categories.png) | [View](08-screenshot/mobile-light_categories.png) | [View](08-screenshot/desktop_categories.png) | [View](08-screenshot/desktop-light_categories.png) |
| Commitments | [View](08-screenshot/mobile_commitments.png) | [View](08-screenshot/mobile-light_commitments.png) | [View](08-screenshot/desktop_commitments.png) | [View](08-screenshot/desktop-light_commitments.png) |
| Debts | [View](08-screenshot/mobile_debts.png) | [View](08-screenshot/mobile-light_debts.png) | [View](08-screenshot/desktop_debts.png) | [View](08-screenshot/desktop-light_debts.png) |
| Drafts | [View](08-screenshot/mobile_drafts.png) | [View](08-screenshot/mobile-light_drafts.png) | [View](08-screenshot/desktop_drafts.png) | [View](08-screenshot/desktop-light_drafts.png) |
| Forecast | [View](08-screenshot/mobile_forecast.png) | [View](08-screenshot/mobile-light_forecast.png) | [View](08-screenshot/desktop_forecast.png) | [View](08-screenshot/desktop-light_forecast.png) |
| Import | [View](08-screenshot/mobile_import.png) | [View](08-screenshot/mobile-light_import.png) | [View](08-screenshot/desktop_import.png) | [View](08-screenshot/desktop-light_import.png) |
| Investments empty | [View](08-screenshot/mobile_investments.png) | [View](08-screenshot/mobile-light_investments.png) | [View](08-screenshot/desktop_investments.png) | [View](08-screenshot/desktop-light_investments.png) |
| New expense | [View](08-screenshot/mobile_movement.png) | [View](08-screenshot/mobile-light_movement.png) | [View](08-screenshot/desktop_movement.png) | [View](08-screenshot/desktop-light_movement.png) |
| Movements | [View](08-screenshot/mobile_movements.png) | [View](08-screenshot/mobile-light_movements.png) | [View](08-screenshot/desktop_movements.png) | [View](08-screenshot/desktop-light_movements.png) |
| People | [View](08-screenshot/mobile_people.png) | [View](08-screenshot/mobile-light_people.png) | [View](08-screenshot/desktop_people.png) | [View](08-screenshot/desktop-light_people.png) |
| Plan | [View](08-screenshot/mobile_plan.png) | [View](08-screenshot/mobile-light_plan.png) | [View](08-screenshot/desktop_plan.png) | [View](08-screenshot/desktop-light_plan.png) |
| Receipt | [View](08-screenshot/mobile_receipt.png) | [View](08-screenshot/mobile-light_receipt.png) | [View](08-screenshot/desktop_receipt.png) | [View](08-screenshot/desktop-light_receipt.png) |
| Reimbursements | [View](08-screenshot/mobile_reimbursements.png) | [View](08-screenshot/mobile-light_reimbursements.png) | [View](08-screenshot/desktop_reimbursements.png) | [View](08-screenshot/desktop-light_reimbursements.png) |
| Settings | [View](08-screenshot/mobile_settings.png) | [View](08-screenshot/mobile-light_settings.png) | [View](08-screenshot/desktop_settings.png) | [View](08-screenshot/desktop-light_settings.png) |
| Subscriptions | [View](08-screenshot/mobile_subscriptions.png) | [View](08-screenshot/mobile-light_subscriptions.png) | [View](08-screenshot/desktop_subscriptions.png) | [View](08-screenshot/desktop-light_subscriptions.png) |
| Sync | [View](08-screenshot/mobile_sync.png) | [View](08-screenshot/mobile-light_sync.png) | [View](08-screenshot/desktop_sync.png) | [View](08-screenshot/desktop-light_sync.png) |
| Budget saved | — | — | [View](08-screenshot/desktop_budget_saved.png) | [View](08-screenshot/desktop-light_budget_saved.png) |
| Budget stale | — | — | [View](08-screenshot/desktop_budget_stale.png) | [View](08-screenshot/desktop-light_budget_stale.png) |

## Phase 2 verification

[PR A evidence](08-after-a/) includes 52 synthetic Web captures. The two desktop budget views show the writing tab and the other open tab after saving €2,400. The category merge views show the explicit choice when the two income categories disagree. The €175 portfolio is a separate synthetic scenario. The receipt captures show entry to the flow. Foreign currency handling is covered by parser tests.

The fixes preserve incompatible offline changes for review. In particular, overlapping imports and competing adjustments can require manual reconciliation. The budget merge regression now expects €110 in December because the €60 recurring limit continues alongside €50. No SQLite migration or backup format change was needed. TypeScript, Web export and the Chromium release journey passed locally. The real-iPhone checklist above remains outstanding.

[PR B evidence](08-after-b/) covers seven views in both themes at 390 and 1280 px. In the [phone detail](08-after-b/mobile__investments_Titoli_demo.png), one €175 valuation now produces a €175 average over one observed day. The [desktop schedule](08-after-b/desktop_forecast.png) has one Add action beside the empty list. The [desktop sync screen](08-after-b/desktop-light_sync.png) keeps both setup paths visible. The account period tabs measured 44 × 44 CSS pixels after navigation settled. These are Web measurements. Physical-device touch and VoiceOver still need verification.

### Local results and CI-01

All 26 fix snapshots passed TypeScript and the frontend suite. The last runs passed 284 tests on A and 286 on B with no skips. Both Web exports and Chromium release journeys passed. Both Linux workflows failed at the same Expo version check on unchanged manifests. The workflow ran once per branch. No native build ran.

| Package | Installed | Expected by Expo |
| --- | --- | --- |
| @expo/ui | 58.1.1 | ~58.1.2 |
| expo | 58.1.2 | ~58.1.3 |
| expo-app-intents | 0.5.21 | ~0.5.22 |
| expo-camera | 58.0.14 | ~58.0.15 |
| expo-file-system | 58.0.17 | ~58.0.18 |
| expo-router | 58.0.35 | ~58.1.0 |
| expo-sqlite | 58.0.18 | ~58.0.19 |
| react-native | 0.88.1 | 0.88.2 |
