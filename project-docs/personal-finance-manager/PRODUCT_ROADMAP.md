# Personal Finance Manager - Product Roadmap v2

Data: 2026-07-08  
Stato: roadmap operativa corrente.  
Stack frontend gia' scelto: Expo, React Native, React Native Web, Expo Router, TypeScript.

## 0. Contesto e obiettivo

Questa app nasce prima di tutto per sostituire 1Money nel mio uso personale. Il motivo pratico e' chiaro: 1Money e' stata una buona app Android per tracciare spese, budget, conti, debiti, risparmi e valute, ma il passaggio a iPhone rende necessario avere una soluzione iOS, Web e Android con le stesse funzioni essenziali e una UI migliore.

L'obiettivo non e' copiare 1Money alla cieca. L'obiettivo e':

1. Importare in modo affidabile i dati esistenti da 1Money.
2. Raggiungere feature parity sulle funzioni quotidiane che rendono 1Money utile.
3. Migliorare fortemente UX, sync, privacy, forecast, investimenti, automazioni e setup.
4. Costruire una base abbastanza solida da poter diventare pubblica per altri utenti.

Definizione corretta di offline-first in questa roadmap:

- L'app deve funzionare senza connessione.
- Il dato locale deve essere sempre leggibile e modificabile.
- Ogni modifica fatta offline deve essere messa in coda.
- Appena torna la rete, il sync deve inviare e ricevere le modifiche.
- Il sync non deve bloccare l'inserimento di movimenti.
- Il rischio di perdita dati deve essere trattato come bug critico.

Il prodotto deve essere una app unica su tre superfici:

- Web app completa, usabile da desktop e mobile browser.
- App iOS, prioritaria per il mio uso personale.
- App Android, necessaria per feature parity con l'origine 1Money e per utenti futuri.

## 1. Fonti e assunzioni

Le feature di 1Money considerate qui derivano da:

- Google Play: https://play.google.com/store/apps/details?id=org.pixelrush.moneyiq
- Sito 1Money: https://1moneyapp.com/
- Esempio pubblico CSV 1Money in issue MyExpenses: https://github.com/mtotschnig/MyExpenses/issues/1039
- Ricerca competitor locale: `COMPETITIVE_RESEARCH.md`

1Money viene descritta pubblicamente con queste aree principali:

- Inserimento transazioni istantaneo, con importo come input principale.
- Grafici immediati per capire dove vanno i soldi.
- Budget per pianificare entrate e uscite.
- Debiti, risparmi e saldi di tutti gli account.
- Multi-currency con tassi aggiornati.
- Sync cloud multi-device.
- Export CSV.

Assunzioni da verificare con un export reale:

- Il CSV 1Money puo' cambiare lingua, separatore, formato data e formato decimale.
- Alcuni campi possono essere vuoti o avere nomi localizzati.
- Il CSV puo' contenere expense, income, transfer e cross-currency transfer.
- Note e comments vanno preservati anche se il modello interno cambia.

## 2. Principi non negoziabili

### 2.1 Data ownership

L'utente deve poter uscire dall'app in ogni momento.

Requisiti:

- Export completo in CSV e JSON.
- Backup completo ripristinabile.
- Nessuna feature deve tenere i dati ostaggio del cloud.
- Import 1Money deve preservare i campi originali in modo auditabile.

### 2.2 Rapid entry

La transazione manuale e' il cuore del prodotto.

Target:

- Apri app.
- Tocchi aggiungi.
- Inserisci importo.
- Confermi categoria/conto suggeriti.
- Salvi.

La spesa quotidiana deve richiedere 2-3 secondi quando merchant, categoria e conto sono prevedibili.

### 2.3 Local-first con sync

Offline-first non significa "solo offline".

La UX corretta:

- L'app parte anche senza rete.
- I dati gia' presenti sono disponibili.
- Le modifiche si salvano localmente subito.
- Il sync mostra stato comprensibile: sincronizzato, in attesa, errore, conflitto.
- L'utente non deve pensare al sync durante l'inserimento.

### 2.4 UI migliore di 1Money

La UI deve essere piu' chiara, moderna e coerente.

Linee guida:

- Mobile-first, ma web desktop non deve sembrare una app mobile stirata.
- Dashboard leggibile in meno di 10 secondi.
- Azioni principali sempre raggiungibili.
- Filtri potenti ma non invadenti.
- Colori e icone utili, non decorativi.
- Nessuna schermata importante deve dipendere da testo lungo di spiegazione.

### 2.5 Pubblicabile in futuro

Anche se l'app nasce per uso personale, le scelte devono evitare vicoli ciechi.

Requisiti:

- Onboarding pulito.
- Privacy policy e gestione account.
- Migrazioni DB.
- Test su import, sync e calcoli.
- Setup dati demo.
- App store readiness.

## 3. Ordine generale di importanza

Questa e' la sequenza consigliata. Ogni punto dipende da quelli sopra.

