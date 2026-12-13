# Decisioni prese durante la proposta (ridisegno v2)

Notte tra il 2 e il 3 dicembre 2026. Prima di cominciare ho fatto quattro domande al proprietario; il resto l'ho deciso da solo, con il motivo accanto. Ogni voce si può ribaltare: basta dirlo nella PR.

## Decise dal proprietario

| # | Tema | Decisione |
| --- | --- | --- |
| P1 | Tab | Categorie · Conti · `+` · Movimenti · Analisi. Impegni si apre dalla Home (chip "Ti devono", card "Prossimi pagamenti") e dalla barra laterale su desktop. |
| P2 | Temi | Scuro principale, chiaro nuovo; scelta in Impostazioni: Automatico, Scuro, Chiaro. Regola del vetro del prompt. |
| P3 | Documenti | `DESIGN.md` e `RIDISEGNO.md` non si toccano in questa PR. Le bozze sono [DESIGN-v2.md](./DESIGN-v2.md) e [ARCHITETTURA.md](./ARCHITETTURA.md); gli originali si aggiornano nella prima PR di implementazione, dopo la scelta. |
| P4 | Prototipo | HTML che si apre con doppio clic, con interruttori Mobile/Desktop e Scuro/Chiaro. |
| P5 | Colore d'accento | **Nuovo colore per tutte le direzioni**: si abbandona l'arancio. A = lavanda, B = cobalto, C = ciano. |
| P6 | Prima pagina | **Libera per direzione**. A tiene la griglia di 1Money con la ciambella; B mette in cima le card KPI e la griglia sotto; C mostra un cruscotto con le categorie come righe a tacche. |
| P7 | Investimenti | **Dentro Conti** su iPhone (segmento Liquidità · Investimenti); voce propria nella barra laterale su desktop. |
| P8 | Audit | Tutte le schermate, PNG nella repo in `ridisegno-v2/audit/`. |
| P9 | Direzione | **A · Notte**, scelta il 3 dicembre 2026. Le card a gradiente di B piacciono ma solo se usate poco; C resta il riferimento per il dettaglio. Proposta unita come riferimento; le voci sono nell'Area V del piano. |

## Decise da me

