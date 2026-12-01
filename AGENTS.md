# Istruzioni per gli agenti — Quadra

Quadra è l'app personale che sostituisce **1Money** dopo il passaggio da Android a iPhone. Il proprietario la usa ogni giorno per registrare spese e leggere saldi. Questo file prevale su qualunque altro documento della repo quando c'è un conflitto di priorità.

## Regola numero uno: prima la parità con 1Money, con un'interfaccia bella

Lavora **solo** sulla fase attiva del [piano](project-docs/personal-finance-manager/PIANO_IMPLEMENTAZIONE.md). Oggi la fase attiva è **P1 — Parità 1Money su iPhone e desktop**. Ogni consegna deve rendere l'app più utile o più piacevole da usare per una persona reale, in modo visibile su una schermata.

Sono **congelati** fino alla fine di P1 (solo correzioni di bug che rompono la build o i dati):

- sincronizzazione cifrata, backend, PowerSync, homelab, rotazione chiavi;
- Wallet / App Intents / Comandi Rapidi;
- pipeline di rilascio, EAS, TestFlight, firma Android, CI nuova;
- previsione e scenari oltre a quello che esiste;
- nuovi smoke test di infrastruttura.

Se pensi che serva toccare uno di questi punti, fermati e chiedi al proprietario.

## iPhone e desktop vanno di pari passo

Ogni schermata nuova o modificata deve funzionare **sia su iPhone (Expo Go) sia sul Web desktop** nella stessa consegna. Android arriva per ultimo.

- Mobile: larghezza 390 px, barra delle tab flottante in basso.
- Desktop (≥ 1024 px): barra laterale a sinistra e contenuto su più colonne. Una colonna da telefono centrata in mezzo allo schermo **non** è un layout desktop accettabile.
- Usa `useWindowDimensions` / i componenti di layout in `frontend/src/ui/` invece di duplicare schermate `.web.tsx`, salvo API davvero diverse.

## Design

Segui [DESIGN.md](project-docs/personal-finance-manager/DESIGN.md): tema scuro, card arrotondate, cifre grandi con decimali attenuati, icone e colori per categoria, grafici veri. Usa sempre i token e i componenti di `frontend/src/ui/`. Non inventare colori, raggi o spaziature nelle schermate. Niente schermate fatte di soli link testuali, campi data da scrivere a mano (`AAAA-MM-GG`) o pulsanti senza gerarchia.

## Definizione di "fatto"

Una consegna è chiusa quando:

1. `pnpm exec tsc --noEmit` e `pnpm test` passano in `frontend/`;
2. `pnpm build:web` funziona;
3. hai **guardato** le schermate toccate a 390 px e a 1280 px con dati sintetici (screenshot da Playwright o dal browser) e le hai confrontate con DESIGN.md;
4. la PR elenca la voce della checklist P1 chiusa, gli screenshot e cosa resta da verificare su iPhone reale.

Non aggiungere test di infrastruttura per dimostrare una feature di interfaccia: mostra lo screenshot.

## Dati e privacy

Solo dati sintetici in test, fixture, screenshot e PR. Gli export reali stanno in `personal-data/` (ignorata da Git) e non vanno mai copiati altrove.

## Tecnica

- Frontend: Expo SDK 58, Expo Router, TypeScript in `frontend/`. Leggi `frontend/AGENTS.md` prima di usare API Expo.
- Il registro (`src/domain/ledger`, `src/features/local-ledger`) è solido: riusalo, non riscriverlo. Gli importi sono interi in unità minori con valuta esplicita.
- Rispondi in italiano al proprietario, con frasi semplici.
