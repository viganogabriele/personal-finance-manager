# Quadra

Il frontend usa Expo SDK 58, Expo Router e TypeScript. Le schermate sono in `src/app/`.

## Verifiche da un checkout pulito

Esegui i comandi da `frontend/`. Per la migrazione sono stati usati Node `22.23.2` e pnpm `11.15.1`.

```bash
pnpm install --frozen-lockfile
CI=1 pnpm exec expo install --check
CI=1 pnpm exec expo customize tsconfig.json
pnpm exec tsc --noEmit
pnpm build:web
```

`expo customize tsconfig.json` usa la configurazione TypeScript esistente e genera `expo-env.d.ts` e `.expo/types/router.d.ts` senza avviare il server. Questi file sono ignorati da Git. L’export statico Web è in `dist/`. [Generazione dei tipi di Expo Router](https://docs.expo.dev/router/reference/typed-routes/)

## Avvio

**iPhone (Expo Go, SDK 58).** Esegui `pnpm exec expo start --go` e scansiona il QR code. Se il telefono non raggiunge la macchina sulla rete locale, usa `pnpm exec expo start --go --tunnel`. Per le funzioni native (Liquid Glass, Face ID/Touch ID, Apple Vision, Siri, Apple Pay, WidgetKit) vedi [BUILD_IPHONE.md](../project-docs/personal-finance-manager/BUILD_IPHONE.md) e [TESTFLIGHT.md](../project-docs/personal-finance-manager/TESTFLIGHT.md). [Connessione a Expo Go](https://docs.expo.dev/get-started/start-developing/)

**Android (APK di prova, emulatore o firma locale).** Puoi generare l'APK di anteprima via CI (`gh workflow run quadra-ci.yml --ref main -f native=true`) o con EAS (`pnpm dlx eas-cli@27.11.0 build --platform android --profile android-preview`), firmarlo in locale e pubblicarlo sulla pagina `/android-download` dell'homelab. Vedi [ANDROID.md](../project-docs/personal-finance-manager/ANDROID.md) per tutte le istruzioni, i test su emulatore e la checklist su dispositivo reale.

**Web.** `pnpm web` per lo sviluppo; `pnpm build:web` produce `dist/`, da servire in HTTPS (o localhost) con risoluzione delle rotte verso i file HTML. Dopo la prima visita online il service worker permette di riaprire Quadra senza rete e di installarla come PWA. L'archivio Web vive in IndexedDB.

## Com'è fatta l'app

Il design segue [DESIGN.md](../project-docs/personal-finance-manager/DESIGN.md); token e componenti sono in `src/ui/` (`theme.ts`, `components.tsx`, `charts.tsx`, `date-picker.tsx`, `icon.tsx`, `format.ts`).

- **Navigazione.** Su iPhone (iOS 26): tab bar nativa **Liquid Glass** (`NativeTabs`) con pulsante `+` interattivo e menu delle fonti. Su Android: tab bar nativa **Material 3** (`NativeTabs`) con FAB e ripple. Su Web mobile: barra flottante con Home, Movimenti, Analisi, Conti e `+`. Impostazioni si apre dall'icona in alto nella Home. Da 1024 px: barra laterale (`src/components/sidebar.tsx`) su tutte le schermate con scorciatoie da tastiera (`N`, `Esc`, `Invio`).
- **Home** (`src/app/(tabs)/index.tsx`): saldo totale, flusso di cassa del mese, dove vanno i soldi, ultimi movimenti, conti, prossimi pagamenti.
- **Inserimento rapido** (`src/app/movement.tsx`): tastierino su telefono, campo da tastiera su desktop (Invio salva), griglia categorie, conto, data con calendario, nota e tag. Stessa schermata per modificare, duplicare ed eliminare.
- **Movimenti** (`src/features/insights/movements-screen.tsx`): ricerca, filtri a chip, lista per giorno. Accetta i parametri `kind`, `period` (`AAAA-MM` o `all`), `category`, `account`, `currency`.
- **Analisi** (`src/features/insights/analysis-screen.tsx`): totali del mese, ciambella per categoria, budget mensili (crea, rimuovi, copia dal mese precedente), ultimi 6 mesi.
- **Conti** e **dettaglio conto** (`src/app/(tabs)/accounts.tsx`, `src/app/account.tsx`): gruppi, patrimonio netto, storico, rinomina, archivia, saldo iniziale e riconciliazione.
- **Impostazioni** (`src/app/settings.tsx`): categorie (icona e colore), obiettivi e valute, abbonamenti, previsione, debiti e prestiti, rimborsi da ricevere, bozze, import 1Money, backup ed export, sync, sicurezza, lingua. Su Web include **Scarica per Android** (`/android-download`).
- **OCR scontrini sulle tre piattaforme.** Lettura locale con **Apple Vision** su iOS, **ML Kit** su Android e **Tesseract.js** su Web, con revisione e conferma manuale prima del salvataggio.
- **Integrazioni iOS e Android.** Su iOS: tab Liquid Glass, WidgetKit (con protezione `.privacySensitive()`), Siri e Comandi Rapidi (incluse aggiunta spesa/entrata e lettura saldo/speso) e acquisizione bozze Apple Pay. Su Android: tab Material 3, widget adattivi chiaro/scuro e Material You, 3 scorciatoie dell'icona (`Nuova spesa`, `Nuova entrata`, `Scansiona scontrino`), riquadro Impostazioni rapide, `Condividi con Quadra` (immagini e testo) e deep link `quadra://draft`.
- **Sicurezza e blocco app.** Face ID/Touch ID su iOS, biometria con protezione App Recenti/screenshot (`FLAG_SECURE`) su Android, codice a 6 cifre su Web. La schermata di blocco copre anche sheet e modali aperte.
- **Spazi condivisi e titoli.** Supporto per spazi familiari condivisi (con sincronizzazione cifrata end-to-end facoltativa) e monitoraggio titoli/investimenti con prezzi di mercato e ripiego manuale.

## Provare con dati sintetici

- **Fixture 1Money**: da Impostazioni → **Importa da 1Money** scegli la [fixture](../project-docs/personal-finance-manager/fixtures/1money-sample-it.csv). L'anteprima mostra 12 movimenti e 7 conti; dopo **Conferma importazione** il reimport ne salva 0. Su iPhone e Web, un CSV con intestazioni diverse apre **Associa le colonne CSV**.
- **Profilo demo**: scegli **Prova con dati demo** dalla Home vuota o da Impostazioni. Trovi tre anni di movimenti con più valute, investimenti con storico e scadenze, budget, obiettivi, rimborsi, prestiti, abbonamenti e bozze. In Impostazioni puoi ricominciare con date aggiornate oppure tornare ai dati personali.
- **Scontrino**: dal menu del **+** scegli **Scontrino** e carica lo [scontrino sintetico](../project-docs/personal-finance-manager/fixtures/scontrino-demo.png) per provare la lettura e la revisione.
- **Screenshot a 390 e 1280 px**: dopo `pnpm build:web`, `QUADRA_PLAYWRIGHT_PATH=<cartella>/node_modules/playwright node scripts/screenshots.cjs /tmp/quadra-shots "/,/analysis,@/investments>ETF Mondo"`. Lo script apre il profilo demo. Usa `THEME=light` per il tema chiaro, `EMPTY=1` per un archivio vuoto, oppure `CSV=1` per esercitare l'importazione 1Money. Puoi generare il CSV con `node scripts/demo-data.mjs > /tmp/quadra-demo.csv`.
- **Backup**: Impostazioni → **Backup ed export** → backup cifrato; ripristinalo da un profilo pulito con **Apri backup JSON**.

### Prova Wallet su iPhone

Installa Quadra da TestFlight per provare l’azione **Aggiungi bozza di spesa**. In **Comandi Rapidi**, configura un’automazione personale **Transazione** per una carta di prova e aggiungi l’azione Quadra. Passa solo i campi esposti dal trigger. Usa un alias riconoscibile per la carta, la data contabile in formato AAAA-MM-GG e l’ID di transazione quando è disponibile. La bozza con campi mancanti si completa in **Da rivedere**. [Disponibilità di App Intents](https://docs.expo.dev/versions/v58.0.0/sdk/app-intents/)

Prima della prova con Wallet, esegui manualmente l’azione con dati sintetici e verifica che compaia una sola bozza, senza variazioni di saldo. Ripeti con lo stesso ID, poi controlla su iPhone app chiusa, schermo bloccato, rete assente e carta compatibile. Le azioni eseguite su iPhone restano nella coda nativa fino al salvataggio della bozza in Quadra.

In **Da rivedere**, scegli una categoria esistente e premi **Ricorda per questo esercente o alias**. La prossima bozza con lo stesso nome normalizzato mostrerà l’origine del suggerimento. Puoi cambiarlo o ignorarlo prima di confermare.

### Valute e prestiti personali

Nel selettore **Cerca valuta** puoi cercare i codici ISO 4217. Quadra conserva la precisione della valuta, per esempio zero decimali per JPY e tre per KWD. In **Impostazioni → Obiettivi e valute** i cambi si aggiornano quando apri la schermata con un conto estero e i dati salvati sono precedenti a oggi. Quadra usa il listino BCE e integra i cambi assenti con Frankfurter. Per ogni cambio mostra la fonte e la data. In **Conti**, il patrimonio multivaluta usa i cambi salvati e la valuta selezionata in **Obiettivi e valute** durante la sessione. Puoi scegliere la valuta del totale tra quelle dei conti attivi e l’euro. Se manca un cambio, restano visibili i saldi nelle loro valute.

Da **Impostazioni → Da pagare** o **Prestiti concessi** registra il saldo di un prestito esistente oppure indica il conto usato per ricevere o erogare il denaro. Le rate parziali aggiornano i due conti e il residuo tramite un giroconto.

### Calendario e previsione

In **Impostazioni → Abbonamenti** puoi aggiungere un rinnovo mensile o annuale e scegliere il conto di addebito. Le scadenze aperte compaiono in **Prossimi pagamenti** e nella previsione del conto. Collega ogni rinnovo alla spesa effettiva dal calendario. Concludere un abbonamento rimuove le prossime scadenze e conserva i movimenti registrati.

Da **Calendario e previsione**, scegli un conto e aggiungi un’entrata o un’uscita, singola o mensile. Una scadenza al 31 cade l’ultimo giorno dei mesi più corti. Apri una scadenza per cambiarne l’importo, saltarla o collegarla a un movimento già registrato dello stesso conto e tipo. Il collegamento esclude la scadenza dalla previsione e conserva il movimento nel registro. Con **Concludi ricorrenza** rimuovi le scadenze da oggi in poi e conservi i movimenti collegati. Il backup JSON versione 11 include ricorrenze, eccezioni e collegamenti. Le migrazioni SQLite seguono una numerazione indipendente.

Per riprodurre il caso del mockup, registra 530 € sul conto di prova. Programma 420 € di bollette e poi uno stipendio entro 30 giorni. In **Previsione a 30 giorni** il minimo di fine giornata è 110 €. Aggiungi un’uscita simulata di 180 € prima dello stipendio e calcola lo scenario. Il minimo simulato è −70 €. **Chiudi scenario** riporta alla previsione di base.

Su iPhone e Android, **Attiva promemoria** chiede il permesso di inviare notifiche locali. L’app pianifica un avviso generico alle 09:00 locali per ciascun giorno con scadenze aperte nei 30 giorni successivi. La pianificazione si aggiorna quando riapri l’app, cambi il calendario, sincronizzi o ripristini l’archivio. L’orario effettivo di consegna dipende anche dalle impostazioni del dispositivo.

### Verifiche prima della distribuzione

Su un dispositivo di prova, parti da un archivio vuoto. Crea un movimento, prova la demo e importa la fixture. Riapri in modalità aereo e controlla che saldi e movimenti siano ancora visibili. Esporta un backup cifrato, ripristinalo in una copia pulita e verifica il saldo. Su iPhone prova le azioni principali con VoiceOver e testo ingrandito. Sul Web prova gli stessi passaggi con la tastiera.

Su un dispositivo con promemoria attivi, sincronizza una scadenza sintetica prevista per domani creata da una seconda copia. Verifica che il promemoria locale compaia senza riavviare l’app. Salta poi la stessa scadenza sulla seconda copia, sincronizza e verifica che il promemoria venga rimosso.

`pnpm exec expo export --platform android --no-bytecode` e `pnpm exec expo export --platform ios --no-bytecode` verificano i bundle JavaScript. La CI compila l’APK di anteprima `dev.quadra.preview` e il progetto per il simulatore iOS quando il workflow viene avviato manualmente con `native=true`.

### Build firmate

Il profilo EAS `release` in `frontend/eas.json` usa l’identificativo `io.github.viganogabriele.quadra` su entrambe le piattaforme. Prepara un archivio iOS destinato ad App Store Connect e un APK Android per l’installazione diretta. I numeri di build sono in `app.json`. Incrementa `ios.buildNumber` e `android.versionCode` prima di distribuire un aggiornamento della rispettiva piattaforma.

Il titolare ha un account Apple Developer e non dispone di un Mac. La build iOS avviene sui runner cloud di EAS e arriva su iPhone via TestFlight a fine collaudo. Da `frontend/`, accedi a Expo con `pnpm dlx eas-cli@27.11.0 login` e collega il progetto con `pnpm dlx eas-cli@27.11.0 init`. Al momento della build, autorizza EAS a gestire la firma nel team Apple e verifica che il record Quadra in App Store Connect usi il bundle ID di distribuzione. [Build EAS](https://docs.expo.dev/build/setup/) · [Invio iOS](https://docs.expo.dev/submit/ios/)

```sh
pnpm dlx eas-cli@27.11.0 build --profile release --platform ios
```

Imposta `QUADRA_EAS_BUILD_ID` con l’ID della build iOS appena completata e inviala con `pnpm dlx eas-cli@27.11.0 submit --platform ios --id "$QUADRA_EAS_BUILD_ID"`. Dopo l’elaborazione in App Store Connect, assegna la build al gruppo TestFlight. Prova Wallet, notifiche, accessibilità e riapertura a freddo in modalità aereo con la fixture sintetica. Su Android la build di distribuzione usa la chiave in `credentials.json` e richiede JDK, Android SDK, Node 22.23.2 e pnpm 11.15.1 sull’host. Conserva i materiali di firma fuori dal repository. [Credenziali locali](https://docs.expo.dev/app-signing/local-credentials/)

```sh
pnpm dlx eas-cli@27.11.0 build --local --profile release --platform android --output ./quadra.apk
apksigner verify --print-certs ./quadra.apk
```

Confronta l’impronta dell’APK con quella della chiave di distribuzione e ripeti i percorsi con la fixture sintetica su Android.
