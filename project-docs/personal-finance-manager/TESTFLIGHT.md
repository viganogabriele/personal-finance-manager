# TestFlight per te e la famiglia (P3-05)

Con TestFlight, Quadra si installa come un'app vera (Face ID, widget, Siri, Apple Pay) su più iPhone, senza collegarli al computer e senza registrare ogni dispositivo. Ogni versione resta installabile per 90 giorni; la successiva arriva come aggiornamento.

Costi: **nessuno in più**. Serve l'Apple Developer Program che hai già; EAS gratuito per la build. Il tester interno (fino a 100 persone del tuo team App Store Connect) non richiede la revisione di Apple; un tester esterno sì, per la prima versione di ogni numero.

## Una volta sola (tu)

1. Fai i passi «Una volta sola» di [BUILD_IPHONE.md](./BUILD_IPHONE.md): login EAS, `eas init`, `appleTeamId` in `app.json`.
2. In App Store Connect › App › **+** crea l'app «Quadra» con l'identificativo `io.github.viganogabriele.quadra` (EAS può crearla alla prima consegna).
3. In App Store Connect › Utenti e accessi aggiungi i familiari come utenti con ruolo «Marketing» o «Sviluppatore», così diventano **tester interni** senza revisione. In alternativa usa un gruppo di **tester esterni** con il link pubblico.

## Ogni nuova versione (tu)

Dalla cartella `frontend/`:

```bash
pnpm dlx eas-cli@latest build --profile preview --platform ios
pnpm dlx eas-cli@latest submit --profile preview --platform ios --latest \
  --what-to-test "$(pnpm --silent release:notes)"
```

- Il **numero di build** cresce da solo (`autoIncrement`, numerazione tenuta da EAS): non va toccato a mano. La **versione** visibile (1.0.0) la cambi in `app.json` quando vuoi.
- Le **note di versione** in italiano le scrive `pnpm release:notes`, con i titoli delle PR unite dall'ultimo tag `v*` (massimo 4000 caratteri, il limite di TestFlight). Dopo una versione importante crea il tag: `git tag v1.1.0 && git push --tags`.
- Dopo l'elaborazione di Apple (di solito 10–30 minuti) la versione compare in TestFlight per i tester.

## Per i familiari: installare Quadra

1. Sull'iPhone installa **TestFlight** dall'App Store (è di Apple, gratuita).
2. Apri l'**invito** ricevuto per e-mail (o il link pubblico) e tocca **Accetta**, poi **Installa**.
3. Apri Quadra: i dati restano **solo sul tuo iPhone** finché non scegli di sincronizzarli. All'inizio scegli se partire vuoto o importare l'export di 1Money.
4. Gli aggiornamenti arrivano in TestFlight: attiva **Aggiornamenti automatici** nella pagina di Quadra in TestFlight.
5. Prima della scadenza di 90 giorni arriva sempre una versione nuova; se una versione scade, i dati restano: basta installare la successiva.

Per segnalare un problema: in TestFlight › Quadra › **Invia feedback**, oppure fai uno screenshot e scegli «Condividi beta feedback».

## Cosa controllare a ogni versione

- [ ] La build compila (`eas build --profile preview`) e arriva in TestFlight con le note in italiano.
- [ ] Un familiare con un iPhone mai collegato al computer la installa dal link.
- [ ] L'aggiornamento dalla versione precedente conserva i dati (archivio, blocco, carte collegate, widget).