1. Modello dati locale affidabile.
2. Import 1Money CSV.
3. Conti, categorie e transazioni base.
4. Inserimento rapido.
5. Storico, ricerca e filtri.
6. Dashboard saldi e spese.
7. Budget, debiti, risparmi e multi-currency.
8. Backup/export.
9. Sync multi-device robusto.
10. UI responsive Web/iOS/Android.
11. Ricorrenze e abbonamenti.
12. Regole automatiche.
13. Forecast cashflow.
14. Allegati e OCR.
15. Patrimonio, asset e investimenti.
16. Setup pubblico, onboarding, sicurezza e supporto.
17. Bank sync opzionale.
18. AI e automazioni avanzate.

## 4. Fase 0 - Fondamenta tecniche minime

Questa fase viene prima delle feature visibili. Serve a non rifare tutto dopo.

### 4.1 Database locale

Priorita': P0  
Perche': senza DB locale non esiste offline-first reale.

Requisiti:

- Storage locale su iOS, Android e Web.
- Transazioni atomiche per salvare movimenti e righe collegate.
- Migrazioni versionate.
- Indici su data, account, categoria, merchant, importo e stato sync.
- Soft delete o tombstone per sync e recupero.

Da decidere lato implementazione:

- SQLite su mobile.
- IndexedDB/WebSQL-compatible layer o adapter web.
- Eventuale libreria local-first compatibile con React Native.

### 4.2 Identificatori stabili

Priorita': P0  
Perche': sync, import e merge non funzionano con ID fragili.

Requisiti:

- Ogni record ha UUID generato client-side.
- Ogni modifica ha `created_at`, `updated_at`, `deleted_at`.
- Ogni modifica sincronizzabile ha `device_id`, `sync_version` o `change_id`.
- Gli import hanno `import_batch_id` e `source_row_hash`.

### 4.3 Modello transazionale

Priorita': P0  
Perche': spese, entrate, trasferimenti e split devono stare nello stesso sistema.

Modello consigliato:

- `transactions`: contenitore logico, data, tipo, nota, merchant, stato, import metadata.
- `transaction_lines`: righe contabili, account/category/asset, amount, currency, direction.
- `accounts`: conti reali o manuali.
- `categories`: categorie e sottocategorie.
- `merchants`: negozi/controparti normalizzate.

Questo permette:

- Expense semplice.
- Income semplice.
- Transfer tra conti.
- Split transaction.
- Rimborso.
- Cambio valuta.
- Commissioni.
- Movimenti di investimento.

### 4.4 Calcoli derivati

Priorita': P0  
Perche': i saldi non devono divergere.

Regola:

- Il saldo reale deve essere derivabile dai movimenti piu' eventuali balance adjustments.
- Cache e summary sono ammessi, ma devono essere rigenerabili.

Requisiti:

- Saldo per account.
- Saldo per valuta.
- Patrimonio totale.
- Spesa per categoria.
- Spesa per periodo.
- Storico patrimonio.

## 5. Fase 1 - Feature parity con 1Money

Questa e' la fase piu' importante. L'app deve diventare usabile al posto di 1Money prima di inseguire feature avanzate.

### 5.1 Import 1Money CSV

Priorita': P0, prima feature utile reale  
Obiettivo: migrare anni di dati senza perdere significato.

CSV 1Money osservato pubblicamente:

```text
Date Type From account To account Amount Currency Amount2 Currency2 Notes Comments
01.01.2022 Expense Account1 Presents 100 Eur 100 Eur birthday present
01.01.2022 Income Account1 Salary Category 1000 Eur 1000 EUR montly salary for January
01.01.2022 Transfer Account1 Account2 1000 Eur 900 USD moved some money between cards
```

Mapping iniziale:

- `Date` -> data movimento.
- `Type` -> `expense`, `income`, `transfer`.
- `From account` -> conto principale.
- `To account` -> categoria per expense/income, conto destinazione per transfer.
- `Amount` + `Currency` -> importo lato conto principale.
- `Amount2` + `Currency2` -> importo lato categoria o conto destinazione.
- `Notes` -> nota utente.
- `Comments` -> commento o nota secondaria.

Requisiti import:

- Wizard guidato.
- Preview prima di salvare.
- Rilevamento automatico separatore: comma, semicolon, tab.
- Rilevamento formato data: `dd.MM.yyyy`, `dd/MM/yyyy`, `yyyy-MM-dd`.
- Rilevamento formato decimale: punto o virgola.
- Rilevamento encoding.
- Creazione automatica conti mancanti.
- Creazione automatica categorie mancanti.
- Mapping manuale dei campi se l'auto-detect fallisce.
- Report finale: righe importate, righe saltate, errori, duplicati.
- Possibilita' di annullare un import batch.
- Conservazione dei valori originali della riga CSV.

Gestione duplicati:

- Calcolare hash stabile da data, tipo, account, categoria, amount, currency, note.
- Avvisare se una riga sembra gia' importata.
- Consentire import duplicati solo con conferma esplicita.

Edge case obbligatori:

- Transfer tra valute diverse.
- Categoria mancante.
- Account con stesso nome ma valuta diversa.
- Importi negativi.
- Note con separatori dentro virgolette.
- Righe vuote o corrotte.
- Valute scritte come `Eur`, `EUR`, `Euro`, simbolo valuta.

