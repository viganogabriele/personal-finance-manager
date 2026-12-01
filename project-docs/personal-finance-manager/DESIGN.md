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

- **Mobile**: barra flottante a pillola in basso (`surface`, raggio 28), 4 tab con sola icona più etichetta corta: Home, Movimenti, Analisi, Conti. La tab attiva è un quadrato bianco con icona nera. Il pulsante `+` (gradiente accent) sta a destra della barra ed apre l'inserimento rapido.
- **Desktop ≥ 1024 px**: barra laterale fissa a sinistra (240 px) con le stesse voci, "Nuovo movimento" in alto, Impostazioni in fondo. Il contenuto usa una griglia: Home a 2–3 colonne, Movimenti con lista + dettaglio, Analisi con grafico + lista affiancati.

## Inserimento rapido (la schermata più importante)

Obiettivo: spesa registrata in meno di 5 secondi.

1. Segmento in alto: Spesa · Entrata · Trasferimento.
2. Importo grande al centro, tastierino numerico proprio (0–9, virgola, cancella) su mobile; campo con tastiera fisica su desktop.
3. Griglia di categorie con icona e colore (4 per riga su mobile), l'ultima usata preselezionata.
4. Chip per conto, data (Oggi / Ieri / scegli) e nota.
5. Pulsante "Salva" in gradiente sempre visibile.

## Cose da evitare

Schermate fatte di soli link, testo bianco su grigio senza gerarchia, campi data da digitare, più di un pulsante arancio per schermata, emoji come icone, valute scritte due volte nella stessa riga.
