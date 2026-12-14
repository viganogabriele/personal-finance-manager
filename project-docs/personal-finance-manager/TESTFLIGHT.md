# TestFlight per te e la famiglia (P3-05)

Con TestFlight, Quadra si installa come un'app vera (Face ID, widget, Siri, Apple Pay) su più iPhone, senza collegarli al computer e senza registrare ogni dispositivo. Ogni versione resta installabile per 90 giorni; la successiva arriva come aggiornamento.

Costi: **nessuno in più**. Serve l'Apple Developer Program che hai già; EAS gratuito per la build. Il tester interno (fino a 100 persone del tuo team App Store Connect) non richiede la revisione di Apple; la prima build di una versione destinata a tester esterni richiede la revisione beta di Apple.

## Una volta sola (tu)

1. Fai i passi «Una volta sola» di [BUILD_IPHONE.md](./BUILD_IPHONE.md): login EAS, `eas init`, `appleTeamId` in `app.json`.
2. In App Store Connect › App › **+** crea l'app «Quadra» con l'identificativo `io.github.viganogabriele.quadra` (EAS può crearla alla prima consegna).
3. In App Store Connect › TestFlight crea un gruppo di **tester esterni** per i familiari. Dopo l’approvazione della build, invitali per e-mail dal gruppo.

## Ogni nuova versione (tu)

Dalla cartella `frontend/`:

```bash
pnpm dlx eas-cli@27.11.0 build --profile preview --platform ios
pnpm dlx eas-cli@27.11.0 submit --profile preview --platform ios --id "ID_BUILD" \
  --what-to-test "$(pnpm --silent release:notes)"
```

- Sostituisci `ID_BUILD` con l’identificativo della build appena generata.
- Il **numero di build** cresce da solo (`autoIncrement`, numerazione tenuta da EAS): non va toccato a mano. La **versione** visibile (1.0.0) la cambi in `app.json` quando vuoi.
- Le **note di versione** in italiano le scrive `pnpm release:notes`, con i titoli delle PR unite dall'ultimo tag `v*` (massimo 4000 caratteri, il limite di TestFlight). Dopo una versione importante crea il tag: `git tag v1.1.0 && git push origin v1.1.0`.
- Dopo l'elaborazione di Apple (di solito 10–30 minuti) la versione compare in TestFlight per i tester.

## Per i familiari: installare Quadra

1. Sull'iPhone installa **TestFlight** dall'App Store (è di Apple, gratuita).
2. Apri l'**invito** ricevuto per e-mail (o il link pubblico) e tocca **Accetta**, poi **Installa**.
3. Apri Quadra: i dati restano **solo sul tuo iPhone** finché non scegli di sincronizzarli. All'inizio scegli se partire vuoto o importare l'export di 1Money.
4. Gli aggiornamenti arrivano in TestFlight: attiva **Aggiornamenti automatici** nella pagina di Quadra in TestFlight.
5. Se una build scade, lascia Quadra installata e aggiorna da TestFlight quando arriva una nuova build, così conservi i dati.

Per segnalare un problema: in TestFlight › Quadra › **Invia feedback**, oppure fai uno screenshot e scegli «Condividi beta feedback».

## Cosa controllare a ogni versione

- [ ] La build compila (`eas build --profile preview`) e arriva in TestFlight con le note in italiano.
- [ ] Un familiare con un iPhone mai collegato al computer la installa dal link.
- [ ] L'aggiornamento dalla versione precedente conserva i dati (archivio, blocco, carte collegate, widget).
