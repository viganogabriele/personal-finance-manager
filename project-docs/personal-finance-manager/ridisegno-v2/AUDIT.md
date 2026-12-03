# Audit visivo di Quadra (stato attuale)

Data: **2 dicembre 2026**. Base per il ridisegno v2. Confronto con [DESIGN.md](../DESIGN.md) e [RIDISEGNO.md](../RIDISEGNO.md).

## Come sono stati fatti gli screenshot

- Build Web locale (`pnpm build:web` in `frontend/`), servita in locale e fotografata con Playwright 1.65.1 (Chromium, tema scuro, `it-IT`).
- Due larghezze: **390 × 844** (iPhone, densità 2×) e **1280 × 860** (desktop). Alcune pagine lunghe sono fotografate anche con un'altezza maggiore (`*-lunga-*`, `backup-lungo-*`, `conto-dettaglio-390`).
- Solo **dati sintetici**: il CSV generato da `frontend/scripts/demo-data.mjs`, importato da `/import` come fa `scripts/screenshots.cjs`. Per gli stati "con dati" di Impegni, Persona e Da rivedere ho aggiunto a mano una persona finta ("Marta"), una spesa da 42 $ rimborsata da lei e una bozza "Supermercato" da 23,40 $.
- Gli stati aperti (menu, card di aggiunta, calendario, conferma) sono catturati con uno script Playwright temporaneo fuori dalla repo.
- Tutte le immagini sono in [audit/](./audit/) con nome `<schermata>-390.png` e `<schermata>-1280.png` (PNG senza perdita, nessuna supera 400 KB).

Gravità: **Alta** = rompe l'uso o sembra rotto; **Media** = incoerenza visibile; **Bassa** = rifinitura.
Tipo: estetico / interazione / coerenza / accessibilità.

Nota tecnica: durante tutte le catture la console mostra l'errore React **#418** (differenza di idratazione tra HTML statico e client). Non si vede a schermo, ma può causare sfarfallii al primo caricamento.

---

## 1. Categorie (pagina iniziale, `/`)

<img src="audit/categorie-390.png" width="260"> <img src="audit/categorie-1280.png" width="520">

Stati: [periodo aperto 390](audit/categorie-periodo-390.png) · [periodo aperto 1280](audit/categorie-periodo-1280.png) · [filtro conto 390](audit/categorie-filtro-conto-390.png) · [filtro conto 1280](audit/categorie-filtro-conto-1280.png) · [entrate 390](audit/categorie-entrate-390.png) · [entrate 1280](audit/categorie-entrate-1280.png) · [con bozza 390](audit/categorie-con-bozza-390.png) · [con bozza 1280](audit/categorie-con-bozza-1280.png)

1. **CAT-01** · Alta · interazione/accessibilità — **(noto)** I filtri in alto sono troppo piccoli e poco cliccabili. "Tutti i conti" è testo 12 px grigio con una freccia di 11 px, altezza 28 pt (`src/app/(tabs)/index.tsx:143-146`, stile `subtitleButton` a riga 248). Il titolo-periodo "Dicembre ▾" non sembra un controllo. Su desktop il filtro conto è ancora più piccolo.
2. **CAT-02** · Alta · coerenza — **(noto)** Il menu aperto del filtro conto sembra un componente di sistema non stilizzato. È un `Sheet` generico (`src/ui/components.tsx:299-327`, `Modal` di React Native): tutte le righe hanno la stessa icona banca grigia, senza colore del conto né saldo, e la scelta è segnata solo da un bordo. Su desktop si apre una finestra al centro dello schermo, lontana dal filtro, invece di un menu attaccato al filtro. Sul Web l'aspetto è accettabile, ma il proprietario lo vede "di sistema" su iPhone: **da verificare su iPhone reale**.
3. **CAT-03** · Alta · interazione — Toccare il periodo non apre un menu: inserisce una barra "‹ Dicembre 2026 ›" che spinge giù tutta la griglia (salto di layout) e ripete il mese due volte. Mancano settimana, anno e intervallo, che invece esistono in Movimenti (`index.tsx:150-154`).
4. **CAT-04** · Alta · coerenza (dato) — Il chip "Ti devono" mostra **0,00 €** mentre Impegni mostra che Marta deve **42,00 $**. Il chip conta solo le quote nella valuta del conto o in quella principale (`index.tsx:132-135`). Sembra un errore di calcolo ([categorie-con-bozza-390](audit/categorie-con-bozza-390.png) contro [impegni-con-dati-390](audit/impegni-con-dati-390.png)).
5. **CAT-05** · Media · estetico — Colori delle categorie ripetuti: Abbonamenti, Salute, Svago e Trasporti sono tutti verdi; nella ciambella due spicchi verdi vicini non si distinguono. Il colore viene da un hash del nome (`src/features/categories/appearance.ts:57`) invece di ciclare la palette come chiede DESIGN.md.
6. **CAT-06** · Media · estetico — Nomi tagliati: "Spesa alime…" (390) e "Spesa aliment…" (1280).
7. **CAT-07** · Media · estetico — Desktop: la griglia è compressa nella metà sinistra; la ciambella non occupa il 2 × 2 centrale (prima riga di sei caselle, ciambella sulle righe 2–3, ultima riga con due sole caselle). Sotto la griglia resta mezzo schermo vuoto.
8. **CAT-08** · Media · coerenza — Nelle entrate tutte le categorie hanno la stessa icona (banconote); "Saldo iniziale" compare come categoria di entrata; la categoria "Rimborsi" sta accanto alla casella tratteggiata "Rimborso": due cose con quasi lo stesso nome.
9. **CAT-09** · Media · coerenza — "Riordina categorie" è testo grigio grande che galleggia sotto la griglia, senza aspetto di pulsante.
10. **CAT-10** · Bassa · estetico — Importi a zero bianchi (DESIGN: `textMuted` se zero); "Ti devono 0,00 €" verde anche a zero.
11. **CAT-11** · Bassa · estetico — Desktop, card "Saldo totale": prima barra del mini grafico quasi invisibile; "465,00 $" sotto il saldo senza etichetta.

