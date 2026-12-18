# Piano di implementazione di Quadra

Aggiornato il 13 dicembre 2026: **niente è più congelato** e la coda attiva è in [Coda dal 13 dicembre 2026](#coda-dal-13-dicembre-2026). Le sezioni su P1 restano come storico. Sostituisce la versione per fasi 0 → 1.0 del 30 novembre, che si trova nella cronologia Git.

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

Le parti che il 1 dicembre erano congelate (sync, Wallet/App Intents, previsione, EAS/TestFlight/APK, CI) sono state sbloccate dal proprietario: le ultime il 13 dicembre 2026.

**Cosa manca davvero per sostituire 1Money**: aspetto curato e coerente, categorie con icone e colori gestibili, inserimento rapido con tastierino e griglia categorie, selettore di data e periodo, ciambella per categoria, budget leggibili, layout desktop vero, schermate senza moduli grezzi.

## P1 riaperta: ridisegno (2 dicembre 2026)

Il proprietario ha provato l'app: funziona e somiglia a 1Money, ma è scomoda e poco chiara (gerarchia, coerenza delle card, Impostazioni non sempre raggiungibili, pulsanti con scritte, aggiunta lenta, rimborsi e debiti nascosti). **P1 è riaperta** con una riprogettazione completa dell'interfaccia. Priorità, in ordine:

1. Parità di funzioni con 1Money e una grafica migliore.
2. Poi le altre funzioni (abbonamenti, Apple Pay, ecc.), che la proposta ha già messo al loro posto.

La proposta grafica è in [RIDISEGNO.md](./RIDISEGNO.md), con il prototipo [ridisegno/index.html](./ridisegno/index.html) e gli screenshot a 390 e 1280 px. Le regole visive nuove sono in [DESIGN.md](./DESIGN.md).

P2 era in pausa durante il ridisegno; è stata fatta il 12 dicembre 2026.

| Voce | Stato |
| --- | --- |
| R0 Proposta grafica (mappa, flussi, schermate, concorrenti, modifiche ai dati, errori trovati) | Approvata dal proprietario il 2 dicembre 2026 |
| Voci del ridisegno, una per PR, divise per aree parallele | In coda qui sotto |

## Ridisegno v2 (3 dicembre 2026)

Dopo il collaudo della prima versione del ridisegno, il proprietario ha chiesto un ridisegno più profondo. La proposta è in [ridisegno-v2/](./ridisegno-v2/README.md): audit, tre direzioni con prototipo, bozza di design, architettura e piano. Il **3 dicembre 2026** il proprietario ha scelto la **direzione A · Notte**, con le card a gradiente di B usate poco (solo Analisi e Conti) e C come riferimento per il dettaglio su desktop. Le voci sono nell'**Area V** in cima alla coda e hanno la precedenza su tutto il resto.

## P1 — Parità 1Money su iPhone e desktop (chiusa lato agenti, resta E2)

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

Il proprietario ha chiesto di registrare e consultare i propri investimenti (conto titoli, buono postale, deposito vincolato) e ha approvato modello e mockup il 3 dicembre 2026: [ARCHITETTURA.md](./ridisegno-v2/ARCHITETTURA.md#investimenti) e [mockup](./ridisegno-v2/investimenti/index.html). Questa autorizzazione **sblocca la migrazione** che V2-10 aveva lasciato in attesa. I prezzi da internet e il collegamento al broker, allora esclusi, sono ora nella voce P8-04. Regole: **gratis** (nessun servizio a pagamento), importi interi in unità minori, nessun calcolo di tasse o interessi, valori sempre scritti "lordi", solo dati sintetici.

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

Il **Profilo demo** è stato realizzato separatamente nella PR #24 e verificato su Web; resta il collaudo su iPhone in E2. I collaudi su iPhone della prima versione (P1.2–P1.10) e la vecchia P1.11 sono sostituiti da E2. Le voci nuove sono in [Coda dal 13 dicembre 2026](#coda-dal-13-dicembre-2026).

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

## Fasi dopo P1: cosa è già fatto

P1 è chiusa lato agenti (resta E2). Le fasi P2, P4 e la parte app di P6 sono state fatte il 12 dicembre 2026, PR #85–#90.

| # | Consegna | Stato |
| --- | --- | --- |
| P2-01 | **Prossime scadenze in Home**: card con le scadenze dei prossimi 30 giorni (conti di liquidità aperti, senza saltate e collegate), totale in uscita per valuta; ogni riga apre la singola scadenza nel calendario. Colonna destra su desktop, sotto le categorie su iPhone. | Fatta · #85 |
| P2-02 | **Calendario più chiaro**: "Tutti i conti" nel calendario (la previsione usa il conto predefinito), conto scelto nella nuova scadenza; segno corretto sui movimenti da collegare, mostrati come righe con importo e ordinati per somiglianza; scheda della scadenza con un compito principale (collegare), importo e Salta dopo. | Fatta · #86 |
| P4-01 | **Stato del sync visibile**: indicatore nella barra laterale (desktop), pallino su Impostazioni quando serve attenzione (iPhone), stato nella riga Sincronizzazione cifrata; pagina Sync con scheda di stato (in corso, sincronizzato, da inviare, offline, conflitto, non autorizzato) e scheda separata Dispositivi e sicurezza; anche le operazioni manuali aggiornano l'indicatore. | Fatta · #87 |
| P6-01 | **Categorie per chi parte da zero**: in un archivio nuovo con un conto e nessuna categoria, Categorie propone le categorie più comuni (già selezionate, con icona e colore, nella lingua dell'app) e le crea con un tocco nell'ordine proposto; "Crea le mie categorie" porta alla gestione. Risolve la nota di E1 ("da decidere"). | Fatta · #88 |
| P6-02 | **Guida "Come proteggere i tuoi dati"**: dove stanno i dati, backup cifrato passo per passo, quando farlo, ripristino su un dispositivo nuovo, differenza tra sync e backup, privacy; da Impostazioni e dalla scheda Backup cifrato. | Fatta · #89 |
| P6-03 | **Accessibilità Web (WCAG 2.1 AA)**: controllo con axe-core su Categorie, Impegni, Conti, Movimenti, Analisi, Impostazioni, Calendario e guida, a 390 e 1280 px, tema scuro e chiaro; corretti contrasto, titolo della pagina, nomi delle barre di avanzamento, attributi ARIA dei giorni del calendario e dei selettori. Test sul contrasto dei colori del tema. | Fatta · #90 |

**Prove del proprietario**, che si possono fare in qualunque momento e non bloccano la coda: E2 (collaudo su iPhone e due settimane al posto di 1Money), P4-02 (sync tra iPhone e Web con il proprio server), P6-04 (VoiceOver e una persona della famiglia che non conosce l'app). Quello che emerge entra in cima alla coda.

## Coda dal 13 dicembre 2026

Il 13 dicembre 2026 il proprietario ha chiesto di fare **tutto**: le funzioni che mancano rispetto alle app migliori della [ricerca competitiva](./COMPETITIVE_RESEARCH.md) e tutte le parti che erano congelate. Da oggi **non c'è più niente di congelato**. Restano i due vincoli di [AGENTS.md](../../AGENTS.md): **tutto gratis** (nessun servizio a pagamento, ripiego manuale sempre presente) e **solo dati sintetici**.

### Stato al 14 dicembre 2026

**Fatte dagli agenti e unite su `main` (10 voci):**

| Voce | PR | Cosa resta al proprietario |
|---|---|---|
| P7-02 Spesa divisa su più categorie | [#95](https://github.com/viganogabriele/personal-finance-manager/pull/95) | Prova su iPhone |
| P7-03 Analisi per etichetta | [#96](https://github.com/viganogabriele/personal-finance-manager/pull/96) | Prova su iPhone |
| P7-05 Riepilogo della settimana e avvisi | [#97](https://github.com/viganogabriele/personal-finance-manager/pull/97) | Notifiche con la build di sviluppo |
| P7-06 Spesa scritta a parole | [#98](https://github.com/viganogabriele/personal-finance-manager/pull/98) | Dettatura su iPhone |
| P2-03 Scenari della previsione | [#99](https://github.com/viganogabriele/personal-finance-manager/pull/99) | Prova su iPhone |
| P3-01 Build di sviluppo | [#100](https://github.com/viganogabriele/personal-finance-manager/pull/100) | `eas init`, registrazione dell'iPhone, prima build |
| P3-02 Apple Pay in "Da rivedere" | [#101](https://github.com/viganogabriele/personal-finance-manager/pull/101) | Prova con un pagamento vero |
| P3-03 Comandi Rapidi e Siri | [#102](https://github.com/viganogabriele/personal-finance-manager/pull/102) | Prova con Siri |
| P3-04 Widget | [#103](https://github.com/viganogabriele/personal-finance-manager/pull/103) | Team ID Apple in `app.json`, prova dei widget |
| P3-05 TestFlight | [#104](https://github.com/viganogabriele/personal-finance-manager/pull/104) | Prima consegna a TestFlight, invito ai familiari |

**P6-05 pronta lato agenti · [PR #105](https://github.com/viganogabriele/personal-finance-manager/pull/105).** Restano la prima pubblicazione sull’homelab e la prova d’installazione su iPhone.

**P6-06 pronta lato agenti · [PR #106](https://github.com/viganogabriele/personal-finance-manager/pull/106).** Restano l’aggiornamento dell’API sull’homelab e la prova di un invito su iPhone.

**P6-07 pronta lato agenti · [PR #108](https://github.com/viganogabriele/personal-finance-manager/pull/108).** Pagina guidata di rotazione chiavi e recupero in *Sync › Dispositivi e sicurezza* (`/key-rotation`), con controllo prima e dopo e prova end-to-end di recupero di un dispositivo perso in `test-sync-web.mjs`. Resta la prova su iPhone reale.

**Tutte le restanti 8 voci della coda (P6-08, P5-01, P5-02, P5-03, P5-04, P8-01, P8-02, P8-04) pronte lato agenti.** Restano i collaudi su iPhone/Android reali, la prima esecuzione del tag `v*` e la firma locale dell'APK con la chiave del proprietario.

**Correzione del 17 dicembre 2026 su P8-01 e P8-02.** La prima consegna (PR #109) le dava per pronte, ma gli spazi erano solo un modello locale: nessun server, nessuna chiave dello spazio condivisa, nessun invito vero, permessi controllati solo dall'app e una fuga di dati privati nei trasferimenti verso conti personali. Le due voci sono state rifatte nella PR "Spazi condivisi reali"; lo stato qui sotto descrive cosa fanno ora.

**Ancora da fare (0 voci lato agenti):** coda svuotata. Restano i collaudi del proprietario (E2, P4-02, P6-04, build native firmate).

### Regole della coda

- **Ordine.** Le fasi si fanno nell'ordine qui sotto: P7 → P2-03 → P3 → P6 → P5 → P8. Dentro una fase le voci vanno in ordine. P7-01 va fatta **per prima**: il proprietario vuole il blocco dell'app prima di usarla con i dati veri.
- **Una voce per PR**, con la definizione di "fatto" di AGENTS.md: `tsc`, test, screenshot a 390 e 1280 px in tema scuro e chiaro, test end-to-end aggiornato se cambiano etichette o percorsi.
- **Schema (⛁).** Migrazione nuova in coda a `schema.ts`, backup con versione alzata, `readBackupTables` che accetta la versione precedente, test che ripristina un backup della versione precedente, chiave di sync per la tabella nuova.
- **Decisioni del proprietario.** Quando una voce arriva a un passo che solo il proprietario può fare (account, credenziali, prova con i dati veri), l'agente completa tutto il resto, scrive nella PR cosa manca e passa alla voce successiva.
- Quando una voce è unita, segna "Fatta" con il numero della PR.

### Decisioni del proprietario

| # | Decisione | Stato |
| --- | --- | --- |
| DP1 | **Apple Developer Program.** | **Risolta il 13 dicembre 2026:** il proprietario ce l'ha già. Le build iOS si firmano e si installano sull'iPhone; TestFlight è disponibile. Nessun costo nuovo. |
| DP2 | **Ricarica / Preleva / Trasferisci** nel dettaglio conto (B3). | **Risolta il 13 dicembre 2026:** niente screenshot. Resta il comportamento attuale (Ricarica = soldi che entrano nel conto da un altro conto; Preleva = soldi che escono verso un altro conto, per esempio Contanti; Trasferisci = verso qualunque conto). Se nel collaudo E2 il proprietario trova qualcosa di diverso da 1Money, la correzione entra in cima alla coda. |
| DP3 | **Collegamento alla banca e import CSV della banca.** | **Risolta il 13 dicembre 2026:** il proprietario non li considera utili né abbastanza sicuri per ora. Le voci P7-04 e P8-03 sono tolte dalla coda e restano idee nella roadmap. Le spese si registrano a mano, con Apple Pay (P3-02) e con l'import da 1Money già esistente. |
| DP4 | **Fonte dei prezzi** di titoli e fondi (P8-04). | **Scelta delegata all'agente** con le regole di P8-04. Riguarda solo il conto titoli: buoni postali e depositi vincolati non hanno un prezzo di mercato e restano con il valore scritto a mano. |

### P7 — Funzioni che mancano rispetto ai concorrenti

Tutte funzionano in Expo Go e sul Web, senza build native.

#### P7-01 · Blocco dell'app con Face ID o codice

**Stato.** Fatta · [PR #93](https://github.com/viganogabriele/personal-finance-manager/pull/93). Il proprietario verifica su iPhone lo sblocco, il ritorno dal background e l’anteprima delle app aperte. Face ID si prova con la build di sviluppo di P3-01.

**Perché.** È un'app di soldi usata anche dalla famiglia: chi prende in mano il telefono sbloccato non deve vedere saldi e movimenti. Quasi tutti i concorrenti (Money Manager, Cashew, MoneyWiz, My Expenses) lo hanno.

**Cosa vede l'utente.**
- In Impostazioni una sezione **Sicurezza** con l'interruttore **Blocca Quadra** e la scelta **Chiedi lo sblocco**: subito, dopo 1 minuto, dopo 5 minuti in background.
- Su iPhone lo sblocco usa Face ID o Touch ID, con ripiego sul codice del telefono. Se la biometria non è configurata, l'interruttore spiega cosa fare invece di attivarsi.
- La schermata di blocco mostra il logo e un solo pulsante **Sblocca**, in tema scuro e chiaro. Nessun importo è visibile prima dello sblocco, **neanche nell'anteprima delle app aperte** (il contenuto viene coperto quando l'app va in background).
- Sul Web, dove non c'è Face ID, il blocco usa un **codice di 6 cifre** scelto dall'utente. La pagina spiega in una frase che il codice protegge dagli sguardi, non cifra i dati del browser (per quello c'è il backup cifrato).
- Per disattivare il blocco o cambiare il codice bisogna prima sbloccare.
- Le notifiche (promemoria e avvisi di P7-05) non mostrano importi quando il blocco è attivo, salvo scelta esplicita.

**Dettagli tecnici.** `expo-local-authentication` (versione allineata con `expo install`). Verificare in Expo Go se Face ID è disponibile: se non lo è, in Expo Go si usa il codice del telefono e Face ID si prova nella build di P3-01. Preferenza **per dispositivo**: fuori dal backup e dal sync. Il codice Web si salva come hash con sale (stessa libreria di derivazione del backup cifrato), mai in chiaro. Lo stato "bloccato" è un livello sopra la navigazione in `_layout.tsx`, non una schermata della navigazione, così un link diretto non lo aggira. Dopo 5 codici sbagliati sul Web, attesa crescente.

**Accettazione.** Con il blocco attivo, aprendo l'app o tornando dopo il tempo scelto non si vede nessun importo prima dello sblocco. Il test end-to-end Web attiva il codice, ricarica la pagina, verifica che i saldi non siano nel DOM, sblocca e li ritrova. Screenshot della schermata di blocco e della sezione Sicurezza.

#### P7-02 · ⛁ Una spesa divisa su più categorie

**Stato.** Fatta · [PR #95](https://github.com/viganogabriele/personal-finance-manager/pull/95). Le parti stanno nel movimento stesso (`categoryParts`) invece che in una tabella a parte: modifica, duplica, sync e ripristino le portano con sé senza passaggi in più, e la revisione del movimento rileva i conflitti. Il backup passa alla versione 21 solo quando c'è almeno una spesa divisa. Il proprietario verifica su iPhone la card con le parti e la tastiera dell'importo.

**Perché.** Uno scontrino del supermercato da 80 € può essere 60 € di spesa e 20 € di casa. Oggi bisogna registrare due spese finte, e il conto mostra due addebiti invece di uno. Securo, Tiller, MoneyWiz e YNAB lo gestiscono.

**Cosa vede l'utente.**
- Nella card di aggiunta, sotto la categoria, l'azione **Dividi per categoria** (diversa da "Dividi con", che riguarda le persone).
- Si apre l'elenco delle parti: categoria e importo per riga, **Aggiungi parte**, e l'ultima riga prende da sola il resto, così la somma torna sempre con il totale. Se la somma non torna, Salva è disattivato e la differenza è scritta in rosso.
- Nei Movimenti la riga mostra le icone delle categorie una accanto all'altra e "3 categorie"; il dettaglio elenca le parti.
- In Analisi, budget, ciambella, griglia delle Categorie e filtri per categoria contano **le parti**, non il totale. Un filtro per "Casa" trova la spesa e mostra 20 €, non 80 €.
- Funziona anche per le entrate. Non vale per i trasferimenti.
- Con un rimborso ("Dividi con"), la quota di tasca tua si ripartisce sulle parti in proporzione.

**Dettagli tecnici.** Tabella nuova `movement_category_parts (movement_id, category_id, amount_minor, sort_order)`; il movimento resta uno solo e muove il conto una volta. La categoria del movimento resta valorizzata con la parte più grande, così import, export e codice esistente continuano a funzionare. Le funzioni di dominio dei totali per categoria (Analisi, budget, "di tasca tua") leggono le parti quando esistono. Export CSV: una riga per parte con la stessa nota e un riferimento comune; il backup conserva la tabella. Modifica e Duplica conservano le parti. Unire o archiviare una categoria sposta anche le parti.

**Accettazione.** Test di dominio: 80 € = 60 Spesa + 20 Casa; saldo del conto −80 una volta; Analisi 60 e 20; budget Casa consuma 20; con un rimborso di metà, di tasca tua 30 e 10. Test di ripristino di un backup della versione precedente. Screenshot della card con le parti e del dettaglio.

#### P7-03 · Analisi per etichetta

**Stato.** Fatta · [PR #96](https://github.com/viganogabriele/personal-finance-manager/pull/96), impilata su P7-02. Il proprietario verifica su iPhone che `#vacanzà` e `#vacanza` risultino la stessa etichetta (dipende da `String.normalize` in Hermes) e il foglio di rinomina con la tastiera.

**Perché.** Le #etichette si scrivono e si cercano, ma non si può sapere quanto è costato un viaggio o un progetto. Actual Budget e Lunch Money hanno i report per etichetta.

**Cosa vede l'utente.**
- In Analisi un segmento **Etichette** accanto a Categorie: per ogni #etichetta del periodo il totale delle spese, delle entrate, quanto di tasca tua e il numero di movimenti, ordinate per importo.
- Toccando un'etichetta si apre la sua pagina: totale, andamento nel tempo, categorie dentro l'etichetta (per esempio #vacanza: viaggi 400 €, cibo 200 €), elenco dei movimenti. Il periodo "Tutto" è il predefinito, perché un'etichetta di solito racconta un evento.
- In Movimenti un chip filtro **Etichetta**.
- In Impostazioni › Organizza una pagina **Etichette** per rinominare e unire (per esempio #vacanze in #vacanza), con l'anteprima di quanti movimenti cambiano.

**Dettagli tecnici.** Le etichette sono già nel testo di `movements.tag`. Funzione di dominio che estrae le etichette in modo uniforme (maiuscole, accenti) e calcola i totali per valuta; un movimento con due etichette conta in entrambe, mai due volte nella stessa. Rinomina e unione modificano il testo in una transazione.

**Accettazione.** Test di dominio con movimenti a più etichette e più valute; il totale di un'etichetta è uguale alla somma dei movimenti filtrati. Screenshot dell'elenco e della pagina etichetta.

#### P7-05 · Riepilogo della settimana e avvisi

**Stato.** Fatta · [PR #97](https://github.com/viganogabriele/personal-finance-manager/pull/97), impilata su P7-03. Le notifiche su iPhone non esistono in Expo Go: si provano con la build di sviluppo di P3-01; in Expo Go e sul Web gli avvisi sono nella card.

**Perché.** Emma, Copilot e Monarch dicono cosa sta succedendo senza che tu debba aprire i grafici. Oggi Quadra avvisa solo delle scadenze.

**Cosa vede l'utente.**
- In Home una card **La tua settimana**: speso negli ultimi 7 giorni rispetto alla media delle 8 settimane precedenti, la categoria cresciuta di più, budget a rischio, scadenze dei prossimi 7 giorni, rimborsi in attesa da più di 30 giorni. Ogni riga apre la schermata giusta. La card si chiude e torna la settimana dopo.
- In Impostazioni una sezione **Avvisi** con un interruttore per tipo:
  - budget all'80 % e al 100 %;
  - spesa insolita (più di tre volte la spesa tipica di quella categoria);
  - saldo previsto sotto zero entro 7 giorni su un conto (dalla previsione);
  - rimborso atteso da più di 30 giorni;
  - riepilogo della domenica sera.
- Su iPhone sono notifiche locali, con la richiesta del permesso solo quando si attiva il primo avviso. Sul Web le stesse informazioni compaiono come avvisi nella card, senza notifiche.
- Mai più di un avviso dello stesso tipo per la stessa cosa.

**Dettagli tecnici.** Le regole sono funzioni pure nel dominio (`features/insights`), con soglie scritte una volta sola. Le notifiche riusano `expo-notifications` come i promemoria del calendario; si ricalcolano dopo ogni salvataggio e all'apertura. Con il blocco di P7-01 attivo il testo non contiene importi.

**Accettazione.** Test di dominio per ogni regola, sui bordi delle soglie e con più valute; nessun avviso duplicato. Screenshot della card e della sezione Avvisi.

#### P7-06 · Spesa scritta a parole

**Stato.** Fatta · [PR #98](https://github.com/viganogabriele/personal-finance-manager/pull/98), impilata su P7-05. 65 frasi sintetiche tutte compilate giuste; due numeri interi senza decimali né valuta lasciano l'importo vuoto invece di indovinare. Il proprietario prova la dettatura con il microfono della tastiera dell'iPhone.

**Perché.** "18,40 esselunga ieri carta" è più veloce di quattro tocchi, e con la dettatura dell'iPhone diventa una spesa a voce. Gullak e alcune app con AI lo fanno; noi lo facciamo **sul telefono, gratis, senza AI a pagamento**.

**Cosa vede l'utente.**
- Nella card di aggiunta un campo **Scrivi la spesa** (con il microfono della tastiera per dettare).
- Mentre scrivi, la card si compila: importo, valuta, categoria, conto, data, nota, #etichette. Le parti riconosciute si colorano; quello che non è stato capito resta nella nota.
- Si salva solo con **Salva**, come sempre: la frase non registra mai da sola.
- Capisce in italiano e in inglese: importi con virgola o punto e simboli (€, $, USD); "oggi", "ieri", "l'altro ieri", i giorni della settimana, "12/11", "12 novembre"; conti per nome; categorie per nome, sinonimi e regole esercente; "entrata", "stipendio", "rimborso"; "diviso con Marco" che prepara la quota di rimborso a metà.

**Dettagli tecnici.** Parser puro nel dominio, senza rete. Usa `normalizeAmountInput` e le funzioni di data di `src/ui/format.ts` (niente `Intl` diretto, per Hermes). Sinonimi delle categorie nella lingua dell'app, più le parole imparate dalle correzioni dell'utente (salvate nell'archivio).

**Accettazione.** Un test con almeno 60 frasi sintetiche (italiano e inglese); almeno 9 su 10 compilate in modo giusto, nessuna con l'importo sbagliato. Screenshot della card compilata.

### P2-03 — Scenari della previsione

**Stato.** Fatta · [PR #99](https://github.com/viganogabriele/personal-finance-manager/pull/99), impilata su P7-06. Tabella `forecast_scenarios` (migrazione nuova), backup versione 22, chiave di sync `id`.

**Perché.** La previsione risponde a "mi bastano i soldi fino allo stipendio?", ma solo per 30 giorni e con un solo "e se". PocketSmith e Monarch permettono di provare più ipotesi.

**Cosa vede l'utente.** In Previsione: orizzonte di 30 giorni, 3, 6 o 12 mesi; più scenari **salvati con un nome** ("Auto nuova", "Senza abbonamenti"), ognuno con spese o entrate ipotetiche, una tantum o ripetute, e abbonamenti tolti; confronto di due scenari sullo stesso grafico con il saldo minimo di ciascuno e il giorno in cui succede; la domanda "**Posso permettermi X il giorno Y?**" con risposta sì/no e il saldo minimo dopo la spesa. Gli scenari non toccano mai il registro.

**Dettagli tecnici.** ⛁ Tabella degli scenari nell'archivio (backup e sync). Riusa le funzioni di S2 e delle ricorrenze.

**Accettazione.** Test di dominio: il caso del 530 € della roadmap su 30 giorni e un caso a 12 mesi con ricorrenze annuali. Screenshot.

### P3 — iPhone nativo: build, Apple Pay, Comandi Rapidi, widget

Il codice dell'App Intent (`frontend/app-intents/`), `eas.json` e il modulo `receipt-vision` esistono già. Il proprietario ha l'Apple Developer Program (DP1): le build si firmano e si installano sul suo iPhone.

#### P3-01 · Build di sviluppo per iPhone

**Stato.** Fatta lato agenti · [PR #100](https://github.com/viganogabriele/personal-finance-manager/pull/100). Restano i passi del proprietario in [BUILD_IPHONE.md](./BUILD_IPHONE.md): `eas init`, `eas device:create`, la prima build e la lista di controllo.

Profilo `development` in `eas.json` sul piano gratuito di EAS (o build locale da Mac). Installazione sull'iPhone del proprietario con il suo account Apple Developer (registrazione del dispositivo con `eas device:create`; le credenziali le inserisce lui, mai nella repo). Una lista di controllo per il proprietario con tutto quello che Expo Go non può provare: Face ID (P7-01), scontrino con Apple Vision (V2-11 parte 3), notifiche (P7-05), App Intent. **Accettazione:** la build compila nella CI senza firma (`check-native-projects.sh`) e la lista è nella PR.

#### P3-02 · Spese da Apple Pay in "Da rivedere"

**Stato.** Fatta lato agenti · [PR #101](https://github.com/viganogabriele/personal-finance-manager/pull/101). Restano le prove su iPhone vero della lista in [BUILD_IPHONE.md](./BUILD_IPHONE.md), con la build di sviluppo di P3-01.

**Cosa vede l'utente.** In Impostazioni una pagina **Collega Apple Pay** che guida passo passo, con immagini, a creare l'automazione "Transazione" in Comandi Rapidi e a collegare ogni carta di Wallet a un conto di Quadra. Dopo ogni pagamento la spesa compare in **Da rivedere** con negozio, importo, carta, conto e categoria proposta dalle regole; si conferma con un tocco. Un pagamento che arriva due volte crea una sola spesa.

**Dettagli tecnici.** Riusa `AddWalletDraftIntent.swift`, `wallet-bridge` e la coda delle bozze. Prove obbligatorie su iPhone vero: app chiusa, telefono bloccato, senza rete, contactless e online, valuta estera, carta non associata.

**Accettazione.** Lista delle prove compilata dal proprietario; test di dominio sulla deduplica.

#### P3-03 · Comandi Rapidi e Siri

**Stato.** Fatta lato agenti · [PR #102](https://github.com/viganogabriele/personal-finance-manager/pull/102). Restano le prove con Siri sulla build di sviluppo, nella lista di [BUILD_IPHONE.md](./BUILD_IPHONE.md).

Azioni dell'app: **Aggiungi spesa** (importo, categoria, conto: apre la card compilata o salva diretto se tutti i campi ci sono), **Saldo di un conto**, **Quanto ho speso questo mese**. Frasi italiane e inglesi. Rispettano il blocco di P7-01.

#### P3-04 · Widget

**Stato.** Fatta lato agenti · [PR #103](https://github.com/viganogabriele/personal-finance-manager/pull/103). Restano il Team ID in `app.json` e le prove sulla build di sviluppo ([BUILD_IPHONE.md](./BUILD_IPHONE.md)).

Widget piccolo (speso oggi o nel mese, tocco = nuova spesa), medio (saldo dei conti preferiti e prossima scadenza), widget della schermata di blocco (speso del mese). Opzione **Nascondi importi nei widget**, attiva di default quando c'è il blocco. I dati li scrive l'app in un App Group a ogni salvataggio; il widget non legge il database. Modulo nativo locale come `receipt-vision`.

#### P3-05 · TestFlight per il proprietario e la famiglia

**Stato.** Fatta lato agenti · [PR #104](https://github.com/viganogabriele/personal-finance-manager/pull/104). Restano la prima consegna a TestFlight e l'invito ai familiari ([TESTFLIGHT.md](./TESTFLIGHT.md)).

Profilo `preview` per TestFlight, numero di versione automatico, note di versione in italiano, guida all'installazione per i familiari.

### P6 — Rilascio alla famiglia (distribuzione)

#### P6-05 · Web app sull'homelab

**Stato.** Pronta lato agenti · [PR #105](https://github.com/viganogabriele/personal-finance-manager/pull/105). La [guida homelab](./HOMELAB.md) copre accesso con Tailscale Serve, pubblicazione, backup quotidiano e ripristino. Provati in locale HTTPS con Caddy, abbinamento Web e ripristino PostgreSQL con dati sintetici. Restano la connessione al server di casa e l’installazione della PWA su iPhone.

La Web app servita dall'homelab in HTTPS, installabile come app (PWA) su desktop e telefono. Accesso da fuori casa gratis: Tailscale oppure DNS dinamico gratuito con Let's Encrypt (scelta motivata nella PR). Aggiornamento con un comando, backup del server pianificato, guida di ripristino provata. Riusa `backend/Caddyfile.example` e `backend/README.md`.

#### P6-06 · Account per ogni familiare

**Stato.** Pronta lato agenti · [PR #106](https://github.com/viganogabriele/personal-finance-manager/pull/106). Il familiare crea la chiave e la copia cifrata sul proprio dispositivo. L’amministratore vede gli inviti e può revocare l’accesso. L’aggiornamento dell’API crea la nuova tabella degli inviti su PostgreSQL. [Guida account familiari](../../backend/README.md#account-familiari)

Invito di un familiare dal dispositivo amministratore, archivio separato e cifrato per ogni persona, revoca. Pagina in app che spiega a chi riceve l'invito cosa fare. Riusa abbinamento e inviti del sync.

#### P6-07 · Rotazione delle chiavi e recupero, dall'app

**Stato.** Pronta lato agenti. Pagina guidata `/key-rotation` raggiungibile da *Sincronizzazione cifrata › Dispositivi e sicurezza*, con controllo prima (permessi amministratore, allineamento con il server, dispositivi che saranno revocati) e controllo dopo (verifica della nuova chiave sul server, revisione e revoca degli altri dispositivi, generazione immediata di un codice di abbinamento), guida al recupero di un dispositivo perso e prova end-to-end completa con dati sintetici in `.github/scripts/test-sync-web.mjs`. Resta la prova su iPhone reale.

Oggi la rotazione è descritta in `backend/README.md`. Portarla in una pagina guidata (in Sync › Dispositivi e sicurezza) con controllo prima e dopo, e una prova completa di recupero di un dispositivo perso, con dati sintetici, nel test del sync.

#### P6-08 · Pipeline di rilascio

**Stato.** Pronta lato agenti. Workflow `.github/workflows/quadra-release.yml` su tag `v*`, script `.github/scripts/package-web-release.sh` (tarball verificato, SHA-256, manifest e smoke test su pacchetto estratto), `deploy-web.sh` con supporto tarball, note in italiano dalle PR (`release-notes.mjs`) e trigger opzionale della build EAS iOS (l'APK Android si firma in locale, vedi P5-04). Resta la prova sul primo tag `v*`.

Con un tag `v*`: controlli completi, export Web pubblicato sull'homelab (o pacchetto pronto da copiare), build Android e iOS con EAS, note di versione generate dalle PR. Smoke test di rilascio sul pacchetto prodotto.

### P5 — Android

#### P5-01 · APK di prova e test

**Stato.** Pronta lato agenti. Job `android-preview` in `quadra-ci.yml` con emulatore Android Linux (`test-android-emulator.sh`, dati sintetici + deep link), profilo `android-preview` in `eas.json` e guida `ANDROID.md`. Resta la prima run manuale con `-f native=true` o EAS.

Build APK (piano gratuito di EAS o Gradle nella CI Linux). Test end-to-end su emulatore Android nella CI con gli stessi dati sintetici. Da questa voce in poi ogni schermata nuova si prova anche su Android.

#### P5-02 · Scontrino con ML Kit

**Stato.** Pronta lato agenti. Modulo nativo Android in `frontend/modules/receipt-vision/android/` con Google ML Kit Text Recognition on-device (gratuito, stessi riquadri normalizzati di Apple Vision e stesso parser) + test unitario in `receipt-vision.test.mjs`. Resta la prova su telefono Android reale.

Riconoscimento del testo sul telefono con ML Kit, come Apple Vision su iPhone (V2-11), stesso parser.

#### P5-03 · Widget e scorciatoie Android

**Stato.** Pronta lato agenti. Modulo `frontend/modules/android-widgets/` con widget Spese e widget Conti/Scadenza (rispettano *Importi nei widget*), scorciatoie dell'icona (*Nuova spesa*, *Nuova entrata*) via `plugins/with-android-shortcuts.js`, e `widget-bridge.android.tsx`. Resta la prova su telefono Android reale.

Gli stessi widget di P3-04 e le scorciatoie dell'icona (Nuova spesa, Nuova entrata).

#### P5-04 · Firma e distribuzione dell'APK

**Stato.** Pronta lato agenti. Script locali `build-signed-apk.sh` e `publish-apk.sh` (credenziali solo da variabili d'ambiente, mai in repo), pagina Web `/android-download` in *Impostazioni › Scarica per Android* e guida per proprietario e familiari in `ANDROID.md`. Restano creazione del keystore del proprietario e pubblicazione del primo APK.

Chiave di firma custodita dal proprietario (dove e come, scritto nella guida), aggiornamenti dell'APK dalla Web app dell'homelab, guida per i familiari.

### P8 — Famiglia e servizi esterni

#### P8-01 · ⛁ Spazi condivisi: modello e sync

**Stato.** Pronta lato agenti (rifatta il 17 dicembre 2026, vedi la correzione sopra). Lo spazio vive sul server della sincronizzazione cifrata del proprietario (`backend/src/space-store.ts`, rotte `/sealed/spaces/*` e `/sealed/space*`):

- **Chiavi.** Ogni spazio ha una chiave casuale da 256 bit. Il server conserva la copia dello spazio cifrata con quella chiave (AES-256-GCM, revisione autenticata) e, per ogni membro e per ogni versione, la chiave dello spazio cifrata con la *chiave pubblica X25519* del membro (HKDF-SHA256). Ogni membro crea sul suo dispositivo una coppia X25519 e una Ed25519 (`@noble/curves`, solo JavaScript: iPhone, Android, Web): le chiavi private non lo lasciano mai. Ogni nuova chiave dello spazio è firmata dall'*identità del proprietario* (Ed25519), che ogni membro fissa quando entra; ogni nuova identità del proprietario è firmata dalla precedente. Né il server né un ex membro possono far accettare una chiave inventata.
- **Ruoli applicati dal server.** Proprietario, può modificare, può vedere. Chi può solo vedere riceve ma il server rifiuta le sue scritture (`403 space_read_only`); solo il proprietario invita, cambia ruolo e revoca. Ruoli e stati dei membri nella copia vengono sempre riscritti con quelli del server, quindi un membro non può darsi più permessi modificando i dati.
- **Inviti.** Il codice (256 bit casuali, consegnati fuori dal server; nel link sta dopo `#`, quindi il browser non lo manda al server) non contiene chiavi. Ne derivano con HMAC la *richiesta* (il server ne tiene l'impronta SHA-256) e un segreto noto solo al proprietario e all'invitato. Con quel segreto l'invitato prova le proprie chiavi pubbliche (legate a spazio, membro e scadenza) e il proprietario prova la prima chiave dello spazio e la propria identità. Chi entra resta "in attesa" finché l'app del proprietario non controlla la prova e gli dà la chiave. Il segreto degli inviti in attesa resta solo sui dispositivi del proprietario.
- **Revoca e nuova chiave.** Revocare un membro (o un invito), passare la proprietà e revocare un dispositivo del proprietario finiscono tutti con una nuova chiave dello spazio, cifrata solo per chi resta. Il revocato riceve `401`; la sua chiave privata, le chiavi vecchie e un dump del database non aprono le versioni nuove.
- **Proprietà su più dispositivi.** Lo spazio appartiene all'archivio personale di chi lo crea. Chiave privata del proprietario, ultima chiave dello spazio verificata, chiavi pubbliche dei membri controllate e segreti degli inviti in attesa stanno in una cassaforte sul server, cifrata con una chiave derivata dalla chiave dell'archivio personale (il server non la conosce). Gli altri dispositivi dello stesso archivio la aprono e ricevono ciascuno una credenziale da proprietario legata al dispositivo. Revocare quel dispositivo (o la rotazione P6-07) gli toglie subito i poteri e chiede una nuova chiave dello spazio *e* una nuova coppia di chiavi del proprietario, fatte dal primo dispositivo del proprietario rimasto che apre la sincronizzazione cifrata; anche gli inviti in attesa vengono annullati. Dopo una rotazione P6-07 la cassaforte viene cifrata con la nuova chiave; la pagina di rotazione mostra gli spazi non aggiornati e permette di riprovare. Il proprietario può passare la proprietà a un membro che ha già la chiave: riceve le chiavi pubbliche dei membri (firmate con la chiave dello spazio), gli inviti in attesa vengono annullati e alla prima sincronizzazione il nuovo proprietario cambia la chiave.
- **Rischi residui.** Revocare un solo dispositivo del proprietario gli toglie l'accesso al server, ma con una copia del database potrebbe ancora aprire la cassaforte del proprietario, perché conosce la chiave dell'archivio personale: solo la rotazione P6-07 lo esclude davvero, e la pagina dei dispositivi la consiglia. Fino alla rotazione, quel dispositivo d'accordo con il server potrebbe firmare con la vecchia identità del proprietario una chiave falsa per i membri che non hanno ancora visto la nuova identità. Lo stesso vale per un vecchio proprietario dopo il passaggio di proprietà, verso chi non ha ancora sincronizzato. La pagina `/spaces` lo spiega in parole semplici.
- **Rotazione e conflitti.** Se un dispositivo del proprietario viene revocato mentre c'è un conflitto aperto, `/spaces` mostra entrambi: prima il conflitto, poi "la chiave dello spazio verrà cambiata". La rotazione parte appena il conflitto è risolto. Nel frattempo il server accetta scritture solo dal proprietario e i membri vedono "Rotazione della chiave in attesa".
- **Conti privati e copie congelate.** Un conto privato su un dispositivo non viene mai ripreso nello spazio da fuori e i suoi movimenti non vengono mai toccati da un sync dello spazio: se un altro membro rimette nello spazio la sua copia congelata, per gli altri torna condivisa, ma chi l'ha resa privata la tiene privata con i suoi movimenti.
- **Altre garanzie.** La cassaforte del proprietario non abbassa mai l'identità del proprietario già controllata, anche se il server ripropone una versione vecchia. Dopo un dispositivo del proprietario perso, nessun nuovo membro riceve la chiave prima della rotazione. Se a un dispositivo del proprietario manca la chiave pubblica di un membro, `/spaces` lo nomina e propone "Revoca e reinvita". Gli inviti non più validi cancellano le chiavi preparate per l'ingresso.
- **Conflitti e trasferimenti privati.** Se due membri cambiano la stessa riga, il sync dello spazio si ferma e `/spaces` chiede quale versione tenere (la mia o quella del server); nulla si perde in silenzio e gli errori del sync automatico compaiono sullo spazio. Un trasferimento da un conto personale lo modifica o lo elimina solo chi l'ha fatto: per gli altri è in sola lettura, e ogni modifica fatta comunque viene sostituita dalla versione del server. Dopo un ripristino, l'adozione della copia personale del server o una prima connessione che sostituisce l'archivio, lo spazio adotta la propria copia del server invece di inviare le righe mancanti come cancellazioni.
- **Niente fughe dall'archivio personale.** Nella copia dello spazio vanno solo lo spazio, le etichette dei membri, i conti spostati nello spazio, i loro movimenti, i titoli di quei conti e le categorie usate (per nome, con aspetto neutro). Un trasferimento tra un conto personale e uno dello spazio arriva agli altri come entrata o uscita sul conto dello spazio, con stesso id, importo, data e autore, ma senza conto personale, nota ed etichetta; chi l'ha fatto conserva il proprio trasferimento intatto. Un conto tolto dallo spazio diventa privato per tutti (ognuno tiene la copia ferma a quel momento), senza cancellare nulla.
- **Sync.** Stesso schema del sync personale: unione a tre vie dalla copia verificata, scrittura cifrata conservata fino alla ricevuta, controllo di revisione. Sul dispositivo la nuova tabella locale `space_links` (migrazione in coda a `schema.ts`, dopo quelle di P8-04, fuori dai backup e dal sync personale) tiene credenziale, chiave del membro e stato del sync dello spazio. Il formato dei backup non cambia. Le righe `broker_imports` (import dal broker) restano di chi ha importato e non entrano mai nella copia dello spazio.
- **Autore dei movimenti.** Ogni movimento scritto su un conto dello spazio registra `created_by` = il membro di questo dispositivo; spostando un conto nello spazio, i suoi movimenti senza autore diventano tuoi.
- **Prove.** `frontend/tests/spaces.test.mjs` (fughe, ruoli, revoca con nuova chiave, conto tolto dallo spazio, ripristino e adozione della copia senza perdite, trasferimenti privati in sola lettura, conflitti, passaggio di proprietà con nuova chiave, consegna del passaggio solo dopo il salvataggio, dispositivo del proprietario perso, chiave inventata dal server rifiutata, invito ripreso dopo un arresto), `backend/tests/spaces.test.mjs` (PostgreSQL vero via HTTP: registrazione e concessione, credenziali legate ai dispositivi, revoca del dispositivo con nuova chiave del proprietario, inviti in attesa annullati al passaggio di proprietà, chiave vecchia che non apre le versioni nuove) e lo scenario a due persone in `.github/scripts/test-sync-web.mjs`.

Uno **spazio** (per esempio "Casa") condiviso tra più persone: conti condivisi visibili a tutti i membri, conti personali che restano privati. Ogni movimento registra chi l'ha inserito. Permessi: può vedere, può modificare. Lo spazio ha una sua chiave di cifratura, condivisa solo con i membri; il server continua a vedere solo dati cifrati. Test del sync con due utenti che modificano lo stesso conto.

#### P8-02 · Spazi condivisi: interfaccia

**Stato.** Pronta lato agenti (rifatta il 17 dicembre 2026). `/spaces` (da *Impostazioni › Organizza › Spazi condivisi* e da *Sincronizzazione cifrata*): crea uno spazio (serve la sincronizzazione cifrata collegata), invita con codice o link valido 24 ore (stessa esperienza degli inviti familiari), entra in uno spazio con indirizzo e codice, elenco dei membri con ruolo e stato, cambio di ruolo, revoca con spiegazione della nuova chiave, conti dentro e fuori dallo spazio con avvisi chiari, stato del sync per spazio, "Chi ha speso cosa" per valuta. In Analisi "Chi ha speso cosa" segue il periodo scelto e separa le valute; in Movimenti il filtro per membro si azzera cambiando spazio. Chi può solo vedere non trova i conti dello spazio tra quelli del nuovo movimento. Gli spazi si sincronizzano da soli ogni minuto e all'apertura della pagina. Il profilo demo ha uno spazio "Casa" di esempio (solo locale). Screenshot in `screenshots-p8/` (`*_spaces`, `*_analysis-casa`, `*_movements-casa`).

Scelta dello spazio in alto (Personale / Casa), Analisi dello spazio con "chi ha speso cosa", inviti e permessi in Impostazioni, filtro per persona nei Movimenti.

#### P8-04 · Investimenti: titoli, prezzi e dividendi

**Stato.** Pronta lato agenti. Migrazione SQLite (`securities`, `movements.security_id`), backup v24 retrocompatibile, valutazione esatta `quantità × prezzo` in unità minori (`securities.ts`), aggiornamento prezzi a richiesta da fonte gratuita senza scraping (**Twelve Data** o **EODHD**, chiave inserita dal proprietario sul dispositivo e ripiego sempre manuale, `market-prices.ts`), dividendi/cedole sommati agli *Interessi* di I7 senza doppi conteggi, import CSV del broker, pagina `/securities` da *Investimenti › Titoli e dividendi* e test in `securities.test.mjs`. **Correzioni (ramo `fix/titoli`):** quantità e prezzi con 6 decimali (`last_price_micros`), import del broker in una sola transazione e senza doppioni (`broker_imports`, backup v25), intestazioni riconosciute in modo esatto, valuta della quotazione controllata (pence convertiti), collegamento ai dividendi solo nella colonna `security_id`, schermata rifatta con anteprima dell'import e test end-to-end. Ritenute sottratte dal dividendo, commissioni e bolli come spese, formato dei numeri e delle date riconosciuto per file, id stabili per la sincronizzazione. Twelve Data vende la ricerca per ISIN a parte: Quadra usa il simbolo scritto dal proprietario o OpenFIGI (gratis); EODHD usa solo la ricerca per ISIN del piano gratuito. La chiave sta nel portachiavi del telefono.

Titoli e fondi con ISIN e quantità dentro un conto di investimento; valore = quantità × prezzo. Prezzo **sempre inseribile a mano**; aggiornamento **a richiesta** da una fonte gratuita scelta dall'agente (DP4) con queste regole: uso gratuito senza carta di credito; termini che permettono l'uso personale; copertura dei titoli europei cercati per ISIN; chiave, se serve, inserita dal proprietario nelle Impostazioni e mai nella repo; se la fonte smette di funzionare, l'app resta con l'ultimo prezzo e la sua data. Nessuna lettura automatica di pagine web (scraping). Fonti da confrontare per prime: Eulerpool (dichiara un piano gratuito senza carta), EODHD, Twelve Data e Alpha Vantage, con i limiti già annotati nella decisione I-8. Dividendi e cedole come entrate collegate al titolo (si sommano agli "Interessi" di I7). Import CSV dei movimenti esportati dal broker. Niente calcolo delle tasse. ⛁ per titoli e prezzi.

### Ordine riassunto

P7-01 → P7-02 → P7-03 → P7-05 → P7-06 → P2-03 → P3-01 → P3-02 → P3-03 → P3-04 → P3-05 → P6-05 → P6-06 → P6-07 → P6-08 → P5-01 → P5-02 → P5-03 → P5-04 → P8-01 → P8-02 → P8-04.

Le idee rimaste fuori (OCR sul server, inserimento con AI, piani di prestito, budget a buste) sono nella [roadmap](./PRODUCT_ROADMAP.md#idee-da-conservare-nel-backlog).

## Come chiudere una consegna

Nella PR indica la voce chiusa, gli screenshot a 390 e 1280 px con dati sintetici, i comandi eseguiti (`tsc`, `pnpm test`, `pnpm build:web`) e cosa resta da provare su iPhone reale. Una PR = una voce, salvo voci piccole e collegate. Per le voci native (P3, P5) indica anche la build usata e cosa ha provato il proprietario.
