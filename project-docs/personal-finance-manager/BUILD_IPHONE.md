# Build di sviluppo per iPhone (P3-01)

Expo Go non può provare tutto: Face ID, Apple Vision, le notifiche e le azioni di Comandi Rapidi richiedono un'app installata. La **build di sviluppo** è la tua Quadra installata sull'iPhone: si apre come un'app normale, ma carica il codice dal computer, quindi ogni modifica si vede subito senza rifare la build.

Costi: **nessuno in più**. Usa il piano gratuito di EAS (alcune build al mese, in coda) e l'Apple Developer Program che hai già. Le credenziali (Apple ID, password, certificati) le inserisci solo tu nel terminale: non finiscono mai nella repo.

## Una volta sola

Dalla cartella `frontend/`, con Node 22 e pnpm installati:

1. **Account Expo gratuito.** Crealo su expo.dev se non l'hai, poi:
   ```bash
   pnpm dlx eas-cli@27.11.0 login
   ```
2. **Collega il progetto.** Aggiunge `extra.eas.projectId` (e `owner`) ad `app.json`. Questa modifica va committata: non è un segreto.
   ```bash
   pnpm dlx eas-cli@27.11.0 init
   ```
3. **Team ID per i widget.** In `app.json`, sotto `expo.ios`, aggiungi `"appleTeamId": "XXXXXXXXXX"` (lo trovi su developer.apple.com › Membership; non è un segreto). Serve a firmare l'estensione dei widget e l'App Group `group.io.github.viganogabriele.quadra`, che EAS registra da solo alla prima build.
4. **Registra il tuo iPhone.** Il comando mostra un link o un QR: aprilo con Safari sull'iPhone e installa il profilo.
   ```bash
   pnpm dlx eas-cli@27.11.0 device:create
   ```

## Ogni volta che cambia qualcosa di nativo

Serve una build nuova solo quando cambiano le parti native: un pacchetto Expo nuovo, l'App Intent, i widget, le autorizzazioni in `app.json`. Per il resto basta il passo successivo.

```bash
pnpm dlx eas-cli@27.11.0 build --profile development --platform ios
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
- [ ] Con una sheet o una modale aperta, rientrando dopo la scadenza del timeout la copertura di blocco copre anche il pannello aperto (nessun dato visibile dietro o sopra).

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

**P3-02 · Apple Pay in "Da rivedere"** (prima crea l'automazione seguendo Impostazioni › Collega Apple Pay)
- [ ] In Comandi Rapidi compare l'azione di Quadra «Aggiungi bozza di spesa».
- [ ] Un pagamento contactless: la bozza compare in "Da rivedere" con esercente, importo, carta e conto collegato; si conferma con un tocco.
- [ ] Un pagamento online con Apple Pay.
- [ ] **App chiusa** (tolta dalle app aperte): alla riapertura la bozza c'è.
- [ ] **Telefono bloccato** durante il pagamento: la bozza arriva lo stesso.
- [ ] **Senza rete** (modalità aereo dopo il pagamento): la bozza arriva.
- [ ] **Valuta estera**: la bozza ha la valuta giusta e nessun conto forzato se la carta è collegata a un conto in euro.
- [ ] **Carta non associata**: la bozza arriva senza conto; dopo averla collegata in "Carte e conti", la volta dopo arriva con il conto.
- [ ] Due pagamenti uguali a qualche minuto di distanza (ad esempio due caffè): restano due bozze.
- [ ] Annota qui come iOS chiama i campi del trigger "Transazione" (Esercente, Importo, Carta o pass…), per correggere la guida se serve.

**P3-03 · Comandi Rapidi e Siri**
- [ ] «Ehi Siri, aggiungi una spesa in Quadra»: Quadra si apre sulla card (dopo lo sblocco, se il blocco è attivo).
- [ ] In Comandi Rapidi, «Aggiungi spesa» con importo, categoria e conto: la spesa si salva da sola, con «Annulla» nel messaggio; senza un campo si apre la card compilata.
- [ ] «Ehi Siri, aggiungi un'entrata in Quadra» (intent **Aggiungi entrata**): salva l'entrata con i campi forniti oppure apre la card compilata.
- [ ] «Ehi Siri, saldo di Conto Corrente in Quadra»: Siri dice il saldo. Con il blocco di Quadra attivo risponde «Apri Quadra per vedere il saldo».
- [ ] «Quanto ho speso questo mese in Quadra»: la cifra di tasca tua del mese; il 1° del mese, prima di aprire Quadra, risponde «Apri Quadra…».
- [ ] Le frasi funzionano con Siri in italiano e in inglese.
- [ ] Con l'iPhone bloccato Siri chiede di sbloccarlo prima di dire saldo o spese.

**P3-04 · Widget**
- [ ] Nella schermata Home, tieni premuto › + › Quadra: ci sono il widget piccolo (speso oggi e nel mese), il medio (conti preferiti e prossima scadenza) e, nella schermata di blocco, quello rettangolare e quello in linea (speso del mese).
- [ ] Dopo una spesa salvata in Quadra i widget si aggiornano in pochi secondi.
- [ ] Il widget piccolo, toccato, apre una nuova spesa.
- [ ] Con il blocco di Quadra attivo gli importi sono «•••»; Impostazioni › Widget › Importi nei widget li mostra o li nasconde.
- [ ] Con `.privacySensitive()` attivo su WidgetKit, quando iPhone è bloccato gli importi nei widget vengono oscurati automaticamente dal sistema.
- [ ] A mezzanotte «Oggi» riparte da zero.

**Liquid Glass nativo (iOS 26)**
- [ ] La barra delle tab usa `NativeTabs` in stile **Liquid Glass**, si minimizza correttamente durante lo scorrimento e riappare scorrendo indietro.
- [ ] Il pulsante `+` usa il materiale Liquid Glass interattivo (`GlassView` / `GlassContainer`): al tocco apre la card spesa, tenendo premuto apre il menu delle fonti con transizione nativa.

**Generale**
- [ ] L'icona, il nome "Quadra" e la schermata d'avvio sono giusti.
- [ ] Il tema scuro e il chiaro seguono le impostazioni.
- [ ] Con l'archivio vero i saldi corrispondono a quelli di Expo Go.

## Cosa controlla la CI

`check-native-projects.sh` genera i progetti iOS e Android **senza firma** a ogni avvio della CI. Controlla gli identificativi, l'App Intent e che il profilo `development` resti configurato. La build iOS vera su macOS parte solo con `gh workflow run quadra-ci.yml -f native=true`, perché è lenta.
