# Piano di implementazione di Quadra

Aggiornato il 3 dicembre 2026 (Area I · Investimenti). Sostituisce la versione per fasi 0 → 1.0 del 30 novembre, che si trova nella cronologia Git.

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

## P1 riaperta: ridisegno (2 dicembre 2026)

Il proprietario ha provato l'app: funziona e somiglia a 1Money, ma è scomoda e poco chiara (gerarchia, coerenza delle card, Impostazioni non sempre raggiungibili, pulsanti con scritte, aggiunta lenta, rimborsi e debiti nascosti). **P1 è riaperta** con una riprogettazione completa dell'interfaccia. Priorità, in ordine:

1. Parità di funzioni con 1Money e una grafica migliore.
2. Poi le altre funzioni (abbonamenti, Apple Pay, ecc.), che la proposta ha già messo al loro posto.

La proposta grafica è in [RIDISEGNO.md](./RIDISEGNO.md), con il prototipo [ridisegno/index.html](./ridisegno/index.html) e gli screenshot a 390 e 1280 px. Le regole visive nuove sono in [DESIGN.md](./DESIGN.md).

**P2 è in pausa** fino alla fine del ridisegno: la deroga che la rendeva attiva cade con la riapertura di P1. Le parti congelate restano congelate.

| Voce | Stato |
| --- | --- |
| R0 Proposta grafica (mappa, flussi, schermate, concorrenti, modifiche ai dati, errori trovati) | Approvata dal proprietario il 2 dicembre 2026 |
| Voci del ridisegno, una per PR, divise per aree parallele | In coda qui sotto |

## Ridisegno v2 (3 dicembre 2026)

Dopo il collaudo della prima versione del ridisegno, il proprietario ha chiesto un ridisegno più profondo. La proposta è in [ridisegno-v2/](./ridisegno-v2/README.md): audit, tre direzioni con prototipo, bozza di design, architettura e piano. Il **3 dicembre 2026** il proprietario ha scelto la **direzione A · Notte**, con le card a gradiente di B usate poco (solo Analisi e Conti) e C come riferimento per il dettaglio su desktop. Le voci sono nell'**Area V** in cima alla coda e hanno la precedenza su tutto il resto.

## P1 — Parità 1Money su iPhone e desktop (fase attiva, prima versione)

Ogni voce è una consegna piccola, chiusa con screenshot a 390 px e 1280 px. L'ordine conta: le prime tre sono fondamenta per le altre.

### Avanzamento della prima versione (storico, 1 dicembre 2026)

Le verifiche su iPhone e la prova personale indicate nella tabella sono sostituite dal collaudo E2 del ridisegno.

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

**Area V · Ridisegno v2 (attiva dal 3 dicembre 2026, in ordine)**

Dettaglio, accettazione e regole di ogni voce in [PIANO_RIDISEGNO_V2.md](./ridisegno-v2/PIANO_RIDISEGNO_V2.md); riferimento visivo la direzione A del [prototipo v2](./ridisegno-v2/index.html) e [DESIGN-v2.md](./ridisegno-v2/DESIGN-v2.md). Le voci vanno in ordine: V2-01 e V2-02 sono la base. Ogni voce chiude con screenshot a 390 e 1280 px in tema **scuro e chiaro**.

