# Personal Finance Manager — Ricerca competitiva

Aggiornamento mirato del 30 novembre 2026 · [Roadmap operativa](./PRODUCT_ROADMAP.md)

## Le app da cui imparare oggi

La ricerca di luglio copriva molti prodotti, dalle app per le spese ai gestionali patrimoniali. Questo aggiornamento approfondisce le alternative più vicine a chi usava 1Money e le novità che cambiano le nostre priorità. Le funzionalità elencate sono verificate su documentazione, changelog e schede degli sviluppatori. Rapidità di inserimento, qualità effettiva della migrazione e copertura bancaria restano da misurare sui flussi e sulle banche scelti.

| Riferimento | Cosa risulta dalle fonti | Cosa portare nel progetto |
| --- | --- | --- |
| **1Money / PixelRush** | Google Play descrive inserimento a partire dall’importo, conti, budget e valute. La scheda mostra un aggiornamento del 25 febbraio 2026. La disponibilità corrente della vecchia app iPhone nello store italiano resta non confermata. L’esempio di export inglese del 2022 mostra due importi e valute. [Google Play](https://play.google.com/store/apps/details?id=org.pixelrush.moneyiq) · [Esempio di migrazione](https://github.com/mtotschnig/MyExpenses/issues/1039) | Misurare l’inserimento con i default. Fare un import dedicato che conserva trasferimenti, note e cambi. |
| **FinEye** | Documenta import 1Money, pagamenti Apple Pay tramite Comandi Rapidi, regole e AI per classificare. La cronologia indica notifiche di acquisto Wallet anche online su iOS 27 nella 1.4.29 e scelta facoltativa della categoria dopo il pagamento nella 1.4.30. Il piano free include conti, debiti, obiettivi e analisi base. Budget, sync bancario e assistenti AI sono Pro. [App Store Italia](https://apps.apple.com/it/app/fineye-gestione-spese/id6504302154) · [Cronologia](https://apps.apple.com/us/app/fineye-budget-money-tracker/id6504302154) · [Piani](https://fineye.app/pricing) | Riferimento diretto per lo switch da 1Money e il flusso pagamento → categoria. In Quadra separare acquisizione, proposta e conferma, con un’interfaccia originale in tema scuro. |
| **Money Manager / Realbyte** | Disponibile sull’App Store italiano, con conti, sottocategorie, più valute, calcolatrice e vista calendario. [App Store italiano](https://apps.apple.com/it/app/money-manager-expense-budget/id560481810) | Benchmark diretto per l’inserimento manuale e il passaggio tra conti e categorie. |
| **Cashew** | iOS, Android e Web/PWA, import CSV e backup dell’archivio. La FAQ esplicita la copertura parziale del CSV rispetto al backup. [Repo ufficiale](https://github.com/jameskokoska/Cashew) · [FAQ](https://cashewapp.web.app/faq.html) | Progettare sia un export leggibile da altri strumenti sia un backup ripristinabile. Provare entrambi con la stessa fixture. |
| **Wallet / BudgetBakers** | L’import avviene sul Web e offre mapping, anteprima e rimozione per batch. Accetta virgola decimale e richiede una sola valuta per conto nel file. Il supporto documenta casi in cui i Planned Payments possono produrre doppioni con più dispositivi offline. [Import Wallet](https://support.budgetbakers.com/hc/en-us/articles/7077275632274-Import-your-transactions-or-files) · [Planned Payments](https://support.budgetbakers.com/hc/en-us/articles/7149523920786-Setup-Planned-Payments) | Importare più conti da un file 1Money direttamente su iPhone e validare ciascun lato dei trasferimenti. Dare un’identità univoca alle occorrenze future. |
| **MoneyCoach** | Offre scorciatoie iOS, widget interattivi e acquisizione di pagamenti Wallet idonei tramite un’automazione personale configurata in Shortcuts. [Funzioni MoneyCoach](https://moneycoach.ai/features) · [Guida Wallet](https://moneycoach.ai/guides/how-to-import-apple-pay-wallet-transactions-to-moneycoach) | Prima scorciatoia «Aggiungi spesa», poi prototipo su pagamenti compatibili con revisione e deduplica. |
| **Copilot Money** | La guida Web documenta totali del risultato filtrato, navigazione da tastiera e revisione in blocco. Da settembre anche iOS mostra i totali dei risultati. Il prodotto è indicato per gli Stati Uniti. [Guida Web](https://help.copilot.money/en/articles/11780342-copilot-money-for-web) · [Dispatch](https://www.copilot.money/dispatch) | Far emergere subito movimenti da verificare e correzioni ripetitive. Mostrare entrate, uscite e netto della selezione. |
| **YNAB** | A settembre ha annunciato il nuovo convertitore CSV con regole condivise con l’import bancario. Il 23 novembre ha introdotto filtri di revisione in blocco su iOS. Documenta l’import diretto da alcune banche italiane. [Import da file](https://www.ynab.com/whats-new/file-based-import-elevated) · [Novità iOS](https://www.ynab.com/whats-new) · [Paesi](https://support.ynab.com/en_us/direct-import-in-europe-Syae1z_A9?mobile-help=true) | Condividere la logica di revisione fra fonti e raggruppare per controparte, trasferimenti e categorie mancanti. |
| **Actual Budget 26.11.0** | Sincronizzazione bancaria a intervalli mentre l’app è aperta, report per tag e navigazione configurabile. La cifratura end-to-end opzionale dei dati sincronizzati è documentata a parte dal database locale. [Release](https://actualbudget.org/docs/releases/) · [Sync](https://actualbudget.org/docs/getting-started/sync/) | Controllo locale dei dati, filtri dei report e operazioni ripetibili con esito visibile. Il budget a buste resta opzionale nel nostro percorso. |
| **Lunch Money** | Il 25 novembre ha aggiornato il riconoscimento delle date europee negli import e la gestione delle categorie nelle analisi. Il filtro per valuta è disponibile da settembre, mentre il changelog API documenta la specifica v2.11.2. [Changelog app](https://feedback.lunchmoney.app/changelog) · [Changelog API](https://developers.lunchmoney.app/v2/changelog) | Confermare nell’anteprima formato data e valuta. Lasciare le integrazioni via API a quando il modello sarà stabile. |
| **Firefly III 6.7.14 / Data Importer 2.3.6** | L’importer separa pipeline di acquisizione e registro. La release dell’importer segnala esplicitamente che una nuova normalizzazione può cambiare il rilevamento dei duplicati. [Release Firefly III](https://github.com/firefly-iii/firefly-iii/releases/tag/v6.7.14) · [Release Data Importer](https://github.com/firefly-iii/data-importer/releases/tag/v2.3.6) · [Rilevamento duplicati](https://github.com/firefly-iii/docs/blob/main/docs/docs/references/data-importer/duplicate-detection.md) | Distinguere identità di import da regole di matching e provare il reimport anche dopo aggiornamenti del parser. |
| **Securo 0.23.0** | Le release di novembre introducono split per categoria, import assistito con revisione e storico degli obiettivi. La 0.23 aggiunge anche il confronto della performance patrimoniale con indici. [Release Securo](https://github.com/securo-finance/securo/releases) | Un’unica spesa per il saldo con porzioni corrette nei report. La revisione dei dati importati vale anche quando si passa dai CSV ai documenti. |
| **Wealthfolio 3.13.1** | La 3.13 aggiunge abbinamento in blocco dei trasferimenti, confronti fra periodi ed export esteso. La 3.13.1 indica come indisponibili i totali quando manca il cambio. [Changelog Wealthfolio](https://wealthfolio.app/changelog/) | Portare avanti il confronto tra periodi e i trasferimenti candidati. Per il patrimonio, mostrare con chiarezza quali importi restano fuori da un aggregato e perché. |
| **PocketSmith** | Scenari per conto con saldi previsti giorno per giorno e possibilità di partire da saldi manuali. [Scenari e forecast](https://learn.pocketsmith.com/calendar--forecasting/6a6X8SseDAXwf8ZqYunJuU/scenarios-everything-you-need-to-know-about-scenarios-in-pocketsmith/6a6X8SseDAQ8gWy6LCbMW8) | Calcolare il punto più basso della liquidità sul conto prima di introdurre simulazioni più lunghe. |
| **Monarch Money** | A novembre introduce la simulazione Monte Carlo per scenari Web di Monarch Plus. Le ricorrenze rinnovate sono in open beta. La FAQ conferma disponibilità in Stati Uniti e Canada. [Novità di novembre](https://www.monarch.com/blog/november-product-update) · [Disponibilità](https://help.monarch.com/hc/en-us/articles/19985735202068-Monarch-FAQs) | Ispirazione per scenari e qualità della revisione desktop. Per l’MVP bastano ricorrenze verificabili, un orizzonte breve e un caso «e se». |

## Dove possiamo distinguerci

1. **La migrazione si può controllare.** Un unico percorso da File a storico, con una lista delle righe problematiche, delta per conto e valuta, confronto con un saldo noto e annullamento. La differenza si misura verificando un archivio con trasferimenti, due valute e dati sovrapposti.
2. **Su iPhone funziona bene anche a mano.** L’importo viene per primo. Ultimi conto e categoria possono essere riutilizzati e si vedono prima della conferma. Il cronometro e la misura dei tocchi danno una risposta più utile di un elenco di scorciatoie.
3. **Il Web aiuta a rimettere ordine.** Una coda con motivi leggibili («conto ambiguo», «possibile trasferimento», «possibile doppione»), filtri, subtotali della selezione e modifiche in blocco con anteprima. Una regola salvata spiega quali righe toccherà e può essere riutilizzata sul prossimo CSV.
4. **La previsione risponde a una domanda concreta.** «Mi bastano i soldi su questo conto fino al prossimo stipendio?» Si può aprire il minimo previsto e leggere saldo di partenza, stipendio, bollette, carta e trasferimenti che lo spiegano. Si possono provare scenari senza alterare lo storico.
5. **L’archivio è portabile.** Uso locale senza account, export CSV e ripristino offline da un backup verificato. Cifratura del backup ed eventuale sync E2E hanno verifiche e modelli di recupero propri.

Questa combinazione è un’ipotesi di posizionamento. Per verificarla, confrontare 1Money, Realbyte, Cashew e Wallet sugli stessi compiti: inserire una spesa abituale, importare un trasferimento EUR/USD, reimportare un file sovrapposto, correggere due righe identiche legittime e ripristinare su un ambiente vuoto. Registrare tempo, errori, saldi e passaggi manuali. Usare dati sintetici anche per le prove future su ricorrenze e forecast.

Copilot e Monarch hanno introdotto connettori per assistenti esterni. Per il nostro caso, regole leggibili, totali verificabili e bozze da rivedere risolvono già gran parte del lavoro ripetitivo. Un assistente ha senso dopo aver misurato dove queste funzioni non bastano e definito quali dati può leggere o modificare. [Copilot Dispatch](https://www.copilot.money/dispatch) · [Monarch, novità di novembre](https://www.monarch.com/blog/november-product-update)

## Alternative e automazioni da confrontare

- **FinEye** è il riferimento più diretto per migrazione e acquisizione. Misurare passaggi per configurare l’automazione, qualità dell’assegnazione e gestione di una carta sconosciuta o di un doppione da CSV. Verificare nell’app se il piano gratis copre l’import e il rimborso parziale con scelta del conto di arrivo. La pagina dei piani è una fotografia, da ricontrollare quando serve. [App Store](https://apps.apple.com/it/app/fineye-gestione-spese/id6504302154) · [Piani](https://fineye.app/pricing)
- **MoneyCoach** descrive mapping carta, esercente e importo in un’automazione personale. Apple documenta il trigger Transazione al tocco della carta. Verificare sul dispositivo i campi effettivamente consegnati a Quadra e la copertura dei pagamenti online dichiarata da FinEye. [Guida MoneyCoach](https://moneycoach.ai/guides/how-to-import-apple-pay-wallet-transactions-to-moneycoach) · [Apple](https://support.apple.com/en-euro/guide/shortcuts/apd65c67538a/ios)
- **Cashew** è il confronto per un tracker gratuito su iPhone, Android e Web. Ha CSV generico, conti, budget e debiti. Per la migrazione da 1Money il maintainer indica di seguire il template. [App Store italiano](https://apps.apple.com/it/app/cashew-spese-e-budget-tracker/id6463662930) · [Discussione sull’import](https://github.com/jameskokoska/Cashew/issues/1006)
- **Securo** è il confronto self-hosted per conguagli, forecast e lavoro da Web. La guida documenta la registrazione sul proprio conto per il conguaglio in uscita. Il rimborso in entrata sul conto scelto resta da verificare. [Gruppi e conguagli](https://docs.usesecuro.com/docs/features/groups) · [Previsione](https://docs.usesecuro.com/docs/features/reports)
- **Wealthfolio** offre il nucleo locale gratuito su mobile e desktop, incluse spese, budget e investimenti. Il sync e l’acquisizione automatica da broker fanno parte di Connect. È un riferimento per separare archivio e servizi opzionali. [App locale](https://wealthfolio.app/) · [Connect](https://wealthfolio.app/connect/)

L’identità di Quadra rimane quella del progetto: base 1Money, rimborsi per persona con conto effettivo, acquisizione assistita e un archivio portabile tra iPhone, Web e Android. I riferimenti di design utili sono gerarchia degli importi, pochi tocchi e stato della revisione visibile. I mockup adottano i componenti, la palette e la navigazione di Quadra. [Flusso e criteri in roadmap](./PRODUCT_ROADMAP.md#pagamenti-da-wallet-e-categorizzazione)

## Open banking in Italia

- **Enable Banking** è il primo candidato per una prova personale read-only. Pubblica la copertura italiana e segnala che alcune banche su CBI Globe richiedono un’autenticazione forte aggiuntiva per accedere a più di 90 giorni di storico. I termini distinguono sandbox, produzione per conti collegati propri o valutazione e accordi per uso pubblico. La qualità va controllata per singolo istituto e tipo di conto. [Italia](https://enablebanking.com/docs/markets/it) · [Termini](https://enablebanking.com/terms/) · [FAQ API](https://enablebanking.com/docs/faq)
- **GoCardless Bank Account Data / Nordigen** è un riferimento per integrazioni esistenti. Actual documenta la chiusura delle nuove registrazioni da luglio 2025. Questa limitazione cambia la raccomandazione del catalogo originale. [Documentazione Actual](https://actualbudget.org/docs/advanced/bank-sync/gocardless/)
- **TrueLayer, Tink e Plaid** sono alternative da confrontare quando sono note le banche da servire. TrueLayer rimanda alle capacità per provider nella console e nelle API. Tink offre aggregazione sul mercato italiano e precisa che i dati disponibili variano. Anche Plaid include l’Italia nella copertura, con disponibilità per singola istituzione e prodotto. [TrueLayer](https://docs.truelayer.com/docs/supported-providers-table) · [Tink](https://tink.com/it/account-aggregation/) · [Plaid](https://support.plaid.com/hc/en-us/articles/27895826947735-What-Plaid-products-are-supported-in-each-country-and-region)
- **PSD3 e PSR** sono un elemento da seguire prima di un lancio commerciale. Al 30 novembre il Consiglio ha adottato la posizione in prima lettura e il testo è nel percorso legislativo. Per il prodotto contano l’accesso effettivo alle banche, il processo di consenso e revoca, i dati realmente esposti e gli accordi del fornitore. [Consiglio UE](https://data.consilium.europa.eu/doc/document/ST-15005-2026-INIT/en/pdf) · [Commissione europea](https://publications.europa.eu/resource/cellar/8b93d227-d797-11f1-b0c5-01aa75ed71a1.0001.03/DOC_1)

L’ordine proposto è import 1Money, CSV generico, riconciliazione e revisione, poi un eventuale collegamento di sola lettura. La prova deve coprire storico, carte, valuta, transazioni in sospeso che diventano contabilizzate, riconnessione dopo revoca, abbinamento a una spesa manuale e duplicati da CSV. Tariffe e copertura per banche specifiche richiedono conferma prima della scelta.

## Catalogo storico del 8 luglio 2026

I 59 profili qui sotto conservano gli spunti della prima ricerca. Versioni, disponibilità e stelle sono riferimenti di luglio. Le priorità e le verifiche del 30 novembre sono nelle sezioni sopra.

### 1. Quicken Classic / Quicken

- Fonti: [quicken.com](https://www.quicken.com/), [pricing/features](https://www.quicken.com/products/pricing-comparison/)
- Tipo: commerciale, desktop + mobile, storico leader PFM.
- Feature fighe:
  - Gestione molto completa: conti, budget, bollette, investimenti, report, tasse, in alcuni piani anche business/rental.
  - Approccio "life management": non solo spese, ma patrimonio, investimenti, pianificazione e documentazione.
  - Report potenti e personalizzabili, utili per utenti avanzati.
- Spunto per noi: avere un modello dati abbastanza ricco da crescere da tracker personale a centro del patrimonio.

### 2. YNAB

- Fonti: [ynab.com/features](https://www.ynab.com/features), [App Store](https://apps.apple.com/us/app/ynab/id1010865877)
- Tipo: commerciale, web/mobile, zero-based/envelope budgeting.
- Feature fighe:
  - Ogni euro/dollaro riceve un lavoro: budget proattivo, non semplice consuntivo.
  - Bank import, sync multi-device, uso anche offline.
  - YNAB Together: condivisione fino a piu' persone sotto una subscription.
  - Targets, goal tracking, loan calculator/planner, report su net worth e spending.
- Spunto per noi: budget come pianificazione viva, con aggiustamenti rapidi e focus comportamentale.

### 3. Monarch Money

- Fonti: [monarch.com](https://www.monarch.com/), [Google Play](https://play.google.com/store/apps/details?id=com.monarchmoney.mobile&hl=en_US)
- Tipo: commerciale, web/iOS/Android, successore spirituale di Mint per molti utenti.
- Feature fighe:
  - Tutti i conti in una vista unica: cash, carte, prestiti, investimenti e net worth.
  - Dashboard personalizzabile con budget, goal, performance investimenti e spese imminenti.
  - Collaborazione con partner o consulente senza costo extra.
  - Ricorrenze, subscriptions, bills calendar e notifiche.
- Spunto per noi: home altamente configurabile e forte supporto household/coppia.

### 4. Empower Personal Dashboard

- Fonti: [empower.com/tools](https://www.empower.com/tools), [transition page](https://www.empower.com/empower-personal-wealth-transition)
- Tipo: commerciale/free tools, wealth dashboard.
- Feature fighe:
  - Net worth e cashflow con conti collegati.
  - Portfolio analysis, retirement planner, allocation view e fee analyzer.
  - Buono per chi vuole monitorare ricchezza e investimenti piu' che fare budgeting minuzioso.
- Spunto per noi: modulo investimenti/patrimonio deve essere first-class, non un'aggiunta secondaria.

### 5. Quicken Simplifi

- Fonti: [Projected Cash Flow help](https://support.simplifi.quicken.com/en/articles/3357429-using-projected-cash-flow), [Spending Plan](https://www.quicken.com/blog/simplifi-spending-plan-better-than-budgeting/)
- Tipo: commerciale, web/mobile, piu' leggero di Quicken Classic.
- Feature fighe:
  - Spending Plan: budget centrato su income, bollette, ricorrenze e disponibilita' reale.
  - Projected Cash Flow: saldi futuri con promemoria income/bill/subscription.
  - Watchlists per monitorare categorie o merchant specifici.
- Spunto per noi: vista "quanto posso spendere davvero?" per conto e periodo.

### 6. Rocket Money

- Fonti: [Google Play](https://play.google.com/store/apps/details?id=com.truebill&hl=en_US), [pricing/bill negotiation](https://www.rocketmoney.com/learn/personal-finance/how-much-does-rocket-money-cost), [Monarch comparison](https://rocketmoney.com/learn/personal-finance/monarch-money-vs-rocket-money)
- Tipo: commerciale, mobile/web, subscriptions e bill optimization.
- Feature fighe:
  - Rileva abbonamenti e spese ricorrenti automaticamente.
  - Cancellazione abbonamenti e negoziazione bollette come servizio.
  - Budget, spending insights, net worth e account tracking.
- Spunto per noi: recurring/subscription center con stato attivo, costo annuo, reminder e priorita' di cancellazione.

### 7. Copilot Money

- Fonti: [copilot.money](https://www.copilot.money/), [Quick Start](https://help.copilot.money/en/articles/11157550-quick-start-guide), [Web app](https://help.copilot.money/en/articles/11780342-copilot-money-for-web)
- Tipo: commerciale, iPhone/iPad/Mac/Web, UX premium.
- Feature fighe:
  - AI/categorizzazione che impara dai pattern dell'utente.
  - Transaction review flow molto chiaro: l'utente conferma e migliora il modello.
  - Spending, budgets, investments, savings, cash flow, subscriptions e net worth.
  - Web app recente con filtri transazioni e calcoli totali per selezione.
- Spunto per noi: flusso "inbox transazioni da rivedere" e automazioni addestrabili dall'utente.

### 8. PocketSmith

- Fonti: [features](https://www.pocketsmith.com/features/), [calendar/forecasting](https://learn.pocketsmith.com/article/506-calendar-forecasting), [what-if scenarios](https://www.pocketsmith.com/blog/moving-from-mint-to-pocketsmith-budgets-calendar-and-forecasting/)
- Tipo: commerciale, forte su forecast e multi-currency.
- Feature fighe:
  - Forecast di cashflow e saldi futuri su calendario.
  - Scenari what-if: riduzione entrate, nuova rata, mutuo, acquisti grossi.
  - Multi-currency con conversioni e visione internazionale.
  - Ricerca transazioni molto potente.
- Spunto per noi: simulazioni semplici ma concrete, direttamente collegate ai saldi dei conti.

### 9. Tiller

- Fonti: [how Tiller works](https://tiller.com/how-tiller-works/), [Money Feeds help](https://help.tiller.com/en/articles/3278731-using-the-tiller-money-feeds-add-on-for-google-sheets)
- Tipo: commerciale, bank feeds dentro Google Sheets/Excel.
- Feature fighe:
  - Feed automatici da banche a spreadsheet.
  - AutoCat: regole di categorizzazione completamente controllate dall'utente.
  - Template, transaction splitting, manual transactions, daily email.
  - Massima flessibilita' per power user.
- Spunto per noi: offrire export/sync verso spreadsheet e regole trasparenti modificabili.

### 10. Lunch Money

- Fonti: [lunchmoney.app](https://lunchmoney.app/), [developer API](https://lunchmoney.dev/), [developers/community projects](https://lunchmoney.app/developers), [feature article](https://lunchmoney.app/blog/11-lunch-money-features-you-should-be-using-and-why)
- Tipo: commerciale indie, web-first.
- Feature fighe:
  - Multi-currency, bank sync, rules engine, tags, category groups.
  - Recurring items per entrate e uscite.
  - API pubblica e integrazioni community/Zapier.
  - Collaboratori illimitati e forte data portability.
- Spunto per noi: API e automazioni come feature di prodotto, non solo tool per sviluppatori.

### 11. Wallet by BudgetBakers

- Fonti: [Wallet product](https://budgetbakers.com/en/products/wallet/), [help center](https://support.budgetbakers.com/hc/en-us/articles/12212428113810-What-is-the-Wallet-app), [planned payments](https://support.budgetbakers.com/hc/en-us/articles/7149523920786-Setup-Planned-Payments)
- Tipo: commerciale, mobile/web, molto internazionale.
- Feature fighe:
  - Expense tracking, smart budgets, bank sync, planned payments, cashflow insights.
  - Multi-currency, import CSV/XLS/OFX.
  - Group Sharing con permessi per partner/famiglia.
  - Debiti, goal, planned payments e conti manuali.
- Spunto per noi: sharing granulare e planned payments integrati nella dashboard.

### 12. MoneyWiz

- Fonti: [wiz.money](https://www.wiz.money/), [App Store](https://apps.apple.com/us/app/moneywiz-2026-personal-finance/id1511185140), [release notes](https://help.wiz.money/en/articles/4492243-release-notes)
- Tipo: commerciale, iOS/macOS/Windows/Android.
- Feature fighe:
  - Conti bancari, carte, debiti, prestiti, budget, goal, bollette, abbonamenti, investimenti e crypto.
  - Bank sync con piu' provider, oltre a manual accounts e import OFX/QIF/CSV/MT940.
  - 30+ report, calendario e forecast su pagamenti programmati.
  - Apple Watch per bilanci, budget e transazioni rapide.
- Spunto per noi: completezza "tutto in uno" e ottimo supporto manuale anche senza bank sync.

### 13. Spendee

- Fonti: [spendee.com](https://www.spendee.com/), [pricing](https://www.spendee.com/pricing), [Google Play](https://play.google.com/store/apps/details?id=com.cleevio.spendee&hl=en_US)
- Tipo: commerciale, mobile/web.
- Feature fighe:
  - Sync di bank accounts, e-wallets e crypto wallet in una vista.
  - Smart budgets e overview immediata entrate/uscite.
  - Shared wallets per famiglia, coppia o gruppi.
  - Automatic categorization sulle transazioni bancarie.
- Spunto per noi: wallets condivisi per contesti separati: personale, coppia, viaggio, casa.

### 14. PocketGuard

- Fonti: [pocketguard.com](https://pocketguard.com/), [App Store](https://apps.apple.com/us/app/pocketguard-budget-planner-app/id949414211), [Experian review](https://www.experian.com/blogs/ask-experian/pocketguard-budgeting-app-review/)
- Tipo: commerciale, web/iOS/Android.
- Feature fighe:
  - "In My Pocket"/Leftover: disponibilita' spendibile dopo bollette, goal e savings.
  - Bill monitoring, recurring payments, custom budget, spending insights.
  - Debt payoff e savings goals.
- Spunto per noi: indicatore semplice di liquidita' disponibile, con spiegazione drill-down.

### 15. EveryDollar

- Fonti: [Ramsey EveryDollar](https://www.ramseysolutions.com/money/everydollar), [Google Play](https://play.google.com/store/apps/details?id=com.everydollar.android&hl=en_US), [paycheck planning](https://everydollar.help.ramseysolutions.com/hc/en-us/articles/11667520933773-Paycheck-Planning)
- Tipo: commerciale/freemium, zero-based budgeting.
- Feature fighe:
  - Budget zero-based molto semplice da capire.
  - Paycheck Planning per chi riceve piu' stipendi o ha entrate irregolari.
  - Due dates, bill reminders, expense reports, net worth tracker nei piani avanzati.
- Spunto per noi: modalita' per entrate irregolari/freelance e gestione mese per mese.

### 16. Goodbudget

- Fonti: [goodbudget.com](https://goodbudget.com/), [what you get](https://goodbudget.com/what-you-get/), [Google Play](https://play.google.com/store/apps/details?id=com.dayspringtech.envelopes&hl=en_US)
- Tipo: commerciale/freemium, envelope budgeting.
- Feature fighe:
  - Envelope budgeting virtuale molto comprensibile.
  - Sync e budget condiviso tra web, iPhone e Android.
  - Debt tracking e recurring/monthly envelopes.
- Spunto per noi: envelope come modalita' opzionale, utile per utenti che vogliono limiti concreti.

### 17. Emma

- Fonti: [emma-app.com](https://emma-app.com/), [Google Play](https://play.google.com/store/apps/details?id=com.emmaprod&hl=en_US)
- Tipo: commerciale, UK/EU/US oriented.
- Feature fighe:
  - Account aggregation, budgets, weekly reports, spending analysis.
  - Subscription tracking, overdraft alerts, balance notifications.
  - Credit score/reporting, rewards/cashback in alcuni mercati.
- Spunto per noi: notifiche intelligenti e weekly digest leggibile in pochi secondi.

### 18. Origin

- Fonti: [useorigin.com](https://useorigin.com/), [App Store](https://apps.apple.com/us/app/origin-ai-budget-and-track/id1637693312), [FAQ blog](https://useorigin.com/resources/blog/your-most-asked-questions-about-origin-answered)
- Tipo: commerciale, all-in-one financial platform.
- Feature fighe:
  - AI advisor, budgeting, spend tracking, investments e net worth.
  - Tax filing, estate planning e accesso a CFP/professionisti in alcuni piani.
  - Pensata come consolidamento di piu' app: budget, investimenti, credit, tax, estate.
- Spunto per noi: long-term roadmap puo' includere "financial life hub", non solo ledger.

### 19. Kubera

- Fonti: [kubera.com](https://www.kubera.com/), [family/dead man's switch](https://www.kubera.com/blog/kubera-family-plan)
- Tipo: commerciale, net worth tracker per patrimoni complessi.
- Feature fighe:
  - Traccia stocks, bonds, crypto, alternative assets, case, auto, debiti e valute.
  - Supporto crypto/DeFi piu' profondo di molte PFM generaliste.
  - Dead man's switch / beneficiary sharing per continuita' patrimoniale.
- Spunto per noi: asset manuali e non convenzionali devono essere parte del patrimonio.

### 20. Buxfer

- Fonti: [buxfer.com](https://www.buxfer.com/), [forecast help](https://www.buxfer.com/help/forecast/faq/how-should-i-use-budgets-and-reminders-for-an-accurate-forecast), [IOU](https://www.buxfer.com/features/iou/online-personal-finance-tools), [insights](https://www.buxfer.com/help/insights)
- Tipo: commerciale, web/mobile, power-user.
- Feature fighe:
  - Rules, tags, budgets, forecast, investments, retirement planner, API, backups.
  - IOU/split bills per debiti informali con amici/famiglia.
  - Upload/import e bank sync.
- Spunto per noi: split debts/crediti personali integrati nei movimenti.

### 21. NerdWallet App

- Fonti: [NerdWallet app page](https://www.nerdwallet.com/l/nerdwallet-app-track-your-wealth-and-build-your-future), [Google Play](https://play.google.com/store/apps/details?id=com.mobilecreditcards&hl=en_US), [App Store](https://apps.apple.com/us/app/nerdwallet-smart-money-app/id1174471607)
- Tipo: commerciale/free, finance assistant.
- Feature fighe:
  - Net worth dashboard con cashflow, investimenti, credit cards, loans, property.
  - Credit score e consigli personalizzati.
  - Recurring bills/subscriptions e one-click cancellation in alcuni contesti.
- Spunto per noi: "financial health" dashboard con suggerimenti azionabili.

### 22. Honeydue

- Fonti: [honeydue.com](https://www.honeydue.com/), [App Store](https://apps.apple.com/us/app/honeydue-couples-finance/id1157633945), [Google Play](https://play.google.com/store/apps/details?id=com.honeydue.honeydue&hl=en_US)
- Tipo: commerciale/free, coppie.
- Feature fighe:
  - Privacy selettiva: decidi cosa condividere col partner.
  - Budget, bills, account balances, conversazioni sulle transazioni.
  - Pensata per ridurre frizione di coppia, non per contabili.
- Spunto per noi: sharing selettivo a livello conto/categoria/transazione.

### 23. Zeta

- Fonti: [TechCrunch](https://techcrunch.com/2021/02/09/zeta-joint-card-seed/), [Fintech Labs](https://fintechlabs.com/startup-of-the-week-zeta-focuses-on-financial-management-for-couples/)
- Tipo: commerciale, coppie + joint banking.
- Feature fighe:
  - Mission control per coppie: account aggregation, budget, bills, net worth e goal.
  - Messaging legato alle transazioni.
  - Joint card/account come esperienza finanziaria condivisa.
- Spunto per noi: commenti e task su movimenti condivisi.

### 24. ProjectionLab

- Fonti: [projectionlab.com](https://projectionlab.com/), [pricing/features](https://projectionlab.com/pricing), [scenarios blog](https://projectionlab.com/blog/financial-planning-scenarios)
- Tipo: commerciale/freemium, planning/FIRE.
- Feature fighe:
  - Simula futuro finanziario, FIRE, casa, viaggi, part-time, rental income, scenari internazionali.
  - Cashflow visualization, tax estimation, Roth conversions, estate planning.
  - Monte Carlo e historical backtesting nei piani avanzati.
- Spunto per noi: modulo "simula il futuro" leggero ma integrato con dati reali.

### 25. Boldin

- Fonti: [boldin.com](https://www.boldin.com/), [pricing](https://www.boldin.com/retirement/pricing/), [Roth conversion explorer](https://www.boldin.com/retirement/how-to-model-roth-conversion-strategies-in-the-newretirement-planner/)
- Tipo: commerciale/freemium, retirement planning.
- Feature fighe:
  - What-if scenarios, real-time monitoring, Monte Carlo, cashflow analysis.
  - Roth Conversion Explorer, Social Security/retirement planning, coaching e community.
  - AI guidance nei piani premium.
- Spunto per noi: planning annuale/di vita come estensione del net worth tracker.

### 26. Maybe Finance

- Fonti: [GitHub](https://github.com/maybe-finance/maybe), [vision wiki](https://github.com/maybe-finance/maybe/wiki/vision)
- GitHub: ~54.3k stars, AGPL-3.0, Ruby, **archiviato/non mantenuto**.
- Tipo: open source, self-hosted personal finance + wealth management.
- Feature fighe:
  - Net worth tracking, account syncing, investment benchmarking, allocation, debt insights.
  - Retirement forecasting/planning e simulations nella visione originale.
  - UI moderna e ambizione da "Personal Finance OS".
- Spunto per noi: ottima ispirazione prodotto/UX, ma non base tecnica senza fork attivo.

### 27. Actual Budget

- Fonti: [actualbudget.org](https://actualbudget.org/), [GitHub](https://github.com/actualbudget/actual), [envelope docs](https://actualbudget.org/docs/getting-started/envelope-budgeting/), [release notes](https://actualbudget.org/docs/releases/)
- GitHub: ~27.4k stars, MIT, TypeScript, attivo.
- Tipo: open source, local-first, envelope budgeting.
- Feature fighe:
  - Local-first, privacy-focused, multi-device sync, optional E2E encryption.
  - Envelope budgeting, schedules, rules, bank sync tramite provider supportati.
  - Custom themes, reports e goal templates/automations in release recenti.
- Spunto per noi: riferimento principale per offline-first + sync + budget serio.

### 28. Firefly III

- Fonti: [firefly-iii.org](https://www.firefly-iii.org/), [GitHub](https://github.com/firefly-iii/firefly-iii), [docs introduction](https://docs.firefly-iii.org/explanation/firefly-iii/about/introduction/), [transactions docs](https://docs.firefly-iii.org/explanation/financial-concepts/transactions/)
- GitHub: ~23.9k stars, AGPL-3.0, PHP/Laravel, attivo.
- Tipo: open source, self-hosted PFM.
- Feature fighe:
  - Doppia scrittura, conti, budgets, categories, tags e report finanziari.
  - Import esterni, API REST, multi-currency.
  - Rule engine, recurring transactions, riconciliazione e struttura contabile piu' rigorosa.
- Spunto per noi: modello contabile solido e import/rules/report come pilastri.

### 29. Sure

- Fonti: [sure.am](https://sure.am/), [GitHub](https://github.com/we-promise/sure)
- GitHub: ~8.9k stars, AGPL-3.0, Ruby, attivo. Fork/community continuation di Maybe.
- Tipo: open source, self-hosted personal finance.
- Feature fighe:
  - Transazioni con filtri per data, account, categoria, merchant.
  - Rules per categorizzazione automatica.
  - Budget category-based e monitoraggio di quanto resta da spendere.
- Spunto per noi: prendere il meglio della UX Maybe con manutenzione community.

### 30. Ghostfolio

- Fonti: [ghostfol.io](https://ghostfol.io/en), [GitHub](https://github.com/ghostfolio/ghostfolio), [personal finance tools page](https://ghostfol.io/en/resources/personal-finance-tools/open-source-alternative-to-simple-portfolio)
- GitHub: ~8.9k stars, AGPL-3.0, TypeScript, attivo.
- Tipo: open source wealth management.
- Feature fighe:
  - Portfolio/net worth dashboard per cash, stocks, ETFs e crypto.
  - Asset allocation e decisioni data-driven sugli investimenti.
  - Privacy-first, self-hostable.
- Spunto per noi: grafici investimenti e asset allocation leggibili, con import/export.

### 31. Wallos

- Fonti: [wallosapp.com](https://wallosapp.com/), [GitHub](https://github.com/ellite/Wallos)
- GitHub: ~8.2k stars, GPL-3.0, PHP, attivo.
- Tipo: open source, self-hosted subscription tracker.
- Feature fighe:
  - Tracciamento abbonamenti, scadenze e payment schedules.
  - Categorie e multi-currency.
  - Visualizzazione costo ricorrente e impatto budget.
- Spunto per noi: modulo abbonamenti dedicato con costo mensile/annuo e reminder.

### 32. Wealthfolio

- Fonti: [wealthfolio.app](https://wealthfolio.app/), [GitHub](https://github.com/wealthfolio/wealthfolio), [features](https://wealthfolio.app/features/), [spending/budgets blog](https://wealthfolio.app/blog/introducing-spending-and-budgets/)
- GitHub: ~7.8k stars, AGPL-3.0, Rust, attivo.
- Tipo: open source, local-first portfolio/PFM.
- Feature fighe:
  - Local-first su desktop/mobile/self-hosted web; optional cloud sync via Connect.
  - Investments, net worth, spending, budgets, goals e simulations.
  - Allocation targets, drift, rebalance plan, AI assistant, narrative insights.
- Spunto per noi: migliore ispirazione recente per patrimonio + privacy + investimenti + AI.

### 33. ezBookkeeping

- Fonti: [official site](https://ezbookkeeping.mayswind.net/), [GitHub](https://github.com/mayswind/ezbookkeeping)
- GitHub: ~5.2k stars, MIT, Go, attivo.
- Tipo: open source, lightweight self-hosted.
- Feature fighe:
  - Daily transactions, import, ricerca e filtri rapidi.
  - Built-in charts e custom queries con dimensioni scelte dall'utente.
  - Deployment semplice via Docker, leggero anche su risorse basse.
- Spunto per noi: performance e semplicità per chi vuole self-hosting senza complessita'.

### 34. Cashew

- Fonti: [site](https://cashewapp.web.app/), [GitHub](https://github.com/jameskokoska/Cashew), [Google Play](https://play.google.com/store/apps/details?id=com.budget.tracker_app&hl=en_US)
- GitHub: ~4.5k stars, GPL-3.0, Dart/Flutter, attivo.
- Tipo: open source-ish/mobile, budget/expense tracker.
- Feature fighe:
  - Mobile UX curata, budget flessibili, transazioni, grafici e summary.
  - Multi-device Flutter/web.
  - App reale con molta adozione mobile e rating alto.
- Spunto per noi: benchmark mobile per velocita', polish e interazioni di inserimento.

### 35. GnuCash

- Fonti: [gnucash.org](https://www.gnucash.org/), [features](https://www.gnucash.org/features.phtml), [GitHub](https://github.com/Gnucash/gnucash)
- GitHub: ~4.3k stars, C, attivo.
- Tipo: open source, desktop accounting/PFM.
- Feature fighe:
  - Doppia scrittura professionale, checkbook-style register.
  - Scheduled transactions, reconciliation, reports/graphs, stocks, income/expense accounts.
  - Mortgage/loan assistant e forte accuratezza contabile.
- Spunto per noi: riconciliazione e split contabili devono essere corretti fin dal modello.

### 36. rotki

- Fonti: [rotki.com](https://rotki.com/), [GitHub](https://github.com/rotki/rotki), [compare](https://rotki.com/compare)
- GitHub: ~3.9k stars, AGPL-3.0, Python, attivo.
- Tipo: open source, local-first crypto portfolio/accounting/tax.
- Feature fighe:
  - Dati cifrati localmente, privacy forte.
  - Portfolio tracking, accounting e tax reporting crypto/DeFi.
  - Connessioni a exchange/wallet con ownership dei dati.
- Spunto per noi: crypto/investimenti devono rispettare privacy e auditability.

### 37. Paisa

- Fonti: [paisa.fyi](https://paisa.fyi/), [GitHub](https://github.com/ananthakumaran/paisa)
- GitHub: ~3.2k stars, AGPL-3.0, TypeScript, attivo ma meno recente dei top.
- Tipo: open source, ledger/plain-text personal finance.
- Feature fighe:
  - Costruito sopra ledger double-entry accounting.
  - Tracking investimenti: mutual funds, stocks, expenses, goals.
  - Plain text accounting: dati portabili e indipendenti dall'app.
- Spunto per noi: export/import ledger-like e data ownership estrema.

### 38. Ivy Wallet

- Fonti: [GitHub](https://github.com/Ivy-Apps/ivy-wallet), [Google Play](https://play.google.com/store/apps/details?id=com.ivy.wallet&hl=en_US)
- GitHub: ~3.2k stars, GPL-3.0, Kotlin, **archiviato/non mantenuto**.
- Tipo: open source Android money manager.
- Feature fighe:
  - Manual expense tracker con UI molto pulita.
  - Multiple accounts, budget tracking, planned payments, categories, CSV export.
  - Kotlin + Jetpack Compose come benchmark mobile moderno.
- Spunto per noi: UI manual-first e rapid entry, ma non dipendere da progetto archiviato.

### 39. Sossoldi

- Fonti: [site](https://rip-comm.github.io/sossoldi/), [GitHub](https://github.com/RIP-Comm/sossoldi)
- GitHub: ~1.4k stars, MIT, Dart/Flutter.
- Tipo: open source, wealth/net worth tracker.
- Feature fighe:
  - Net worth tracking con investimenti, expenses e income.
  - Stocks, bonds, crypto e asset patrimoniali.
  - Cross-platform Flutter e progetto interessante anche per contesto italiano.
- Spunto per noi: net worth tracker mobile con investimenti manuali/semi-manuali.

### 40. Money Manager Ex

- Fonti: [moneymanagerex.org](https://moneymanagerex.org/), [GitHub](https://github.com/moneymanagerex/moneymanagerex), [Android app](https://github.com/moneymanagerex/android-money-manager-ex)
- GitHub: ~2.2k stars desktop + ~694 Android, GPL, C++/mobile app.
- Tipo: open source, desktop/mobile companion.
- Feature fighe:
  - Net worth, income vs expenses, budgets, reports, graphs.
  - Stocks/shares, fixed assets con variazione valore, import QIF/CSV/XML.
  - Custom SQL reports per utenti avanzati.
- Spunto per noi: asset e report avanzati senza sacrificare semplicita' quotidiana.

### 41. HomeBank

- Fonti: [gethomebank.org](https://www.gethomebank.org/)
- Tipo: open source desktop, maturo.
- Feature fighe:
  - Scheduling, transaction assignment, mistake prevention, budget, cashflow forecast.
  - Filtri potenti e report/chart dinamici.
  - Import OFX/QIF/CSV.
- Spunto per noi: filtri e report devono essere istantanei e navigabili.

### 42. KMyMoney

- Fonti: [kmymoney.org](https://kmymoney.org/), [screenshots/schedules](https://kmymoney.org/screenshots.html), [GitHub](https://github.com/KDE/kmymoney)
- GitHub: ~200 stars su mirror GitHub, progetto KDE storico e attivo.
- Tipo: open source desktop.
- Feature fighe:
  - Personal finance manager double-entry oriented.
  - Scheduled transactions automatiche o reminder.
  - Ampio set di feature mantenendo attenzione a utenti non tecnici.
- Spunto per noi: scheduled transactions come oggetto di primo livello.

### 43. My Expenses

- Fonti: [F-Droid](https://f-droid.org/en/packages/org.totschnig.myexpenses/), [GitHub](https://github.com/mtotschnig/MyExpenses), [site](https://www.myexpenses.mobi/)
- GitHub: ~1.2k stars, GPL-3.0, Kotlin, attivo.
- Tipo: open source Android.
- Feature fighe:
  - Expense/income tracking, multi-account, multi-currency transfers.
  - Recurring transaction plans, QIF/CSV import/export.
  - Password/device-lock security.
- Spunto per noi: Android offline/manual affidabile con security e import/export.

### 44. Kresus

- Fonti: [kresus.org](https://kresus.org/en/), [GitHub](https://github.com/kresusapp/kresus)
- GitHub: ~337 stars, AGPL-3.0, TypeScript, attivo.
- Tipo: open source self-hosted, bank aggregation.
- Feature fighe:
  - Recupera automaticamente transazioni bancarie ogni giorno.
  - Categorizzazione, charts e budget.
  - Focus su tutti i conti bancari in un posto.
- Spunto per noi: daily bank import + categorizzazione come pipeline automatica.

### 45. Securo

- Fonti: [GitHub](https://github.com/securo-finance/securo), [Digital Escape Tools](https://digitalescapetools.com/financetools.html)
- GitHub: ~1.2k stars, AGPL-3.0, Python, attivo.
- Tipo: open source, self-hosted privacy-first.
- Feature fighe:
  - Multi-account tracking, bank sync, budgets, goals, multi-currency.
  - Optional AI agents su infrastruttura propria.
  - Posizionamento Actual/Firefly alternative per heavy users.
- Spunto per noi: AI opzionale e self-host/privacy come valore.

### 46. Financial Freedom

- Fonti: [GitHub](https://github.com/serversideup/financial-freedom), [project page](https://serversideup.net/open-source/financial-freedom/)
- GitHub: ~2.9k stars, GPL-3.0, Vue/Laravel, attivo.
- Tipo: open source Mint/YNAB alternative.
- Feature fighe:
  - "Stay on budget and build wealth" con ownership dei dati.
  - Self-hosting su Docker/Raspberry/server.
  - Anti-tracking/privacy come messaggio forte.
- Spunto per noi: narrativa privacy + wealth building.

### 47. Bagels

- Fonti: [GitHub](https://github.com/EnhancedJax/Bagels)
- GitHub: ~2.8k stars, GPL-3.0, Python.
- Tipo: open source terminal expense tracker.
- Feature fighe:
  - Expense tracker potente in terminale.
  - Utile per capire workflow keyboard-first e data-entry veloce.
- Spunto per noi: shortcut, keyboard navigation e modalita' power-user anche su web.

### 48. ExpenseOwl

- Fonti: [GitHub](https://github.com/Tanq16/ExpenseOwl)
- GitHub: ~1.5k stars, MIT.
- Tipo: open source, self-hosted expense tracker.
- Feature fighe:
  - UI semplice e bella.
  - Estrema riduzione del prodotto a tracking essenziale.
- Spunto per noi: non tutto deve essere complesso; quick expense mode deve rimanere semplice.

### 49. WYGIWYH

- Fonti: [GitHub](https://github.com/eitchtee/WYGIWYH)
- GitHub: ~863 stars, AGPL-3.0, Python, attivo.
- Tipo: open source self-hosted finance tracker.
- Feature fighe:
  - Semplice ma potente.
  - Buon candidato da studiare per self-hosting minimal.
- Spunto per noi: modalita' "minimal PFM" per utenti che non vogliono budget avanzato.

### 50. hisabi

- Fonti: [GitHub](https://github.com/hisabi-app/hisabi)
- GitHub: ~456 stars, MIT, PHP.
- Tipo: open source finance tracking web app.
- Feature fighe:
  - SMS parser integrato.
  - Web app open source per transaction tracking.
- Spunto per noi: parsing notifiche/SMS bancari e' una feature differenziante, specie su Android.

### 51. Helius Finance Tracker

- Fonti: [GitHub](https://github.com/Helius-Finance/helius-finance-tracker)
- GitHub: ~149 stars, AGPL-3.0, Rust, attivo.
- Tipo: open source local-first CLI/TUI.
- Feature fighe:
  - SQLite ledger, budgets, recurring bills, reconciliation.
  - Cashflow forecasting.
  - Local-first forte e architettura semplice.
- Spunto per noi: SQLite locale + sync opzionale e forecast deterministico.

### 52. zero

- Fonti: [GitHub](https://github.com/lossless-protocols-org/zero)
- GitHub: ~123 stars, BSD-2-Clause, TypeScript, attivo.
- Tipo: open source lightweight, no-server.
- Feature fighe:
  - No servers/no cloud, dati sul device.
  - WatermelonDB, categories, analytics, debt tracking, themes, sync.
- Spunto per noi: React Native/offline-first con DB locale e sync e' coerente con la nostra stack.

### 53. gullak

- Fonti: [GitHub](https://github.com/mr-karan/gullak)
- GitHub: ~122 stars, AGPL-3.0, Vue.
- Tipo: open source no-frills expense tracker.
- Feature fighe:
  - Logging in natural language.
  - LLM parsing e categorization.
- Spunto per noi: inserimento tipo "18.40 euro Esselunga ieri con carta" -> transazione pronta.

### 54. BudgetBee

- Fonti: [GitHub](https://github.com/budgetbee/budgetbee)
- GitHub: ~638 stars, MIT, JavaScript, attivo.
- Tipo: open source self-hosted finance app.
- Feature fighe:
  - Self-hosted budgeting/finance.
  - Buon progetto da analizzare per UX self-hosted leggera.
- Spunto per noi: setup e onboarding devono essere rapidi anche senza cloud.

### 55. Ocular

- Fonti: [GitHub](https://github.com/simonwep/ocular)
- GitHub: ~532 stars, MIT, Vue.
- Tipo: open source budgeting tracker.
- Feature fighe:
  - UI fancy/minimal per tracciare budget negli anni.
  - Semplice da usare e impostare.
- Spunto per noi: storico pluriennale come vista naturale, non solo mese corrente.

### 56. range-of-motion/budget

- Fonti: [GitHub](https://github.com/range-of-motion/budget)
- GitHub: ~1.1k stars, MIT, PHP.
- Tipo: open source budgeting.
- Feature fighe:
  - Budgeting personale essenziale.
  - Progetto popolare per self-hosted budget semplice.
- Spunto per noi: mantenere un percorso base senza bank sync/investimenti per chi vuole solo controllo manuale.

### 57. React Native: sushi

- Fonti: [GitHub](https://github.com/jerameel/sushi)
- GitHub: ~150 stars.
- Tipo: React Native personal finance management app.
- Feature fighe:
  - Rilevante per stack React Native.
  - Da usare piu' come riferimento architetturale/UI che come competitor completo.
- Spunto per noi: il panorama RN open source e' poco maturo rispetto a Flutter/web, quindi possiamo distinguerci.

### 58. React Native: Budget Buddy App

- Fonti: [GitHub](https://github.com/betomoedano/Budget-Buddy-App)
- GitHub: ~102 stars.
- Tipo: React Native Expo + SQLite expense tracker.
- Feature fighe:
  - Expo + SQLite, quindi vicino alla nostra possibile architettura offline-first.
  - Expense tracker semplice.
- Spunto per noi: SQLite locale come base naturale per mobile offline.

### 59. React Native: OpenSpent

- Fonti: [GitHub](https://github.com/LordJayanta/openspent)
- GitHub: piccolo ma interessante.
- Tipo: React Native/Expo/SQLite, offline-first.
- Feature fighe:
  - Open source, offline-first, React Native.
  - Buon segnale che la combinazione Expo + SQLite e' praticabile.
- Spunto per noi: puntare a qualita' prodotto e completezza, perche' i progetti RN esistenti sono quasi tutti piccoli.
