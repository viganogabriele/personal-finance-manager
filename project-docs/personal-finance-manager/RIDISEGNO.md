# Ridisegno di Quadra: proposta

> **Superato dal [ridisegno v2](./ridisegno-v2/README.md)** (direzione A, scelta il 3 dicembre 2026). Questo documento resta per la mappa delle funzioni, i flussi e i calcoli dei rimborsi, che restano validi; per l'aspetto valgono [DESIGN.md](./DESIGN.md) e il [prototipo v2](./ridisegno-v2/index.html).

Stato: **approvata dal proprietario il 2 dicembre 2026.** Le voci di lavoro sono nella [coda del piano](./PIANO_IMPLEMENTAZIONE.md#coda-per-gli-agenti) (R1–R2, poi aree A–E in parallelo).

- Prototipo con tutte le schermate a 390 px e 1280 px: [ridisegno/index.html](./ridisegno/index.html) (aprilo nel browser).
- Screenshot delle stesse schermate: [ridisegno/shots/](./ridisegno/shots/) (`*-390.png` iPhone, `*-1280.png` desktop).
- Le regole visive aggiornate sono in [DESIGN.md](./DESIGN.md).

Le schermate usano solo dati finti. Nel prototipo oggi è sabato 28 novembre 2026.

## Cosa cambia in una frase

Quadra si apre sulla **griglia delle categorie**, come 1Money: tocchi una categoria, scrivi l'importo, salvi. Saldi, grafici, rimborsi, debiti e abbonamenti restano a un tocco, ognuno in un posto chiaro.

## Principi

1. **Velocità di 1Money.** Conto e data sono già scelti (preferenze). La card di aggiunta non scorre.
2. **Card sopra la pagina.** Aggiunta, data, rimborso, bilancio, valuta, conferma Apple Pay: card dal basso su iPhone, finestra al centro su desktop. Si chiude e sei dove eri.
3. **Una sola gerarchia per tutte le pagine.** Titolo a sinistra; a destra le icone Ricerca (dove serve) · Da rivedere · Impostazioni; poi il numero principale; poi le liste.
4. **Azioni con icone.** Pulsanti rotondi con icona e una parola. Un solo pulsante colorato per schermata.
5. **Rimborsi con due numeri chiari:** "Hai pagato" e "Di tasca tua". I saldi dei conti restano veri.

## Mappa e navigazione

Cinque sezioni nella barra in basso (iPhone, icona + etichetta corta) e nella barra laterale (desktop).

| Sezione | Contenuto | Si arriva anche da |
| --- | --- | --- |
| **Categorie** (si apre qui) | Griglia delle categorie di spesa con il grafico a ciambella al centro. Tocco sul grafico → categorie di entrata. Periodo e filtro conto in alto. Chip "Saldo" e "Ti devono". Banner "pagamenti da confermare" quando ce ne sono. Casella tratteggiata "Rimborso" tra le entrate. | — |
| **Conti** | Saldo totale con andamento, conti in evidenza, tutti i conti. Nuovo conto (pagina intera). Dettaglio: grafico, sei azioni (Ricarica, Preleva, Trasferisci, Bilancio, Modifica, Preferito), movimenti del conto. Obiettivi di risparmio dentro il conto. | Chip "Saldo" in Categorie |
| **Movimenti** | Filtri a chip (periodo, tipo, conto, categoria, persona), riepilogo con barre per giorno, lista per giorno con lo stato del rimborso. Desktop: dettaglio a destra. | "Vedi tutti" ovunque |
| **Analisi** | Scheda Riepilogo (Hai pagato / Di tasca tua, categorie, 6 mesi) e scheda Budget. La previsione esistente resta raggiungibile da qui. | Toccando una categoria nel grafico |
| **Impegni** | Quattro riquadri: Da ricevere, Prestiti fatti, Da pagare, Ricorrenti. Persone con quanto ti devono. Pagina persona. Calendario dei ricorrenti. | Chip "Ti devono" in Categorie |

In ogni pagina:

- **Impostazioni**: icona in alto a destra (iPhone) e in fondo alla barra laterale (desktop).
- **Da rivedere**: icona con il numero accanto alle Impostazioni. È la casa di `payment_drafts` e, in futuro, dei pagamenti Apple Pay.
- **+**: su iPhone a destra della barra, su desktop "Nuova spesa" in cima alla barra laterale (tasto N). Apre l'aggiunta con l'ultima categoria usata.

Le schermate di oggi trovano posto così: Debiti → Impegni (Da pagare e Prestiti fatti); Da ricevere → Impegni; Abbonamenti e Calendario → Impegni (Ricorrenti); Da rivedere → icona in ogni pagina; Obiettivi → dentro il conto; Budget → Analisi; Previsione → Analisi; Import, Backup, Categorie, Persone, Lingua, Sync → Impostazioni; "Altro"/Explore sparisce.

## Flussi principali

### Spesa normale (4 tocchi più le cifre)

1. Quadra si apre su Categorie.
2. Tocco "Ristoranti": la card si apre sopra la griglia con conto predefinito, categoria toccata, data di oggi.
3. Scrivo `18,40` sul tastierino (con `+ − × ÷` per fare i conti).
4. Tocco **Salva spesa**. La card si chiude, la casella si aggiorna, un avviso permette di annullare.

Su desktop è una finestra al centro: si scrive con la tastiera, Invio salva, Esc chiude.

### Spesa rimborsata (un tocco in più)

Al punto 3 tocco **"Qualcuno ti rimborsa?"**: si applica la scelta predefinita delle Impostazioni (per esempio "Mamma, tutto") e compare la riga "Mamma ti restituisce tutto · di tasca tua 0,00 €". **Cambia** apre "Chi ti rimborsa?": una riga per persona con Tutto / Metà / Importo, aggiungi persona, e il conto chiaro (hai pagato, ti restituiscono, di tasca tua).

### Rimborso ricevuto

Da Impegni → persona → **Ha pagato**, oppure dalla casella "Rimborso" tra le entrate. Scrivo importo, conto e data reali. Quadra spunta le spese aperte dalla più vecchia; posso togliere o aggiungere spunte. Salvo: il saldo del conto sale, la spesa resta spesa, la quota passa da "in attesa" a "restituita".

### Data

Un solo chip "Oggi, sab 28 nov". Toccandolo si apre il calendario dentro la card. Niente pulsanti Oggi / Ieri / Seleziona data.

### Nuovo conto

Pagina intera (finestra su desktop). In alto icona, nome e tipo (Contanti, Conto, Carta, Risparmi). Poi "Saldo attuale" (tastierino). Poi le opzioni come righe: Valuta del conto (con la predefinita già scelta), Conta nel saldo totale, In evidenza, Descrizione. In basso **Crea conto**.

La riga Valuta apre una card con: predefinita, usate di recente (con il cambio del giorno), tutte le valute ISO 4217 con ricerca.

### Bilancio

Dettaglio conto → **Bilancio**. Scrivo il saldo vero; Quadra mostra la differenza e chiede: registra come spesa (categoria Altro), registra come entrata, oppure non registrare (correzione che non entra nelle analisi: movimento `adjustment`, già esistente).

### Ricarica, Preleva, Trasferisci

- Ricarica: soldi che entrano nel conto da un altro conto.
- Preleva: soldi che escono verso un altro conto (per esempio Contanti).
- Trasferisci: verso qualunque conto, anche in un'altra valuta.

Da confermare con gli screenshot di 1Money.

### Pagamento da confermare (Apple Pay, futuro)

Notifica → card con negozio, importo, conto e categoria proposta (ultima usata per quel negozio, `merchant_rules`). Scarta · Modifica · **Conferma**. Anche qui c'è "Qualcuno ti rimborsa?". Oggi la stessa card serve per `payment_drafts` inseriti a mano.

## Rimborsi: come si calcola

Il bisogno: la maggior parte delle spese le paga il proprietario e poi qualcuno gliele rimborsa, in tutto o in parte, spesso più tardi e su un altro conto. Alcune spese sono fatte per altri (un volo da 800 € comprato per la mamma).

Regole:

- **Saldi dei conti:** non cambiano. La spesa esce dal conto il giorno in cui paghi; il rimborso entra sul conto e nel giorno in cui arriva.
- **Hai pagato** (periodo) = somma delle spese del periodo, importo intero.
- **Di tasca tua** = Hai pagato − tutte le quote da rimborsare collegate a quelle spese (già ricevute o ancora attese).
- **Restituiti** = parte delle quote già coperta da rimborsi ricevuti. **In attesa** = il resto. Entrambi sempre visibili accanto a "Di tasca tua".
- **Entrate** = entrate del periodo **senza** i rimborsi ricevuti (i rimborsi hanno la loro riga "Rimborsi" in Movimenti).
- Per categoria si può leggere "Di tasca tua" (predefinito in Analisi) o "Tutto". La griglia di Categorie mostra "Hai pagato", così la casella cambia subito dopo ogni spesa; il centro mostra anche "di tasca tua".
- I budget usano "Di tasca tua".
- Non serve più distinguere "quota condivisa" e "quota personale": una quota è semplicemente "quanto ti restituisce questa persona". Persone, categorie e scelte predefinite le crea l'utente: nel codice non c'è nulla di specifico.

Esempio del prototipo (novembre): hai pagato 3.129,27 €, ti restituiscono 1.327,60 € (500,00 già ricevuti, 827,60 in attesa), di tasca tua 1.801,67 €.

## Cosa prendo e cosa scarto dai concorrenti

| App | Prendo | Scarto |
| --- | --- | --- |
| 1Money | Griglia delle categorie come prima pagina; grafico al centro che passa alle entrate; card sopra la pagina; calcolatrice; azioni del conto; filtro periodo in alto. | Aspetto datato, colori pieni, nessuna gestione dei rimborsi, impostazioni lunghe. |
| Revolut | Un numero grande, azioni rotonde con icona sotto il saldo, liste pulite, card dal basso. | Funzioni nascoste dietro "Altro" e menu che cambiano: qui ogni sezione è nella barra e Impostazioni/Da rivedere sono in ogni pagina. |
| Splitwise | Saldo per persona, un pagamento che chiude più spese. | Gruppi e divisioni complesse. |
| Copilot, Monarch | Coda "da rivedere", categoria proposta dalla volta precedente. | Dipendenza dal collegamento bancario. |
| Cashew | Budget con "ti restano" e barre, abbonamenti con prossima data. | Stile giocoso, troppe opzioni insieme. |
| Wallet (BudgetBakers) | Pagamenti pianificati in un calendario. | Schermate dense, pubblicità delle funzioni a pagamento. |
| FinEye | Chiedere la categoria dopo un pagamento con Apple Pay. | Tema chiaro e stile diverso dal nostro. |

## Pagine vuote

Ogni pagina vuota dice in una frase a cosa serve e offre l'azione giusta: Categorie mostra le categorie predefinite a zero con il suggerimento "Tocca una categoria"; Conti propone quattro conti tipici e l'import da 1Money; Impegni spiega le quattro voci, ognuna col suo pulsante; Movimenti e Analisi propongono di cambiare periodo.

## Funzioni future già al loro posto

| Funzione | Posto |
| --- | --- |
| Apple Pay (Wallet e App Intents: voce P3-02 del piano) | Da rivedere in ogni pagina, banner in Categorie, card di conferma |
| Abbonamenti e ricorrenti | Impegni → Ricorrenti, calendario, costo annuo diviso per mese |
| Debiti degli amici verso di te | Impegni → Prestiti fatti, pagina persona |
| Riepilogo da mandare a una persona | Pagina persona → Riepilogo |
| Sincronizzazione (fatta: S1 e P4-01) | Impostazioni → riga "In arrivo" |
| Profilo demo (PR #24, da collaudare su iPhone) | Impostazioni → Dati → Profilo demo |

## Cambio delle valute

Una volta al giorno, all'apertura con la rete, Quadra scarica i cambi BCE (Frankfurter come riserva) e li salva con la data (tabella `reference_rates`, già esistente). Senza rete usa l'ultimo cambio e lo scrive ("cambio del 27 nov"). Per ogni conto in valuta si può inserire un cambio a mano. Le valute disponibili sono tutte quelle ISO 4217 in uso.

## Modifiche ai dati

Da fare **dopo** il via. Ogni modifica è una migrazione in coda a `schema.ts`; le tabelle nel backup aggiornano `backupColumns`, la versione in `serializeBackup` e la lettura delle versioni precedenti, con un test di ripristino.

| Area | Modifica | Serve per |
| --- | --- | --- |
| Preferenze | Tabella `preferences (key, value)`: conto predefinito, valuta principale, persona e quota predefinita del rimborso (tutto / metà / niente), giorno di inizio del mese, ultima categoria usata per tipo. Nel backup. | Aggiunta in un tocco, Impostazioni |
| Conti | Colonne `kind` (cash, bank, card, savings, other), `include_in_total`, `favorite`, `sort_order`, `description`, `icon`, `color`. L'ordine oggi salvato sul dispositivo (`account-order-storage`) passa nel database. Il tipo `asset/liability` resta interno e non si mostra più. | Nuovo conto, In evidenza, saldo totale |
| Categorie | Colonna `sort_order` per l'ordine della griglia. | Griglia personalizzabile |
| Rimborsi | Nessuna tabella nuova (`reimbursement_shares`, `reimbursement_receipts`). La colonna `treatment` resta per compatibilità ma non si mostra; i nuovi calcoli "Di tasca tua", "Restituiti", "In attesa" sostituiscono `personalCashFlowMovements`. | Due numeri in Analisi |
| Persone | Colonna `color`. | Avatar |
| Cambi | Fonte `manual` accettata in `reference_rates` (la tabella va ricreata per cambiare il `CHECK`). | Cambio a mano |
| Budget | Un budget vale da un mese in poi, finché non lo cambi (oggi vale per un solo mese). | Budget |
| Note | Un solo campo: le parole con `#` diventano etichette (`tag`). L'import 1Money unisce TAG e NOTE. | Aggiunta rapida |
| Ricorrenti | Frequenze settimanale, trimestrale, annuale anche per le ricorrenze che non sono abbonamenti. | Impegni |

## Errori e dubbi trovati nei dati

Ho letto il codice dei calcoli; non ho rifatto i conti sui dati reali.

1. **Le quote "personali" fanno sparire il rimborso.** In `personalCashFlowMovements` (`src/domain/ledger/reimbursements.ts`) una quota con `treatment = 'personal'` lascia la spesa intera, ma il rimborso ricevuto viene comunque tolto dalle entrate. Quei soldi non compaiono da nessuna parte e "Quota personale" risulta più alta del vero.
2. **Le quote attese contano come già restituite**, senza dirlo. "Quota personale" toglie subito la parte da rimborsare anche se non è arrivata. La proposta mostra sempre "In attesa".
3. **Conti importati da 1Money con saldo negativo.** L'export di 1Money non ha il saldo iniziale: i conti partono da zero. Nello screenshot `screenshots/conti-390.png` i Contanti sono a −1.243,42 €. Dopo l'import serve un passo "Bilancio" per ogni conto.
4. **Il rimborso deve avere la stessa valuta della spesa** (`assertReimbursements`). Una spesa in dollari rimborsata in euro non si può collegare.
5. **L'ordine dei conti è salvato solo sul dispositivo**: non entra nel backup e si perde con un ripristino.
6. **Il budget vale per un solo mese** (`budgets.month`): va ricreato ogni mese. Da verificare nell'uso.
7. Piccole cose: il patrimonio netto è colorato di verde come un guadagno; creando un conto si sceglie "Attività/Passività", parole da contabile.

## Aree di lavoro

Le voci dettagliate, con accettazione e dipendenze, sono nella [coda del piano](./PIANO_IMPLEMENTAZIONE.md#coda-per-gli-agenti). Riassunto delle aree:

- **Base comune** (prima di tutto): navigazione a cinque sezioni, intestazione standard con Da rivedere e Impostazioni, componenti nuovi (card dal basso / finestra, pulsante azione rotondo, riquadro numero, avatar persona), tabella `preferences`.
- **Aggiunta rapida e Categorie**: griglia con ciambella al centro, card di aggiunta senza scorrimento, rimborso in un tocco, data in un chip, campo nota unico.
- **Conti**: lista, nuovo conto, valute e cambio, dettaglio con sei azioni, Bilancio (anche dopo l'import).
- **Movimenti e Analisi**: lista con stato del rimborso, Hai pagato / Di tasca tua, Budget ricorrente.
- **Persone, debiti e ricorrenti**: sezione Impegni, pagina persona, registra rimborso, ricorrenti con calendario, Da rivedere.
- **Impostazioni e pagine vuote**: scelte predefinite, Profilo demo, stati vuoti.