Acceptance criteria:

- Posso esportare da 1Money e importare senza editare il CSV.
- Dopo import vedo gli stessi saldi principali.
- Posso filtrare le transazioni importate per batch.
- Posso cancellare e rifare l'import.

### 5.2 Conti

Priorita': P0  
Parita' 1Money: saldi di tutti gli account e gestione risparmi/debiti.

Tipi conto:

- Contanti.
- Conto corrente.
- Carta di debito.
- Carta di credito.
- Prepagata.
- PayPal.
- Satispay.
- Revolut o simili.
- Conto deposito.
- Conto investimento.
- Debito/prestito.
- Risparmio obiettivo.
- Asset manuale.

Campi:

- Nome.
- Tipo.
- Valuta principale.
- Saldo iniziale.
- Data saldo iniziale.
- Icona.
- Colore.
- Inclusione nel patrimonio.
- Stato: attivo, nascosto, archiviato.

Funzioni:

- Lista conti con saldo.
- Dettaglio conto con timeline.
- Correzione saldo tramite adjustment.
- Nascondere account non piu' usati senza cancellare storico.
- Ordinamento manuale.

### 5.3 Categorie e sottocategorie

Priorita': P0  
Parita' 1Money: categorie per capire dove vanno i soldi.

Requisiti:

- Categorie expense.
- Categorie income.
- Sottocategorie.
- Icona e colore.
- Categoria archiviata.
- Categoria "Other" controllata.
- Merge categorie.
- Rinomina senza perdere storico.

UX:

- Picker categoria rapido.
- Categorie recenti in alto.
- Ricerca categoria.
- Suggerimento in base a merchant e importo.

### 5.4 Inserimento rapido transazioni

Priorita': P0  
Parita' 1Money: "Add transactions instantly".

Flusso base:

1. Tap su `+`.
2. Input importo grande.
3. Selezione tipo: spesa, entrata, trasferimento.
4. Conto suggerito.
5. Categoria suggerita.
6. Nota opzionale.
7. Salva.

Miglioramenti rispetto a 1Money:

- Tastierino numerico con calcolatrice.
- Bottoni rapidi per oggi, ieri, altro giorno.
- Categoria e conto precompilati dall'ultima scelta.
- Merchant recenti.
- Duplicazione transazione.
- Template transazione.
- Swipe o long press per ripetere una spesa.

Acceptance criteria:

- Spesa semplice salvabile in massimo 3 tap dopo l'importo.
- L'app non richiede rete.
- Il salvataggio e' immediato.

### 5.5 Tipi movimento

Priorita': P0

Tipi iniziali:

- Spesa.
- Entrata.
- Trasferimento.
- Correzione saldo.
- Rimborso.
- Debito dato.
- Debito ricevuto.
- Pagamento debito.
- Risparmio accantonato.

Tipi futuri:

- Dividendo.
- Interesse.
- Acquisto investimento.
- Vendita investimento.
- Commissione.
- Cambio valuta.

### 5.6 Storico transazioni

Priorita': P0  
Parita' 1Money: vedere, cercare e correggere il passato.

Viste:

- Timeline globale.
- Timeline per conto.
- Timeline per categoria.
- Vista mensile.
- Vista giorno.

Filtri:

- Periodo.
- Account.
- Categoria.
- Tipo.
- Valuta.
- Importo min/max.
- Merchant.
- Note.
- Import batch.
- Stato sync.

Azioni:

- Modifica.
- Duplica.
- Elimina.
- Cambia categoria.
- Sposta conto.
- Selezione multipla.
- Export selezione.

### 5.7 Dashboard principale

Priorita': P0  
Parita' 1Money: "expenses at a glance".

Sezioni minime:

- Patrimonio totale.
- Liquidita' disponibile.
- Spese del periodo.
- Entrate del periodo.
- Differenza entrate/uscite.
- Grafico categorie.
- Lista conti.
- Ultime transazioni.

Miglioramenti:

- Cards riordinabili.
- Periodo selezionabile: settimana, mese, trimestre, anno, custom.
- Tap su ogni numero per aprire il dettaglio.
- Stato sync visibile ma discreto.

### 5.8 Budget

Priorita': P0/P1  
Parita' 1Money: pianificare entrate e uscite.

Funzioni base:

- Budget mensile per categoria.
- Budget totale mensile.
- Alert superamento.
- Progress bar.
- Budget income opzionale.
- Mese personalizzato con giorno di inizio configurabile.

Miglioramenti:

- Rollover.
- Budget per sottocategoria.
- Budget settimanale, mensile, annuale.
- Budget "fixed" e "flex".
- Sinking funds per spese future.
- Budget escluso da certe transazioni.

### 5.9 Debiti

Priorita': P0/P1  
Parita' 1Money: track debts.

Funzioni:

- Debito che devo pagare.
- Credito che devo ricevere.
- Persona/controparte.
- Scadenza opzionale.
- Pagamento parziale.
- Storico pagamenti.
- Stato: aperto, parziale, chiuso.

