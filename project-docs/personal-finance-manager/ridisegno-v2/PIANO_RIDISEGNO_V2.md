# Piano del ridisegno v2

**Approvato il 3 dicembre 2026 con la direzione A.** Le voci sono nell'Area V della [coda per gli agenti](../PIANO_IMPLEMENTAZIONE.md#coda-per-gli-agenti); qui c'è il dettaglio di ciascuna.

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
- Token scuri e chiari in `src/ui/theme.ts` (vedi [ARCHITETTURA.md](./ARCHITETTURA.md#temi-e-token)); preferenza Automatico / Scuro / Chiaro in Impostazioni (`preferences`, nessuna migrazione: la tabella esiste); `userInterfaceStyle: automatic`.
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
- **Nessun modello dati** in questa voce. Il modello (valori a mano e scadenze, senza strumenti né prezzi) è stato approvato il 3 dicembre 2026 ed è nell'**Area I** del piano ([ARCHITETTURA.md](./ARCHITETTURA.md#investimenti)).
- **Accettazione:** schermata 9 del prototipo nella versione vuota.

### V2-11 · Scontrino — **parti 1 e 2 fatte, parte 3 iPhone da verificare**

- Prima parte: fotocamera e Galleria in Expo Go, anteprima, foto nella card di Nuova spesa e salvataggio in "Da rivedere".
- Seconda parte: parser TypeScript con test sintetici, OCR Tesseract.js sul Web, suggerimenti locali e campi da controllare evidenziati.
- Terza parte iPhone (anticipata con l'autorizzazione del proprietario): implementato Apple Vision. Legge la foto sul dispositivo e passa il testo al parser già usato sul Web, quindi riapre la stessa bozza con suggerimenti, campi da verificare e conferma manuale. In Expo Go l'anteprima avvisa che la lettura automatica è assente e «Usa» apre la compilazione manuale. ML Kit per Android resta dopo P1.
- **Accettazione:** schermate 10 e 11. [Screenshot Web](screenshots-v2-11/).

#### Prova su iPhone con una dev build locale

1. Dopo l'autorizzazione alla build nativa, usa un Mac con Xcode, firma configurata per il progetto e un iPhone collegato con Modalità sviluppatore attiva. In una copia pulita del ramo esegui `cd frontend`, `pnpm install --frozen-lockfile` e `pnpm exec expo run:ios --device`. Scegli l'iPhone. Expo genera il progetto iOS se manca, compila il modulo locale, installa l'app e avvia Metro. Una modifica Swift richiede una nuova compilazione. [Guida Expo alle build locali](https://docs.expo.dev/guides/local-app-development/).
2. Usa uno scontrino inventato con queste righe: `Bottega della Cometa`, `03/12/2026`, `PANE 3,50`, `MELE 5,30`, `TOTALE 8,80`. Fotografalo e poi prova la stessa immagine da Galleria con un file HEIC o JPEG ruotato tramite metadati. Verifica esercente, data, totale 8,80 € e due righe lette. Controlla che l'importo resti modificabile e che i suggerimenti per conto e categoria compaiano dopo aver registrato una spesa per lo stesso esercente.
3. Dopo aver caricato l'app da Metro, togli la connessione e ripeti con una foto già scaricata sul telefono. Prova anche una foto vuota e uno scontrino sbiadito. Verifica il messaggio di errore o i campi da controllare, poi prova «Rifai» e la chiusura durante la lettura.
4. Verifica «Salva per dopo» in Da rivedere e «Salva spesa». Con «Allega la foto» spento, la spesa salvata deve contenere solo i dati contabili. Apri infine lo stesso ramo in Expo Go e verifica l'avviso in anteprima e la compilazione manuale.

Su iPhone restano da verificare la compilazione e il caricamento del modulo, i permessi, la qualità della lettura e l'intero flusso di conferma. I test sintetici locali coprono la ricostruzione delle righe, la confidenza, l'assenza del modulo, gli errori e l'annullamento lato app.

## Fuori da questa coda

Wallet / Apple Pay, collegamento a broker o feed di prezzi, build native e nuova CI erano fuori da questo piano; dal 13 dicembre 2026 sono voci della [coda](../PIANO_IMPLEMENTAZIONE.md#coda-dal-13-dicembre-2026).
