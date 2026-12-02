# Piano di implementazione di Quadra

Aggiornato il 1 dicembre 2026. Sostituisce la versione per fasi 0 → 1.0 del 30 novembre, che si trova nella cronologia Git.

## Perché questo piano è cambiato

Il piano precedente metteva la parità con 1Money (fase 0.2) prima di Wallet, sync e rilascio. Gli agenti hanno fatto il contrario: sync cifrato, homelab, App Intent, EAS e decine di smoke test sono pronti, mentre l'app che si usa ogni giorno era ancora una lista di link e moduli. Da qui in avanti l'ordine è vincolante e ogni consegna deve migliorare qualcosa che il proprietario **vede e usa**. Le regole operative sono in [AGENTS.md](../../AGENTS.md).

## Stato al 1 dicembre 2026

**Fatto e da riusare** (PR #3 e #4):

- Registro locale SQLite (iPhone) e SQLite su IndexedDB (Web), con migrazioni, revisioni e test di dominio.
- Spese, entrate, trasferimenti anche tra valute; saldo iniziale e riconciliazione.
- Import CSV 1Money con anteprima, doppioni, annullamento; export CSV; backup cifrato e ripristino.
- Valute ISO qualsiasi con decimali corretti e cambi BCE/Frankfurter con data e fonte.
- Budget mensile per categoria, obiettivi di risparmio, rimborsi "Da ricevere", debiti "Da pagare" e "Prestiti concessi", abbonamenti.
- Dalla PR #5: design system, navigazione Home · Movimenti · Analisi · Conti (barra laterale su desktop), inserimento rapido, dettaglio conto, categorie con icone e colori. Vedi l'avanzamento sotto.

**Congelato fino alla fine di P1** (esiste, non si estende): sync cifrato e backend, Wallet/App Intents, previsione e calendario, EAS/TestFlight/APK, CI e smoke test di rilascio.

**Cosa manca davvero per sostituire 1Money**: aspetto curato e coerente, categorie con icone e colori gestibili, inserimento rapido con tastierino e griglia categorie, selettore di data e periodo, ciambella per categoria, budget leggibili, layout desktop vero, schermate senza moduli grezzi.

## P1 — Parità 1Money su iPhone e desktop (fase attiva)

Ogni voce è una consegna piccola, chiusa con screenshot a 390 px e 1280 px. L'ordine conta: le prime tre sono fondamenta per le altre.

### Avanzamento (ramo `feat/p1-design-ui`, 1 dicembre 2026)

| Voce | Stato | Cosa manca |
| --- | --- | --- |
| P1.1 Design system | Fatto | — |
| P1.2 Navigazione | Fatto | Prova su iPhone reale (Expo Go). Su desktop la barra laterale è presente in tutte le schermate. |
| P1.3 Categorie | Fatto su Web | Unione e archiviazione disponibili. Resta la prova su iPhone con Expo Go. |
| P1.4 Inserimento rapido | Fatto, da misurare | Cronometrare 20 spese su iPhone. |
| P1.5 Home | Fatto | — |
| P1.6 Movimenti | Fatto su Web | Dettaglio a destra su desktop e selettore del periodo. Resta la prova del periodo in Expo Go su iPhone. |
| P1.7 Analisi | Fatto su Web | Il selettore Spesa lorda / Quota personale aggiorna totali, categorie e andamento. Le fette e le righe delle categorie aprono i movimenti con lo stesso criterio. Collaudo in Expo Go nel giro finale su iPhone. |
| P1.8 Budget | Fatto | — |
| P1.9 Conti | Fatto su Web | Riordino manuale dentro i gruppi, salvato sul singolo dispositivo (sul Web, nel browser), e mini grafico del saldo degli ultimi sette giorni. Resta la prova in Expo Go su iPhone. |
| P1.10 Schermate secondarie | Fatto su Web | Debiti, Abbonamenti, Obiettivi e valute, Import, Da ricevere, Backup ed export, Previsione e Da rivedere ridisegnati. Impostazioni verificate a 390 e 1280 px, con Importa e Backup nella prima scheda. Restano i collaudi su iPhone con Expo Go. |
| P1.11 Prova personale | Da fare | Importare il proprio export 1Money e usare Quadra al posto di 1Money per due settimane. |

### Coda per gli agenti

Lavora in quest'ordine, una voce per PR. Ogni voce segue la definizione di "fatto" di [AGENTS.md](../../AGENTS.md). Il proprietario ha rimandato tutti i collaudi su iPhone reale alla fine. Nel frattempo proseguono i controlli Web.

1. **Import da 1Money (P1.10), collaudo su iPhone.** File → Anteprima → Esito, totali per conto, righe da rivedere, associazione delle colonne e conferma usano i componenti condivisi. Verificati su Web a 390 e 1280 px la fixture (12 movimenti, 7 conti, 0 salvati al reimport), l’associazione delle colonne e la scelta tra conti omonimi. Anche al reimport con conti omonimi le righe già registrate vengono saltate senza riproporre la scelta. Resta da ripetere la prova su iPhone con Expo Go.
2. **Da ricevere (P1.10), ridisegno verificato su Web.** Card per persona con residuo, quote con icona categoria e accredito con calendario e chip dei conti. Il caso della [roadmap](./PRODUCT_ROADMAP.md#rimborsi-personali) (60 €, quota 40 €, accredito 25 €) mostra 15 € da ricevere a 390 e 1280 px. Resta la prova in Expo Go su iPhone.
3. **Backup ed export (P1.10), ridisegno verificato su Web.** Card per esportazione CSV, backup cifrato, ripristino e importazioni con annullamento. Storico e modifica in blocco hanno intestazioni dedicate. Resta la prova in Expo Go su iPhone.
4. **Previsione e Da rivedere (P1.10), ridisegno verificato su Web.** Calendario per le date, importi con `Amount` e chip dei conti con icona. Verificati scadenza, scenario e conferma della bozza a 390 e 1280 px. Resta la prova in Expo Go su iPhone.
5. **Unione e archiviazione delle categorie (P1.3), verificato su Web.** L’unione sposta movimenti e budget e somma i limiti dello stesso mese e valuta. Le categorie archiviate si possono riattivare e restano nello storico. Gli archivi con sole categorie attive usano il formato v11. Prima di archiviare una categoria, aggiorna tutti i dispositivi che condividono l’archivio al lettore v12. Resta la prova in Expo Go su iPhone.
6. **Movimenti su desktop (P1.6), verificato su Web.** Pannello dettaglio a destra da 1024 px, con accesso all’editor. Il selettore offre giorno, settimana, mese, anno, intervallo e tutti i periodi. Resta la prova del selettore in Expo Go su iPhone.
7. **Rifiniture dalla prova personale (P1.11).** Il proprietario annota cosa non va mentre usa Quadra con i suoi dati; le voci entrano qui in cima alla coda.

Il proprietario ha autorizzato l’avvio di P2 con P1.11 ancora aperta. La prova personale e i collaudi iPhone restano da completare.

| # | Consegna | Accettazione |
| --- | --- | --- |
| P1.1 | **Sistema di design** in `frontend/src/ui/`: token di [DESIGN.md](./DESIGN.md), font Inter, `Screen`, `Card`, `CardHeader`, `Amount` (decimali attenuati), `Button`, `Chip`, `Segmented`, `ListRow`, `CategoryIcon`, `ProgressBar`. | Le schermate esistenti possono importarli. Una pagina di prova o screenshot mostra tutti i componenti in tema scuro. |
| P1.2 | **Navigazione responsive**: tab flottanti Home · Movimenti · Analisi · Conti + pulsante `+` su mobile; barra laterale su desktop ≥ 1024 px. Impostazioni e strumenti (import, backup, debiti, rimborsi, abbonamenti) raggiungibili da Altro/Impostazioni. | Le 4 aree si raggiungono in un tocco su iPhone e in un clic su desktop. A 1280 px il contenuto occupa la larghezza con la barra laterale. |
| P1.3 | **Categorie con icona e colore**: icona e colore proposti in automatico dal nome (es. "Spesa" → carrello), modificabili; schermata Categorie per creare, rinominare, cambiare icona/colore, unire e archiviare, separate per spese ed entrate. Le categorie importate da 1Money ricevono icona e colore. | Dopo l'import della fixture ogni categoria ha icona e colore visibili nelle liste. Rinomino una categoria e i movimenti la seguono. |
| P1.4 | **Inserimento rapido** secondo DESIGN.md: segmento tipo, importo grande con tastierino, griglia categorie, chip conto/data/nota, salva sempre visibile. Selettore di data vero. Stessa schermata per modificare e duplicare. | 20 spese di prova con mediana sotto 5 secondi su iPhone. Su desktop funziona tutto da tastiera (Invio salva). |
| P1.5 | **Home**: saldo totale nella valuta principale con decimali attenuati e variazione, card Entrate/Uscite del mese, grafico flusso di cassa, conti principali, ultimi movimenti con icona categoria. | Ogni numero apre i movimenti che lo compongono. Su desktop la Home è su 2–3 colonne. |
| P1.6 | **Movimenti**: lista raggruppata per giorno con totale del giorno, icona categoria, ricerca, filtri a chip (periodo, tipo, conto, categoria), selettore periodo (giorno/settimana/mese/anno/intervallo). Su desktop lista + pannello dettaglio. | Trovo una spesa per nota in 2 tocchi. Il totale filtrato corrisponde alla somma delle righe. |
| P1.7 | **Analisi**: periodo navigabile (‹ mese ›), ciambella spese per categoria con totale, lista categorie con % e importo, interruttore Spese/Entrate, andamento ultimi 6 mesi. | Toccando una fetta o una riga vedo i movimenti. Spese, entrate e trasferimenti non si sommano tra loro. |
| P1.8 | **Budget**: dentro Analisi o come sezione propria, limite mensile per categoria con barra colorata e residuo, creazione con selettore categoria e importo. | Una spesa da 25 € su un limite di 100 € mostra 75 € residui e barra al 25 %. |
| P1.9 | **Conti**: card per conto con saldo e mini grafico, raggruppati (liquidità, carte, risparmi, debiti), totale patrimonio; dettaglio conto con storico; creare, modificare, archiviare, riordinare. | Il totale coincide con la somma dei saldi convertiti con la fonte del cambio visibile. |
| P1.10 | **Rifinitura delle schermate secondarie** (debiti, rimborsi, abbonamenti, obiettivi, import, backup, impostazioni) con i componenti P1.1: niente più moduli grezzi. | Ogni schermata secondaria segue DESIGN.md a 390 e 1280 px. |
| P1.11 | **Prova personale**: il proprietario importa il proprio export 1Money (solo in locale), confronta i saldi e usa Quadra al posto di 1Money per due settimane. Gli agenti correggono ciò che emerge. | Saldi uguali a 1Money; lista dei problemi chiusa. |

## Dopo P1

P2 è attiva per la deroga sopra. Le fasi successive restano in attesa della chiusura di P1.11 e seguono quest’ordine.

1. **P2 — Ricorrenze e previsione nell’interfaccia nuova**, verificata su Web: calendario con scadenze selezionabili per giorno, prossimi pagamenti in Home collegati alla singola scadenza, grafico del saldo previsto a 30 giorni e confronto con lo scenario. Resta la prova in Expo Go su iPhone.
2. **P3 — Wallet su TestFlight**: build EAS e prova dell'App Intent su iPhone reale.
3. **P4 — Sync tra iPhone e Web del proprietario** sul backend già pronto, con stato visibile e recupero.
4. **P5 — Android** con la stessa suite e gli stessi dati sintetici.
5. **P6 — Rilascio alla famiglia** (onboarding, accessibilità, guida backup) secondo [RILASCIO.md](./RILASCIO.md).

Le idee di backlog (investimenti, OCR, banche italiane, condivisione) restano nella [roadmap](./PRODUCT_ROADMAP.md#idee-da-conservare-nel-backlog).

## Come chiudere una consegna

Nella PR indica la voce P1 chiusa, gli screenshot a 390 e 1280 px con dati sintetici, i comandi eseguiti (`tsc`, `pnpm test`, `pnpm build:web`) e cosa resta da provare su iPhone reale. Una PR = una voce, salvo voci piccole e collegate. Non mescolare lavoro su parti congelate.
