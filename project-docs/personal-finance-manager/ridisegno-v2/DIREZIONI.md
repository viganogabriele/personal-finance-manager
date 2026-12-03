# Tre direzioni per Quadra v2

Prototipo da aprire con un doppio clic: [index.html](./index.html) (schede A · B · C, interruttori Mobile/Desktop e Scuro/Chiaro; tasti `1` `2` `3`, `m`, `t`). Ogni direzione ha anche una pagina sola: [A](./prototipo/a.html), [B](./prototipo/b.html), [C](./prototipo/c.html).

Le dodici schermate sono le stesse per tutte: Categorie (Home), menu del `+`, aggiunta spesa, Movimenti, selettore aperto, Conti, dettaglio conto, Analisi, Investimenti (futura), Scontrino · foto, Scontrino · conferma, Stati. Ognuna esiste a 390 e 1280 px, in tema scuro e chiaro: 12 versioni per schermata.

Tutte e tre rispettano le decisioni già prese: tab Categorie · Conti · `+` · Movimenti · Analisi, Impegni da Home e barra laterale, regola del vetro, un colore = un significato, token per tema (nessun colore scritto a mano), registro delle sezioni e delle fonti ([ARCHITETTURA.md](./ARCHITETTURA.md)).

## A · Notte — sobria, nero e cifre sottili

![A mobile scuro](./shots/a-mobile-dark.jpg)

- **Idea.** Il nero a tre livelli di Vexto: profondità data dalla luminosità, non dalle ombre. Cifre grandi in Inter Light con decimali e unità piccoli e grigi. Un solo accento, **lavanda**, usato per il `+`, la selezione e poco altro.
- **Home.** Resta la griglia di 1Money con la ciambella al centro: tocchi una categoria e scrivi. Sopra, una frase con parole bianche e grigie ("Hai speso 2.118,82 € · di tasca tua 1.469,22 € · +6 % vs ottobre"). Sotto, i chip "Ti devono" e "3 in arrivo" portano a Impegni.
- **Tab bar.** Pillola flottante e sfocata; la tab attiva ha l'icona in una pillola bianca (nera nel tema chiaro). `+` lavanda al centro, rialzato.
- **Desktop.** Barra laterale con la voce attiva in pillola, ciambella grande accanto alla griglia, colonna destra con saldo, prossimi pagamenti e chi ti deve. Dettagli in pannello laterale.
- **Tema chiaro.** Il fondo `#F4F4F6` di Monty con card bianche e ombra appena visibile; la pillola attiva diventa nera.
- **Rischio.** Molto elegante ma può sembrare "vuota" se i dati sono pochi; dipende dalla qualità della tipografia (pesi leggeri su schermi piccoli).

[Tutte le schermate mobile scure](./shots/a-mobile-dark.jpg) · [mobile chiare](./shots/a-mobile-light.jpg) · [desktop scure](./shots/a-desktop-dark.jpg) · [desktop chiare](./shots/a-desktop-light.jpg)

## B · Vetri — card KPI a gradiente

![B mobile scuro](./shots/b-mobile-dark.jpg)

- **Idea.** Le card "vetro colorato" di Tessera, opache e a gradiente, **solo per i numeri chiave**. Il colore dice quale numero è, sempre lo stesso in tutta l'app: magenta = uscite, ambra = budget, cobalto = saldo, viola = investimenti. Cifre in DM Mono, interfaccia in Urbanist. Accento **cobalto**.
- **Home.** Tre card KPI in un carosello (uscite, budget residuo, saldo), ciascuna con un mini grafico a quadratini diverso; sotto, la griglia compatta delle categorie e i prossimi pagamenti.
- **Tab bar.** La tab attiva è una pillola cobalto tenue con icona ed etichetta cobalto.
- **Desktop.** Quattro card KPI in riga, categorie, "Cosa abbiamo notato" (confronti calcolati, nessuna AI), uscite giorno per giorno.
- **Tema chiaro.** Le card KPI restano scure e sature (il testo bianco ha contrasto ≥ 4,5:1 in entrambi i temi), il resto è bianco e azzurro chiarissimo.
- **Rischio.** È la più "da vetrina", ma quattro card colorate sono già al limite indicato da StockPulse. La griglia delle categorie scende sotto la piega: l'aggiunta di una spesa costa uno scorrimento in più.

[mobile scure](./shots/b-mobile-dark.jpg) · [mobile chiare](./shots/b-mobile-light.jpg) · [desktop scure](./shots/b-desktop-dark.jpg) · [desktop chiare](./shots/b-desktop-light.jpg)

## C · Studio — densa e orientata al desktop

![C desktop scuro](./shots/c-desktop-dark.jpg)

- **Idea.** La struttura di Monty e la disciplina di Parity: tabelle, barre a tacche per il budget, confronti "vs ottobre" ovunque, cifre e piccole etichette in Geist Mono. Raggi piccoli (16/10), angoli più "da strumento". Accento **ciano**.
- **Home.** Un cruscotto: "Speso a novembre" con budget, residuo e previsto in linea, la curva cumulativa con ottobre tratteggiato e il budget, poi le categorie come righe con barre a tacche (rosse oltre il limite). Toccare una riga aggiunge una spesa in quella categoria.
- **Tab bar.** Tab attiva in un quadrato arrotondato ciano tenue; il `+` è un quadrato arrotondato, non un cerchio.
- **Desktop.** Striscia di quattro KPI con il confronto, tabella delle categorie, tabella dei movimenti con il dettaglio sempre aperto a destra, filtri in riga.
- **Tema chiaro.** È il più vicino a Monty: fondo `#F3F2F7`, voce attiva in pillola scura.
- **Rischio.** Sul telefono è meno immediata di 1Money: la griglia di icone sparisce e l'aggiunta passa da righe e tacche. Piace a chi legge numeri, meno a chi vuole "toccare e scrivere".

