# Build di sviluppo per iPhone (P3-01)

Expo Go non può provare tutto: Face ID, Apple Vision, le notifiche e le azioni di Comandi Rapidi richiedono un'app installata. La **build di sviluppo** è la tua Quadra installata sull'iPhone: si apre come un'app normale, ma carica il codice dal computer, quindi ogni modifica si vede subito senza rifare la build.

Costi: **nessuno in più**. Usa il piano gratuito di EAS (alcune build al mese, in coda) e l'Apple Developer Program che hai già. Le credenziali (Apple ID, password, certificati) le inserisci solo tu nel terminale: non finiscono mai nella repo.

## Una volta sola

Dalla cartella `frontend/`, con Node 22 e pnpm installati:

1. **Account Expo gratuito.** Crealo su expo.dev se non l'hai, poi:
   ```bash
   pnpm dlx eas-cli@latest login
   ```
2. **Collega il progetto.** Aggiunge `extra.eas.projectId` (e `owner`) ad `app.json`. Questa modifica va committata: non è un segreto.
   ```bash
   pnpm dlx eas-cli@latest init
   ```
3. **Registra il tuo iPhone.** Il comando mostra un link o un QR: aprilo con Safari sull'iPhone e installa il profilo.
   ```bash
   pnpm dlx eas-cli@latest device:create
   ```

## Ogni volta che cambia qualcosa di nativo

Serve una build nuova solo quando cambiano le parti native: un pacchetto Expo nuovo, l'App Intent, i widget, le autorizzazioni in `app.json`. Per il resto basta il passo successivo.

```bash
pnpm dlx eas-cli@latest build --profile development --platform ios
```

EAS chiede di accedere con il tuo Apple ID e genera da solo certificato e profilo (`credentialsSource: remote`). A build finita apri il link o il QR dall'iPhone e installa. La prima volta iOS chiede di attivare la **Modalità sviluppatore** (Impostazioni › Privacy e sicurezza).

Senza EAS, da un Mac con Xcode: `pnpm exec expo run:ios --device` (usa il tuo account in Xcode).

Per provare sul simulatore di un Mac c'è il profilo `development-simulator` (nessun certificato).

## Ogni giorno

Computer e iPhone sulla stessa rete Wi-Fi:

```bash
pnpm dev:client
```

Apri Quadra sull'iPhone: trova il server da sola (o inquadra il QR).

## Lista di controllo

Ognuna di queste prove si fa solo con la build di sviluppo. Segna l'esito nella PR della voce corrispondente.

**P7-01 · Blocco con Face ID**
- [ ] Impostazioni › Sicurezza › Blocca Quadra: chiede Face ID e si attiva.
- [ ] Chiudi e riapri l'app: compare la schermata di blocco e Face ID sblocca.
- [ ] Annulla Face ID: resta bloccata; "Sblocca" riprova, e dopo qualche tentativo propone il codice del telefono.
- [ ] Con "Dopo 1 minuto": l'app in background per 30 secondi non chiede lo sblocco, per 2 minuti sì.
- [ ] Nell'anteprima delle app aperte si vede solo il logo, nessun importo.

**V2-11 · Scontrino con Apple Vision**
- [ ] Fotografa uno scontrino vero, letto solo sul telefono: totale, esercente e data proposti.
- [ ] Uno scontrino stropicciato o in valuta estera: i campi incerti sono evidenziati.
- [ ] In modalità aereo la lettura funziona lo stesso.

**P7-05 · Notifiche e avvisi**
- [ ] Impostazioni › Avvisi › Notifiche sul telefono: il permesso si chiede solo ora.
- [ ] Con un budget oltre l'80 % arriva una notifica; toccandola si apre Analisi, anche ad app chiusa.
- [ ] Lo stesso avviso non arriva una seconda volta.
- [ ] La domenica alle 19 arriva il riepilogo della settimana.
- [ ] Con il blocco attivo le notifiche non mostrano importi.
- [ ] I promemoria delle scadenze del calendario arrivano alle 9.

**Wallet e Comandi Rapidi (App Intent, base di P3-02)**
- [ ] In Comandi Rapidi compare l'azione di Quadra per aggiungere una bozza di pagamento.
- [ ] Eseguita a mano con un importo di prova, la bozza compare in "Da rivedere".

**Generale**
- [ ] L'icona, il nome "Quadra" e la schermata d'avvio sono giusti.
- [ ] Il tema scuro e il chiaro seguono le impostazioni.
- [ ] Con l'archivio vero i saldi corrispondono a quelli di Expo Go.

## Cosa controlla la CI

`check-native-projects.sh` genera i progetti iOS e Android **senza firma** a ogni avvio della CI. Controlla gli identificativi, l'App Intent e che il profilo `development` resti configurato. La build iOS vera su macOS parte solo con `gh workflow run quadra-ci.yml -f native=true`, perché consuma minuti a tariffa maggiorata.
