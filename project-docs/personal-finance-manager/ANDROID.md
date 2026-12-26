# Quadra su Android (APK, test, firma e distribuzione)

Questa guida copre la build dell'APK di prova (P5-01), i test su emulatore, la firma con chiave del proprietario e la distribuzione dell'APK ai familiari dalla Web app dell'homelab (P5-04).

## 1. APK di prova (P5-01)

Puoi ottenere un APK di prova in due modi, entrambi gratuiti:

1. **Nella CI GitHub (Gradle su Linux)**, avviando a mano il workflow:
   ```sh
   gh workflow run quadra-ci.yml --ref main -f native=true
   ```
   Il job `android-preview` genera `app-release.apk`, esegue il test end-to-end su emulatore Android con dati sintetici (`.github/scripts/test-android-emulator.sh`) e salva APK + screenshot negli artefatti della run.
2. **Con EAS (piano gratuito)**:
   ```sh
   cd frontend
   pnpm dlx eas-cli@27.11.0 build --platform android --profile android-preview
   ```

## Funzioni di sistema Android

La build Android usa le API e i componenti nativi della piattaforma, con la stessa esperienza locale-first di iPhone e Web:

- **Navigazione Material 3.** Barra delle tab nativa (`NativeTabs`), FAB Material 3 per l'inserimento rapido e feedback ripple su pulsanti e righe.
- **Biometria e privacy dello schermo.** Sblocco con impronta, riconoscimento del volto o credenziale del dispositivo; quando il blocco app è attivo, `FLAG_SECURE` impedisce gli screenshot e oscura i contenuti nell'elenco delle app recenti. La schermata di blocco copre anche sheet e modali aperte.
- **OCR scontrini con ML Kit (on-device).** La scansione degli scontrini gira localmente con Google ML Kit, funziona anche in modalità aereo e propone importo, esercente e data per la conferma.
- **Widget adattivi (chiaro/scuro DayNight).** Due widget per la schermata Home che usano la palette Quadra per tema chiaro e scuro (con raggio di sistema su Android 12+): uno con lo **speso oggi e nel mese**, uno con i **conti preferiti e la prossima scadenza**. Con il blocco attivo (o scegliendo di nasconderli nelle Impostazioni) gli importi risultano oscurati.
- **Scorciatoie dell'icona.** Tenendo premuta l'icona di Quadra compaiono tre scorciatoie statiche: **Nuova spesa**, **Nuova entrata** e **Scansiona scontrino**.
- **Riquadro Impostazioni rapide.** Il riquadro **Nuova spesa** può essere aggiunto alla tendina delle Impostazioni rapide di Android per aprire subito l'inserimento da qualsiasi schermata.
- **Condividi con Quadra.** Quadra compare nel menu di condivisione di Android per immagini (scontrini da leggere con ML Kit) e testo (precompila la scheda di un nuovo movimento tramite il parser in linguaggio naturale).
- **Deep link `quadra://draft`.** Permette a Tasker, MacroDroid o altre automazioni locali di inviare una bozza a Quadra senza server esterni.
- **Backup cloud Android escluso per il database.** Il manifest esclude l'archivio SQLite dal backup automatico di Android per mantenere i dati finanziari sotto il controllo esclusivo del proprietario; usa il backup cifrato JSON dell'app o il sync cifrato end-to-end.

## 2. Chiave di firma del proprietario (P5-04)

La chiave di firma Android **non entra mai nella repository**. Va creata una sola volta dal proprietario e custodita in un gestore di password + copia cifrata offline (es. chiavetta o backup cifrato del server). Se si perde la chiave, gli aggiornamenti dell'APK non si installano sopra la versione precedente senza disinstallare prima l'app.

Creazione del keystore (una tantum):

```sh
keytool -genkeypair -v -storetype PKCS12 \
  -keystore quadra-release.p12 \
  -alias quadra-release \
  -keyalg RSA -keysize 4096 -validity 10000
```

## 3. Firma locale dell'APK

Imposta le variabili d'ambiente solo nella sessione locale (mai in file tracciati da Git):

```sh
export QUADRA_ANDROID_KEYSTORE_PATH="/percorso/sicuro/quadra-release.p12"
export QUADRA_ANDROID_KEYSTORE_PASSWORD="..."
export QUADRA_ANDROID_KEY_ALIAS="quadra-release"
export QUADRA_ANDROID_KEY_PASSWORD="..."

bash frontend/scripts/build-signed-apk.sh
```

Lo script genera `frontend/dist-apk/quadra-<versione>.apk`, calcola `SHA256SUMS` e aggiorna `apk-manifest.json` (`version`, `versionCode`, `sha256`, `file`, `builtAt`).

Le password arrivano a Gradle come variabili d'ambiente (`ORG_GRADLE_PROJECT_…`), non come argomenti del comando: così non compaiono nell'elenco dei processi (`ps`).

