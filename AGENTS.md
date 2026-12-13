# Istruzioni per gli agenti — Quadra

Quadra è l'app personale che sostituisce **1Money** dopo il passaggio da Android a iPhone. Il proprietario la usa ogni giorno per registrare spese e leggere saldi. Questo file prevale su qualunque altro documento della repo quando c'è un conflitto di priorità.

## Regola numero uno: una voce alla volta, visibile e curata

Lavora sulla **coda del [piano](project-docs/personal-finance-manager/PIANO_IMPLEMENTAZIONE.md#coda-dal-13-dicembre-2026)**. P1 (parità con 1Money e [ridisegno v2](project-docs/personal-finance-manager/ridisegno-v2/README.md)) è chiusa lato agenti: resta il collaudo E2 del proprietario. Il **13 dicembre 2026** il proprietario ha **tolto tutti i congelamenti**: homelab, rotazione chiavi, Wallet, App Intents, Comandi Rapidi, widget, build native, EAS, TestFlight, Android, pipeline di rilascio, CI, scenari di previsione, prezzi da internet e import dal broker fanno parte del piano. Il collegamento alla banca e l'import CSV della banca restano fuori per scelta del proprietario (decisione DP3). [DESIGN.md](project-docs/personal-finance-manager/DESIGN.md) descrive la grafica, in tema scuro e chiaro. Ogni consegna deve rendere l'app più utile o più piacevole da usare per una persona reale.

Restano due vincoli che **non** sono congelamenti:

- **Gratis.** Nessun servizio, API o abbonamento a pagamento per far funzionare una funzione. Ogni servizio esterno deve avere un uso gratuito senza carta di credito e un ripiego manuale. Se una voce richiede di pagare qualcosa (un abbonamento o un'API a pagamento), fermati su quel passo e chiedi al proprietario: il resto della voce va avanti.
- **I dati veri restano del proprietario.** Solo dati sintetici in repo, test, screenshot e PR.

## iPhone e desktop vanno di pari passo

Ogni schermata nuova o modificata deve funzionare **sia su iPhone (Expo Go) sia sul Web desktop** nella stessa consegna. Android si aggiunge con la fase P5: dopo la voce P5-01 ogni schermata nuova va provata anche sull'APK Android.

- Mobile: larghezza 390 px, barra delle tab flottante in basso.
- Desktop (≥ 1024 px): barra laterale a sinistra e contenuto su più colonne. Una colonna da telefono centrata in mezzo allo schermo **non** è un layout desktop accettabile.
- Usa `useWindowDimensions` / i componenti di layout in `frontend/src/ui/` invece di duplicare schermate `.web.tsx`, salvo API davvero diverse.

## Design

Segui [DESIGN.md](project-docs/personal-finance-manager/DESIGN.md): tema scuro (principale) e chiaro, card arrotondate, cifre grandi con decimali attenuati, icone e colori per categoria, grafici veri. Usa sempre i token e i componenti di `frontend/src/ui/`. Non inventare colori, raggi o spaziature nelle schermate. Niente schermate fatte di soli link testuali, campi data da scrivere a mano (`AAAA-MM-GG`) o pulsanti senza gerarchia.

## Cosa fare adesso

Prendi la **prima voce aperta della [coda dal 13 dicembre 2026](project-docs/personal-finance-manager/PIANO_IMPLEMENTAZIONE.md#coda-dal-13-dicembre-2026)**, nell'ordine scritto lì. Una voce per PR. Non inventare voci nuove e non saltare avanti, salvo quando una voce è ferma su una decisione del proprietario: allora passa alla successiva e scrivilo nella PR. Se la coda è vuota, fermati e chiedi al proprietario.

## Definizione di "fatto"

I controlli sotto girano **in locale** (nessun costo): `tsc` e test richiedono secondi, l'export Web circa un minuto.

1. Sempre: `pnpm exec tsc --noEmit` e `pnpm test` in `frontend/`.
2. Se hai toccato schermate: `pnpm build:web`, poi **guarda** le schermate toccate a 390 px e 1280 px, in tema scuro e chiaro (`THEME=light`), con dati sintetici e confrontale con DESIGN.md. Usa lo script della repo (dentro `frontend/`):
   ```bash
   QUADRA_PLAYWRIGHT_PATH=<cartella>/node_modules/playwright node scripts/screenshots.cjs /tmp/quadra-shots "/,/movements,/analysis"
   ```
   Importa da solo un CSV sintetico con date recenti (`scripts/demo-data.mjs`). Playwright si installa una volta in una cartella temporanea come in [RILASCIO.md](project-docs/personal-finance-manager/RILASCIO.md#riprodurre-i-controlli).
3. Una volta prima di aprire la PR (non a ogni modifica): il test end-to-end dalla radice con Playwright temporaneo, `QUADRA_PLAYWRIGHT_PATH=<cartella>/node_modules/playwright node .github/scripts/test-web-release.cjs chromium`.
4. La PR elenca la voce chiusa, gli screenshot e cosa resta da verificare su iPhone reale.

La CI di GitHub **non parte da sola sulle PR**: puoi pushare quando vuoi, senza costi. Avviala tu **una volta**, quando la voce è pronta o quando devi verificare qualcosa che in locale non puoi (per esempio il test del sync, che richiede Docker):
```bash
gh workflow run quadra-ci.yml --ref <tuo-ramo>      # controlli Linux, circa 5 minuti
```
Poi controlla l'esito con `gh run list --branch <tuo-ramo>`. Se la CI fallisce, correggi in locale e rilancia solo quando sei sicuro: ogni lancio consuma minuti.

**Build native.** Sono permesse nelle voci che le richiedono (P3, P5 e le parti native di P7). Usa il piano gratuito di EAS o una build locale; `-f native=true` nella CI solo quando EAS non basta, perché le build iOS su macOS consumano minuti a tariffa maggiorata. Una build per voce, quando il codice è pronto, non a ogni modifica. Il proprietario ha l'Apple Developer Program: le build iOS si firmano con il suo account, e le credenziali le inserisce solo lui (mai nella repo).

Per una funzione di interfaccia la prova è lo screenshot, non un test di infrastruttura. I test di infrastruttura servono alle voci di infrastruttura (rilascio, homelab, sync).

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