Miglioramenti:

- Reminder.
- Collegamento a transazioni reali.
- Nota su accordo o motivo.
- Export debiti.

### 5.10 Risparmi e obiettivi

Priorita': P0/P1  
Parita' 1Money: track savings and goals.

Funzioni:

- Obiettivo con nome, importo target e data target.
- Account collegato o saldo manuale.
- Progress bar.
- Movimenti di accantonamento.
- Obiettivi inclusi/esclusi da liquidita' spendibile.

Miglioramenti:

- Calcolo contributo mensile necessario.
- Forecast raggiungimento obiettivo.
- Obiettivi con piu' account collegati.

### 5.11 Multi-currency

Priorita': P0/P1  
Parita' 1Money: multiple currencies e exchange rates.

Funzioni:

- Valuta base utente.
- Account in valute diverse.
- Transazioni in valuta diversa dal conto.
- Transfer cross-currency.
- Tasso cambio manuale.
- Tasso cambio automatico opzionale.
- Storico tassi usati per audit.

Regola:

- Mai ricalcolare lo storico in modo distruttivo quando cambiano i tassi.
- Il tasso usato da una transazione deve restare salvato.

### 5.12 Ricorrenze

Priorita': P1  
Parita' probabile 1Money e competitor.

Funzioni:

- Spese ricorrenti.
- Entrate ricorrenti.
- Trasferimenti ricorrenti.
- Frequenza: giornaliera, settimanale, mensile, annuale, custom.
- Data prossima occorrenza.
- Generazione automatica o conferma manuale.
- Reminder.

Esempi:

- Affitto.
- Stipendio.
- Netflix.
- Spotify.
- Palestra.
- Bollette.
- PAC investimento.

### 5.13 Backup ed export

Priorita': P0  
Motivo: 1Money ha reso evidente che l'utente deve poter recuperare i propri dati.

Funzioni:

- Export CSV transazioni.
- Export JSON completo.
- Backup cifrato.
- Restore backup.
- Export singolo account.
- Export periodo.
- Export compatibile spreadsheet.

Acceptance criteria:

- Posso ricostruire il mio archivio senza il server.
- Posso fare backup prima di ogni import.
- Posso scaricare tutto dal web e da mobile.

### 5.14 Sicurezza locale

Priorita': P1 personale, P0 pubblico

Funzioni:

- Biometria su iOS/Android.
- PIN app.
- Auto-lock.
- Nascondi importi in app switcher.
- Opzione per cifrare database locale se supportata dallo stack scelto.

## 6. Fase 2 - Miglioramenti "figli" rispetto a 1Money

Questa fase rende l'app migliore, non solo equivalente.

### 6.1 Sync multi-device robusto

Priorita': P0 dopo MVP locale  
Ispirazione: Actual, Monarch, Securo, Wealthfolio.

Obiettivo:

- Web, iPhone e Android devono avere gli stessi dati.
- Ogni device puo' lavorare offline.
- Il sync deve riprendere dopo errori di rete.

Requisiti UX:

- Indicatore: `Synced`, `Offline`, `Syncing`, `Needs attention`.
- Lista errori sync leggibile.
- Retry manuale.
- Ultima sincronizzazione visibile.
- Nessun blocco durante inserimento.

Requisiti tecnici:

- Change log locale.
- Push/pull incrementale.
- Operazioni idempotenti.
- Tombstone per delete.
- Risoluzione conflitti.
- Versionamento schema.
- Test di sync offline/online.

Politica conflitti iniziale:

- Modifiche su campi diversi si uniscono.
- Stesso campo modificato su due device: last-write-wins con log visibile.
- Delete vs update: chiedere conferma se il record e' importante, altrimenti delete vince ma resta recuperabile per un periodo.

### 6.2 Split transaction

Priorita': P1 alta  
Motivo: una review pubblica di 1Money cita proprio la mancanza di split come problema pratico.

Funzioni:

- Una spesa divisa su piu' categorie.
- Importo residuo sempre visibile.
- Split percentuale o importo fisso.
- Split con note per riga.
- Split template per supermercato, Amazon, viaggi.

Esempio:

- Esselunga 84.20 EUR:
  - Alimentari 62.10
  - Casa 12.40
  - Animali 9.70

### 6.3 Regole automatiche

Priorita': P1 alta  
Ispirazione: Securo, Firefly III, Actual, Lunch Money, Tiller.

Funzioni:

- Se merchant contiene `Esselunga`, categoria `Spesa`.
- Se importo e merchant corrispondono a Netflix, ricorrenza `Abbonamenti`.
- Se conto e importo corrispondono, suggerisci transfer.
- Se nota contiene keyword, assegna tag.

Tipi regola:

- Merchant.
- Note/commenti.
- Importo esatto.
- Importo range.
- Account.
- Valuta.
- Periodicita'.

UX:

- Regola creabile da una transazione esistente.
- Preview di quante transazioni verrebbero modificate.
- Esecuzione retroattiva opzionale.
- Log di cosa ha cambiato una regola.

### 6.4 Merchant e normalizzazione nomi

