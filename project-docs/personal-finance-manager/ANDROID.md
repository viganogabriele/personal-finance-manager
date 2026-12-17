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
   npx eas-cli build --platform android --profile android-preview
   ```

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

## 4. Pubblicazione dell'APK sull'homelab

Copia la cartella `frontend/dist-apk/` nella cartella `/srv/quadra/current/android/` dell'homelab (o usa `bash frontend/scripts/publish-apk.sh /srv/quadra frontend/dist-apk`).

La Web app dell'homelab espone la pagina **Impostazioni › Scarica per Android** (`/android-download`), che legge `/android/apk-manifest.json`, mostra versione e impronta SHA-256 e offre il pulsante diretto di download/aggiornamento dell'APK.

## 5. Guida per i familiari (installazione e aggiornamenti)

1. Apri l'indirizzo HTTPS di Quadra dal browser del telefono Android.
2. Vai in **Impostazioni › Scarica per Android** e tocca **Scarica APK**.
3. Alla prima installazione, consenti al browser di installare app da questa fonte nelle impostazioni di Android.
4. Quando esce una nuova versione, ripeti il download dalla stessa pagina: Android aggiorna l'app conservando tutti i dati locali.