| # | Consegna | Stato |
| --- | --- | --- |
| V2-01 | Sistema di design v2, temi scuro/chiaro, tab bar con il `+` e registro delle sezioni | Fatta · #53 |
| V2-02 | Selettore unico e componenti di base | Fatta · #54 |
| V2-03 | Home Categorie | Fatta · #55 |
| V2-04 | Aggiunta spesa | Fatta · #56 |
| V2-05 | Movimenti | Fatta · #57 |
| V2-06 | Analisi | Fatta · #58 |
| V2-07 | Impegni | Fatta · #60 |
| V2-08 | Conti e dettaglio conto | Fatta · #59 |
| V2-09 | Stati, vuoti e rifiniture trasversali | Fatta · #61 |
| V2-10 | Investimenti (segnaposto, nessun modello dati) | Fatta · #62 |
| V2-11 | Scontrino | Parti 1 e 2 fatte · #63. Parte 3 iPhone implementata con Apple Vision, da verificare su iPhone reale con dev build. ML Kit per Android dopo P1. |
| V2-12 | Rifinitura difetti residui (AGG-10, MOV-08, PRV-05, IMPO-03, BAK-04, SYN-03 e nuovi difetti dall'audit di tutte le schermate, vedi [AUDIT.md](./ridisegno-v2/AUDIT.md)) | Fatta · #65 |
| V2-13 | Caccia ai bug di funzionamento ([elenco](./controlli/06-bug-funzionali.md)) | Fatta · #64 |

**Area I · Investimenti (autorizzata dal proprietario il 3 dicembre 2026, una voce per PR, in ordine)**

Il proprietario ha chiesto di registrare e consultare i propri investimenti (conto titoli, buono postale, deposito vincolato) e ha approvato modello e mockup il 3 dicembre 2026: [ARCHITETTURA.md](./ridisegno-v2/ARCHITETTURA.md#investimenti) e [mockup](./ridisegno-v2/investimenti/index.html). Questa autorizzazione **sblocca la migrazione** che V2-10 aveva lasciato in attesa. Restano congelati i prezzi da internet e il collegamento a un broker. Regole: **gratis** (nessun servizio a pagamento), importi interi in unità minori, nessun calcolo di tasse o interessi, valori sempre scritti "lordi", solo dati sintetici.

| # | Consegna | Accettazione | Stato |
| --- | --- | --- | --- |
| I0 | Documenti: Area I, modello degli Investimenti in `ARCHITETTURA.md`, mockup, decisioni. | Approvata dal proprietario. | Fatta · #67 |
| I1 | **Tipo di conto Investimenti** (`kind = 'investment'`): scelta in Nuovo conto, gruppo in Conti. | Un conto di investimento si crea, sopravvive a backup e ripristino e si distingue dagli altri. | Fatta · #68 |
| I2 | ⛁ **Valori e scadenze**: migrazione (`accounts.matures_on`, `accounts.maturity_minor`, `account_valuations`), backup versione 20, chiave di sync, funzioni di dominio (valore, guadagno lordo, tempo alla scadenza) e livello dati. | Test di dominio con numeri; ripristino di un backup versione 19; migrazione da database vecchio. | Fatta · #69 |
| I3 | **Patrimonio**: `netWorth` con Liquidità e Investimenti; i conti di investimento fuori dal chip Saldo e dalla previsione; cambi mancanti segnalati. | Test: totale = somma delle parti, con valuta estera e senza valutazioni. | Fatta · #70 |
| I4 | **Schermata Investimenti e Conti**: sostituisce il segnaposto (V2-10); Conti con le due parti, segmento e liste; Scadenze; desktop con colonna destra. | Screenshot come il mockup, a 390 e 1280 px, scuro e chiaro. | Fatta · #71 |
| I5 | **Aggiorna valore e Nuovo conto**: scheda con tastierino e guadagno lordo in anteprima; campi valore di oggi, data e cifra a scadenza. | Screenshot; importi letti con `normalizeAmountInput`. | Fatta · #72 |
| I6 | **Dettaglio del conto di investimento**: versato, "A scadenza", valori inseriti, versamenti, grafico; demo sintetica e script end-to-end. | Screenshot; `test-web-release.cjs` verde. | Fatta · #73 |
| I7 | **Interessi**: una categoria di entrata può contare come rendimento; "Interessi ricevuti quest'anno" in Investimenti. | Test di dominio; screenshot. | Fatta · #74 |

Collaudo su iPhone (Expo Go) e prova personale: li fa il proprietario in E2.

**Prima versione del ridisegno (2 dicembre 2026, quasi tutta fatta)**

**Voce autorizzata dal proprietario — Dati demo in un profilo separato, fatta su Web (PR #24).** Creare e ripristinare con un clic un database demo indipendente, popolato tramite import CSV 1Money sintetico, con indicatore visibile e uscita verso i dati personali. Escludere la demo da backup e sincronizzazione dei dati personali. Verificare su Web mobile e desktop e prevedere il collaudo su iPhone con Expo Go.

Ridisegno approvato il 2 dicembre 2026. Ogni voce è **una PR**, segue [RIDISEGNO.md](./RIDISEGNO.md) e [DESIGN.md](./DESIGN.md), e si confronta con la schermata corrispondente del [prototipo](./ridisegno/index.html) (gli screenshot di riferimento sono in [ridisegno/shots/](./ridisegno/shots/)). Vale la definizione di "fatto" di [AGENTS.md](../../AGENTS.md): screenshot a 390 e 1280 px, `tsc`, test, e gli script end-to-end aggiornati se cambiano etichette o percorsi.

**Come prendere una voce**

- Prima le due voci della **base** (R1, R2), in ordine. Finché non sono unite, nessun'altra voce parte.
- Dopo la base, le **aree A–E si fanno in parallelo**. Dentro un'area le voci vanno in ordine. Prendi la prima voce aperta di un'area che nessun altro sta facendo e scrivi nella PR quale voce chiudi.
- "Dipende da" indica voci di altre aree che devono essere già unite.
- **Migrazioni in parallelo.** Le voci con lo schema (segnate ⛁) aggiungono migrazioni in coda a `schema.ts` e toccano il backup. Due PR con migrazioni non si uniscono nello stesso momento: chi unisce per secondo aggiorna il ramo, mette la propria migrazione dopo quella appena unita, alza di nuovo la versione del backup e rilancia i test.
- Quando una voce è unita, segna "Fatta" nella colonna Stato con il numero della PR.

**Base comune (in ordine)**

| # | Consegna | Accettazione | Stato |
| --- | --- | --- | --- |
| R1 | **Navigazione e intestazione.** Cinque sezioni (Categorie, Conti, Movimenti, Analisi, Impegni) nella barra flottante con icona ed etichetta e nella barra laterale; "Nuova spesa" (tasto N) in cima alla barra laterale; "Da rivedere" con il numero e Impostazioni nell'intestazione di **ogni** pagina. Componenti nuovi in `src/ui/`: `IconButton` tondo 40, `ActionButton` rotondo con etichetta, `KpiTile` (altezza 96), `PersonAvatar`, `Sheet` (card dal basso su mobile, finestra al centro su desktop). Le schermate esistenti si spostano al loro posto nuovo (Debiti, Da ricevere, Abbonamenti dentro Impegni come elenco provvisorio; Budget e Previsione in Analisi; Import, Backup, Categorie in Impostazioni); "Altro"/Explore sparisce. Si apre su Categorie (all'inizio l'attuale griglia o schermata Categorie, ridisegnata in A1). | Da ogni pagina, a 390 e 1280 px, Impostazioni e Da rivedere sono a un tocco. Nessuna schermata esistente resta irraggiungibile. `<TabList>` resta figlio diretto di `<Tabs>`. Script end-to-end aggiornati. | Fatta · #20. Resta la prova su iPhone con Expo Go; Impegni è un elenco provvisorio (D1). |
| R2 | ⛁ **Preferenze e Impostazioni.** Tabella `preferences (key, value)` nel backup: conto predefinito, valuta principale, persona e quota predefinita del rimborso (tutto / metà / niente), giorno di inizio del mese, ultima categoria usata per tipo. Schermata Impostazioni come nel prototipo (Inserimento rapido, Organizza, Dati, App), con la riga **Profilo demo** collegata al lavoro dell'altro agente (se non è ancora pronto, la riga c'è ma è disattivata con "In arrivo"). Pagina **Persone** per creare e rinominare persone, con colore (⛁ `people.color`). | Le preferenze sopravvivono a backup e ripristino (test con backup della versione precedente). Impostazioni a 390 e 1280 px come gli screenshot `settings-*`. | Fatta · #21 |

**Area A · Aggiunta rapida e Categorie**

| # | Consegna | Accettazione | Dipende da | Stato |
| --- | --- | --- | --- | --- |
| A1 | ⛁ **Griglia delle categorie come prima pagina.** Quattro colonne su mobile, sei su desktop; ciambella del periodo al centro (2 × 2) con "Hai pagato" e "di tasca tua" ("Hai pagato" e "di tasca tua" come da C1); tocco sulla ciambella → categorie di entrata; periodo ("Novembre ▾") e filtro conto in alto; chip Saldo e Ti devono; casella "Nuova"; riordino delle caselle (⛁ `categories.sort_order`). Desktop: colonna laterale con saldo, Da confermare e ultimi movimenti. | Screenshot come `home-*` e `homeInc-390`. Gli importi delle caselle corrispondono ai movimenti del periodo; toccando un importo da Analisi si arriva agli stessi movimenti. | — | Fatta · #23; collaudo su iPhone in E2. |
| A2 | **Card di aggiunta senza scorrimento.** Riquadri "Dal conto" e "Categoria" (preimpostati da preferenze e casella toccata), importo grande con tastierino calcolatrice (`+ − × ÷`), un solo campo "Nota o #etichetta" (le parole con `#` vanno in `tag`; l'import 1Money unisce TAG e NOTE), chip data che apre il calendario dentro la card, Salva sempre visibile, avviso con Annulla. Su desktop finestra al centro, Invio salva, Esc chiude. Stessa card per modificare e duplicare. Il pulsante `+` apre la card con l'ultima categoria usata. | A 390 × 844 la card non scorre. Nessun pulsante Oggi / Ieri / Seleziona. Importi letti con `normalizeAmountInput`. Screenshot come `qa1`, `qa3`, `qaDate`, `home-dlg-1280`. | — | Fatta · #28; collaudo su iPhone in E2. |
| A3 | **Rimborso durante l'inserimento.** Chip "Qualcuno ti rimborsa?": un tocco applica persona e quota predefinite; riga verde con "di tasca tua"; "Cambia" apre "Chi ti rimborsa?" con più persone, Tutto / Metà / Importo e il riepilogo. Salva le quote in `reimbursement_shares`. | Una spesa con rimborso predefinito si registra con un solo tocco in più. Le quote non superano la spesa. Screenshot come `qa2`, `qaSplit`. | A2, R2 | Fatta · #30; collaudo su iPhone in E2. |

**Area B · Conti**

| # | Consegna | Accettazione | Dipende da | Stato |
| --- | --- | --- | --- | --- |
| B1 | ⛁ **Lista dei conti.** Colonne `kind`, `include_in_total`, `favorite`, `sort_order`, `description`, `icon`, `color` sui conti; l'ordine salvato oggi sul dispositivo passa nel database. Schermata: saldo totale (bianco, non verde) con andamento e "N conti fuori dal totale", conti in evidenza, tutti i conti; su desktop lista + dettaglio. | Il totale esclude i conti fuori dal totale e converte le valute con la fonte del cambio visibile. Ordine e preferiti sopravvivono a backup e ripristino. Screenshot come `accounts-*`. | — | Fatta · #22 |
| B2 | ⛁ **Nuovo conto, valute e cambio.** Pagina intera su mobile, finestra su desktop: icona, nome, tipo (Contanti, Conto, Carta, Risparmi), saldo attuale con tastierino, righe Valuta del conto (predefinita già scelta), Conta nel saldo totale, In evidenza, Descrizione. Selettore valute: predefinita, recenti con cambio, tutte le ISO 4217 con ricerca. Cambi BCE scaricati una volta al giorno all'apertura (Frankfurter come riserva), ultimo cambio con data se offline, cambio a mano per conto (⛁ fonte `manual` in `reference_rates`). Stessa pagina per Modifica. | Si crea un conto in USD e il totale lo converte indicando data e fonte. Nessuna scelta Attività/Passività in vista. Screenshot come `newAccount-*`, `currency-390`. | B1 | Fatta · #25 |
| B3 | **Dettaglio conto e Bilancio.** Saldo, grafico con periodo (1S, 1M, 6M, 1A), sei azioni rotonde (Ricarica, Preleva, Trasferisci, Bilancio, Modifica, Preferito), movimenti del conto. Bilancio: saldo vero, differenza, scelta tra spesa, entrata o correzione (`adjustment`). Dopo l'import da 1Money, Quadra propone il Bilancio per ogni conto importato. | Il Bilancio porta il saldo esattamente al valore scritto in tutti e tre i casi; la correzione non compare in Analisi. Screenshot come `accountDetail-390`, `balance-390`. Ricarica/Preleva da confermare con gli screenshot di 1Money del proprietario. | B2, A2 | Fatta · #32; Ricarica/Preleva/Trasferisci sono una proposta (card di trasferimento già compilata), da confermare; collaudo su iPhone in E2. |

**Area C · Movimenti e Analisi**

| # | Consegna | Accettazione | Dipende da | Stato |
| --- | --- | --- | --- | --- |
| C1 | **Calcoli dei rimborsi e Analisi.** Nel dominio: "Hai pagato", "Di tasca tua", "Restituiti", "In attesa" per periodo e per categoria, entrate senza i rimborsi; sostituiscono `personalCashFlowMovements` (si correggono gli errori 1 e 2 di RIDISEGNO.md; `treatment` resta nel database ma non si usa più). Schermata Riepilogo: due numeri, barra a tre colori, categorie "Di tasca tua / Tutto", ultimi 6 mesi. | Test di dominio con i casi: rimborso totale, parziale, più persone, spesa per altri, rimborso arrivato dopo su un altro conto, quota non ancora ricevuta. Con i dati del prototipo: 3.129,27 / 1.801,67 / 500,00 / 827,60. Screenshot come `analysis-*`. | — | Fatta · #27; collaudo su iPhone in E2. |
| C2 | **Movimenti.** Filtri a chip (periodo, tipo, conto, categoria, persona), ricerca, riepilogo con uscite, entrate, rimborsi e barre per giorno (tocco su un giorno = filtro), lista per giorno con la pillola dello stato del rimborso; desktop con dettaglio a destra (modifica, duplica, elimina, stato del rimborso). | Il totale filtrato corrisponde alla somma delle righe. Screenshot come `movements-*`. | C1 | Fatta · #34; la pillola mostra "da ricevere" (nessuna quota arrivata), "in attesa" (arrivata in parte) o "Restituito"; collaudo su iPhone in E2. |
| C3 | ⛁ **Budget ricorrente.** Un budget vale da un mese in poi finché non cambia; scheda Budget in Analisi con "ti restano", barre per categoria e nuovo budget; basato su "Di tasca tua". | Un budget creato a ottobre vale anche a novembre. I budget esistenti si conservano dopo la migrazione e il ripristino. Screenshot come `budget-390`. | C1 | Fatta · #36. Resta la prova su iPhone. |

**Area D · Persone, debiti e ricorrenti**

| # | Consegna | Accettazione | Dipende da | Stato |
| --- | --- | --- | --- | --- |
| D1 | **Sezione Impegni.** Quattro riquadri (Da ricevere, Prestiti fatti, Da pagare, Ricorrenti al mese), persone con quanto ti devono, quote aperte, prossimi addebiti; desktop su tre colonne. Riusa i dati di oggi (rimborsi, `personal_loans`, debiti, abbonamenti). Pagine vuote con spiegazione e pulsante per ogni voce. | I totali dei riquadri corrispondono alle liste. Screenshot come `commit-*`, `commitEmpty-390`. | R2 | Fatta · #29. Resta la prova su iPhone; calendario in D3. |
| D2 | **Pagina persona e rimborso ricevuto.** Pagina persona (quanto ti deve, quote aperte con barra, saldate, ultimi rimborsi, azioni Ha pagato · Prestito · Riepilogo). "Ha pagato": importo, conto, data; spunta le quote dalla più vecchia, modificabili; salva in `reimbursement_receipts`. Casella tratteggiata "Rimborso" tra le categorie di entrata. | Un rimborso di 500 € chiude le quote nell'ordine giusto e sale il saldo del conto scelto; le Entrate in Analisi non cambiano. Screenshot come `person-390`, `receive-390`. | D1, C1, A1 | Fatta · #35; collaudo su iPhone in E2. |
| D3 | ⛁ **Ricorrenti con calendario.** Elenco con prossima data, conto e costo al mese (gli annuali divisi per 12), calendario a due settimane su desktop, frequenze settimanale, trimestrale, annuale anche per le ricorrenze non abbonamento. Il calendario esistente di P2 si riusa. | Ogni frequenza genera le date giuste nei test di dominio. Screenshot come la colonna Ricorrenti di `commit-1280`. | D1 | Fatta · #37 |
| D4 | **Da rivedere.** Card di conferma per `payment_drafts`: negozio, importo, conto, categoria proposta da `merchant_rules`, Scarta · Modifica · Conferma, "Qualcuno ti rimborsa?". Banner in Categorie e riquadro "Da confermare" su desktop. Nessun lavoro su Wallet o App Intents (congelati). | Confermare una bozza crea la spesa e toglie il numero dal badge. Screenshot come `review-390` (senza la notifica, che è futura). | A1, A3 | Fatta · #39. Resta la prova su iPhone; il rimborso va provato con persone vere (la demo non ne ha). |

**Area F · Audit (sbloccata dal proprietario il 2 dicembre 2026, parallela al redesign)**

**Regole comuni delle aree F e S** (valgono per ogni voce; leggi anche [AGENTS.md](../../AGENTS.md)):

- Fai solo la voce che prendi. Una voce, un ramo, una PR su `main`. **Non unire la PR**: la unisce il coordinatore. Segna "Fatta · #N" nella colonna Stato nella stessa PR.
- Non toccare schermate, `src/ui/` né `src/app/`: ci lavora il redesign. Eccezione F3: nelle schermate cambia solo le chiamate non compatibili, senza cambi visivi.
- Le migrazioni SQLite vanno in coda a `schema.ts`, mai modificando quelle esistenti, con backup aggiornato come da AGENTS.md. Se c'è conflitto con `main`, aggiorna il ramo, rimetti la tua migrazione dopo l'ultima unita, rialza la versione del backup e rilancia i test.
- Controlli in locale: `pnpm exec tsc --noEmit` e `pnpm test` in `frontend/` (in `backend/` anche typecheck e test se lo tocchi).
- Niente EAS, build native, homelab, rotazione chiavi. La CI si lancia solo dove la voce lo dice, mai con `-f native=true`. Solo dati sintetici, mai `personal-data/`.
- La PR elenca cosa hai trovato o fatto e i comandi eseguiti. Ogni bug corretto ha un test che prima falliva.
- Ordine di unione: F1, F3 e S2 in qualsiasi ordine. F2 e S1 possono toccare migrazioni e backup: si uniscono **una alla volta**.


| # | Consegna | Accettazione | Stato |
| --- | --- | --- | --- |
| F1 | **Audit mirato di dominio e registro.** Importi, rimborsi, saldi, conversioni di valuta e arrotondamenti in `src/domain/ledger` e `src/features/local-ledger`; correzioni con test. Dettaglio: audit di `frontend/src/domain/ledger` e `frontend/src/features/local-ledger` su importi in unità minori, rimborsi, saldi, conversioni di valuta, arrotondamenti, Bilancio (`adjustment`) e ricorrenze. Ramo `fix/f1-audit-dominio`. | Ogni bug trovato ha un test che prima falliva. Elenco dei bug nella PR. | Fatta · #46 |
| F2 | **Audit import 1Money, migrazioni e backup.** Colonne anomale, date, doppioni, valute, righe vuote; migrazioni in sequenza; ripristino da ogni versione di backup precedente. Dettaglio: import in `frontend/src/features/import-one-money` e fixture; prova CSV sintetici difficili (colonne anomale, date varie, doppioni, valute, righe vuote, virgola e punto decimale, TAG+NOTE); migrazioni da database vecchio a nuovo; `serializeBackup` e `readBackupTables` con ripristino da ogni versione precedente. Ramo `fix/f2-audit-import-backup`. | Test con CSV sintetici difficili e backup di tutte le versioni. | Fatta · #50 |
| F3 | **Audit compatibilità Hermes (iPhone).** Cerca `Intl.*` diretto, `replace(',', '.')` sugli importi, API solo Web; sostituisci con `src/ui/format.ts` / `normalizeAmountInput`. Dettaglio: cerca in `frontend/src` `Intl.*`, `toLocaleString`, `toLocaleDateString`, `formatToParts`, `replace(',', '.')` sugli importi e API solo Web senza guardia; sostituisci con `src/ui/format.ts` e `normalizeAmountInput`. Se tocchi schermate lancia anche `pnpm build:web`. Aggiungi, se riesci, un controllo nei test esistenti (niente infrastruttura nuova). Ramo `fix/f3-hermes`. | Nessuna occorrenza residua fuori da `format.ts`; test dove possibile. | Fatta · #47 |

**Area S · Sync e previsione (sbloccata il 2 dicembre 2026, senza interfaccia nuova)**

| # | Consegna | Accettazione | Stato |
| --- | --- | --- | --- |
| S1 | **Sync tra Web e iPhone (P4), logica e backend.** Completa il sync cifrato sul backend esistente: stato (sincronizzato, in corso, errore), recupero dopo errore o dispositivo nuovo, conflitti. Solo livello dati e test (il test del sync usa Docker); l'interfaccia di stato la fa il redesign. Dettaglio: lavora su `backend/` e `frontend/src/features/sync`, riusa ciò che esiste. Esponi un hook o un'API di stato documentata per il redesign. Il test del sync richiede Docker: se non c'è in locale, lancia la CI **una volta sola** con `gh workflow run quadra-ci.yml --ref <ramo>` e leggi l'esito con `gh run list --branch <ramo>`. Se la CI è rossa per le patch Expo troppo recenti, segnalalo e non correggere Expo in questa PR. Ramo `feat/s1-sync`. | Due archivi sintetici convergono dopo modifiche concorrenti. Test del sync verdi. | Fatta · #51 |
| S2 | **Logica di previsione (P2).** Saldo previsto a 30 giorni dalle ricorrenze (D3) e confronto con uno scenario, nel dominio con test. Nessuna schermata. Dettaglio: funzioni pure nel dominio con test, riusando le ricorrenze della D3 e le conversioni di valuta esistenti; saldo per conto e totale a 30 giorni; scenario come spesa o entrata ipotetica in più. Importi interi in unità minori con valuta esplicita. Ramo `feat/s2-previsione`. | Test di dominio con ricorrenze di ogni frequenza e conti in più valute. | Fatta · #49 |

I risultati del [collaudo sintetico di importazione, backup, previsione e sincronizzazione](./controlli/05-collaudo-dati.md) integrano le voci F2, S1 e S2.

**Area E · Rifinitura e collaudo**

| # | Consegna | Accettazione | Dipende da | Stato |
| --- | --- | --- | --- | --- |
| E1 | **Pagine vuote e coerenza.** Stati vuoti di Categorie, Conti, Movimenti, Analisi e Impegni come nel prototipo; controllo che pagine simili usino le stesse card nello stesso ordine; rimozione delle schermate e dei componenti vecchi non più usati. | Screenshot di ogni pagina vuota a 390 e 1280 px con un archivio nuovo. | Tutte le voci A–D | Fatta · #41. Categorie vuota resta la scheda "Benvenuto" (un archivio nuovo non ha categorie predefinite: da decidere). |
| E2 | **Collaudo su iPhone (Expo Go) e prova personale.** Il proprietario prova tutte le schermate ridisegnate, cronometra 20 spese (obiettivo: mediana sotto 5 secondi), importa il proprio export 1Money, fa il Bilancio dei conti e usa Quadra al posto di 1Money per due settimane. Le correzioni che emergono entrano in cima a questa coda. | Saldi uguali a 1Money dopo il Bilancio; lista dei problemi chiusa. Spetta al proprietario. | E1 | Aperta |

Il **Profilo demo** è stato realizzato separatamente nella PR #24 e verificato su Web; resta il collaudo su iPhone in E2. I collaudi su iPhone della prima versione (P1.2–P1.10) e la vecchia P1.11 sono sostituiti da E2. Se nessuna voce è aperta e libera, fermati e chiedi al proprietario.

### Prima versione di P1 (storico)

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

P2 è in pausa durante il ridisegno. Le fasi successive restano in attesa della chiusura di P1 e seguono quest’ordine.

1. **P2 — Ricorrenze e previsione nell’interfaccia nuova**, verificata su Web: calendario con scadenze selezionabili per giorno, prossimi pagamenti in Home collegati alla singola scadenza, grafico del saldo previsto a 30 giorni e confronto con lo scenario. Resta la prova in Expo Go su iPhone.
   Avviata il 12 dicembre 2026 su richiesta del proprietario, con P1 chiusa lato agenti (resta E2). Calendario selezionabile per giorno, grafico del saldo previsto a 30 giorni e scenario esistevano già.

   | # | Consegna | Stato |
   | --- | --- | --- |
   | P2-01 | **Prossime scadenze in Home**: card con le scadenze dei prossimi 30 giorni (conti di liquidità aperti, senza saltate e collegate), totale in uscita per valuta; ogni riga apre la singola scadenza nel calendario. Colonna destra su desktop, sotto le categorie su iPhone. | Fatta · #85 |
   | P2-02 | **Calendario più chiaro**: "Tutti i conti" nel calendario (la previsione usa il conto predefinito), conto scelto nella nuova scadenza; segno corretto sui movimenti da collegare, mostrati come righe con importo e ordinati per somiglianza; scheda della scadenza con un compito principale (collegare), importo e Salta dopo. | Fatta · PR di questo ramo |
2. **P3 — Wallet su TestFlight**: build EAS e prova dell'App Intent su iPhone reale.
3. **P4 — Sync tra iPhone e Web del proprietario** sul backend già pronto, con stato visibile e recupero.
   | # | Consegna | Stato |
   | --- | --- | --- |
   | P4-01 | **Stato del sync visibile**: indicatore nella barra laterale (desktop), pallino su Impostazioni quando serve attenzione (iPhone), stato nella riga Sincronizzazione cifrata; pagina Sync con scheda di stato (in corso, sincronizzato, da inviare, offline, conflitto, non autorizzato) e scheda separata Dispositivi e sicurezza; anche le operazioni manuali aggiornano l'indicatore. | Fatta · PR di questo ramo |
   | P4-02 | Collaudo tra iPhone (Expo Go) e Web del proprietario con il suo server. | Spetta al proprietario |
4. **P5 — Android** con la stessa suite e gli stessi dati sintetici.
5. **P6 — Rilascio alla famiglia** (onboarding, accessibilità, guida backup) secondo [RILASCIO.md](./RILASCIO.md).
   Parte dell'app avviata il 12 dicembre 2026 (le build e la distribuzione restano congelate).

   | # | Consegna | Stato |
   | --- | --- | --- |
   | P6-01 | **Categorie per chi parte da zero**: in un archivio nuovo con un conto e nessuna categoria, Categorie propone le categorie più comuni (già selezionate, con icona e colore, nella lingua dell'app) e le crea con un tocco nell'ordine proposto; "Crea le mie categorie" porta alla gestione. Risolve la nota di E1 ("da decidere"). | Fatta · #88 |
   | P6-02 | **Guida "Come proteggere i tuoi dati"**: dove stanno i dati, backup cifrato passo per passo, quando farlo, ripristino su un dispositivo nuovo, differenza tra sync e backup, privacy; da Impostazioni e dalla scheda Backup cifrato. | Fatta · #89 |
   | P6-03 | **Accessibilità Web (WCAG 2.1 AA)**: controllo con axe-core su Categorie, Impegni, Conti, Movimenti, Analisi, Impostazioni, Calendario e guida, a 390 e 1280 px, tema scuro e chiaro; corretti contrasto (grigio attenuato, decimali colorati, pillole di stato nel tema chiaro), titolo della pagina, nomi delle barre di avanzamento, attributi ARIA dei giorni del calendario e dei selettori. Test sul contrasto dei colori del tema. | Fatta · PR di questo ramo |
   | P6-04 | Prova con VoiceOver su iPhone e con una persona della famiglia che non conosce l'app. | Spetta al proprietario |

Le idee di backlog (OCR, banche italiane, condivisione, e degli investimenti: titoli con quantità, prezzi da internet, dividendi) restano nella [roadmap](./PRODUCT_ROADMAP.md#idee-da-conservare-nel-backlog).

## Come chiudere una consegna

Nella PR indica la voce P1 chiusa, gli screenshot a 390 e 1280 px con dati sintetici, i comandi eseguiti (`tsc`, `pnpm test`, `pnpm build:web`) e cosa resta da provare su iPhone reale. Una PR = una voce, salvo voci piccole e collegate. Non mescolare lavoro su parti congelate.