Priorita': P1

Funzioni:

- Merchant separato dalla nota.
- Alias merchant.
- Merge merchant.
- Icona merchant opzionale.
- Spesa per merchant.

Esempio:

- `ESSELUNGA SPA MILANO`, `Esselunga`, `ESSELUNGA 123` -> `Esselunga`.

### 6.5 Centro ricorrenze e abbonamenti

Priorita': P1  
Ispirazione: Rocket Money, Wallos, Monarch, Simplifi.

Funzioni:

- Lista abbonamenti.
- Costo mensile equivalente.
- Costo annuale.
- Prossima data pagamento.
- Stato: attivo, pausato, cancellato.
- Notifica prima del rinnovo.
- Rilevamento da transazioni simili.

Miglioramento:

- Vista "quanto pago all'anno in abbonamenti".
- Suggerimento: abbonamenti non usati o aumentati.

### 6.6 Cashflow forecast

Priorita': P1  
Ispirazione: PocketSmith, Simplifi, Securo, Helius.

Funzioni:

- Saldo previsto per account.
- Saldo previsto globale.
- Entrate ricorrenti future.
- Spese ricorrenti future.
- Obiettivi e accantonamenti.
- Scenario semplice: aggiungi o rimuovi una spesa futura.

Domande a cui deve rispondere:

- Quanto avro' sul conto a fine mese?
- Posso permettermi questa spesa?
- Quando rischio di scendere sotto una soglia?
- Quanto risparmio se cancello questi abbonamenti?

### 6.7 Patrimonio netto

Priorita': P1  
Ispirazione: Monarch, Empower, Kubera, Wealthfolio.

Funzioni:

- Net worth totale.
- Storico patrimonio.
- Asset inclusi/esclusi.
- Debiti sottratti.
- Breakdown per tipo asset.
- Grafico crescita.

Asset iniziali:

- Cash.
- Conti.
- Depositi.
- Investimenti manuali.
- Crypto manuali.
- Metalli preziosi.
- Immobili manuali.
- Auto o oggetti di valore.

### 6.8 Asset management con regole di crescita

Priorita': P1/P2  
Ispirazione forte: Securo.

Funzioni:

- Asset manuale con valore iniziale.
- Valutazione corrente.
- Regola di crescita annua.
- Valutazione manuale periodica.
- Storico valutazioni.

Esempi:

- Conto deposito con interesse semplice.
- Conto deposito con interesse composto.
- Immobile con rivalutazione stimata.
- Oro in grammi con prezzo aggiornabile.

### 6.9 Investimenti base

Priorita': P1/P2  
Ispirazione: Wealthfolio, Ghostfolio, Empower, MoneyWiz.

Funzioni:

- Account investimento.
- Posizione manuale.
- Ticker/ISIN opzionale.
- Quantita'.
- Prezzo medio.
- Prezzo corrente manuale o automatico futuro.
- Valore corrente.
- Guadagno/perdita.
- Rendimento percentuale.
- Dividendi.
- Interessi.

Non fare subito:

- Trading avanzato.
- Tax reporting completo.
- Rebalancing automatico.

### 6.10 Report e analytics

Priorita': P1

Report iniziali:

- Spesa per categoria.
- Spesa per merchant.
- Entrate vs uscite.
- Net worth nel tempo.
- Saldo per account.
- Budget performance.
- Abbonamenti annualizzati.

Report avanzati:

- Trend mensile categoria.
- Sparklines per categoria, ispirazione Securo.
- Anomaly detection.
- Savings rate.
- Burn rate.
- Top aumenti rispetto al mese precedente.

### 6.11 Allegati

Priorita': P1/P2

Funzioni:

- Foto scontrino.
- PDF ricevuta.
- Immagini multiple.
- Allegato su transazione.
- Allegato su asset o debito.
- Sync allegati.

Requisiti:

- Compressione immagini.
- Upload in background.
- Stato sync allegato separato dalla transazione.
- Download on demand.

### 6.12 OCR

Priorita': P2

Funzioni:

- Foto scontrino.
- Estrazione importo.
- Estrazione data.
- Estrazione merchant.
- Suggerimento categoria.
- Creazione bozza transazione.

Regola:

- OCR deve creare una bozza, non salvare direttamente senza conferma.

### 6.13 Natural language entry

Priorita': P2  
Ispirazione: gullak e AI competitor.

Esempi:

- `18.40 esselunga ieri con revolut`
- `stipendio 2300 domani conto intesa`
- `30 benzina carta oggi`

Output:

- Tipo.
- Importo.
- Data.
- Merchant.
- Conto.
- Categoria.
- Nota.

### 6.14 AI utile

Priorita': P2/P3  
Ispirazione: Securo AI agents, Copilot, Origin, Wealthfolio.

Principio:

- AI opzionale, spiegabile e disattivabile.
- Nessun dato finanziario inviato a provider esterni senza consenso esplicito.

Funzioni possibili:

