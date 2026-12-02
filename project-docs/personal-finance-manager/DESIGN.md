# Design di Quadra

Riferimento visivo scelto dal proprietario: [AI Finance Dashboard — Smarter Money Management (Behance)](https://www.behance.net/gallery/255912899/AI-Finance-Dashboard-Smarter-Money-Management-Design). Ne prendiamo il **linguaggio visivo** (palette, card, tipografia, grafici, barra delle tab), non i contenuti: Quadra non ha "AI insights", avatar o abbonamenti di brand. Le immagini del progetto restano su Behance e non vanno copiate nella repo.

I token vivono in `frontend/src/ui/theme.ts` e i componenti in `frontend/src/ui/`. Le schermate usano solo quelli.

## Carattere

- Minimale e premium: nero profondo, card grafite, molto spazio, poche parole.
- Una sola azione primaria per schermata (bianca o arancio). Il resto è secondario.
- I numeri sono il protagonista: importi grandi, decimali più tenui (`3.102,` bianco + `77` grigio).
- Ogni categoria ha un'icona e un colore, sempre visibili nelle liste e nei grafici.

## Colori

| Token | Valore | Uso |
| --- | --- | --- |
| `bg` | `#0A0A0A` | Sfondo app |
| `surface` | `#161616` | Card |
| `surfaceInset` | `#0F0F0F` | Pannello dentro una card (cifra, grafico, righe) |
| `surfaceRaised` | `#1F1F1F` | Righe di lista, chip, pulsanti secondari |
| `sheet` | `#141414` | Card dal basso e finestre al centro |
| `border` | `#242424` | Bordo sottile delle card (1 px) |
| `text` | `#F5F5F5` | Testo principale |
| `textSecondary` | `#8C8C8C` | Etichette, date, decimali |
| `textMuted` | `#5C5C5C` | Assi, testo disabilitato |
| `accent` | gradiente `#F26A2E → #E5484D` | Azione primaria principale (es. Salva, `+`) |
| `positive` | `#3DD68C` | Entrate, variazioni positive |
| `negative` | `#F0605D` | Uscite oltre budget, variazioni negative |
| `blue` | `#2F6BEA` | Grafici: saldo |
| `purple` | `#7C4DFF` | Grafici: entrate |
| `orange` | `#F07A2A` | Grafici: uscite |

Un bagliore caldo (arancio a bassa opacità) in alto a destra dietro l'intestazione dà profondità. Una sola volta per schermata.

Palette categorie (cicla in quest'ordine): `#F07A2A #2F6BEA #7C4DFF #E5484D #3DD68C #F5B935 #22B8CF #E35D9B #8E8E93 #A3E635`.

## Forma e spazio

- Card: raggio 22, padding 14, bordo 1 px `border`. Intestazione card: icona in quadrato 30×30 raggio 9 + titolo 15/600 + azione a destra ("Vedi tutti", `…`).
- Pannello interno: raggio 16, `surfaceInset`.
- Righe di lista: altezza ≥ 56, icona categoria 38×38 raggio 12 su colore al 18 % di opacità, titolo 15/500, sottotitolo 12 `textSecondary`, importo a destra 15/600.
- Spaziatura base 4: 8, 12, 16, 20, 24. Margine laterale mobile 16.
- Pulsante primario: altezza 52, raggio 16. Chip/segmenti: altezza 34, raggio 17.

## Tipografia

Inter (Google Fonts, `@expo-google-fonts/inter`), pesi 400/500/600/700. Cifre tabellari per gli importi.

| Stile | Dimensione / peso |
| --- | --- |
| Display (saldo) | 36 / 600, decimali in `textSecondary` |
| Titolo schermata | 28 / 700 |
| Titolo card | 15 / 600 |
| Corpo | 15 / 400 |
| Etichetta | 12 / 500 `textSecondary` |

## Grafici

- **Flusso di cassa**: barre verticali sottili per giorno, uscite bianche, entrate grigie, angoli arrotondati.
- **Spese per categoria**: ciambella con i colori delle categorie e totale al centro; sotto, la legenda come lista con percentuale e barra.
- **Budget**: barra di avanzamento per categoria (verde → arancio → rosso oltre 85 % / 100 %), residuo in evidenza.
- **Obiettivi**: anello di avanzamento con percentuale.
- **Mini grafico** nelle card dei totali (barre di 7 giorni).

Toccare un elemento di un grafico apre i movimenti che lo compongono.

## Navigazione

Regole dal [ridisegno del 2 dicembre 2026](./RIDISEGNO.md) (approvato il 2 dicembre 2026; il codice si adegua voce per voce secondo la coda del piano).

- **Cinque sezioni**: Categorie (si apre qui), Conti, Movimenti, Analisi, Impegni.
- **Mobile**: barra flottante a pillola in basso (`surface`, raggio 33, altezza 66), cinque voci con icona e etichetta corta (10/600). La voce attiva è un rettangolo bianco con icona ed etichetta nere. Il pulsante `+` (gradiente accent, 66 × 66) sta a destra della barra e apre l'aggiunta rapida.
- **Desktop ≥ 1024 px**: barra laterale fissa (240 px) con "Nuova spesa" in alto (tasto N), le cinque sezioni, "Da rivedere" con il numero, Impostazioni in fondo. Il contenuto usa la larghezza: griglia + colonna laterale, lista + dettaglio.
- Le schermate di secondo livello (dettaglio conto, persona, nuovo conto, impostazioni) su mobile coprono la barra e hanno la freccia indietro in alto a sinistra.

## Intestazione di pagina (uguale ovunque)

- Titolo 28/700 a sinistra (in Categorie il titolo è il periodo, "Novembre ▾", con il filtro conto sotto).
- A destra icone tonde 40 × 40 su `surfaceRaised`: Ricerca (solo dove serve), **Da rivedere** con il numero su `accentTo`, **Impostazioni**. Impostazioni e Da rivedere ci sono in ogni pagina.
- Sotto: il numero principale della pagina, poi chip o segmenti, poi le liste.

## Misure fisse

- **Riquadro numero** (KPI): altezza 96, raggio 20, icona 28 + etichetta 12 in alto, importo 22/600 in basso. Due per riga su mobile, quattro su desktop.
- **Card lista**: intestazione card standard + righe da 58. **Card grafico**: intestazione + pannello interno.
- Non esistono altre misure di card. Pagine simili usano le stesse card nello stesso ordine.

## Azioni

- Le azioni di un oggetto (conto, persona) sono **pulsanti rotondi** 48 × 48 su `surfaceRaised` con icona e una parola sotto (11/500). Lo stato attivo (es. Preferito) è bianco con icona nera.
- Un solo pulsante con testo e colore per schermata (Salva, Crea, Conferma). Gli altri sono icone, chip o righe.
- Niente pulsanti con sole scritte in fila.

## Card sopra la pagina

- Tutto ciò che deve essere veloce si apre **sopra** la pagina: aggiunta, data, rimborso, valuta, bilancio, conferma di un pagamento.
- Mobile: card dal basso, raggio 30 in alto, sfondo `#141414`, maniglia 38 × 5, velo nero al 60 %. Desktop: finestra al centro, larghezza 420–460, raggio 26.
- La card di aggiunta **non scorre** a 390 × 844.

## Griglia delle categorie

- Quattro colonne su mobile, sei su desktop. Ogni casella: cerchio 48 con l'icona su colore al 18 %, nome 12/500, importo 12/600 (`textMuted` se zero).
- Al centro (2 × 2 caselle) la ciambella del periodo con totale, "di tasca tua" e il chip "⇄ Entrate". Toccarla passa alle categorie di entrata.
- L'ultima casella è "Nuova" con bordo tratteggiato. Tra le entrate c'è la casella tratteggiata verde "Rimborso".

## Persone e rimborsi

- Persona = avatar tondo con l'iniziale su un colore della palette categorie (testo nero).
- Verde `positive` = soldi che tornano a te (rimborsi ricevuti, "ti devono"). Ambra `warning` = in attesa. I saldi dei conti sono **bianchi**, con il segno meno se negativi: non si colorano come guadagni.
- Nelle righe dei movimenti lo stato del rimborso è una pillola piccola con l'avatar ("21,00 da ricevere").
- In Analisi la barra a tre colori mostra sempre: di tasca tua (bianco), restituiti (verde), in attesa (ambra).

## Inserimento rapido (la schermata più importante)

Obiettivo: spesa registrata in meno di 5 secondi, senza scorrere.

1. In alto due riquadri affiancati: **Dal conto** (predefinito) e **Categoria** (quella toccata). Toccandoli si cambiano.
2. Importo grande al centro (46/600, decimali attenuati), con l'operazione in corso sopra in piccolo.
3. Un solo campo "Nota o #etichetta" (44 px).
4. Due chip: data ("Oggi, sab 28 nov", apre il calendario) e "Qualcuno ti rimborsa?" (un tocco applica persona e quota predefinite; diventa verde).
5. Tastierino calcolatrice 4 × 4 (cifre, virgola, cancella, `+ − × ÷`).
6. **Salva spesa** in gradiente, sempre visibile. Su desktop: tastiera fisica, Invio salva, Esc chiude.

## Cose da evitare

Schermate fatte di soli link, testo bianco su grigio senza gerarchia, campi data da digitare, pulsanti Oggi / Ieri / Seleziona data, più di un pulsante arancio per schermata, file di pulsanti con sole scritte, card di misure diverse in pagine simili, emoji come icone, valute scritte due volte nella stessa riga, saldi colorati di verde.
