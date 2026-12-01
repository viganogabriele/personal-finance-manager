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

Per aprire Quadra sul Web, esegui `pnpm web` e usa l’indirizzo locale indicato da Expo. L’archivio richiede localhost o HTTPS. Le schede dello stesso profilo e indirizzo condividono la copia locale in IndexedDB. Apri **Conti e storico** per verificare lo stato della copia.

Per la build Web distribuibile, esegui `pnpm build:web`. Servi la cartella `dist/` alla radice di un sito HTTPS con risoluzione delle rotte verso i rispettivi file HTML. Per la prova locale usa `pnpm exec expo serve`. Dopo il primo caricamento online, il browser salva i file dell’app per riaprire Quadra e consultare o aggiornare l’archivio senza rete. Il service worker conserva i file della build. L’archivio finanziario resta in IndexedDB.

Su un archivio vuoto, dalla Home puoi creare il primo movimento, aprire **Importa storico da 1Money** o scegliere **Prova la demo**. La demo usa un esempio di saldo e previsione separato dal tuo archivio. Per verificare che la copia locale sia recuperabile, esporta un backup cifrato da **Conti e storico**, poi aprilo da un profilo pulito con **Apri backup JSON** e controlla i saldi dopo il ripristino.

Su un iPhone con Expo Go compatibile con SDK 58, esegui `pnpm exec expo start --go` e scansiona il QR code. Una volta aperta l’app, verifica che lo splash ceda il posto a Home e che le schede native consentano di passare da Home a Explore e tornare indietro.

Per provare l’anteprima, apri **Importa storico da 1Money** dalla Home e scegli la [fixture sintetica](../project-docs/personal-finance-manager/fixtures/1money-sample-it.csv) dal selettore. L’anteprima deve mostrare 12 movimenti e 7 conti. **Mostra tutti i conti** espande le variazioni per conto. I test di dominio e del CSV si eseguono con `pnpm test`.

Dopo **Conferma importazione**, apri **Conti e storico** per verificare i saldi, la cronologia e le variazioni prima di annullare un import. Riapri Quadra e scegli di nuovo lo stesso CSV per verificare che le righe già attive vengano saltate. Nell’archivio puoi provare anche la riconciliazione e il ripristino di un backup JSON sintetico. Su iPhone il registro usa SQLite nativo. Sul Web usa lo stesso schema SQLite e salva le transazioni in IndexedDB.

Sul Web, un CSV con intestazioni diverse apre **Associa le colonne CSV**. Seleziona i campi del tuo file e apri l’anteprima per controllare i movimenti prima di importarli. **Salva associazioni per questi CSV** riusa la scelta per file con le stesse intestazioni, nello stesso browser. Le date e i tipi di movimento seguono il formato 1Money indicato nella schermata. In **Conti e storico** puoi filtrare le righe, selezionarne più di una e vedere l’anteprima delle modifiche a tag o categoria prima di applicarle.

Per l’uso quotidiano, **＋ Nuovo movimento** consente di registrare spese, entrate e trasferimenti. Da **Conti e storico** puoi cercare, filtrare, modificare o duplicare una voce. **Analisi e budget** mostra i movimenti del mese, i limiti di spesa, gli obiettivi di risparmio e i saldi per valuta. Il cambio di riferimento BCE si aggiorna su richiesta e rimane disponibile in locale con la sua data.

Da **Conti e storico** puoi esportare il CSV o creare un backup JSON protetto con password. Sul Web i file vengono scaricati. **Apri backup JSON** mostra cosa verrà ripristinato prima di sostituire l’archivio. Usa solo dati sintetici per le prove.

Nei dettagli di una spesa, **Quote da rimborsare** consente di assegnare una parte a una o più persone. Per ogni quota, **Spesa condivisa** esclude l’importo dalla tua quota personale e **Rimborso di una mia spesa** lo include. Quadra suggerisce l’ultima scelta usata per la persona e la puoi cambiare. Dalla Home, **Da ricevere** mostra i residui per persona. Puoi registrare più accrediti su conti diversi o abbinare uno stesso accredito esistente a più quote della stessa persona. L’analisi mensile mostra spesa lorda e quota personale, usata anche per il budget.

**Da rivedere** raccoglie le bozze. Una spesa salvata come bozza da **Nuovo movimento** compare nella coda. Puoi completare i campi, scartarla, confermarla oppure abbinarla a una spesa corrispondente già nel registro. L’acquisizione da Wallet richiede la prova nativa in una fase successiva.

### Prova Wallet su iPhone

L’azione **Aggiungi bozza di spesa** richiede una build iOS nativa. Su un Mac con Xcode genera il progetto con `pnpm exec expo prebuild --platform ios` e avvia la build sul telefono con `pnpm exec expo run:ios --device`. In **Comandi Rapidi**, configura un’automazione personale **Transazione** per una carta di prova e aggiungi l’azione Quadra. Passa solo i campi esposti dal trigger. Usa un alias riconoscibile per la carta, la data contabile in formato AAAA-MM-GG e l’ID di transazione quando è disponibile. La bozza con campi mancanti si completa in **Da rivedere**.

