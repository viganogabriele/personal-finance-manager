# Personal Finance Manager — Roadmap prodotto

Aggiornata il 30 novembre 2026 · Proposta operativa v4 · [Ricerca competitiva](./COMPETITIVE_RESEARCH.md)

Le consegne, le dipendenze e i singoli criteri di accettazione sono nel [piano di implementazione](./PIANO_IMPLEMENTAZIONE.md).

## Il prodotto

Un’app personale per passare da 1Money all’iPhone, conservare lo storico e registrare le spese anche senza connessione. Il primo risultato utile è poter importare un archivio, capire se i saldi tornano, continuare a usarlo ogni giorno e ripristinarlo su una nuova installazione. Dopo il primo rilascio personale, il prodotto può distinguersi mostrando **quanto resta sul singolo conto prima del prossimo stipendio**, con il dettaglio dei movimenti che cambiano la previsione.

Ordine delle piattaforme: **iOS → Web → Android**. iOS serve all’inserimento quotidiano e alla consultazione. Il Web serve a revisionare import, correggere più movimenti e analizzare lo storico con mouse e tastiera. Android riusa il percorso mobile quando la base iOS è stabile. La modalità locale resta disponibile come scelta di prodotto anche quando viene introdotta la sincronizzazione.

Quadra è un’app propria, con design originale e tema scuro come base. Il registro, le regole locali e il backup devono essere usabili senza abbonamento o account. L’obiettivo multipiattaforma comprende lo stesso archivio via sync opzionale. Il backend di sync è self-hosted sull’homelab dell’utente, senza servizi a pagamento, e serve più utenti (inizialmente la famiglia). Vedi [Sync](#sync-quando-i-flussi-locali-reggono).

### Superfici del primo prodotto

| Superficie | Cosa deve permettere |
| --- | --- |
| Home | Vedere i saldi per conto, le entrate e le uscite del mese e gli ultimi movimenti. Ogni totale apre i movimenti che lo compongono. |
| Movimenti | Cercare nelle note, filtrare per conto, periodo e categoria, correggere o duplicare le voci. |
| Conti | Vedere lo storico per conto, registrare un saldo iniziale o un aggiustamento esplicito e confrontare il saldo con l’estratto. |
| Aggiungi | Aprire il tastierino, inserire l’importo e salvare. Il conto e la categoria recenti sono suggeriti e visibili prima di confermare. Tipo di movimento, data e nota sono modificabili. |
| Impostazioni | Importare, verificare l’esito, annullare un import ed esportare o ripristinare un archivio. |

## Stato verificato della repo e versioni

L’analisi parte da `0627c19`, del 8 luglio 2026. Il frontend ha due route dimostrative (Home ed Explore), navigazione nativa e Web separate, tema chiaro/scuro e output Web statico. Il backend contiene manifest, lockfile e configurazione TypeScript, con uno script test segnaposto. Nel repository versionato mancano modello dati, storage, importer, API e test di dominio. La fixture CSV sintetica è il primo dato su cui costruire. [Home](../../frontend/src/app/index.tsx) · [Explore](../../frontend/src/app/explore.tsx) · [Config Expo](../../frontend/app.json) · [Backend](../../backend/package.json) · [Fixture](./fixtures/README.md)

| Componente | Repo | Riferimento al 30 novembre | Decisione proposta |
| --- | --- | --- | --- |
| Expo | SDK 57, pacchetto `57.0.2` | SDK 58 stabile, pacchetto `58.1.0` su npm. La linea 57 arriva a `57.0.34`. | Migrare il template al 58 nella prima attività tecnica e riallineare le dipendenze con Expo. [Release SDK 58](https://expo.dev/changelog/sdk-58) · [Versioni npm](https://www.npmjs.com/package/expo?activeTab=versions) |
| React Native, React, Web | `0.86.0`, `19.2.3`, `0.21.2` nel lockfile | SDK 58 abbina RN 0.88, React 19.3.0 e RN Web 0.21.x. Expo ha risolto `0.88.1`, `19.3.0` e `0.21.4` nella prova. | Usare il set di versioni indicato da Expo. [Matrice Expo](https://docs.expo.dev/versions/v58.0.0/) |
| Expo Router | `57.0.3`, import nativo da `expo-router/unstable-native-tabs` | La prova risolve Router `58.0.33`. Native Tabs stabili in SDK 58, con nuovo percorso `expo-router/native-tabs`. | Controllare import, route tipizzate, avvio e navigazione su iPhone e Web. [Migrazione Router](https://docs.expo.dev/router/migrate/sdk-57-to-58/) |
| Node e TypeScript | Node `22.23.2` nel controllo locale, TypeScript `6.0.3` nel lockfile. Il backend dichiara tipi Node 26. | SDK 58 richiede Node almeno 22.13.x. Node 22, 24 e 26 sono LTS. TypeScript 7 è stabile, con `7.0.2` marcata `latest` al controllo npm. | Fissare una linea LTS per il progetto quando si aggiorna il template. Migrare il compilatore solo dopo aver verificato tipi, strumenti e istruzioni Expo. [Matrice Expo](https://docs.expo.dev/versions/latest/) · [Node.js](https://nodejs.org/en/about/previous-releases) · [TypeScript 7](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/) |

In una copia temporanea della revisione, l’installazione dal lockfile con pnpm e l’export Web sono riusciti. Il typecheck iniziale falliva sugli import CSS e passa dopo la generazione di `expo-env.d.ts` con Expo. Il controllo `expo install --check` segnala dipendenze da riallineare anche restando sulla 57, tra cui Expo 57.0.34 e RN 0.86.3. Il changelog della 57 documenta un fix di regressione Hermes con RN 0.86.3. [Manifest frontend](../../frontend/package.json) · [Generazione tipi Expo](https://docs.expo.dev/router/reference/typed-routes/) · [Changelog Expo 57](https://expo.dev/changelog/sdk-57)

Una seconda copia con Expo `58.1.0` supera controllo delle dipendenze, typecheck ed export statico Web. Dopo l’allineamento con `expo install --fix`, il template ha richiesto il nuovo import delle Native Tabs, il fallback del tema su `null` e il riallineamento del tipo del riferimento a `Pressable` nella tab Web. La verifica su un iPhone resta da fare insieme alla migrazione della repo. [Guida di aggiornamento](https://expo.dev/blog/how-to-upgrade-to-sdk-58) · [Migrazione Router](https://docs.expo.dev/router/migrate/sdk-57-to-58/)

Quando si applica la migrazione, aggiornare l’istruzione versionata in `frontend/AGENTS.md` insieme a manifest e lockfile. Allineare il README del template all’uso di pnpm e rendere ripetibili i tre controlli da una installazione pulita. Il requisito Apple annunciato per aprile 2027 è compilare con l’SDK iOS/iPadOS 27 o successivo. Il target minimo gestito da Expo è un dato distinto. [Istruzione nel template](../../frontend/AGENTS.md) · [README frontend](../../frontend/README.md) · [Requisiti Apple](https://developer.apple.com/app-store/submitting/)

## Parità di base con 1Money

La prima versione completa su iPhone deve coprire tutte le aree di base qui sotto. L’archivio locale è il punto di partenza e l’uso di base funziona offline. Le schermate documentano il progetto. [Scheda 1Money su Google Play](https://play.google.com/store/apps/details?id=org.pixelrush.moneyiq) · [CSV osservato](./fixtures/README.md)

| Area | Criterio per la prima versione |
| --- | --- |
| Inserimento e registro | Spese, entrate e trasferimenti. Aggiunta rapida per importo, modifica, ricerca, filtri, categorie anche personalizzate, note e tag. |
| Conti | Più conti, saldi e storico per conto, saldi iniziali e trasferimenti senza doppio conteggio. |
| Analisi | Riepilogo e grafici di entrate e uscite per periodo e categoria, con accesso ai movimenti sottostanti. |
| Budget | Budget mensile semplice con limiti per categoria e spesa residua. |
| Risparmi e debiti | Obiettivi e accantonamenti di base, crediti e debiti per persona con residuo e storico. |
| Valute | Conti in più valute, trasferimenti con due importi, aggiornamento dei cambi di riferimento quando online, cache e provenienza del cambio. I movimenti mantengono i valori storici. |
| Portabilità | Import dello storico 1Money, export CSV e backup con ripristino. La fixture copre i movimenti, mentre budget, regole e altre impostazioni vanno ricreati se assenti nel file. |

La disponibilità dello stesso archivio su più dispositivi ha un proprio traguardo, 0.5. Le ricorrenze restano nella roadmap. Il comportamento nella versione di 1Money usata dall’utente va confermato quando rivediamo il flusso reale.

### Rimborsi personali

Dalla spesa già registrata si indica chi deve rimborsare e per quale cifra, anche solo una quota. Sotto **Da ricevere** si vedono le spese collegate, il residuo per persona e gli accrediti ricevuti. In conferma si sceglie il conto effettivo, anche contanti, oppure si collega un accredito già presente nel registro. Uno stesso versamento può chiudere più voci della stessa persona o lasciarne una parzialmente aperta.

L’analisi mostra spesa lorda e quota personale. Ogni quota può rappresentare una **spesa condivisa**, esclusa dalla quota personale, oppure un **rimborso di una mia spesa**, che resta nella quota personale e nel budget. Quadra propone l’ultima scelta per quella persona e la scelta si può cambiare per ogni quota. In entrambi i casi il rimborso entra nel conto che lo riceve e il riepilogo delle entrate lo tratta come rimborso collegato.

Con una spesa fittizia di 60 €, una quota da ricevere di 40 € e un versamento di 25 €, la carta registra −60 €, il conto ricevente +25 € e il residuo è 15 €. La quota personale è 20 € per una spesa condivisa e 60 € per il rimborso di una propria spesa.

## Pagamenti da Wallet e categorizzazione

### iPhone, da Comandi Rapidi a Da rivedere

1. L’utente associa le carte di Wallet ai conti di Quadra e configura un’automazione personale in **Comandi Rapidi**. Il trigger Transazione di Apple documenta l’avvio al tocco con la carta selezionata. L’automazione passa i campi disponibili all’azione **Aggiungi bozza di spesa**. Per l’Italia questa è la prima strada da provare. FinanceKit richiede un entitlement e Apple documenta la disponibilità per conti idonei negli Stati Uniti e nel Regno Unito. [Trigger Apple](https://support.apple.com/en-euro/guide/shortcuts/apd65c67538a/ios) · [FinanceKit](https://developer.apple.com/financekit/)
2. L’intent registra la richiesta in coda anche quando l’interfaccia JavaScript è chiusa. In una build nativa valutare `expo-app-intents`, attualmente alpha, con intent Swift e consegna almeno una volta. Scrivere la bozza e l’ID dell’invocazione nella stessa transazione. Rimuovere l’invocazione dalla coda solo dopo il commit. [Expo App Intents](https://docs.expo.dev/versions/v58.0.0/sdk/app-intents/)
3. La bozza riporta provenienza, importo e valuta se disponibili, data, esercente e conto associato. I dati mancanti rimangono da completare. La coda può suggerire un collegamento a una spesa già inserita o importata. L’ID dell’evento, se fornito dalla fonte, consente riconoscimento diretto. Data, valuta, importo, conto ed esercente servono a proporre possibili corrispondenze. Due pagamenti uguali realmente distinti devono rimanere registrabili.
4. In **Da rivedere** l’utente conferma, corregge, scarta o collega a un movimento già presente. Solo la conferma di una nuova spesa muove il saldo. L’eventuale conferma automatica si valuta in seguito per regole esplicitamente autorizzate. Registrare la provenienza e la decisione anche dopo la conferma.

**Prova su iPhone reale.** Verificare campi, carta riconosciuta e risultato con app chiusa, dispositivo bloccato e assenza di rete. Ripetere l’invocazione, importare lo stesso acquisto da CSV e controllare che il saldo cambi una volta. Provare di persona contactless, online, smartwatch, valute e carte diverse, registrando la copertura effettiva. FinEye dichiara anche acquisti online da notifiche Wallet su iOS 27. È un caso di test per Quadra. [Cronologia FinEye](https://apps.apple.com/us/app/fineye-budget-money-tracker/id6504302154)

### Agente di categoria

- **Prima le regole locali.** Una regola esplicita per esercente o alias ha precedenza. Una correzione ripetuta può suggerire una regola da approvare. Mostrare l’origine della categoria, per esempio «Regola Farmacia → Salute», e permettere di correggerla.
- **Poi un classificatore opzionale.** Se manca una corrispondenza, l’agente propone un ID tra le categorie esistenti oppure si astiene. Il salvataggio valida l’ID. L’agente può suggerire solo la categoria. Conto, importo, valuta, rimborso e decisione sui doppioni rimangono azioni del registro. Fuori rete, con modello indisponibile o in caso di dubbio la bozza resta utilizzabile e modificabile.
- **Dati minimi.** Partire da esercente normalizzato e categorie candidate, con preferenza per elaborazione locale. Un modello Apple on-device è un’opzione sui dispositivi compatibili. Se si propone un provider remoto, richiedere opt-in, chiarire quali campi vengono inviati e mantenere l’import e le regole indipendenti dal provider. [Disponibilità dei modelli Apple](https://developer.apple.com/documentation/FoundationModels/generating-content-and-performing-tasks-with-foundation-models)

### Capacità per piattaforma

| Piattaforma | Acquisizione | Revisione e registro |
| --- | --- | --- |
| iPhone | Manuale, file e Comandi Rapidi per carte compatibili | Coda locale, saldi e backup offline |
| Web | Manuale e CSV con anteprima | Revisione in blocco, stessi criteri di categoria, riconciliazione ed export |
| Android | Manuale e CSV. Valutare la condivisione volontaria di file o testo | Stessa coda e logica di registro, storage locale |

Con il sync attivo, la bozza acquisita su iPhone deve poter essere rivista anche su Web e Android. Stabilire l’identità del record prima del sync e rendere atomica la conferma, così la revisione concorrente produce un solo movimento. Quando il sync è disattivo, ogni dispositivo usa il proprio archivio.

## Sequenza di rilascio e criteri di uscita

| Fase | Da consegnare | Passa quando |
| --- | --- | --- |
| 0. Base tecnica | Template allineato alla 58, primo esercizio TypeScript su importi, date, saldi e trasferimenti con test sintetici. | Il progetto passa i controlli di base e i test dimostrano l’effetto dei tre tipi di movimento sui saldi. |
| 0.1 Recupero dello storico | SQLite, conti, categorie, note e tag importati, timeline, import 1Money con anteprima, esito, annullamento e confronto saldi. Backup JSON versionato e ripristino. | Da una installazione vuota importo il file sintetico, verifico i delta, lo reimporto senza doppioni, provo un annullamento e ricostruisco l’archivio su un’altra installazione. |
| 0.2 Base 1Money su iOS | Completo le funzioni della tabella sopra e il primo flusso dei rimborsi personali. Il tema scuro è quello di partenza. | Supero due settimane di uso, con verifica dei saldi e ripristino su un’installazione pulita. Un rimborso parziale affluito su un conto diverso lascia il residuo corretto. |
| 0.3 Revisione Web e acquisizione | Prova App Intents su iPhone dopo il registro locale. Per i casi supportati, bozze Wallet, coda da rivedere e regole locali, poi classificatore facoltativo. Vista desktop con filtri, selezione multipla e CSV configurabile. | Un evento ripetuto crea una sola bozza e il saldo cambia una volta. La coda resta utilizzabile con l’agente spento. Il Web distingue una copia locale dall’archivio sincronizzato. |
| 0.4 Previsione e Android | Ricorrenze manuali, calendario, notifiche locali, rate e bollette variabili, saldo previsto a 30 giorni, primo scenario e validazione Android dei flussi locali. | Una ricorrenza già registrata compare una volta sola, il saldo minimo è riconducibile ai movimenti e i percorsi fondamentali funzionano anche su Android. |
| 0.5 Sync opzionale | Prototipo iOS ↔ Web per registro e bozze, con autenticazione, stato sync, ripresa, conflitti e cancellazioni. Android aderisce dopo la stessa suite di verifica. | Dopo riavvio, retry e modifiche concorrenti i client convergono. Un trasferimento si vede sempre per intero e una bozza confermata da più client crea un solo movimento. La protezione e il recupero sono documentati. |
| 1.0 Pubblica | Onboarding con demo, avvio da zero e import, accessibilità verificata, italiano e inglese, TestFlight e build Android, guida export/ripristino e privacy. Cancellazione account se la build offre un account. | Una persona nuova conclude i percorsi senza assistenza, con dati sintetici. Import, saldi, backup e le eventuali funzioni sync passano la verifica end-to-end. |

**Metriche proposte per 0.2.** Cronometrare 20 spese semplici su iPhone, da tocco su `+` a conferma del salvataggio. Obiettivo iniziale: mediana entro 5 secondi con suggerimenti corretti, massimo 2 tocchi dopo aver digitato l’importo quando si accettano i default. Provare il target di 2–3 secondi con scorciatoie o template dopo aver ottenuto la misura base. Controllare inoltre che ogni riga importata abbia un esito e che ogni saldo riconciliato abbia uno scarto pari a zero oppure una spiegazione visibile. Sono obiettivi di accettazione, da misurare con dati sintetici e durante il diario personale.

## Modello e import 1Money

### Un movimento produce una variazione verificabile

- **Conto** con ID stabile, tipo, valuta, data di apertura e stato attivo o archiviato. Una carta di debito collegata allo stesso saldo del conto corrente può essere un metodo di pagamento. Una carta di credito con saldo proprio è un conto passivo. Il pagamento della carta è un trasferimento dal conto corrente al conto carta. La spesa viene conteggiata al momento dell’acquisto.
- **Movimento** con ID stabile generato sul dispositivo, data contabile locale `YYYY-MM-DD`, tipo e nota. Gli orari di creazione e modifica sono metadati separati dalla data contabile. Spesa ed entrata muovono un conto, un trasferimento produce due variazioni salvate atomicamente, un saldo iniziale o una rettifica ha una voce dedicata e resta fuori dai report di spesa.
- **Importi** come interi nelle unità minori della valuta (cent per EUR e USD). Validare numero di decimali, limiti degli interi sicuri, codici valuta, importi positivi in inserimento e segno coerente in base al tipo. Conservare gli importi originali sui due lati. I subtotali mantengono la valuta originale finché è disponibile un cambio adatto allo scopo.
- **Categoria, tag e nota** mantengono il significato dell’import. Tenere distinto il riferimento al conto dai dati di categoria. Una spesa splittata, quando arriva, mantiene un solo addebito al conto mentre le porzioni alimentano categorie diverse e sommano all’importo contabilizzato.
- **Saldo e riconciliazione**. Per ciascun conto il saldo deriva dai movimenti, inclusa l’eventuale apertura. Un controllo di riconciliazione registra data, saldo dichiarato e scarto. Se l’utente usa un saldo di riferimento dopo l’inizio dello storico, la differenza va mostrata e confermata come rettifica datata. Nessun aggiustamento automatico per far coincidere i numeri.

### Il percorso di migrazione

1. Aprire il CSV da File su iOS usando `expo-document-picker` ed `expo-file-system`. Riconoscere l’header italiano, virgole tra colonne, UTF-8 anche con BOM e date `dd.MM.yyyy`. Distinguere le note quotate, anche con virgole, virgolette e a capo. Formati come punto e virgola o decimali con virgola si abilitano con fixture dedicate e regole esplicite. Variante inglese e mapping generico seguono dopo il percorso italiano. [DocumentPicker](https://docs.expo.dev/versions/v58.0.0/sdk/document-picker/) · [Fixture italiana](./fixtures/README.md) · [Esempio pubblico di formato inglese](https://github.com/mtotschnig/MyExpenses/issues/1039)
2. Validare ogni riga e mostrare numero riga e motivo nei casi da rivedere. Risolvere conti per nome e valuta, con scelta esplicita in caso di ambiguità. Per i trasferimenti il secondo importo appartiene al conto destinazione. Per le altre operazioni il secondo importo si conserva come dato sorgente, da interpretare solo quando il significato è chiaro. Il saldo del conto principale usa il primo importo.
3. Mostrare in anteprima tipi di movimento, conti e categorie da creare, errori e candidati doppioni, insieme al delta per conto e valuta. Se manca il saldo iniziale o l’export copre solo un periodo, chiedere un saldo di riferimento e indicare il periodo coperto. La fixture non contiene un saldo di apertura.
4. Usare una chiave batch derivata dal file per riprendere o riconoscere lo stesso import e un riferimento per riga della sorgente. Tra file diversi o intervalli sovrapposti, un’identità ufficiale stabile è preferibile se presente. Altrimenti confrontare entrambi gli importi, valute, conti, tipo, data e altri campi come indizi. Due spese legittime identiche nello stesso file devono sopravvivere. Una corrispondenza ambigua tra file va in revisione.
5. Confermare le righe selezionate con un commit atomico. Salvare localmente metadati del batch e i campi sorgente necessari a spiegare l’esito, con una funzione per rimuovere i dettagli sorgente quando consentito. L’annullamento deve elencare gli effetti e preservare i movimenti modificati o collegati nel frattempo finché l’utente non decide come trattarli. Un nuovo import dopo l’annullamento può ripristinare le sole righe annullate.

### Casi di accettazione

Per la fixture attuale, con saldo iniziale ipotetico pari a zero, ci sono 12 movimenti (7 spese, 2 entrate, 3 trasferimenti). I delta attesi includono **+1.948,49 EUR sul Conto Corrente**, **−108,30 EUR sulla Carta Credito** e **+83,51 USD su Revolut USD**. Un cambio da 100 EUR a 108,50 USD e una spesa successiva di 24,99 USD producono quest’ultimo delta. I 22,90 EUR nella colonna secondaria della spesa non alterano il saldo USD. [Fixture e valori attesi](./fixtures/README.md)

Verificare date impossibili e anni bisestili, BOM, note multilinea, importi malformati, stesso nome in valute diverse, file ripetuto, righe uguali ma intenzionali, file sovrapposti, import interrotto e annullamento dopo modifiche. Provare anche un archivio sintetico di più anni per osservare anteprima, ricerca e salvataggio. Per l’export CSV destinato a fogli di calcolo, rendere inerte il testo utente interpretato come formula. Il backup conserva i valori originali.

Per il primo esperimento, Papa Parse è un candidato per leggere il CSV come stringa, con riconoscimento delle virgolette e conversioni automatiche disattivate. Importi e date sono poi validati con le regole del progetto. [Documentazione Papa Parse](https://www.papaparse.com/docs)

## Privacy, supporto Web e sincronizzazione

### SQLite su iPhone, una prova specifica per il Web

Usare `expo-sqlite` su iOS dopo aver testato i calcoli in moduli TypeScript senza UI. Partire con query parametrizzate, migrazioni SQL versionate e scrittura atomica del movimento. Separare le funzioni di lettura e salvataggio dall’interfaccia quanto basta per riusarle sul Web. Valutare un ORM quando semplifica davvero schema e query. [Expo SQLite SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/)

Sul Web, provare `expo-sqlite` con WASM, header COOP/COEP e ricarica offline. Testare Safari e Chrome, riavvio, dati del sito cancellati, due schede, migrazione e export. La build standard Web non include FTS. Se upload, persistenza, hosting o futuro login non passano la prova, provare IndexedDB per l’archivio locale. La cache dell’app per avvio offline va verificata a parte dal database. Una copia aperta nel browser richiede un backup esportabile e un avviso sul rischio di cancellare i dati del sito. [Configurazione SQLite Web](https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/#web-setup) · [Persistenza Safari](https://webkit.org/blog/14403/updates-to-storage-policy/)

### Backup, accesso locale e cifratura coprono rischi diversi

- Il backup completo JSON ha versione di schema, validazione e ripristino atomico in un archivio vuoto o dopo conferma di sostituzione e salvataggio del precedente. Il CSV serve all’interoperabilità. Riprovare il restore senza duplicare dati, e rifiutare file non validi senza intaccare l’archivio corrente.
- Prima di usare dati reali, verificare backup cifrato portabile con password e ripristino su un secondo dispositivo. Tenere distinta la password del backup dalla chiave del database. Usare librerie già mantenute per cifratura autenticata e derivazione della chiave. Il prototipo con fixture può usare JSON in chiaro.
- Biometria e blocco app proteggono l’accesso dall’interfaccia. Valutare SQLCipher per cifrare il database iOS/Android in una development build e usare SecureStore per le chiavi. Provare blocco, biometria cambiata, reinstallazione, ripristino e migrazione di database. SecureStore ha comportamenti diversi tra sistemi e il ripristino deve restare possibile con il backup portabile. [SQLCipher su Expo](https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/#sqlcipher) · [SecureStore](https://docs.expo.dev/versions/v58.0.0/sdk/securestore/)
- Escludere file finanziari, importi, merchant, note e tag da log, analytics e segnalazioni di crash. Usare la fixture sintetica anche per demo e screenshot.

### Sync, quando i flussi locali reggono

Un backend custom Node/Postgres è utile per imparare e offre controllo sul contratto. Richiede autenticazione, autorizzazione, retry, ordinamento e gestione conflitti. Supabase fornisce Postgres e Auth, con la logica di scrittura offline e conflitto ancora da costruire o integrare. **PowerSync con Postgres/Supabase** è il primo candidato da provare per confronto. Ha SDK Expo e Web e una coda di scritture, mentre l’app implementa le scritture sul backend e le regole di dominio. Testare in particolare Safari, multi-tab, chiusura e ripresa dell’app. [Guida Expo local-first](https://docs.expo.dev/guides/local-first/) · [PowerSync Expo](https://docs.powersync.com/client-sdks/reference/react-native-and-expo) · [PowerSync Web](https://docs.powersync.com/client-sdks/reference/javascript-web) · [Scritture PowerSync](https://docs.powersync.com/handling-writes/write-path/overview)

La prova sincronizza conti, categorie e movimenti. Includere cambi concorrenti ai due lati di un trasferimento, invio ripetuto, cancellazione contro modifica e recupero dopo errore. Trattare il movimento e tutte le sue variazioni come un’unità indivisibile. Conflitti sui dati monetari richiedono una risoluzione visibile. Il sync familiare richiede cifratura end-to-end e una chiave di recupero custodita dall’utente. Verificare autorizzazione di un nuovo dispositivo, custodia, ripristino e rotazione delle chiavi prima di usare dati familiari. Un servizio che legge i valori per query e replica ha implicazioni diverse da un server che vede solo dati cifrati. Il backup cifrato portabile è utile in entrambi i casi. [Esempio di compromessi in Actual](https://actualbudget.org/docs/getting-started/sync/)

**Vincoli di hosting.** Tutto gira sull’homelab a costo zero. Node/Postgres e Supabase self-hosted sono gratuiti. Per PowerSync va verificato che la licenza della versione self-hosted copra l’uso personale e familiare. Il server ospita più utenti, ciascuno con il proprio archivio isolato. Spazi condivisi tra familiari arrivano in seguito. L’amministratore dell’homelab può vedere i metadati operativi. I contenuti finanziari sono decifrabili sui dispositivi autorizzati con la chiave dell’archivio. Per l’accesso esterno servono HTTPS e una via gratuita: Tailscale/WireGuard oppure DNS dinamico gratuito con Let’s Encrypt. Gratis si distribuiscono Web (PWA) e APK Android. Per installare l’app iOS nativa sugli iPhone dei familiari servono TestFlight o App Store, quindi l’Apple Developer Program a pagamento. Senza, un’app installata con un account Apple gratuito scade dopo 7 giorni.

## Funzioni con più valore dopo il primo rilascio

### Ricorrenze, liquidità e scenari

Registrare prima le ricorrenze a mano e mostrare quelle suggerite in revisione, con motivo e importo atteso. Modellare una occorrenza con ID stabile, conto, data e stato. Definire cosa succede a fine mese e distinguere pagamento stimato da importo confermato. Collegare l’occorrenza a un movimento registrato senza aggiungere un secondo addebito.

Il primo forecast mostra **saldo minimo previsto per conto e giorno** nei prossimi 30 giorni. Parte dal saldo attuale, aggiunge solo le occorrenze future ancora aperte e spiega ogni variazione. Distingue uscite certe da stime, liquidità complessiva da disponibilità sul singolo conto e trasferimenti interni da spese. Lo scenario «E se spendo 180 € venerdì?» è temporaneo e confrontabile con il caso base. Le proiezioni a lungo termine arrivano quando calendario e riconciliazione sono affidabili. [PocketSmith](https://learn.pocketsmith.com/calendar--forecasting/6a6X8SseDAXwf8ZqYunJuU/scenarios-everything-you-need-to-know-about-scenarios-in-pocketsmith/6a6X8SseDAQ8gWy6LCbMW8) · [Monarch Forecasting](https://help.monarch.com/hc/en-us/articles/48344305092244-Forecasting-in-Monarch)

Caso sintetico per verificarlo. Partendo da 530 € sul conto corrente, con 420 € di bollette prima del prossimo stipendio, il minimo previsto è 110 €. Aggiungendo nello scenario una spesa di 180 € prima dello stipendio, il minimo scende a −70 €. I saldi di altri conti restano visibili a parte e lo scenario non modifica il registro.

### Idee da conservare nel backlog

| Area | Primo incremento utile | Estensioni da valutare dopo |
| --- | --- | --- |
| Inserimento iOS | App Intent per bozze dai pagamenti compatibili e regole locali in 0.3 | Template, widget e conferma automatica per regole autorizzate dopo aver misurato il percorso base |
| Regole e revisione | Categoria da merchant con anteprima, filtri salvati e modifica in blocco | Alias, regole retroattive con anteprima, trasferimenti suggeriti, split per cifra e percentuale, import OFX/QIF/CAMT quando richiesto dai file in uso |
| Budget e obiettivi | Budget mensile, obiettivo con saldo o accantonamento e debiti personali fanno parte della base | Rollover, envelope, piani di prestito, obiettivi multi-conto, budget condiviso |
| Patrimonio | Valutazioni manuali datate, saldi e debiti con dettaglio, storico ricostruibile | Broker, titoli e ISIN, dividendi, commissioni, performance e allocazione. Valorizzare i report con cambi datati e dichiarare copertura e tassi mancanti. I tassi BCE sono un riferimento informativo. [BCE](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) |
| Documenti e automazioni | Allegati locali e OCR in bozza dopo backup e ripristino degli allegati | Inserimento in linguaggio naturale, insight opzionali e integrazioni esterne con autorizzazioni esplicite, limitate e revocabili |
| Condivisione | Archivio personale locale e poi sync per singolo utente | Spazi di coppia, permessi per ruolo, conti privati e condivisi, audit delle modifiche |
| Banche italiane | CSV locale, riconciliazione, coda di revisione e supporto alle sovrapposizioni | Prova read-only di un fornitore dopo aver verificato banche, carte, data iniziale disponibile, revoca, contratto e costi. [Dettagli nella ricerca](./COMPETITIVE_RESEARCH.md#open-banking-in-italia) |

## Prima attività di prodotto

Dopo l’allineamento del template, costruire e verificare spesa EUR, entrata EUR, trasferimento EUR e trasferimento EUR → USD. Leggere la fixture con gli stessi calcoli e confrontare i delta per conto. Estendere poi il registro a salvataggio SQLite, anteprima di import e coda per le bozze. [Prima sessione e consegna iniziale](./PIANO_IMPLEMENTAZIONE.md#prima-sessione)
