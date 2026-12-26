# Quadra 1.0

> Questo documento descrive controlli e criteri per la distribuzione (fasi P3, P5 e P6 del [piano](./PIANO_IMPLEMENTAZIONE.md#coda-dal-13-dicembre-2026)). Il 13 dicembre 2026 il proprietario ha sbloccato build native, firma, pipeline di rilascio e CI: si estendono con le voci P3-05, P5-04 e P6-08.

GitHub Actions è attivo, ma il workflow parte solo a mano (`gh workflow run quadra-ci.yml --ref <ramo>`, con `-f native=true` per aggiungere APK Android e compilazione iOS). Usa prima i controlli locali qui sotto. Il workflow **Quadra CI** documenta i controlli di rilascio, compresi Chromium, PostgreSQL, PowerSync e la generazione dei progetti nativi. [Workflow](../../.github/workflows/quadra-ci.yml)

Per distribuire Quadra a te e alla famiglia con TestFlight (numero di build automatico, note in italiano, guida per i familiari) segui [TestFlight per te e la famiglia](./TESTFLIGHT.md).

Per installare Quadra sul tuo iPhone come app di sviluppo (Face ID, Apple Vision, notifiche, Comandi Rapidi) segui [Build di sviluppo per iPhone](./BUILD_IPHONE.md).

Per pubblicare, aggiornare e ripristinare Quadra Web segui [Quadra Web sull’homelab](./HOMELAB.md).

**Workflow di rilascio.** Il workflow **Quadra Release** parte da solo su un tag `v*` (per esempio `v1.0.0`) oppure a mano per un tag esistente: `gh workflow run quadra-release.yml -f tag=v1.0.0`. Anche a mano compila il codice del tag, non quello del ramo da cui lo avvii, e rifiuta nomi che non seguono il formato `vX.Y.Z`. Verifica e impacchetta la Web app, scrive le note di rilascio e, se `EXPO_TOKEN` è impostato, avvia su EAS solo la build iOS. L’APK Android firmato non passa da EAS: lo firma il proprietario in locale con la sua chiave ([Quadra su Android](./ANDROID.md#3-firma-locale-dellapk)).

## Riprodurre i controlli

Esegui dalla radice del repository con Node 22.23.2 e pnpm 11.15.1.

```bash
pnpm --dir frontend install --frozen-lockfile
pnpm --dir backend install --frozen-lockfile
cd frontend
CI=true pnpm exec expo install --check
CI=true pnpm exec expo customize tsconfig.json
pnpm exec tsc --noEmit
pnpm test
pnpm build:web
cd ..
pnpm --dir backend typecheck
bash .github/scripts/test-backend.sh
bash .github/scripts/check-native-projects.sh
```

Per i test backend serve Docker su Linux. Lo script avvia un database temporaneo con WAL logico su una porta di loopback e un database separato per lo stato di PowerSync. Usa una credenziale monouso. Le verifiche impiegano esclusivamente i dati sintetici versionati.

Per ripetere lo smoke test Web dalla radice dopo `pnpm build:web`, installa Playwright in una directory temporanea.

```bash
quadra_playwright="$(mktemp -d)"
npm install --prefix "$quadra_playwright" --no-save playwright@1.65.1
node "$quadra_playwright/node_modules/playwright/cli.js" install --with-deps --only-shell chromium
QUADRA_PLAYWRIGHT_PATH="$quadra_playwright/node_modules/playwright" \
  node .github/scripts/test-web-release.cjs chromium
QUADRA_PLAYWRIGHT_PATH="$quadra_playwright/node_modules/playwright" \
  bash .github/scripts/test-backend.sh
```

La prova offline apre la demo da tastiera, controlla il layout a 320 pixel, importa la fixture e verifica il saldo. Poi disattiva la rete, riapre l’archivio e reimporta da una nuova scheda. L’esito atteso è zero nuovi movimenti salvati e previsione ancora consultabile. La prova verifica anche che la scelta dell’inglese rimanga attiva dopo la ricarica. Per ripetere in WebKit, installa `webkit` con Playwright e usa `webkit` come argomento dello script. [Guida a Playwright in CI](https://playwright.dev/docs/ci)

Con `QUADRA_PLAYWRIGHT_PATH`, lo script backend aggiunge la prova del sync da due profili indipendenti. Crea un archivio cifrato di prova, abbina il secondo dispositivo, importa la fixture e verifica il saldo remoto. La revoca deve impedire al secondo dispositivo di sincronizzare ancora.

## Criteri di rilascio da registrare sul commit candidato

| Prova | Evidenza da raccogliere |
| --- | --- |
| Primo avvio, demo e import | Da tre archivi vuoti avvia Quadra, registra il primo movimento, apri la demo e importa la fixture. La demo lascia intatto l’archivio. L’import salva 12 movimenti e il reimport ne salva zero. |
| Saldi, backup e ripristino | Confronta i saldi con i risultati attesi. Esporta CSV e backup cifrato. In un profilo pulito prova prima una password errata, poi quella sintetica corretta. Dopo il ripristino confronta movimenti e saldi. |
| Web | Prova gesti e tastiera nei flussi principali, verifica l’avvio offline dopo un caricamento online e prova un profilo pulito su Safari Apple e Chromium. |
| iOS | Su iPhone verifica modalità aereo, VoiceOver, testo dinamico, italiano e inglese. Prova promemoria e acquisizione Wallet su un dispositivo compatibile. Puoi usare il simulatore per le verifiche di interfaccia. |
| Android | Su un dispositivo o un emulatore verifica inserimento, import CSV, riapertura offline, riconciliazione, ripristino, testo ingrandito, TalkBack e promemoria. Prova inoltre i widget adattivi (chiaro/scuro e Material You), le 3 scorciatoie dell’icona, il riquadro Impostazioni rapide, **Condividi con Quadra** (immagini e testo), l’OCR con ML Kit (anche offline) e il blocco biometrico con protezione `FLAG_SECURE`. |
| Sync, quando attivo in release | Con due dispositivi offline conferma la stessa bozza e prova un giroconto. Dopo l’allineamento controlla un solo addebito e un giroconto intero. Prova recupero con chiave e revoca delle credenziali su un dispositivo aggiuntivo. |

Per la prova di inserimento della fase 0.2.1, prepara un conto di test e registra una spesa per impostare la categoria recente. Cronometra 20 inserimenti da **＋ Nuovo movimento** fino al ritorno in **Oggi**, usando il conto e la categoria proposti. Registra la mediana e confrontala con l’obiettivo di 5 secondi. Su iPhone controlla anche che **Salva movimento** sia raggiungibile con la tastiera aperta.

Per ciascuna prova conserva commit, piattaforma, esito e dati sintetici usati. [Fixture e risultati attesi](./fixtures/README.md)

## Artefatti firmati e dispositivi

L’identificativo configurato per Quadra è `io.github.viganogabriele.quadra` su iOS e Android, con schema `quadra`. Prima del primo upload firmato, controlla l’associazione con l’app e il team negli strumenti di distribuzione. Mantieni lo stesso identificativo e incrementa il numero di build per gli aggiornamenti.

**Web.** Il comando di pubblicazione crea la cartella statica e la attiva sul server. La prima visita online deve completare l’installazione del service worker prima del test offline. Lo smoke test verifica anche le icone 192 e 512 pixel del manifest. [Guida homelab](./HOMELAB.md) · [Installabilità PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)

**TestFlight.** La build iOS firmata gira sul cloud di **EAS**, senza bisogno di un Mac: servono l’accesso al team Apple Developer, un identificativo definitivo e una scheda app in App Store Connect ([TestFlight per te e la famiglia](./TESTFLIGHT.md)). macOS con Xcode resta solo un’alternativa locale facoltativa (`pnpm exec expo prebuild --platform ios` + archiviazione e invio da Xcode). [TestFlight](https://developer.apple.com/testflight/)

Il job **iOS simulator compile** genera il progetto con un identificativo temporaneo e compila l’app e l’App Intent Swift per il simulatore. È una prova di compilazione senza firma.
Le etichette dell’azione Wallet seguono la lingua di iOS tramite il catalogo nativo.

**Android.** Servono Android SDK e JDK compatibili, un identificativo di produzione e un keystore di rilascio. Genera il progetto con `pnpm exec expo prebuild --platform android`. Configura la firma fuori dal repository, poi crea l’APK di rilascio e verifica installazione e aggiornamento con la stessa chiave. [Firma Android](https://developer.android.com/studio/publish/app-signing)

Per le prove su telefoni ARM64, la CI compila un APK con l’identificativo `dev.quadra.preview` e la firma di test del progetto. Il job verifica la presenza del bundle JavaScript nell’APK e salva l’artefatto `quadra-android-preview-arm64`. La release per gli utenti usa un identificativo definitivo e una chiave di produzione custodita fuori dal repository. [Formato APK Expo](https://docs.expo.dev/build-reference/apk/)

La CI registra compatibilità JavaScript e generazione dei progetti. La compilazione firmata, le prove di accessibilità native e i flussi su dispositivo restano verifiche del candidato di rilascio. [Piano, fase P6](./PIANO_IMPLEMENTAZIONE.md#dopo-p1)
