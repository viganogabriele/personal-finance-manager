# Istruzioni per gli agenti — Quadra

Quadra è l'app personale che sostituisce **1Money** dopo il passaggio da Android a iPhone. Il proprietario la usa ogni giorno per registrare spese e leggere saldi. Questo file prevale su qualunque altro documento della repo quando c'è un conflitto di priorità.

## Regola numero uno: prima la parità con 1Money, con un'interfaccia bella

Lavora **solo** sulla fase attiva del [piano](project-docs/personal-finance-manager/PIANO_IMPLEMENTAZIONE.md). Oggi la fase attiva è **P1 — Parità 1Money su iPhone e desktop**, riaperta il 2 dicembre 2026 con il [ridisegno](project-docs/personal-finance-manager/RIDISEGNO.md) dell'interfaccia. Dal 3 dicembre 2026 la coda attiva è l'**Area V · Ridisegno v2** (direzione A, vedi [ridisegno-v2](project-docs/personal-finance-manager/ridisegno-v2/README.md)): [DESIGN.md](project-docs/personal-finance-manager/DESIGN.md) descrive la direzione A, in tema scuro e chiaro. Ogni consegna deve rendere l'app più utile o più piacevole da usare per una persona reale, in modo visibile su una schermata.

Il proprietario ha sbloccato il 2 dicembre 2026, **solo per le voci F e S della coda**, audit, sincronizzazione e logica di previsione, da fare senza toccare le schermate in `src/ui/` e `src/app/` (ci lavora il redesign). Sono **congelati** fino alla fine di P1 (solo correzioni di bug che rompono la build o i dati):

- homelab e rotazione chiavi (la sincronizzazione cifrata e il backend sono sbloccati il 2 dicembre 2026, vedi voci S del piano);
- Wallet / App Intents / Comandi Rapidi;
- pipeline di rilascio, EAS, TestFlight, firma Android, CI nuova;
- scenari di previsione oltre alla voce S2 del piano (la logica della previsione è sbloccata);
- nuovi smoke test di infrastruttura.

Se pensi che serva toccare uno di questi punti, fermati e chiedi al proprietario.

## iPhone e desktop vanno di pari passo

Ogni schermata nuova o modificata deve funzionare **sia su iPhone (Expo Go) sia sul Web desktop** nella stessa consegna. Android arriva per ultimo.

- Mobile: larghezza 390 px, barra delle tab flottante in basso.
- Desktop (≥ 1024 px): barra laterale a sinistra e contenuto su più colonne. Una colonna da telefono centrata in mezzo allo schermo **non** è un layout desktop accettabile.
- Usa `useWindowDimensions` / i componenti di layout in `frontend/src/ui/` invece di duplicare schermate `.web.tsx`, salvo API davvero diverse.

## Design

Segui [DESIGN.md](project-docs/personal-finance-manager/DESIGN.md): tema scuro (principale) e chiaro, card arrotondate, cifre grandi con decimali attenuati, icone e colori per categoria, grafici veri. Usa sempre i token e i componenti di `frontend/src/ui/`. Non inventare colori, raggi o spaziature nelle schermate. Niente schermate fatte di soli link testuali, campi data da scrivere a mano (`AAAA-MM-GG`) o pulsanti senza gerarchia.

## Cosa fare adesso