Prima della prova con Wallet, esegui manualmente l’azione con dati sintetici e verifica che compaia una sola bozza, senza variazioni di saldo. Ripeti con lo stesso ID, poi controlla su iPhone app chiusa, schermo bloccato, rete assente e carta compatibile. Le azioni eseguite su iPhone restano nella coda nativa fino al salvataggio della bozza in Quadra.

In **Da rivedere**, scegli una categoria esistente e premi **Ricorda per questo esercente o alias**. La prossima bozza con lo stesso nome normalizzato mostrerà l’origine del suggerimento. Puoi cambiarlo o ignorarlo prima di confermare.

### Calendario e previsione

Da **Calendario e previsione**, scegli un conto e aggiungi un’entrata o un’uscita, singola o mensile. Una scadenza al 31 cade l’ultimo giorno dei mesi più corti. Apri una scadenza per cambiarne l’importo, saltarla o collegarla a un movimento già registrato dello stesso conto e tipo. Il collegamento esclude la scadenza dalla previsione e conserva il movimento nel registro. Il backup include ricorrenze, eccezioni e collegamenti.

Per riprodurre il caso del mockup, registra 530 € sul conto di prova. Programma 420 € di bollette e poi uno stipendio entro 30 giorni. In **Previsione a 30 giorni** il minimo di fine giornata è 110 €. Aggiungi un’uscita simulata di 180 € prima dello stipendio e calcola lo scenario. Il minimo simulato è −70 €. **Chiudi scenario** riporta alla previsione di base.

Su iPhone e Android, **Attiva promemoria** chiede il permesso di inviare notifiche locali. L’app pianifica un avviso generico alle 09:00 locali per ciascun giorno con scadenze aperte nei 30 giorni successivi. La pianificazione si aggiorna quando riapri l’app, cambi il calendario, sincronizzi o ripristini l’archivio. L’orario effettivo di consegna dipende anche dalle impostazioni del dispositivo.

### Verifiche prima della distribuzione

Su un dispositivo di prova, parti da un archivio vuoto. Crea un movimento, prova la demo e importa la fixture. Riapri in modalità aereo e controlla che saldi e movimenti siano ancora visibili. Esporta un backup cifrato, ripristinalo in una copia pulita e verifica il saldo. Su iPhone prova le azioni principali con VoiceOver e testo ingrandito. Sul Web prova gli stessi passaggi con la tastiera.

Su un dispositivo con promemoria attivi, sincronizza una scadenza sintetica prevista per domani creata da una seconda copia. Verifica che il promemoria locale compaia senza riavviare l’app. Salta poi la stessa scadenza sulla seconda copia, sincronizza e verifica che il promemoria venga rimosso.

`pnpm exec expo export --platform android --no-bytecode` e `pnpm exec expo export --platform ios --no-bytecode` verificano i bundle JavaScript. La CI genera un APK di anteprima con ID `dev.quadra.preview` e compila per il simulatore iOS.

### Build firmate

Il profilo EAS `release` in `frontend/eas.json` usa l’identificativo `io.github.viganogabriele.quadra` su entrambe le piattaforme. Prepara un archivio iOS destinato ad App Store Connect e un APK Android per l’installazione diretta. I numeri di build sono in `app.json`. Incrementa `ios.buildNumber` e `android.versionCode` prima di distribuire un aggiornamento della rispettiva piattaforma.

Dalla cartella `frontend/`, il titolare del progetto accede a Expo con `pnpm dlx eas-cli@27.11.0 login` e collega il proprio progetto con `pnpm dlx eas-cli@27.11.0 init`. Prepara quindi `credentials.json` con il profilo e il certificato di distribuzione del team Apple e con la chiave di firma Android. Conserva i materiali di firma fuori dal repository e mantieni una copia sicura della chiave Android, necessaria per gli aggiornamenti. La compilazione locale usa Node 22.23.2 e pnpm 11.15.1 installati sull’host, oltre a Xcode e CocoaPods per iOS oppure JDK e Android SDK per Android. [Credenziali locali](https://docs.expo.dev/app-signing/local-credentials/) · [Build EAS locale](https://docs.expo.dev/build-reference/local-builds/)

```sh
pnpm dlx eas-cli@27.11.0 build --local --profile release --platform ios --output ./quadra.ipa
pnpm dlx eas-cli@27.11.0 build --local --profile release --platform android --output ./quadra.apk
apksigner verify --print-certs ./quadra.apk
```

Confronta l’impronta dell’APK con quella della chiave di distribuzione. Per TestFlight, il titolare carica l’IPA nel proprio record App Store Connect e la rende disponibile al gruppo di test. Installa entrambe le build su dispositivi di prova e ripeti i percorsi sopra con la fixture sintetica. [Invio iOS ad App Store Connect](https://docs.expo.dev/submit/ios/)