[mobile scure](./shots/c-mobile-dark.jpg) · [mobile chiare](./shots/c-mobile-light.jpg) · [desktop scure](./shots/c-desktop-dark.jpg) · [desktop chiare](./shots/c-desktop-light.jpg)

## Confronto rapido

| | A · Notte | B · Vetri | C · Studio |
| --- | --- | --- | --- |
| Spesa in 1–2 tocchi dalla Home | Sì, griglia visibile subito | Dopo uno scorrimento | Sì, ma su righe e non su icone |
| Parità con 1Money (regola n. 1 di AGENTS.md) | Alta | Media | Media |
| "Effetto wow" | Medio-alto, sobrio | Alto | Medio |
| Desktop | Buono | Buono | Ottimo |
| Rischio di pesantezza | Basso | Medio (limite StockPulse) | Basso |
| Costo su React Native | Basso | Medio (`expo-linear-gradient`, mini grafici) | Basso (tabelle su desktop) |
| Leggibilità su iPhone | Dipende dai pesi leggeri: cifre ≥ 22 pt | Buona | Buona |

## Raccomandazione

**Sceglierei A · Notte come base.** Motivi, in dieci righe:

1. È l'unica che tiene la griglia di 1Money come prima pagina: la regola numero uno di Quadra è la parità con 1Money, e aggiungere una spesa resta a un tocco.
2. È il tema scuro che il proprietario ha indicato come "molto figo" (Vexto), con un accento nuovo che non si confonde con entrate, errori e attese.
3. Ha la gerarchia più chiara: un numero grande per pagina, il resto attenuato.
4. Rispetta la regola del vetro senza sforzo: una sola sfocatura, nessuna card colorata obbligatoria.
5. Il tema chiaro viene pulito senza ripensare niente: cambiano solo i token.
6. È la più economica da realizzare su React Native e la meno rischiosa su Hermes.
7. Si estende bene: Investimenti, Obiettivi e Report usano le stesse card e la stessa riga.
8. **Da B** prenderei le card KPI a gradiente **solo** in cima ad Analisi e a Conti (massimo tre per schermata), con il colore legato al tipo di numero, e la card "Cosa abbiamo notato".
9. **Da C** prenderei il desktop: tabella dei movimenti con dettaglio fisso a destra, tabella delle categorie in Analisi, striscia di KPI con "vs mese scorso", barre a tacche per il budget e il monospaziato per le cifre piccole.
10. Il piano [PIANO_RIDISEGNO_V2.md](./PIANO_RIDISEGNO_V2.md) è scritto per questa combinazione; se scegli B o C cambiano solo le voci V2-03 (Home) e V2-06 (Analisi).

## Come le direzioni risolvono l'audit

I problemi trasversali dell'[audit](./AUDIT.md#problemi-trasversali-da-risolvere-nel-sistema-di-design) si risolvono nel sistema di design, uguale per le tre direzioni:

| Audit | Soluzione |
| --- | --- |
| T-01 Intestazione | Un solo `PageHeader`: titolo su una riga, azioni a destra (icone tonde 44), sottotitolo facoltativo. |
| T-02 Selettori | Un solo `Picker`: card dal basso con maniglia e ricerca su iPhone, popover ancorato su desktop, righe con icona e colore veri, area di tocco ≥ 44. |
| T-03 Periodo | Un solo controllo: titolo "Novembre ▾" che apre il `Picker` periodo (mese, settimana, anno, intervallo) e frecce ‹ › solo in Analisi. |
| T-04 Disabilitato | Token `disabledBg` / `disabledFg`, mai opacità sull'accento. Vedi la schermata "Stati". |
| T-05 / T-06 Colori | Palette categorie fissa; verde = entra, ambra = attesa, rosso = errore/oltre, saldi neutri. |
| T-07 Azioni | Un solo pulsante primario per schermata; azioni dell'oggetto in pulsanti rotondi; secondarie nel menu `…`. |
| T-08 Desktop | Griglia unica (barra 240, margine 32, colonne 12 con spazio 16/24), dettaglio in pannello a destra, niente freccia indietro per le pagine della barra laterale. |
| T-09 Misure | Una riga (≥ 60), una card, un riquadro KPI; icone di categoria sempre tonde (A, B) o sempre quadrate (C). |
| T-10 Testo tagliato | Regole di ellissi e di a capo nel componente `ListRow`; etichette brevi nei segmenti. |
| T-11 Importi | Un solo componente `Amount` con segno esplicito, valuta una volta sola, decimali attenuati. |
| T-12 Card sopra la pagina | `Sheet` con altezza stabile, maniglia, velo; dialog al centro su desktop. |
| T-13 Stati vuoti | `EmptyState` con icona, frase e azione; `Skeleton` per il caricamento. |
| T-14 Nomi | Glossario in DESIGN-v2 (Rimborso, Prestiti fatti, Da ricevere…). |