- Categorizzazione suggerita.
- Insight mensile.
- Domande sui dati: "quanto ho speso di ristoranti negli ultimi 6 mesi?".
- Rilevamento anomalie.
- Suggerimenti su abbonamenti.
- Agent locale/self-hosted in futuro.

### 6.15 Bank sync opzionale

Priorita': P3, non MVP  
Motivo: in Europa/Italia PSD2 e provider aggiungono complessita' legale, UX e costi.

Prima fare:

- Import manuale eccellente.
- CSV import generic.
- Rules engine.
- Reconciliation.

Poi valutare:

- GoCardless Bank Account Data per PSD2 EU.
- TrueLayer.
- Tink.
- Plaid per US/UK se mai serve.
- Enable Banking, ispirazione Securo.

Requisiti se si fa:

- Bank sync opzionale.
- Account manuali sempre supportati.
- Import review prima di accettare transazioni.
- Auto-match transfer.
- Auto-categorization con regole modificabili.

## 7. Fase 3 - Setup iniziale e pubblicabilita'

Questa sezione serve per trasformare una app personale in prodotto utilizzabile da altri.

### 7.1 Onboarding

Priorita': P0 pubblico

Percorsi:

1. Importa da 1Money.
2. Inizia da zero.
3. Prova con dati demo.
4. Import CSV generico.

Onboarding minimo:

- Scegli valuta base.
- Crea primo account.
- Scegli categorie predefinite o crea custom.
- Scegli se attivare sync.
- Scegli protezione PIN/biometria.
- Mostra come aggiungere la prima transazione.

Regola:

- L'utente deve arrivare alla dashboard entro 2 minuti.

### 7.2 Preset categorie

Priorita': P0 pubblico

Preset iniziale italiano:

- Casa.
- Spesa.
- Ristoranti.
- Trasporti.
- Auto.
- Salute.
- Svago.
- Abbonamenti.
- Shopping.
- Viaggi.
- Regali.
- Tasse.
- Stipendio.
- Rimborsi.
- Investimenti.
- Interessi.

Requisiti:

- L'utente puo' modificare tutto.
- Le categorie predefinite non devono essere speciali o bloccate.
- Supporto lingue futuro.

### 7.3 Dati demo

Priorita': P1 pubblico

Serve per:

- Testare l'app senza inserire dati veri.
- Fare screenshot app store.
- Fare demo web.
- Sviluppare UI.

Dataset demo:

- 3 account.
- 80 transazioni.
- 8 categorie.
- 3 abbonamenti.
- 2 obiettivi risparmio.
- 1 debito.
- 1 asset investimento.

### 7.4 Auth

Priorita': P0 per sync pubblico, non obbligatoria per local-only.

Modalita':

- Local-only senza account.
- Account email/password per sync.
- Magic link opzionale.
- OAuth Apple/Google opzionale.

Requisiti:

- Reset password.
- Cambio email.
- Delete account.
- Export prima della cancellazione.
- Session management.

### 7.5 Privacy e sicurezza prodotto

Priorita': P0 pubblico

Requisiti:

- Privacy policy chiara.
- Terms.
- Data deletion.
- Export completo.
- Cifratura in transit.
- Cifratura at rest server.
- Possibile E2E encryption in fase avanzata.
- Nessuna vendita dati.
- Telemetria opt-in o minimale e anonima.

Messaggio prodotto:

- I tuoi dati finanziari sono tuoi.
- L'app funziona anche senza cloud.
- Il cloud serve a sincronizzare, non a intrappolare i dati.

### 7.6 Sync setup

Priorita': P0 pubblico

UX:

- `Local only` per chi non vuole account.
- `Sync my devices` per chi vuole Web/iOS/Android.
- Spiegazione breve di cosa viene sincronizzato.
- Stato device collegati.
- Logout da singolo device.
- Revoca device.

### 7.7 Gestione device

Priorita': P1 pubblico

Funzioni:

- Lista dispositivi.
- Nome device.
- Ultima sincronizzazione.
- Stato.
- Revoca accesso.
- Force resync.

### 7.8 Supporto import generico

Priorita': P1 pubblico

Oltre a 1Money:

- CSV generico.
- Money Manager CSV.
- Wallet/BudgetBakers CSV se possibile.
- OFX/QIF/CAMT in futuro, ispirazione Securo/Firefly.

Funzioni:

- Column mapper.
- Salva template import.
- Preview.
- Undo batch.

### 7.9 Reconciliation

Priorita': P1 pubblico

Funzioni:

- Confronta saldo app con saldo reale.
- Inserisci adjustment.
- Marca transazioni come riconciliate.
- Report differenze.

Motivo:

- Dopo import e sync manuali, la fiducia nasce dal saldo corretto.

### 7.10 Localizzazione

Priorita': P1 pubblico

Lingue:

- Italiano.
- Inglese.

Supporto:

- Valute.
- Date.
- Numeri.
- Separatore decimale.
- Primo giorno settimana.
- Mese budget con giorno iniziale custom.

### 7.11 Accessibilita'

Priorita': P1 pubblico

Requisiti:

- Dynamic type.
- Contrasto sufficiente.
- Screen reader labels.
- Touch target adeguati.
- Navigazione tastiera su web.