## 2. Aggiunta rapida (`/movement` e card dal `+` o da una categoria)

<img src="audit/aggiunta-390.png" width="260"> <img src="audit/aggiunta-1280.png" width="520">

Stati: [da categoria 390](audit/aggiunta-da-categoria-390.png) · [da categoria 1280](audit/aggiunta-da-categoria-1280.png) · [dal + 390](audit/aggiunta-da-piu-390.png) · [dal + 1280](audit/aggiunta-da-piu-1280.png) · [calendario 390](audit/aggiunta-calendario-390.png) · [calendario 1280](audit/aggiunta-calendario-1280.png) · [scegli conto 390](audit/aggiunta-scegli-conto-390.png) · [scegli conto 1280](audit/aggiunta-scegli-conto-1280.png) · [scegli categoria 390](audit/aggiunta-scegli-categoria-390.png) · [scegli categoria 1280](audit/aggiunta-scegli-categoria-1280.png) · [rimborso 390](audit/aggiunta-rimborso-390.png) · [rimborso con persona 390](audit/spesa-rimborsata-390.png) · [trasferimento 390](audit/aggiunta-trasferimento-390.png) · [trasferimento 1280](audit/aggiunta-trasferimento-1280.png)

1. **AGG-01** · Alta · interazione — Il conto proposto è **Dollari (USD)** anche con filtro "Tutti i conti" e preferenza "Scelgo ogni volta" (che propone l'ultimo conto usato). Toccando "Ristoranti" la spesa parte in $: è facile registrarla nella valuta sbagliata.
2. **AGG-02** · Media · interazione — Aperta da link diretto o dopo un ricaricamento, la card sta su **nero pieno**: la pagina sotto non si vede (manca il velo al 60 % sopra la pagina).
3. **AGG-03** · Media · interazione — Passando a Data, Conto, Categoria o Rimborso la card sostituisce il contenuto e cambia altezza (da circa 670 a 480 o 370 pt): il bordo superiore salta.
4. **AGG-04** · Media · accessibilità — Tasti ÷ × − + quasi invisibili: sfondo uguale alla card e segno grigio.
5. **AGG-05** · Media · accessibilità — "Salva spesa" disabilitato è il gradiente al 40 % con testo grigio: sembra rotto e si legge male (`src/ui/components.tsx:190`, `opacity: 0.4`).
6. **AGG-06** · Media · coerenza — Il chip si chiama "Rimborso" invece di "Qualcuno ti rimborsa?" (DESIGN). Nel pannello la persona mostra solo "—", senza Tutto / Metà / Importo visibili; "Ti restituiscono −0,00 $" è verde con il segno meno.
7. **AGG-07** · Media · coerenza — Selettore categoria: icone quadrate (in Categorie sono tonde), ordine diverso dalla griglia, nomi tagliati ("Abbonam…", "Abbigliam…", "Spesa ali…"), nomi grigi.
8. **AGG-08** · Media · interazione — Calendario: il pulsante di conferma ha per testo la data ("Mercoledì 2 dicembre") invece di un verbo; i giorni futuri sembrano uguali ai passati.
9. **AGG-09** · Bassa · coerenza — Manca la maniglia 38 × 5 della card dal basso (il `Sheet` generico ce l'ha, la card di aggiunta no).
10. **AGG-10** · Bassa · coerenza — Desktop: l'importo scritto ("18,40") è tutto bianco; su iPhone i decimali sono attenuati.
11. **AGG-11** · Bassa · interazione — Selettore conto senza saldo; in Trasferimento "Bozza" sparisce e l'etichetta "Trasferimento" tocca i bordi del segmento.

## 3. Movimenti (`/movements`)

<img src="audit/movimenti-390.png" width="260"> <img src="audit/movimenti-1280.png" width="520">

Stati: [periodo 390](audit/movimenti-filtro-periodo-390.png) · [periodo 1280](audit/movimenti-filtro-periodo-1280.png) · [tipo 390](audit/movimenti-filtro-tipo-390.png) · [tipo 1280](audit/movimenti-filtro-tipo-1280.png) · [conto 390](audit/movimenti-filtro-conto-390.png) · [conto 1280](audit/movimenti-filtro-conto-1280.png) · [categoria 390](audit/movimenti-filtro-categoria-390.png) · [categoria 1280](audit/movimenti-filtro-categoria-1280.png) · [ricerca 390](audit/movimenti-ricerca-390.png) · [modifica 390](audit/movimento-modifica-390.png) · [conferma eliminazione 390](audit/movimento-conferma-elimina-390.png)

1. **MOV-01** · Alta · interazione — A 390 la riga dei filtri scorre in orizzontale senza nessun indizio: "Conto" è tagliato, "Categoria" e "Valuta" non si vedono; scorrendo sparisce "Dicembre".
2. **MOV-02** · Alta · estetico — Conferma eliminazione (390): il pulsante dice "Conferma eliminazio…" (tagliato); nessuna frase spiega cosa si elimina; il pulsante di pericolo è solo testo rosso su grigio (`src/app/movement.tsx:503-504`).
3. **MOV-03** · Alta · interazione — Desktop: "Modifica movimento" nel dettaglio a destra non risponde al clic in Playwright (non cliccabile per 30 s; con clic forzato non succede niente). Per questo la conferma di eliminazione a 1280 non è stata catturata. **Da verificare a mano.**
4. **MOV-04** · Media · interazione — I pannelli dei filtri si aprono dentro la pagina e spingono giù riepilogo e lista; il chip aperto non cambia aspetto.
5. **MOV-05** · Media · interazione — Filtro Categoria: 17 chip di spesa ed entrata mescolati, senza gruppi; un muro di chip che riempie lo schermo.
6. **MOV-06** · Media · coerenza — Desktop: nel dettaglio tre pulsanti di testo impilati (Modifica movimento bianco, Stato del rimborso, "Modifica in blocco e riconciliazione" fuori dalla card). Nessuna gerarchia.
7. **MOV-07** · Bassa · estetico — "Entrate 0,00 €" e "Rimborsi 0,00 €" verdi a zero; etichetta isolata "5 movimenti".
8. **MOV-08** · Bassa · coerenza — Righe alte circa 72 pt su iPhone (DESIGN 58); intestazioni dei giorni in MAIUSCOLO qui e in minuscolo nel dettaglio conto.

## 4. Conti (`/accounts`) e Nuovo conto

<img src="audit/conti-390.png" width="260"> <img src="audit/conti-1280.png" width="520">

Nuovo conto: [390](audit/nuovo-conto-390.png) · [1280](audit/nuovo-conto-1280.png)

1. **CON-01** · Alta · estetico — La card "Saldo totale" non ha un numero grande: mostra la frase "Cambio mancante per almeno una valuta…" e due importi piccoli grigi. Il numero principale della pagina manca.
2. **CON-02** · Media · coerenza — iPhone: "Riordina conti" e "Nuovo conto" (bianco) stanno in fila con le icone sotto il titolo; schema diverso dalle altre pagine; due pulsanti di testo.
3. **CON-03** · Media · coerenza — Desktop, pannello di destra: grafico a linea senza assi né periodo; "Modifica conto" + "Dettaglio conto" in gradiente (secondo pulsante arancio insieme a "Nuova spesa"); la riga scelta a sinistra non è evidenziata.
4. **CON-04** · Bassa · estetico — Mini barre tutte blu anche per conti con colore proprio; non c'è la sezione "conti in evidenza".
5. **NC-01** · Media · estetico — Nuovo conto a 390: "Rispar…" tagliato nel segmento del tipo.
6. **NC-02** · Media · coerenza — Icone delle righe sbagliate (banca per "Conta nel saldo totale", salvadanaio per "In evidenza", portafoglio per "Valuta"); Sì / No sono righe con freccia invece di interruttori.
7. **NC-03** · Bassa · estetico — Card "Saldo attuale" con spazio vuoto e un divisore sotto l'unica riga; campo nome senza segnaposto; "Annulla" solo testo; su iPhone ci sono le icone Da rivedere / Impostazioni in una pagina di creazione.

## 5. Dettaglio conto (`/account`)

<img src="audit/conto-dettaglio-390.png" width="260"> <img src="audit/conto-dettaglio-1280.png" width="520">

1. **DET-01** · Media · coerenza — Il grafico è arancio (colore del conto) qui e blu in Conti: lo stesso conto ha due colori. Il grafico non ha assi né valori.
2. **DET-02** · Media · estetico — Desktop: sotto le azioni la colonna sinistra è vuota per metà schermo.
3. **DET-03** · Bassa · coerenza — "Archivia conto" (azione distruttiva) e "Tutti" sono link di testo grigi.
4. **DET-04** · Bassa · estetico — Il sottotitolo "Carta" si ripete in ogni riga del conto Carta; a 390 le etichette delle sei azioni sono quasi attaccate.

## 6. Analisi e Budget (`/analysis`)

<img src="audit/analisi-390.png" width="260"> <img src="audit/analisi-1280.png" width="520">

Stati: [lunga 390](audit/analisi-lunga-390.png) · [lunga 1280](audit/analisi-lunga-1280.png) · [budget 390](audit/analisi-budget-390.png) · [budget 1280](audit/analisi-budget-1280.png)

1. **ANA-01** · Media · coerenza — Riquadri dei numeri di misure diverse: due per riga + "Media al giorno" a tutta larghezza (390), tre per riga su desktop. DESIGN: altezza 96, due per riga su iPhone, quattro su desktop.
2. **ANA-02** · Media · interazione — Tre selettori impilati nella card delle categorie (Spese/Entrate, Di tasca tua/Tutto, EUR/USD) prima di vedere il grafico.
3. **ANA-03** · Media · coerenza — Il periodo si cambia con frecce in alto a destra e il mese è un sottotitolo: è il terzo modo diverso nell'app (vedi T-08).
4. **ANA-04** · Media · coerenza — "Ultimi 6 mesi": la legenda (grigio = Hai pagato, bianco = Di tasca tua) sembra invertita rispetto alle barre (prima barra bianca). Colori passati in `src/features/insights/analysis-screen.tsx:309-314`. **Da verificare** con dati in cui i due valori differiscono.
5. **ANA-05** · Media · estetico — Ciambella con due verdi uguali (Svago, Trasporti; vedi CAT-05); barre della legenda staccate dalle righe.
6. **ANA-06** · Bassa · coerenza — La card "Pianificare" è fatta di due link (Obiettivi e valute, Calendario e previsione).
7. **ANA-07** · Bassa · coerenza — Budget vuoto: "Crea budget" piccolo e secondario; il grafico 6 mesi si ripete anche nella scheda Budget.

## 7. Impegni (`/commitments`)

<img src="audit/impegni-390.png" width="260"> <img src="audit/impegni-1280.png" width="520">

Con dati: [390](audit/impegni-con-dati-390.png) · [1280](audit/impegni-con-dati-1280.png)

1. **IMP-01** · Media · coerenza — Desktop: la sezione **Persone** (che su iPhone c'è, con la card di Marta) manca.
2. **IMP-02** · Media · estetico — Vuoto: quattro card esplicative con pulsanti diversi ("Come funziona", "Nuovo prestito"…); su desktop le colonne non sono allineate (Da pagare sotto Prestiti fatti, prima colonna corta, resto vuoto).
3. **IMP-03** · Media · coerenza — Con dati, sotto i quattro riquadri restano le card esplicative vuote: le stesse voci compaiono due volte.
4. **IMP-04** · Media · coerenza — "Da ricevere" (soldi ancora in attesa) è verde. DESIGN: verde = restituiti, ambra = in attesa. L'ambra non si usa mai.
5. **IMP-05** · Bassa · estetico — La casella tratteggiata "+" è più stretta della card persona; "+42,00 $" con il segno più; riga persona (avatar 30) e riga spesa (icona 38) hanno rientri diversi nella stessa card; "0,00 € /mese" con suffisso minuscolo.

## 8. Persona (`/person`)

<img src="audit/persona-390.png" width="260"> <img src="audit/persona-1280.png" width="520">

1. **PER-01** · Media · coerenza — "Ha pagato" è un pulsante rotondo bianco: secondo DESIGN il bianco indica lo stato attivo (come "Preferito"), quindi sembra già selezionato.
2. **PER-02** · Media · coerenza — "Ti deve 42,00 $" verde (dovrebbe essere ambra, in attesa; vedi IMP-04).
3. **PER-03** · Bassa · estetico — Icona di "Riepilogo" = freccia di upload; barra di avanzamento vuota e grigia sotto la riga della spesa.

## 9. Persone (`/people`)

<img src="audit/persone-390.png" width="260"> <img src="audit/persone-1280.png" width="520">

Nuova persona: [390](audit/persone-nuova-390.png) · [1280](audit/persone-nuova-1280.png)

1. **PEO-01** · Media · coerenza — Due pulsanti bianchi per la stessa azione ("Nuova persona" in alto e "Aggiungi persona" nello stato vuoto).
2. **PEO-02** · Media · coerenza — iPhone: "Nuova persona" e le icone vanno a capo sotto il titolo, allineate a sinistra (vedi T-01).

## 10. Da ricevere (`/reimbursements`)

<img src="audit/da-ricevere-390.png" width="260"> <img src="audit/da-ricevere-1280.png" width="520">

Con dati: [390](audit/da-ricevere-con-dati-390.png) · [1280](audit/da-ricevere-con-dati-1280.png)

1. **RIM-01** · Media · coerenza — La pagina si apre con un modulo "Nome della persona" senza titolo né segnaposto: duplica Persone.
2. **RIM-02** · Media · estetico — Stato vuoto = una riga grigia "Nessuna quota registrata.", senza spiegazione né azione.
3. **RIM-03** · Bassa · accessibilità — "Aggiungi persona" disabilitato quasi invisibile.

## 11. Debiti (`/debts`)

<img src="audit/debiti-390.png" width="260"> <img src="audit/debiti-1280.png" width="520">

Nuovo debito: [390](audit/debiti-nuovo-390.png) · [1280](audit/debiti-nuovo-1280.png)

1. **DEB-01** · Alta · estetico — Desktop con il modulo aperto: colonna sinistra vuota e modulo stretto a destra. Sembra rotto.
2. **DEB-02** · Media · interazione — Modulo: valute come muro di chip con ricerca; data con "Oggi / Ieri / Mercoledì 2 dicem…" (vietato da DESIGN e tagliato); conti come chip a capo; importo in campo di testo.
3. **DEB-03** · Media · coerenza — "Prestiti concessi" qui, "Prestiti fatti" in Impegni.
4. **DEB-04** · Bassa · estetico — Stato vuoto senza pulsante; su desktop la card vuota occupa mezza riga.

## 12. Abbonamenti (`/subscriptions`)

<img src="audit/abbonamenti-390.png" width="260"> <img src="audit/abbonamenti-1280.png" width="520">

Nuovo abbonamento: [390](audit/abbonamenti-nuovo-390.png) · [1280](audit/abbonamenti-nuovo-1280.png)

1. **ABB-01** · Alta · estetico — Desktop: la colonna sinistra è vuota e l'unica card sta a destra. Sembra rotto.
2. **ABB-02** · Media · interazione — Primo addebito con "Oggi / Ieri / Mercoledì 2 dice…" (vietato da DESIGN e tagliato).
3. **ABB-03** · Media · interazione — Importo in un campo di testo senza segnaposto né tastierino; "Salva abbonamento" disabilitato grigio; "Annulla" solo testo.
4. **ABB-04** · Bassa · estetico — "Costo medio al mese" senza numero quando è vuoto.

## 13. Calendario e previsione (`/forecast`)

<img src="audit/previsione-390.png" width="260"> <img src="audit/previsione-1280.png" width="520">

Previsione a 30 giorni: [390](audit/previsione-30-giorni-390.png) · [1280](audit/previsione-30-giorni-1280.png)

1. **PRV-01** · Media · coerenza — Tre pulsanti di testo "30 giorni precedenti / Da oggi / 30 giorni successivi" che vanno a capo (DESIGN: niente file di pulsanti con sole scritte).
2. **PRV-02** · Media · coerenza — Saldo previsto "+708,88 €" verde con segno più (DESIGN: saldi bianchi).
3. **PRV-03** · Media · coerenza — "Calendario" / "Previsione a 30 giorni" sono chip; nelle altre pagine le schede sono segmenti. I conti sono chip che vanno a capo su tre righe.
4. **PRV-04** · Media · coerenza — Desktop: "Aggiungi scadenza" in gradiente (secondo pulsante arancio); "Prova uno scenario" fuori dalla card; calendario senza segni sui giorni con scadenze.
5. **PRV-05** · Bassa · estetico — Intervallo in formato numerico "02/12/26 – 31/12/26"; titolo a 390 attaccato al bordo destro; "Abbonamenti" e icone a capo sotto il titolo.

## 14. Obiettivi e valute (`/plan`)

<img src="audit/obiettivi-valute-390.png" width="260"> <img src="audit/obiettivi-valute-1280.png" width="520">

1. **OBV-01** · Media · estetico — Modulo "Nuovo obiettivo" in una card dentro un'altra card (doppio bordo).
2. **OBV-02** · Media · interazione — "Traguardo" è un campo di testo con "0"; "Crea obiettivo" disabilitato grigio scuro su grigio.
3. **OBV-03** · Bassa · coerenza — Il sottotitolo serve da avviso di navigazione ("I budget mensili sono in Analisi") e c'è anche un pulsante "Budget"; chip dei conti su tre righe.

## 15. Da rivedere (`/drafts`)

<img src="audit/da-rivedere-390.png" width="260"> <img src="audit/da-rivedere-1280.png" width="520">

Con una bozza: [390](audit/da-rivedere-con-dati-390.png) · [1280](audit/da-rivedere-con-dati-1280.png)

1. **DRV-01** · Media · interazione — La bozza "Supermercato" viene proposta con la categoria e l'icona di "Svago" (ultima usata): sembra sbagliata.
2. **DRV-02** · Bassa · estetico — Stato vuoto senza azione.
3. **DRV-03** · Bassa · estetico — Desktop: card larghissima per un solo elemento, "Conferma" in gradiente largo quasi 800 px.

## 16. Importa da 1Money (`/import`)

<img src="audit/import-390.png" width="260"> <img src="audit/import-1280.png" width="520">

Anteprima: [390](audit/import-anteprima-390.png) · [1280](audit/import-anteprima-1280.png)

1. **IMPO-01** · Media · estetico — A 390 il titolo va su due righe ("Importa da / 1Money") e anche il sottotitolo.
2. **IMPO-02** · Media · coerenza — Anteprima: le variazioni dei conti sono verdi con il segno più; l'avviso importante "95 righe di questo file sono già state elaborate" è in fondo, grigio e piccolo; "Mostra tutti i conti" è testo semplice; "0 conti da creare" è rumore.
3. **IMPO-03** · Bassa · estetico — Passi: l'etichetta attiva è più grande (15) delle altre (12); su desktop il pulsante è largo 836 px.

## 17. Backup ed export (`/archive`)

<img src="audit/backup-390.png" width="260"> <img src="audit/backup-1280.png" width="520">

Lunga: [390](audit/backup-lungo-390.png) · [1280](audit/backup-lungo-1280.png)

1. **BAK-01** · Media · estetico — A 390 il titolo va a capo ("Backup ed / export") e il sottotitolo su due righe.
2. **BAK-02** · Media · coerenza — Lista conti nel formato "+708,88 EUR" (segno più e codice ISO), diverso dal resto dell'app ("708,88 €"); le righe sembrano usare un altro carattere.
3. **BAK-03** · Media · coerenza — Pagina lunga che mescola backup, import, conti e storico movimenti con "Nuovo movimento" (duplica Movimenti).
4. **BAK-04** · Bassa · coerenza — Tutti i pulsanti a tutta larghezza; uno solo bianco ("Esporta backup cifrato") senza un motivo chiaro.

## 18. Gestione categorie (`/categories`)

<img src="audit/gestione-categorie-390.png" width="260"> <img src="audit/gestione-categorie-1280.png" width="520">

1. **GCA-01** · Media · accessibilità — "Aggiungi" disabilitato: grigio con testo scuro, contrasto basso.
2. **GCA-02** · Bassa · interazione — "Modifica" in testo grigio in ogni riga invece di una riga toccabile.
3. **GCA-03** · Bassa · coerenza — Stesso titolo "Categorie" della prima tab, ma è un'altra pagina.

## 19. Impostazioni (`/settings`)

<img src="audit/impostazioni-390.png" width="260"> <img src="audit/impostazioni-1280.png" width="520">

Stati: [lunga 390](audit/impostazioni-lunga-390.png) · [lunga 1280](audit/impostazioni-lunga-1280.png) · [conto predefinito 390](audit/impostazioni-conto-predefinito-390.png) · [conto predefinito 1280](audit/impostazioni-conto-predefinito-1280.png)

1. **SET-01** · Media · interazione — "Prova con dati demo" è un pulsante dentro la sezione Dati, accanto a import e backup: azione pericolosa senza separazione né avviso.
2. **SET-02** · Media · coerenza — Selettore "Conto predefinito": tutte le righe hanno la stessa icona carta blu, non le icone e i colori dei conti.
3. **SET-03** · Bassa · coerenza — "11 + 4" accanto a Categorie è criptico; icone delle righe nude e grigie, diverse dalle icone in quadrato delle card.

## 20. Sincronizzazione cifrata (`/sync`)

<img src="audit/sync-390.png" width="260"> <img src="audit/sync-1280.png" width="520">

1. **SYN-01** · Media · coerenza — Intestazione diversa da tutte le altre: link arancio "‹ Impostazioni", nessuna icona, niente bagliore, titolo senza `PageHeader` (`src/app/sync.tsx:296`).
2. **SYN-02** · Media · coerenza — "Credenziale del dispositivo" / "Abbinamento" sono chip impilati a 390 invece di un segmento.
3. **SYN-03** · Bassa · coerenza — Campi senza segnaposto; "Collega archivio" disabilitato grigio; "Conti e storico" è un link arancio (accent usato come colore del testo).

---

## Stati non catturati

- **Conferma eliminazione e modifica a 1280**: il pulsante "Modifica movimento" del dettaglio desktop non risponde al clic (vedi MOV-03).
- **Aspetto nativo su iPhone** dei menu (`Modal`), della safe area e della barra delle tab: il Web non lo riproduce. CAT-02 e la safe area vanno controllati su iPhone reale.
- **Toast "Annulla" dopo il salvataggio** e stati di **caricamento** / **errore**: troppo brevi o non provocabili con dati sintetici.
- **Archivio completamente vuoto** (primo avvio, `EMPTY=1`): non fotografato. Gli stati vuoti di Debiti, Persone, Da rivedere, Budget, Abbonamenti e Impegni sono invece presenti.
- **Budget con dati**, **obiettivo creato**, **debito / prestito con rate**: non creati.

## Stato dei difetti a bassa gravità (V2-09, 3 dicembre 2026)

Controllati sul codice e sugli screenshot dopo le voci V2-01…V2-08 e la passata di V2-09 ([screenshots-v2-09/](./screenshots-v2-09/)).
**Risolto** = non si vede più; **Aperto** = ancora presente; **Non più applicabile** = la schermata è stata rifatta e il difetto non ha più senso.

| Codice | Stato | Nota |
| --- | --- | --- |
| CAT-10 | Risolto | Zeri in `textMuted` in Home e Movimenti; il chip "Ti devono" compare solo se qualcuno deve qualcosa (V2-03). |
| CAT-11 | Risolto | Mini barre leggibili; "465,00 $" ora ha l'etichetta "Altre valute" (V2-03). |
| AGG-09 | Risolto | Maniglia 38 × 5 nella card di aggiunta sul Web a 390; su iPhone la card è un modale nativo. |
| AGG-10 | Risolto (V2-12) | Su desktop il campo resta un campo di testo (cursore, selezione, Invio salva) ma il suo testo è trasparente: sopra si vedono le cifre con i decimali in `text2`, come su iPhone. |
| AGG-11 | Risolto | Il selettore del conto mostra il saldo (V2-02); "Bozza" esiste solo per le spese, per scelta. |
| MOV-07 | Risolto | Zeri attenuati, nessun verde a zero; il conteggio è il titolo della card riassunto (V2-05). |
| MOV-08 | Risolto (V2-12) | Le righe erano alte 58 pt ma la card del giorno aggiungeva 12 pt di spazio tra una riga e l'altra: ora il passo è 58–59 pt. |
| CON-04 | Non più applicabile | Conti rifatto per tipo di conto, senza mini barre (V2-08). |
| NC-03 | Risolto | Il nome del conto ha un segnaposto (V2-09); card, divisore e icone in testa rifatti in V2-08. |
| DET-03 | Risolto | "Archivia conto" è un pulsante rosso con `ConfirmDialog`; "Tutti" è diventato "Vedi tutti" nella card (V2-08). |
| DET-04 | Risolto | Le righe del dettaglio non ripetono il tipo di conto; azioni rotonde ben distanziate a 390 (V2-08). |
| ANA-06 | Non più applicabile | Analisi rifatta senza la card "Pianificare" (V2-06). |
| ANA-07 | Risolto | Budget vuoto con "Crea budget" primario; il grafico 6 mesi non si ripete nella scheda Budget (V2-06). |
| IMP-05 | Non più applicabile | Impegni rifatto con card riassunto e lista (V2-07): niente casella tratteggiata né "+42,00 $". |
| PER-03 | Risolto | "Riepilogo" ha l'icona nota; la barra compare solo con un rimborso parziale. |
| RIM-03 | Risolto | Stato disabilitato con superficie e testo dedicati (`disabledBg` / `disabledText`, T-04). |
| DEB-04 | Risolto | Stato vuoto con "Nuovo debito" (V2-07). Su desktop la card vuota occupa la colonna destra, come il dettaglio. |
| ABB-04 | Risolto | "Costo medio al mese" mostra sempre la cifra, 0,00 € se vuoto. |
| PRV-05 | Risolto (V2-12) | Titolo intero a 390 (intestazione a due livelli delle sotto-pagine, V12-01); intervallo "3 dic – 1 gen 2027" tra ‹ ›, con "Da oggi, 30 giorni" o "Torna a oggi"; date delle scadenze "Gio 3 dic" invece di "03/12/26". |
| OBV-03 | Risolto | Sottotitolo descrittivo, "Budget" come icona su iPhone, niente chip dei conti (selettore). Il titolo a 390 resta un po' troncato (T-01). |
| DRV-02 | Risolto | Stato vuoto con "Nuova spesa" quando esiste un conto (V2-09). |
| DRV-03 | Risolto | Su desktop la card della bozza è larga al massimo 560 px (V2-09). |
| IMPO-03 | Risolto (V2-12) | Nuova proprietà `fit` di `Button`: larghezza naturale su desktop, piena su iPhone. Il primo passo è una card con `EmptyState` e il pulsante "Scegli il CSV di 1Money". |
| BAK-04 | Risolto (V2-12) | Su desktop tutti i pulsanti hanno larghezza naturale; "Esporta backup cifrato" è l'unico primario (è l'azione che protegge i dati), le altre secondarie, le distruttive rosse. "＋ Nuovo movimento" ha l'icona `+`; la data dell'importazione è "3 dic". |
| GCA-02 | Risolto | Ogni riga è toccabile e finisce con una freccia, niente "Modifica" grigio (V2-09). |
| GCA-03 | Non più applicabile | La prima tab ora ha come titolo il mese ("Dicembre"), non "Categorie". |
| SET-03 | Risolto | "11 spese · 4 entrate" al posto di "11 + 4"; icone delle righe in un quadrato come nelle card (V2-09). |
| SYN-03 | Risolto (V2-12) | Solo presentazione in `src/app/sync.tsx` (logica di `src/features/sync` invariata): campi con segnaposto, "Collega archivio" con il token disabilitato, "Conti e storico" è una riga con freccia. Risolti anche SYN-01 (`PageHeader` con ‹) e SYN-02 (segmento Token · Abbinamento). |

Totale bassa gravità (28): **24 risolti** (gli ultimi sei in V2-12), **4 non più applicabili**, **0 aperti**.

Trasversali toccati da V2-09: **T-13** risolto (stati vuoti con icona, frase e azione; caricamenti con `Skeleton`; errori con "Riprova" in una card rossa); **T-04** chiuso anche per i controlli di `ledger-controls` (niente più opacità); **T-01** migliorato (su iPhone una sotto-pagina con un'azione propria nasconde le scorciatoie Da rivedere / Impostazioni).

## Stato dopo V2-12 · rifinitura dei difetti residui (3 dicembre 2026)

Audit di tutte le schermate a 390 e 1280 px, tema scuro e chiaro, con dati sintetici e con archivio vuoto (`EMPTY=1`). Screenshot prima/dopo in [screenshots-v2-12/](./screenshots-v2-12/).

Difetti di gravità media già elencati sopra e chiusi insieme ai sei di bassa gravità:

| Codice | Stato | Nota |
| --- | --- | --- |
| PRV-01 | Risolto (V2-12) | I tre pulsanti di testo sono diventati ‹ periodo ›. |
| PRV-03 | Risolto (V2-12) | "Calendario · Previsione" è un segmento (largo 360 su desktop). |
| PRV-04 | Risolto in parte (V2-12) | "Aggiungi scadenza" è bianco con `+` e larghezza naturale su desktop, non più un secondo pulsante arancio. Restano "Prova uno scenario" e i segni sui giorni del calendario. |
| IMPO-01 | Risolto (V2-12) | Titolo e sottotitolo interi a 390 (V12-01). |
| BAK-01 | Risolto (V2-12) | Titolo intero a 390 (V12-01). |
| OBV-01 | Risolto (V2-12) | Il modulo "Nuovo obiettivo" è una sezione sotto un divisore, non una card nella card. |
| PEO-01 | Risolto (V2-12) | Con l'elenco vuoto c'è solo "Aggiungi persona"; "Nuova persona" compare quando esiste almeno una persona (icona `+` su iPhone). |
| SYN-01 | Risolto (V2-12) | Vedi SYN-03. |
| SYN-02 | Risolto (V2-12) | Vedi SYN-03. |
| T-08 | Risolto (V2-12) | Su desktop il contenuto parte sempre a 32 px dalla barra laterale (prima 264–412 px a seconda della pagina). |
| BAK-02 | Aperto | La lista conti di Backup resta "+708,88 EUR": i test end-to-end (`test-web-release.cjs` e `test-sync-web.mjs`) cercano proprio quel testo e il test del sync gira solo in CI con Docker. Da fare insieme all'aggiornamento dei due test. |

Difetti nuovi trovati in V2-12:

| Codice | Gravità | Stato | Difetto e correzione |
| --- | --- | --- | --- |
| V12-01 | Media | Risolto | A 390 i titoli delle sotto-pagine erano tagliati ("Calendario e pre…", "Importa da 1…", "Conto Corre…") e i sottotitoli pure ("Gestisci le categorie di spesa …"). Su iPhone `PageHeader` con ‹ mette indietro e azioni in una barra e il titolo intero su una riga propria; il sottotitolo può andare su due righe. |
| V12-02 | Media | Risolto | Tema chiaro: i pulsanti tondi (frecce del periodo in Analisi, Da rivedere, Impostazioni, ‹) avevano lo stesso colore del fondo; la freccia attiva sembrava più spenta di quella disabilitata. Ora sono bianchi con bordo 1 px; anche il contenitore di `Segmented` ha il bordo. |
| V12-03 | Media | Risolto | Impostazioni a 390: "Conto predefini…" tagliato a favore del valore, e frecce non allineate tra le righe. Ora il titolo non si accorcia, il valore sì, e le frecce sono in colonna. |
| V12-04 | Bassa | Risolto | Impegni vuoto: le spiegazioni delle cinque scelte erano tagliate a una riga ("Hai pagato anche per altri? Nella sp…"). Ora vanno su due righe. |
| V12-05 | Bassa | Risolto | Obiettivi e valute: "Totale indicativo in euro ·" con un punto sospeso e date numeriche ("03/12/26"). Ora "Totale indicativo in euro" e "3 dic". "Crea obiettivo" e "Aggiorna cambi" con larghezza naturale su desktop. |
| V12-06 | Bassa | Risolto | Dettaglio conto: "nel totale" ripetuto nel sottotitolo e sopra il saldo ("Saldo · conta nel totale"). Il sottotitolo ora dice solo tipo e valuta (e "Archiviato" se serve). |
| V12-07 | Bassa | Risolto | Debiti: il titolo cambiava con il segmento ed era uguale al segmento ("Da pagare" sopra "Da pagare"). Ora il titolo è "Debiti e prestiti". |
| V12-08 | Media | Risolto | Primo avvio (archivio vuoto): tre pulsanti di larghezze diverse con "Prova con dati demo" allineato a sinistra. Ora import (primario), crea conto (secondario), demo come pulsante leggero centrato. In Conti vuoto su desktop "Importa da 1Money" era largo 975 px: ora larghezza naturale. |
| V12-09 | Bassa | Aperto | Movimenti a 1280: la riga dei filtri va a capo e "Valuta" finisce da solo su una seconda riga. |
| V12-10 | Bassa | Aperto | Previsione: due navigazioni impilate (finestra di 30 giorni e mese del calendario). Serve una scelta di prodotto: tenerne una sola. |
| V12-11 | Bassa | Aperto | Home a 390: i nomi lunghi nella griglia si rimpiccioliscono ("Abbigliamento") o vanno su due righe ("Spesa alimentare"), e le righe della griglia hanno altezze diverse. |
| V12-12 | Media | Aperto | SET-01 resta: "Prova con dati demo" è ancora nella card Dati delle Impostazioni, accanto a import e backup. |

Da verificare su iPhone reale (Expo Go): la nuova intestazione a due livelli delle sotto-pagine con la safe area; il segmento Token · Abbinamento e lo stato "collegato" della sincronizzazione (non fotografabile senza server); su iPhone l'importo dell'aggiunta resta il tastierino (AGG-10 tocca solo il campo desktop).

## Tabella riassuntiva

| Schermata | Alta | Media | Bassa | Totale |
| --- | ---: | ---: | ---: | ---: |
| Categorie | 4 | 5 | 2 | 11 |
| Aggiunta rapida | 1 | 7 | 3 | 11 |
| Movimenti | 3 | 3 | 2 | 8 |
| Conti e Nuovo conto | 1 | 4 | 2 | 7 |
| Dettaglio conto | 0 | 2 | 2 | 4 |
| Analisi e Budget | 0 | 5 | 2 | 7 |
| Impegni | 0 | 4 | 1 | 5 |
| Persona | 0 | 2 | 1 | 3 |
| Persone | 0 | 2 | 0 | 2 |
| Da ricevere | 0 | 2 | 1 | 3 |
| Debiti | 1 | 2 | 1 | 4 |
| Abbonamenti | 1 | 2 | 1 | 4 |
| Calendario e previsione | 0 | 4 | 1 | 5 |
| Obiettivi e valute | 0 | 2 | 1 | 3 |
| Da rivedere | 0 | 1 | 2 | 3 |
| Importa da 1Money | 0 | 2 | 1 | 3 |
| Backup ed export | 0 | 3 | 1 | 4 |
| Gestione categorie | 0 | 1 | 2 | 3 |
| Impostazioni | 0 | 2 | 1 | 3 |
| Sincronizzazione | 0 | 2 | 1 | 3 |
| **Totale** | **11** | **57** | **28** | **96** |

## Problemi trasversali (da risolvere nel sistema di design)

- **T-01 Intestazione di pagina.** `PageHeader` usa `flexWrap: 'wrap'` (`src/ui/components.tsx:535`) e il titolo può andare su due righe (`numberOfLines={2}`, riga 111): a 390 i pulsanti finiscono sotto il titolo allineati a sinistra (Persone, Debiti, Previsione, Obiettivi, Conti) o il titolo va a capo (Backup, Import). Categorie, Conti e Sync hanno tre schemi diversi. Serve un'intestazione unica con titolo su una riga e azioni sempre a destra, al massimo un'azione di testo.
- **T-02 Selettori e menu.** Oggi ci sono: barra inline (periodo in Categorie), `Sheet` generico con righe tutte uguali (filtro conto, conto predefinito), pannelli inline che spingono la pagina (Movimenti), muri di chip a capo (conti, valute, categorie), Oggi / Ieri / data tagliata (Abbonamenti, Debiti). Serve un solo componente "selettore" con icone e colori veri, menu ancorato su desktop, card dal basso con maniglia su iPhone, area di tocco ≥ 44 pt.
- **T-03 Controllo del periodo.** Tre modi diversi: titolo con barra (Categorie), "‹ chip ›" (Movimenti), frecce in alto a destra (Analisi), più i tre pulsanti di testo della Previsione.
- **T-04 Stato disabilitato.** `opacity: 0.4` su tutto il pulsante (`src/ui/components.tsx:190`, `222`): gradienti sporchi e pulsanti grigi su grigio quasi illeggibili (Salva spesa, Crea conto, Crea obiettivo, Collega archivio, Aggiungi). Serve un token dedicato.
- **T-05 Colori delle categorie.** Hash del nome (`src/features/categories/appearance.ts:57`): colori ripetuti e spicchi uguali nei grafici; categorie di entrata con la stessa icona.
- **T-06 Colori con significato.** Verde usato per zeri, saldi ("+708,88 €"), variazioni dei conti e soldi "in attesa"; l'ambra `warning` non si vede mai. Saldi e zeri dovrebbero essere bianchi / attenuati.
- **T-07 Gerarchia delle azioni.** Più pulsanti arancio insieme a "Nuova spesa" (Dettaglio conto, Aggiungi scadenza, Conferma), file di pulsanti di testo, due pulsanti bianchi per la stessa azione, link di testo grigi o arancio per azioni importanti (Archivia conto, Riordina, Modifica).
- **T-08 Layout desktop.** Il contenuto parte a distanze diverse dalla barra laterale (268, 276, 294, 314, 344, 398, 414 px) e ha larghezze diverse. Alcune pagine hanno due colonne con una colonna vuota (Abbonamenti, Debiti) o mezzo schermo vuoto (Categorie, Dettaglio conto, Da rivedere). Le icone Da rivedere / Impostazioni sono duplicate tra intestazione e barra laterale, e le pagine raggiunte dalla barra laterale hanno anche la freccia indietro.
- **T-09 Misure di card e righe.** Riquadri dei numeri di misure diverse (Analisi), righe da 56 a 72 pt, icone di categoria tonde in un posto e quadrate in un altro, card dentro card.
- **T-10 Testo tagliato.** Ellissi su nomi di categoria, segmenti ("Rispar…"), date ("Mercoledì 2 dice…") e sul pulsante di eliminazione.
- **T-11 Formato degli importi.** "708,88 €" / "+708,88 EUR" / "+42,00 $" / "−0,00 $"; decimali attenuati su iPhone ma non nel campo desktop.
- **T-12 Card sopra la pagina.** Aperte da link restano su nero pieno; cambiano altezza a ogni sotto-pannello; manca la maniglia nella card di aggiunta.
- **T-13 Stati vuoti.** Alcuni hanno icona, frase e pulsante (Persone, Budget), altri solo una riga grigia (Da ricevere, Abbonamenti) o nessuna azione (Debiti, Da rivedere).
- **T-14 Nomi.** "Prestiti fatti" / "Prestiti concessi", "Rimborso" / "Rimborsi" / "Qualcuno ti rimborsa?", "Categorie" per due pagine diverse.