| # | Tema | Decisione | Perché |
| --- | --- | --- | --- |
| D1 | Ramo e PR | Ramo `docs/ridisegno-v2-direzioni` (non `docs/ridisegno-v2-proposta` come nel prompt). | È il ramo già creato dal proprietario. |
| D2 | Precedenza | Il prompt ha la precedenza sulla coda del piano solo per questa consegna. `PIANO_IMPLEMENTAZIONE.md` non è toccato. | Istruzione del proprietario. |
| D3 | Colori degli accenti | A lavanda `#A99BFF` (chiaro `#6A58E0`), B cobalto `#5B85FF` (chiaro `#2F5BEA`), C ciano `#3CC8E8` (chiaro `#087F9C`). | Il verde è riservato alle entrate, il rosso a errori e "oltre", l'ambra all'attesa: l'accento doveva stare nelle tinte fredde. Tre famiglie diverse rendono le direzioni distinguibili a colpo d'occhio. |
| D4 | Ciano di C e verde delle entrate | Accettato il ciano anche se è vicino al verde. | La differenza di tinta (circa 50°) basta; se il proprietario sceglie C, le entrate restano con il segno `+` e la parola, non solo con il colore. |
| D5 | Uscite | Le uscite sono bianche/nere con il segno `−`, **mai rosse**. Le entrate sono verdi con `+`. | "Un colore, un significato": il rosso vuol dire errore o oltre il limite (AUDIT T-06). |
| D6 | "Da ricevere" | Ambra (attesa), "Restituito" verde. | Oggi il verde è usato anche per l'attesa (AUDIT T-06). |
| D7 | Palette categorie | Dieci tinte fisse che evitano verde e rosso di stato, con una versione più scura per il tema chiaro. | Le categorie non devono sembrare segnali; oggi i colori vengono da un hash del nome e si ripetono (AUDIT T-05). Dal V2-03 il colore è salvato in `categories.color` (tinta scura come chiave, mostrata nella tinta del tema attivo); le nuove categorie prendono la tinta meno usata e una migrazione assegna le dieci tinte a quelle senza colore. |
| D8 | Font | A: Inter (cifre in peso 300). B: Urbanist + DM Mono per le cifre. C: Geist + Geist Mono. | Tutti su Google Fonts e disponibili come pacchetti `@expo-google-fonts/*`, quindi usabili in Expo Go. |
| D9 | Font nel prototipo | Il prototipo carica i font da Google Fonts; senza rete usa i font di sistema. | Il prototipo deve aprirsi con un doppio clic, senza installare niente. |
| D10 | Sfocatura | Solo la barra delle tab su iPhone. Sheet, popover, dialog e pannelli sono opachi. Su desktop nessuna sfocatura. | Regola del vetro: al massimo una superficie sfocata per schermata. Quando una sheet è aperta la barra resta sotto il velo. |
| D11 | Menu del `+` | Tocco = card di aggiunta spesa con l'ultima categoria; pressione lunga **o** la piccola freccia sul `+` = card "Come vuoi aggiungere?". Su desktop il pulsante "Nuova spesa" è diviso in due (azione + freccia), e la freccia apre un menu ancorato. | La freccia rende scopribile la pressione lunga, che da sola nessuno trova. |
| D12 | Selettore unico | Un solo componente per tutti i menu: card dal basso su iPhone (con ricerca se le voci sono più di 7), popover ancorato su desktop. | AUDIT CAT-01, CAT-02, T-02. |
| D13 | Investimenti nel modello dati | Ipotesi con tre tabelle nuove (`holdings`, `holding_lots`, `prices`), nessuna migrazione scritta. | Il prompt chiede solo un'ipotesi. Dettagli in [ARCHITETTURA.md](./ARCHITETTURA.md#investimenti). |
| D14 | Scontrino | Flusso disegnato e opzioni tecniche confrontate; nessun codice. Raccomando OCR sul dispositivo come prima scelta. | Backend e servizi esterni sono congelati. Privacy prima di tutto. |
| D15 | Stato "Oggi" del prototipo | Lunedì 30 novembre 2026, mese di novembre completo. | Un mese pieno mostra meglio grafici e budget di un dicembre appena iniziato. |
| D16 | Dati del prototipo | Tutti inventati: negozi, persone (Mamma, Luca, Giulia), conti e investimenti generici, nessun marchio reale. | Regola sui dati sintetici e divieto di riprodurre marchi. |
| D17 | Screenshot del prototipo | 12 tavole JPEG (direzione × formato × tema, tutte le 12 schermate per tavola) in `ridisegno-v2/shots/`, circa 6 MB. | Le 144 immagini singole avrebbero pesato oltre 20 MB; le tavole bastano per confrontare. Le singole si rigenerano dal prototipo. |
| D18 | Schermata in più | Aggiunta la dodicesima schermata "Stati" (vuoto, caricamento, errore, disabilitato, conferma, avviso con Annulla). | Il prompt chiede stati coerenti ovunque: andavano mostrati, non solo descritti. |
| D19 | Sezione Impegni nel prototipo | Non ridisegnata: compare come voce di navigazione, chip e card. | Non è tra le schermate richieste; segue la stessa struttura di Conti. Va nel piano (voce V2-07). |
| D20 | Riferimenti mancanti | Il prompt cita le tavole `vexto/28`, `34`, `35`, ma la cartella ne ha solo 22. Ho guardato le tavole esistenti. | — |
| D21 | `expo-blur` ed `expo-haptics` | Oggi non sono tra le dipendenze; servono alla prima voce del piano. Fanno parte dell'SDK Expo e funzionano in Expo Go. | Non è una build nativa né EAS. |
| D22 | Raccomandazione | A · Notte come base, con le card a gradiente di B solo in Analisi e Conti e la densità di C sul desktop. | Spiegata in [DIREZIONI.md](./DIREZIONI.md#raccomandazione). |
| D23 | Temi nel codice (V2-01) | Tavolozza scelta all'avvio e ricarica al cambio, invece di `useTokens()` in ogni schermata. | Stesso risultato per chi usa l'app, nessuna riscrittura di 38 file e nessun rischio sugli stili di React Native Web. Dettagli in [ARCHITETTURA.md](./ARCHITETTURA.md#temi-e-token). |
| D24 | Barra delle tab su iPhone (V2-01) | La stessa barra flottante del Web e di Android, al posto della barra di sistema: il `+` sta al centro come nel prototipo. Sfondo Liquid Glass su iOS 26, sfocatura di sistema prima. | La barra di sistema non permette il `+` in mezzo alle tab. |

## Investimenti (3 dicembre 2026)

Decisioni del proprietario durante la proposta, con le scelte fatte dopo la ricerca sulle fonti. Il modello è in [ARCHITETTURA.md](./ARCHITETTURA.md#investimenti), le schermate in [investimenti/index.html](./investimenti/index.html).

| # | Tema | Decisione | Perché |
| --- | --- | --- | --- |
| I-1 | Gratis | Nessun servizio a pagamento, nessuna chiave obbligatoria. | App per il proprietario e la famiglia. |
| I-2 | Cosa si traccia | **Versato** (automatico dai trasferimenti) e **valore oggi** a mano, un numero per conto. Niente strumenti, quantità né prezzi. | Il proprietario non vuole scrivere il prezzo di ogni azione; non esiste una fonte gratuita e stabile per i prezzi europei. |
| I-3 | Rischio e tasse | Valori sempre "lordi, non realizzati"; Quadra non calcola tasse né interessi. | Possono scendere a zero e le imposte dipendono dalla vendita; sbagliarle è peggio che non mostrarle. |
| I-4 | Scadenze | Data e cifra attesa a scadenza, scritte dall'utente; non entrano nel totale. | Un buono postale o un deposito vincolato hanno un valore di oggi che cambia e una cifra a scadenza che si conosce. |
| I-5 | Liquidità o investimento | Se si possono riavere tutti i soldi domani senza perdere niente è liquidità (anche con interessi, registrati come entrate o con il Bilancio); altrimenti Investimenti. | Evita una classificazione per prodotto. |
| I-6 | Totale | Il patrimonio somma il valore lordo degli investimenti; un conto senza valore inserito conta al versato. I conti di investimento restano fuori dal chip Saldo e dalla previsione. | Il numero prudente è sempre disponibile; la liquidità resta liquidità. |
| I-7 | Colore del guadagno | Verde con `+` per il guadagno; la perdita resta neutra con `−`, mai rossa. | D5 e AUDIT T-06: il rosso vuol dire errore. |
| I-8 | Prezzi da internet | Fuori dalla v1. Dal 13 dicembre 2026 è la voce P8-04 del piano, con queste regole: a richiesta, gratuito, con il prezzo a mano sempre possibile. | Yahoo è ufficiosa e senza CORS dal browser; Stooq ha limiti non dichiarati; Twelve Data gratis copre soprattutto gli USA; Alpha Vantage 25 richieste al giorno; EODHD 20. |
| I-9 | Interruttore | La sezione resta spenta di default in Impostazioni fino al collaudo (E2). | Come in V2-10. |