### 7.12 App store readiness

Priorita': P1 pubblico

Asset:

- Icona.
- Screenshot iPhone.
- Screenshot iPad se supportato.
- Screenshot Android.
- Screenshot web.
- Privacy labels Apple.
- Data safety Google Play.
- Test account per review se serve.

Requisiti tecnici:

- Build EAS iOS.
- Build EAS Android.
- Versioning.
- Release notes.
- Crash reporting privacy-aware.

### 7.13 Documentazione utente

Priorita': P1 pubblico

Pagine:

- Come importare da 1Money.
- Come funziona offline e sync.
- Come fare backup/export.
- Come correggere un saldo.
- Come gestire categorie.
- Come annullare un import.

### 7.14 Supporto e feedback

Priorita': P2 pubblico

Funzioni:

- Email supporto.
- Export diagnostico senza dati sensibili.
- Segnala bug da app.
- Changelog.
- Roadmap pubblica opzionale.

## 8. Backend e sync - requisiti da decidere

Il backend non va scelto solo per CRUD. Il problema vero e' sync local-first.

### 8.1 Cosa deve fare il backend

Priorita': P0 se sync attivo.

Responsabilita':

- Autenticazione.
- Gestione utenti/workspace.
- Ricezione change log.
- Invio cambiamenti incrementali.
- Storage dati sincronizzati.
- Storage allegati.
- Backup server-side.
- Delete account.
- Rate limiting.
- Audit minimo.

Non deve fare nel MVP:

- Calcoli critici se il client puo' farli localmente.
- Bank sync.
- AI.
- Report complessi obbligatori.

### 8.2 Architettura sync consigliata

Approccio:

- Client local DB come esperienza primaria.
- Server come sync hub.
- Ogni modifica genera una change operation.
- Il server salva operations o stato normalizzato con versioni.
- Ogni device chiede solo cambiamenti dopo l'ultimo checkpoint.

Entita' syncabili:

- Accounts.
- Categories.
- Merchants.
- Transactions.
- Transaction lines.
- Budgets.
- Goals.
- Recurring rules.
- Assets.
- Attachments metadata.
- Rules.
- Settings utente.

Attenzione:

- Gli allegati non devono bloccare il sync delle transazioni.
- Le transazioni importate devono mantenere batch e raw source.
- Le eliminazioni devono syncare come tombstone.

### 8.3 Opzioni backend da valutare

Non decisione finale, ma criteri.

Opzione A: backend custom Node/TypeScript + Postgres

- Pro: massimo controllo, coerente con TypeScript.
- Pro: sync protocol personalizzato.
- Contro: piu' lavoro su auth, storage, deploy e sicurezza.

Opzione B: Supabase + Postgres + custom sync layer

- Pro: auth, storage, Postgres, realtime gia' pronti.
- Pro: velocita' sviluppo.
- Contro: sync offline conflittuale va progettato comunque.

Opzione C: servizio/libreria local-first dedicata

- Pro: puo' risolvere sync meglio di una soluzione custom.
- Contro: compatibilita' React Native/Web da verificare bene.

Opzione D: self-host first ispirato a Securo

- Pro: privacy forte, utenti tecnici, differenziazione.
- Contro: piu' complesso per utenti normali e app store.

Decisione consigliata:

- Prima implementare modello locale e import.
- Poi fare un prototipo sync piccolo con 2 device e 3 entita': account, category, transaction.
- Scegliere backend solo dopo avere dimostrato sync offline/online.

### 8.4 Requisiti minimi del prototipo sync

Test:

1. Creo transazione su iPhone offline.
2. Creo categoria su web online.
3. Torna online iPhone.
4. Entrambi i device convergono.
5. Modifico stessa transazione su due device.
6. Il conflitto viene risolto e loggato.
7. Elimino transazione su un device.
8. L'eliminazione arriva all'altro.

Successo:

- Nessun duplicato.
- Nessuna perdita dati.
- Stato sync chiaro.

## 9. Roadmap release

### Release 0.1 - Personal data rescue

Obiettivo: importare 1Money e vedere i dati.

Include:

- DB locale.
- Data model account/category/transaction.
- Import 1Money CSV.
- Lista conti.
- Timeline transazioni.
- Dashboard saldi base.
- Export JSON backup.

Non include:

- Sync.
- Budget avanzati.
- OCR.
- Bank sync.

### Release 0.2 - Daily driver personale

Obiettivo: usare l'app ogni giorno al posto di 1Money.

Include:

- Inserimento rapido.
- Modifica/elimina/duplica transazioni.
- Filtri e ricerca.
- Budget mensile.
- Debiti e risparmi base.
- Multi-currency manuale.
- Backup/restore.
- UI mobile iOS curata.

### Release 0.3 - Web + sync alpha

Obiettivo: usare Web e iPhone sugli stessi dati.

Include:

- Web responsive.
- Auth minima.
- Sync account/category/transaction.
- Stato sync.
- Gestione conflitti base.
- Device list minima.

### Release 0.4 - Feature parity completa