Prendi la **prima voce aperta della "Coda per gli agenti"** nel [piano](project-docs/personal-finance-manager/PIANO_IMPLEMENTAZIONE.md#coda-per-gli-agenti). Una voce per PR. Il 3 dicembre 2026 il proprietario ha autorizzato anche l'**Area I · Investimenti** (voci I0–I7, in ordine, una per PR): vale come una voce della coda; i prezzi da internet e i broker restano congelati. Non inventare voci nuove e non saltare avanti: se la coda è vuota, fermati e chiedi al proprietario.

## Definizione di "fatto"

Tutti i controlli sotto girano **in locale** (nessuna build EAS, nessun costo): `tsc` e test richiedono secondi, l'export Web circa un minuto.

1. Sempre: `pnpm exec tsc --noEmit` e `pnpm test` in `frontend/`.
2. Se hai toccato schermate: `pnpm build:web`, poi **guarda** le schermate toccate a 390 px e 1280 px, in tema scuro e chiaro (`THEME=light`), con dati sintetici e confrontale con DESIGN.md. Usa lo script della repo (dentro `frontend/`):
   ```bash
   QUADRA_PLAYWRIGHT_PATH=<cartella>/node_modules/playwright node scripts/screenshots.cjs /tmp/quadra-shots "/,/movements,/analysis"
   ```
   Importa da solo un CSV sintetico con date recenti (`scripts/demo-data.mjs`). Playwright si installa una volta in una cartella temporanea come in [RILASCIO.md](project-docs/personal-finance-manager/RILASCIO.md#riprodurre-i-controlli).
3. Una volta prima di aprire la PR (non a ogni modifica): il test end-to-end dalla radice con Playwright temporaneo, `QUADRA_PLAYWRIGHT_PATH=<cartella>/node_modules/playwright node .github/scripts/test-web-release.cjs chromium`.
4. La PR elenca la voce chiusa, gli screenshot e cosa resta da verificare su iPhone reale.

**Non fare build native né EAS** (sono congelate). La CI di GitHub **non parte da sola sulle PR**: puoi pushare quando vuoi, senza costi. Avviala tu **una volta**, quando la voce è pronta o quando devi verificare qualcosa che in locale non puoi (per esempio il test del sync, che richiede Docker):
```bash
gh workflow run quadra-ci.yml --ref <tuo-ramo>      # controlli Linux, circa 5 minuti
```
Poi controlla l'esito con `gh run list --branch <tuo-ramo>`. Non usare `-f native=true`: le build Android e iOS costano molto e le avvia solo il proprietario. Se la CI fallisce, correggi in locale e rilancia solo quando sei sicuro: ogni lancio consuma minuti.

Non aggiungere test di infrastruttura per dimostrare una feature di interfaccia: mostra lo screenshot.

## Regole che evitano regressioni

- **Etichette e test end-to-end.** `.github/scripts/test-web-release.cjs` e `.github/scripts/test-sync-web.mjs` cercano i pulsanti per nome. Se cambi un'etichetta, un percorso o un campo, aggiorna questi script nella stessa PR. Aggiornarli è obbligatorio, non è "nuova infrastruttura".
- **Schema e backup.** Ogni cambio allo schema SQLite è una nuova migrazione in coda a `schema.ts` (mai modificare quelle esistenti). Se la tabella è nel backup, aggiorna `backupColumns`, alza la versione in `serializeBackup`, accetta le versioni precedenti in `readBackupTables` e aggiungi un test che ripristina un backup della versione precedente.
- **Importi.** Leggi ciò che l'utente scrive con `normalizeAmountInput` (`src/ui/format.ts`), mai con `replace(',', '.')`: in inglese il punto è il separatore decimale.
- **Compatibilità con l'iPhone (Hermes).** Expo Go su iPhone ha un `Intl` incompleto (manca `formatToParts`, e le date sono limitate): ciò che funziona sul Web può crashare lì. Per importi e date usa solo `src/ui/format.ts` e mai `Intl.*` direttamente. In `components/app-tabs.tsx` `<TabList>` deve restare figlio diretto di `<Tabs>`: se lo avvolgi in una `View` su iPhone le tab spariscono.
- **Testi.** Le stringhe sono in italiano dentro `t('…')`; aggiungi la traduzione inglese in `src/i18n/messages.ts`.

## Dati e privacy

Solo dati sintetici in test, fixture, screenshot e PR. Gli export reali stanno in `personal-data/` (ignorata da Git) e non vanno mai copiati altrove.

## Tecnica

- Frontend: Expo SDK 58, Expo Router, TypeScript in `frontend/`. Leggi `frontend/AGENTS.md` prima di usare API Expo.
- Il registro (`src/domain/ledger`, `src/features/local-ledger`) è solido: riusalo, non riscriverlo. Gli importi sono interi in unità minori con valuta esplicita.
- Rispondi in italiano al proprietario, con frasi semplici.
