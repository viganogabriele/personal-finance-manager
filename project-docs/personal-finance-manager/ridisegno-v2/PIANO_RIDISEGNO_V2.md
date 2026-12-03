# Piano del ridisegno v2 (bozza)

Proposta di coda per **dopo** la scelta della direzione. Non sostituisce [PIANO_IMPLEMENTAZIONE.md](../PIANO_IMPLEMENTAZIONE.md), che questa PR non tocca: se il proprietario la approva, le voci si copiano lì nella "Coda per gli agenti".

Scritto per la direzione raccomandata (**A · Notte** con le aggiunte di B e C, vedi [DIREZIONI.md](./DIREZIONI.md#raccomandazione)). Se la scelta è B o C cambiano solo V2-03 (Home) e V2-06 (Analisi), più i valori dei token in V2-01.

## Regole per ogni voce

- **Una voce = una PR**, nell'ordine. Ogni voce lascia l'app funzionante e più bella di prima.
- Ogni voce vale **su iPhone (Expo Go) e su Web desktop** nella stessa PR.
- **Verifica = screenshot**: `pnpm build:web`, poi `scripts/screenshots.cjs` a 390 e 1280 px, **tema scuro e chiaro**, con i dati sintetici di `scripts/demo-data.mjs`. Gli screenshot vanno nella PR accanto alla schermata corrispondente del prototipo (`ridisegno-v2/index.html#a/m/dark/<schermata>`).
- Controlli sempre: `pnpm exec tsc --noEmit`, `pnpm test`; una volta prima della PR il test end-to-end (`test-web-release.cjs`).
- **Etichette**: se una voce cambia un'etichetta, un percorso o un campo, aggiorna `.github/scripts/test-web-release.cjs` e `test-sync-web.mjs` nella stessa PR.
- Nessun colore, raggio o spaziatura scritto nelle schermate: solo token e componenti di `src/ui/`.
- Hermes: importi e date solo da `src/ui/format.ts`; `<TabList>` figlio diretto di `<Tabs>`.
- Nessuna build nativa o EAS.
- La PR elenca cosa resta da verificare su iPhone reale (sfocatura, aptica, tastiera, safe area).

## Coda

### V2-01 · Sistema di design v2, temi e tab bar con il `+`

- Aggiorna `DESIGN.md` e `RIDISEGNO.md` con i contenuti di [DESIGN-v2.md](./DESIGN-v2.md) per la direzione scelta (questa PR di proposta non li tocca).
- `src/ui/tokens.ts` con i token scuri e chiari; `ThemeProvider`, `useTokens()`, `makeStyles()`; preferenza Automatico / Scuro / Chiaro in Impostazioni (`preferences`, nessuna migrazione: la tabella esiste); `userInterfaceStyle: automatic`.
- `color` di `theme.ts` resta come alias del tema scuro per i file non ancora migrati.
- Font Inter con `@expo-google-fonts/inter`; `expo-blur` ed `expo-haptics` aggiunti con `npx expo install`.
- Registro delle sezioni (`src/ui/navigation/sections.ts`, [ARCHITETTURA.md](./ARCHITETTURA.md#registro-delle-sezioni)) con il suo test.
- Tab bar flottante Categorie · Conti · `+` · Movimenti · Analisi; Impegni esce dalle tab e va nella barra laterale e nella Home (chip temporaneo finché V2-03 non arriva).
- `+`: tocco = aggiunta spesa di oggi; pressione lunga o freccia = menu delle fonti costruito dal registro ([ARCHITETTURA.md](./ARCHITETTURA.md#registro-delle-fonti-di-inserimento)). Desktop: pulsante diviso "Nuova spesa" nella barra laterale, tasto `N`.
- Test di guardia contro gli hex in `src/app/` e `src/components/`.
- **Accettazione (screenshot):** tab bar a 390 px scura e chiara uguale al prototipo (schermata 1, solo la barra); menu del `+` aperto (schermata 2); barra laterale a 1280 px; Impostazioni con il selettore del tema. Il resto delle schermate può avere ancora l'aspetto vecchio, ma deve essere leggibile in entrambi i temi.

### V2-02 · Selettore unico e componenti di base

- `Picker` (card dal basso su iPhone, popover su desktop, ricerca oltre 7 voci), `Sheet` ad altezza stabile, `Chip`, `Segmented`, `PageHeader`, `Amount`, `ListRow`, `Card`, `EmptyState`, `Skeleton`, `Toast` con Annulla, `ConfirmDialog`.
- Sostituisce i menu di oggi (periodo, conto, categoria, persona, valuta) ovunque compaiano.
- Risolve AUDIT T-01, T-02, T-04, T-10, T-11, T-12, CAT-01, CAT-02.
- **Accettazione:** schermata 5 del prototipo (selettore aperto) a 390 e 1280, scura e chiara; due schermate di oggi che usano il nuovo selettore.

### V2-03 · Home Categorie

- Frase di riepilogo, ciambella, griglia 4 colonne con palette fissa per categoria (D7), casella "Nuova", chip Ti devono / In arrivo verso Impegni.
- Desktop: ciambella + griglia + colonna destra (saldo, prossimi pagamenti, chi ti deve).
- Palette categorie: colore salvato nella categoria (migrazione in coda a `schema.ts` + backup, se serve una colonna), non più dall'hash del nome.
- Risolve CAT-03, CAT-04, T-05, T-06.
- **Accettazione:** schermata 1 del prototipo in 4 varianti.

### V2-04 · Aggiunta spesa

- Card con importo grande, tastierino, conto e categoria come pillole che aprono il `Picker`, data come pillola (oggi / ieri / calendario, nessun campo da scrivere), nota con suggerimenti, "Dividi con…".
- Desktop: finestra al centro 448.
- Aptica alla conferma, toast con Annulla.
- Risolve AGG-01 e collegati.
- **Accettazione:** schermata 3 del prototipo.

### V2-05 · Movimenti

- Lista raggruppata per giorno con totale del giorno, `ListRow` con pillole di stato, filtri in chip con sfumatura laterale, ricerca.
- Desktop: tabella con dettaglio fisso a destra (da C).
- Scorrimento per Elimina / Duplica su iPhone.
- Risolve MOV-01, MOV-02, MOV-03.
- **Accettazione:** schermate 4 e 5.

### V2-06 · Analisi

- Selettore del periodo nel titolo e frecce ‹ ›; tre card KPI a gradiente (uscite, budget, saldo; da B); curva cumulativa con mese scorso tratteggiato e budget; barre a tacche per categoria (da C); "Cosa abbiamo notato" (confronti calcolati, nessuna AI).
- Riusa la logica in `features/insights`, senza riscriverla.
- **Accettazione:** schermata 8.

### V2-07 · Impegni

- Rimborsi, prestiti fatti, da pagare, abbonamenti con lo stesso schema di Conti (card riassunto + lista + dettaglio a pannello). Glossario applicato (Da ricevere / Restituito / Di tasca tua).
- Non è nel prototipo (D19): prima della PR, un'immagine a 390 e 1280 nella descrizione per l'approvazione.
- Risolve ABB-01, DEB-01, T-14.

### V2-08 · Conti e dettaglio conto

- Saldo totale con la divisione Liquidità / Investimenti, card per tipo di conto, fino a due KPI a gradiente; dettaglio con pulsanti rotondi (Aggiungi, Trasferisci, Riconcilia, Modifica…), grafico del saldo e movimenti.
- Desktop: dettaglio a pannello sopra la lista velata.
- Risolve CON-01 e collegati.
- **Accettazione:** schermate 6 e 7.

### V2-09 · Stati, vuoti e rifiniture trasversali

- Ogni lista con `EmptyState`, ogni caricamento con `Skeleton`, errori con "Riprova"; conferme distruttive con `ConfirmDialog`; ultimo file che importa `color` migrato e alias rimosso.
- Passata sulle voci bassa gravità dell'[audit](./AUDIT.md) rimaste aperte.
- **Accettazione:** schermata 12 del prototipo; tabella dell'audit aggiornata con lo stato di ogni difetto.

### V2-10 · Investimenti (segnaposto)

- Segmento Liquidità · Investimenti in Conti e voce in barra laterale, spenti da Impostazioni di default; schermata vuota con spiegazione "In arrivo".
- **Nessun modello dati**: la migrazione `holdings` / `holding_lots` / `prices` ([ARCHITETTURA.md](./ARCHITETTURA.md#investimenti)) richiede l'approvazione del proprietario.
- **Accettazione:** schermata 9 del prototipo nella versione vuota.

### V2-11 · Scontrino — **bloccata, serve l'approvazione del proprietario**

- Prima parte possibile senza build native: foto con `expo-image-picker` / `expo-camera`, foto accanto alla card di conferma, campi compilati a mano; bozza in "Da rivedere".
- Seconda parte: parser del testo (TypeScript puro, test con testi sintetici) e OCR Tesseract.js sul Web.
- Terza parte (dopo P1, con dev build): Apple Vision / ML Kit.
- **Accettazione:** schermate 10 e 11.

## Fuori da questa coda

Wallet / Apple Pay, collegamento a broker o feed di prezzi, OCR su servizi esterni, build native, nuova CI: restano congelati come da AGENTS.md.