Obiettivo: 1Money parity con miglioramenti pratici.

Include:

- Ricorrenze.
- Split transaction.
- Regole automatiche.
- Report categorie/merchant.
- Export CSV.
- Sicurezza locale.
- Android build.

### Release 0.5 - Better than 1Money

Obiettivo: differenziare davvero.

Include:

- Subscription center.
- Cashflow forecast.
- Goals avanzati.
- Net worth history.
- Asset manuali.
- Allegati.
- Import CSV generico.

### Release 1.0 - Pubblicabile

Obiettivo: release usabile da altri.

Include:

- Onboarding completo.
- Dati demo.
- Privacy policy.
- Delete account.
- App store assets.
- Crash reporting privacy-aware.
- Documentazione import 1Money.
- Test import/sync/calcoli.
- Localizzazione IT/EN.

### Release 1.1+ - Advanced PFM

Include:

- Investimenti base.
- OCR.
- Natural language entry.
- AI opzionale.
- Bank sync opzionale.
- E2E encryption se compatibile con sync scelto.

## 10. Checklist test critica

### 10.1 Import 1Money

- Import CSV piccolo.
- Import CSV grande.
- Import con valute diverse.
- Import con transfer.
- Import con note contenenti separatori.
- Import ripetuto non duplica.
- Undo import funziona.
- Saldi dopo import coerenti.

### 10.2 Transazioni

- Expense crea decremento account.
- Income crea incremento account.
- Transfer decrementa origine e incrementa destinazione.
- Split mantiene totale corretto.
- Delete aggiorna saldi.
- Edit aggiorna saldi.
- Multi-currency mantiene tasso storico.

### 10.3 Offline

- Creo transazione offline.
- Modifico offline.
- Elimino offline.
- Chiudo e riapro app offline.
- Torno online e synca.

### 10.4 Sync

- Due device convergono.
- Retry dopo errore rete.
- Nessun duplicato dopo retry.
- Conflitto gestito.
- Delete propagato.

### 10.5 Backup

- Export completo.
- Restore su installazione pulita.
- Restore non duplica se fatto due volte senza reset.
- Backup leggibile dalla stessa versione e da una versione futura.

## 11. Metriche prodotto

Metriche personali:

- Tempo medio per aggiungere una spesa.
- Numero di tap per spesa semplice.
- Errori import.
- Differenza tra saldo app e saldo reale.
- Giorni consecutivi di uso.

Metriche pubbliche future:

- Completamento onboarding.
- Successo import.
- Errori sync.
- Crash-free sessions.
- Retention 7/30 giorni.
- Uso local-only vs sync.

Privacy:

- Le metriche pubbliche devono essere anonime o opt-in.
- Mai inviare importi, merchant, note o categorie come analytics grezzi.

## 12. Cose da non fare subito

Per mantenere focus:

- Non partire dal bank sync.
- Non partire dall'AI.
- Non partire dagli investimenti avanzati.
- Non fare una landing page prima dell'app.
- Non progettare pricing prima di avere daily usage personale.
- Non aggiungere social features.
- Non fare report complessi prima di avere transazioni affidabili.
- Non ottimizzare per utenti business nella prima fase.

## 13. Rischi principali

### 13.1 Sync fatto male

Rischio:

- Duplicati, perdita dati, conflitti invisibili.

Mitigazione:

- Prima modello locale.
- Poi prototipo sync piccolo.
- Test automatici.
- Log sync leggibile.
- Backup prima di migrazioni.

### 13.2 Import 1Money incompleto

Rischio:

- L'app non sostituisce la vecchia app.

Mitigazione:

- Usare export reale come fixture.
- Preservare raw CSV.
- Wizard con preview.
- Undo batch.

### 13.3 UI troppo complessa

Rischio:

- Diventa una Firefly mobile difficile, non una app quotidiana.

Mitigazione:

- Home semplice.
- Inserimento rapido sempre prioritario.
- Feature avanzate dietro schermate dedicate.

### 13.4 Backend scelto troppo presto

Rischio:

- Ci si blocca in uno stack non adatto al sync.

Mitigazione:

- Definire contratto sync.
- Prototipare con poche entita'.
- Scegliere dopo prova reale su Web/iOS.

## 14. Domande aperte per la prossima iterazione

1. Serve un export CSV reale di 1Money da usare come fixture di sviluppo.
2. Va deciso se il primo MVP deve essere iOS-first o Web-first.
3. Va scelto se la modalita' local-only deve essere disponibile anche nella release pubblica.
4. Va deciso quanto e' importante E2E encryption rispetto alla velocita' di sviluppo.
5. Va scelto se i budget devono essere semplici monthly budget o envelope-style.
6. Va deciso se le categorie iniziali devono essere italiane, inglesi o generate in base alla lingua device.
7. Va deciso se includere subito asset manuali o rimandarli dopo daily driver.

## 15. Direzione prodotto in una frase

Una app local-first con sync affidabile per sapere sempre dove sono i soldi, importare senza dolore da 1Money, registrare movimenti in pochi secondi e crescere nel tempo in un vero centro del patrimonio personale.