**versionCode.** Android installa un aggiornamento solo se il suo `versionCode` è più alto di quello già installato. Lo script usa i minuti passati dal 1° gennaio 1970 (UTC): ogni build nuova ha un numero più alto della precedente, senza toccare `app.json`. Per ricostruire con un numero preciso imposta `QUADRA_ANDROID_VERSION_CODE` (intero tra 1 e 2100000000).

**Perché non EAS per l'APK firmato.** La chiave resta solo sul computer del proprietario. Il workflow di rilascio (`quadra-release.yml`) avvia su EAS solo la build iOS: l'APK di produzione si firma sempre in locale con questo script.

## 4. Pubblicazione dell'APK sull'homelab

Sull'homelab, dal checkout della repo, esegui:

```sh
bash frontend/scripts/publish-apk.sh /srv/quadra frontend/dist-apk
```

L'APK va in `/srv/quadra/shared/android/`, fuori dalle versioni Web. Ogni versione Web pubblicata con `deploy-web.sh` contiene un collegamento `android` a quella cartella, quindi l'APK resta scaricabile anche dopo un aggiornamento della Web app. Se in passato l'APK era stato copiato a mano in `/srv/quadra/current/android/`, il primo `deploy-web.sh` o `publish-apk.sh` lo sposta in `shared/android`. Se torni a una versione Web pubblicata prima di questa modifica, esegui di nuovo `publish-apk.sh` per ricreare il collegamento.

La Web app dell'homelab espone la pagina **Impostazioni › Scarica per Android** (`/android-download`), che legge `/android/apk-manifest.json`, mostra versione e impronta SHA-256 e offre il pulsante diretto di download/aggiornamento dell'APK.

## 5. Guida per i familiari (installazione e aggiornamenti)

1. Apri l'indirizzo HTTPS di Quadra dal browser del telefono Android.
2. Vai in **Impostazioni › Scarica per Android** e tocca **Scarica APK**.
3. Alla prima installazione, consenti al browser di installare app da questa fonte nelle impostazioni di Android.
4. Quando esce una nuova versione, ripeti il download dalla stessa pagina: Android aggiorna l'app conservando tutti i dati locali.

## Lista di controllo su telefono Android reale

Esegui queste verifiche sull'APK firmato (o su `android-preview`) con dati sintetici prima di distribuire una nuova versione.

**Interfaccia e navigazione Material 3**
- [ ] Barra delle tab nativa (`NativeTabs`), FAB Material 3 e ripple funzionano fluidamente in tema chiaro e scuro.
- [ ] Con **Impostazioni › App › Feedback aptico** attivo si avverte il feedback nativo (`performAndroidHapticsAsync`); disattivandolo smette.

**Sicurezza, biometria e privacy**
- [ ] Impostazioni › Sicurezza › Blocca Quadra: chiede la biometria (impronta/volto/PIN) e si attiva.
- [ ] Chiudendo e riaprendo l'app compare la schermata di blocco, che copre anche eventuali sheet o modali aperte.
- [ ] Nell'elenco delle app recenti il contenuto è oscurato e gli screenshot sono bloccati (`FLAG_SECURE`).
- [ ] Il backup cloud automatico di Android non copia il database SQLite locale.

**OCR scontrini con ML Kit**
- [ ] Scansionando uno scontrino dalla fotocamera o dalla galleria vengono proposti totale, esercente e data.
- [ ] In modalità aereo la lettura funziona lo stesso sul dispositivo.

**Widget DayNight (chiaro/scuro)**
- [ ] I widget compaiono nel selettore widget di Android: speso oggi/mese e conti preferiti/prossima scadenza.
- [ ] I widget si adattano al tema chiaro/scuro con la palette Quadra (e al raggio di sistema su Android 12+).
- [ ] Dopo aver salvato una spesa i widget si aggiornano; con il blocco attivo gli importi sono oscurati.

**Scorciatoie, Impostazioni rapide, Condividi e automazioni**
- [ ] Premendo a lungo l'icona di Quadra compaiono **Nuova spesa**, **Nuova entrata** e **Scansiona scontrino** e ciascuna apre il flusso giusto.
- [ ] Il riquadro **Nuova spesa** nelle Impostazioni rapide apre l'inserimento anche da altre app.
- [ ] **Condividi con Quadra** gestisce sia un'immagine (scontrino) sia un testo (precompila la scheda di un nuovo movimento).
- [ ] Un link `quadra://draft` lanciato da Tasker o MacroDroid crea una bozza in "Da rivedere".

**Notifiche e generale**
- [ ] I promemoria delle scadenze del calendario e gli avvisi dei budget arrivano e rispettano l'oscuramento degli importi quando il blocco è attivo.
- [ ] Icona, nome "Quadra", modalità aereo, TalkBack e testo ingrandito sono corretti.
- [ ] Installando una versione più recente con la stessa chiave sopra la precedente tutti i dati locali restano intatti.
