# Design di Quadra

Direzione **A · Notte**, scelta dal proprietario il 3 dicembre 2026 tra le tre del [ridisegno v2](./ridisegno-v2/README.md). Riferimento vivo: il [prototipo](./ridisegno-v2/index.html) (scheda A). Le card a gradiente di B si usano poco (solo in cima ad Analisi e Conti); C è il riferimento per il dettaglio su desktop (tabelle, barre a tacche).

I token vivono in `frontend/src/ui/theme.ts`, i componenti in `frontend/src/ui/`, le sezioni in `frontend/src/ui/navigation/sections.ts` e le fonti di inserimento in `frontend/src/features/sources/registry.ts` (vedi [ARCHITETTURA.md](./ridisegno-v2/ARCHITETTURA.md)). Le schermate usano solo quelli: un test (`tests/design-system.test.mjs`) fallisce se in `src/app/` o `src/components/` compare un colore scritto a mano.

## Principi

1. **I numeri sono il protagonista.** Un numero grande per pagina, cifre sottili, decimali e unità piccoli e grigi, segno sempre esplicito (`−64,00 €`, `+310,00 €`).
2. **Un colore, un significato.** L'accento indica azione e selezione; il verde indica soldi che entrano o un segnale buono; l'ambra indica attesa; il rosso indica errore o "oltre il limite". Nessun colore è decorativo.
3. **Il vetro è un accento, non un materiale** (regola sotto).
4. **Semplice in superficie, potente in profondità.** Aggiungere una spesa e leggere un saldo: 1–2 tocchi. Il resto si apre un passo alla volta (dettagli, menu `…`, pagine di approfondimento). Una schermata non mostra mai tutto.
5. **Ogni schermata è disegnata, non generata.** Stessa intestazione, stesse card, stesse righe, stessi stati in tutta l'app.
6. **Token, sempre.** Nessuna schermata scrive colori, raggi, spaziature, ombre o durate: li prende dai token. È l'unico modo per avere il tema chiaro senza rompere niente.

## Regola del vetro

1. **Superficie di navigazione nativa.** Su iOS 26 la barra delle tab e il pulsante `+` interattivo usano il **Liquid Glass** nativo di sistema (`NativeTabs` + `GlassView` / `GlassContainer`). Su Android si usa il **Material 3** nativo (`NativeTabs` + FAB Material 3, niente vetro iOS). Su Web mobile al massimo **una** superficie sfocata (`expo-blur`) per schermata (la pillola delle tab). Card dal basso, finestre, popover e pannelli sono opachi; quando sono aperti la barra resta sotto il velo. Su desktop (barra laterale) non c'è sfocatura.
2. **Card a gradiente colorato** (`expo-linear-gradient`): fino a 3 per schermata, solo per i KPI in cima ad **Analisi** e **Conti**. Sono opache, con bordo 1 px bianco al 18 %, raggio 30, nessuna sfocatura. Il colore dice quale numero è: magenta = uscite, ambra = budget, cobalto = saldo, viola = investimenti.
3. **Tutto il resto** è opaco e piatto. Mai trasparenza o sfocatura sotto cifre, grafici, liste o campi.
4. **Contrasto** del testo ≥ 4,5:1 in entrambi i temi, verificato per ogni coppia di token (tabella in [Accessibilità](#accessibilità)).

## Colori (token per tema)

Il tema si sceglie in Impostazioni → App → Aspetto: **Automatico** (segue il telefono o il browser), **Scuro**, **Chiaro**. È un'impostazione del dispositivo (non va nel backup né nel sync). Gli stili si costruiscono all'avvio: cambiare tema ricarica l'app.

La tabella usa i nomi della proposta; in `frontend/src/ui/theme.ts` i nomi sono questi:

| Proposta | `theme.ts` | Proposta | `theme.ts` |
| --- | --- | --- | --- |
| `surface2` | `color.surfaceRaised` | `text2` | `color.textSecondary` |
| `surface3` | `color.surfacePressed` | `text3` | `color.textMuted` |
| `sheetBg` | `color.sheet` | `tabBg` | `color.tabBar` |
| `pos` / `neg` / `warn` | `color.positive` / `negative` / `warning` | `accentInk` | `color.onAccent` |
| `tabActiveBg` / `Fg`, `primaryBg` / `Fg` | `color.selected` / `color.onSelected` | `plusBg` | gradiente `accentFrom → accentTo` |
| ombre | `elevation.card` / `float` / `accent` (solo nel tema chiaro le card hanno ombra) | `veil` | `color.veil` |

| Token | Scuro | Chiaro | Uso |
| --- | --- | --- | --- |
| `bg` | `#0B0B0C` | `#F4F4F6` | Fondo dell'app |
| `surface` | `#151516` | `#FFFFFF` | Card |
| `surface2` | `#1D1D1F` | `#F1F1F4` | Elementi annidati: chip, campi, righe premute, pannelli interni |
| `surface3` | `#27272A` | `#E7E7EC` | Tracce delle barre, tasti operatore, disabilitato |
| `border` | bianco 6 % | nero 6 % | Bordo delle card (1 px) |
| `borderStrong` | bianco 12 % | nero 12 % | Bordo di sheet, popover, barra delle tab |
| `divider` | bianco 8 % | nero 7 % | Separatori tra righe |
| `text` | `#F4F4F5` | `#141416` | Testo principale e cifre |
| `text2` | `#A1A1A8` | `#5E5E67` | Etichette, date, decimali, testo secondario |
| `text3` | `#6E6E76` | `#8F8F98` | **Solo** assi, segnaposto, decori (contrasto ≥ 3:1, non per testo da leggere) |
| `accent` | `#A99BFF` lavanda | `#6A58E0` | Azione e selezione: `+`, badge, spunte, campo attivo |
| `accentInk` | `#15112E` | `#FFFFFF` | Testo e icone sopra `accent` |
| `accentSoft` | lavanda 14 % | lavanda 10 % | Fondo di icone di azione e pillole d'accento |
| `pos` / `posSoft` | `#5EC557` / 14 % | `#1B7040` / 9 % | Entrate, "Restituito", variazioni buone |
| `neg` / `negSoft` | `#FF5A52` / 14 % | `#BF2B26` / 8 % | Errori, "oltre il budget", Elimina |
| `warn` / `warnSoft` | `#F5A524` / 14 % | `#8A5606` / 11 % | In attesa, "da ricevere", da controllare |
| `dangerSurface` | `#2E2224` | `#FCEDEC` | Card di avviso critico |
| `primaryBg` / `primaryFg` | `#F4F4F5` / `#0B0B0C` | `#141416` / `#FFFFFF` | Unico pulsante primario della schermata |
| `plusBg` | gradiente `#BDB2FF → #8B7CF6` | `#6A58E0 → #4A37C2` | Pulsante `+` e "Nuova spesa" |
| `tabBg` | `rgba(28,28,30,.72)` + sfocatura | `rgba(255,255,255,.78)` + sfocatura | Barra delle tab |
| `tabActiveBg` / `Fg` | `#F4F4F5` / `#0B0B0C` | `#141416` / `#FFFFFF` | Tab, voce di navigazione e chip attivi (pillola bianca ↔ pillola scura) |
| `veil` | nero 62 % | `#141416` al 32 % | Velo sotto sheet e finestre |
| `glow` | lavanda 20 %, radiale in alto a destra | lavanda 10 % | Un solo bagliore per schermata, dietro il numero principale |
| `chartGrid` | bianco 10 %, tratteggiata | nero 10 %, tratteggiata | Griglie e separatori dei grafici |
| `chartMuted` / `chartHi` | `#3A3A3F` / `#F4F4F5` | `#D9D9DF` / `#141416` | Barre spente / periodo selezionato |

**Palette categorie** (scuro → chiaro, in quest'ordine, nessun verde o rosso di stato; aggiornata il 4 dicembre 2026): `#6F86FF→#4A5FE6`, `#A47BFF→#7C4DEB`, `#FF6FAE→#D6337F`, `#FFB443→#C77A06`, `#2CCFC0→#0E8F84`, `#4CB0FF→#1F7FCC`, `#FF8A5B→#D25A26`, `#D9A66E→#9A6B35`, `#8FA0BD→#5E6E8C`, `#E26CF0→#B032C2`. Nella griglia di Categorie il cerchio è **pieno** del colore della categoria con icona bianca: è lo stesso colore del suo spicchio nella ciambella, così griglia e grafico si leggono come una legenda. Nelle righe resta l'icona colorata su fondo al 16 %. Il colore è salvato nella categoria; i colori della palette precedente restano riconosciuti e vengono mostrati con il colore nella stessa posizione.

**Saldi e uscite** sono sempre `text`, con `−` se negativi. Non si colorano di verde o di rosso.

## Tipografia

Inter (`@expo-google-fonts/inter`), pesi 300/400/500/600/700, cifre tabellari (`tnum`). Su desktop le cifre piccole delle tabelle possono usare un monospaziato (Geist Mono) — presa da C.

| Stile | Misura / peso | Note |
| --- | --- | --- |
| `display` | 46 / 300, interlinea 1,0, spaziatura −2 % | Numero principale della pagina; decimali 62 % in `text2`; unità 50 % |
| `kpi` | 34 / 300 (24 nelle card strette) | Card KPI e saldi in colonna laterale |
| `title` | 30 / 600, −2,5 % | Titolo di pagina, una riga |
| `heading` | 18 / 650 | Titolo di sheet e finestre |
| `cardTitle` | 15 / 600 | Intestazione di card |
| `body` | 15 / 400 | Testo |
| `rowTitle` | 15 / 500 | Titolo della riga |
| `amount` | 15 / 400 tabellare | Importo nella riga; decimali stessa misura, colore `text2` |
| `label` | 12,5 / 500 `text2` | Etichette, sottotitoli |
| `tab` | 10,5 / 600 | Etichetta delle tab |

Regole: titoli su **una** riga (ellissi solo sui nomi dell'utente), nessun testo sotto 11 pt, supporto alla dimensione del testo di iOS fino a "Grande" senza tagli (le cifre `display` scalano al massimo del 15 %).

## Forma, spazio, profondità

| Token | Valori |
| --- | --- |
| `space` | 4, 8, 12, 16, 20, 24, 32, 40 |
| Margine laterale | 16 su mobile, 32 su desktop |
| `radius` | card 24 · pannello interno 16 · controllo 14 · pillola 999 · sheet 30 · finestra 28 · card KPI 30 · icona categoria 13 (in riga) / tonda (in griglia) |
| `padding` card | 18 (KPI 18/20) |
| Ombre | scuro: nessuna sulle card, `0 18 40 nero 55 %` solo per elementi flottanti; chiaro: `0 1 2 nero 4 %` + `0 6 20 nero 4 %` sulle card |
| `zIndex` | contenuto 1 · bagliore 0 · barra delle tab 20 · velo 40 · sheet / popover / finestra 50 · avviso (toast) 60 |
| Opacità | premuto: nessuna (si usa la scala); disabilitato: token dedicati `surface3` + `text3`, **mai** opacità sull'accento |
| Area di tocco | ≥ 44 × 44 pt ovunque (chip alti 40 con 2 pt di margine invisibile, righe ≥ 60) |

## Movimento e feedback

| Token | Valore | Uso |
| --- | --- | --- |
| `durFast` | 120 ms, `ease-out` | Pressione, cambio di stato di chip e tab |
| `durBase` | 220 ms, `cubic-bezier(.2,.8,.2,1)` | Comparsa di popover, toast, cambio di segmento |
| `spring` sheet | smorzamento 26, rigidità 300 (Reanimated) | Apertura e chiusura delle card dal basso, trascinamento della maniglia |
| `pressScale` | 0,97 | Ogni elemento toccabile si rimpicciolisce appena quando è premuto |

Regole: nessuna animazione gratuita (niente numeri che "contano", niente rimbalzi in ingresso). I grafici compaiono già disegnati. Con **Riduci movimento** attivo: niente scala, sheet in dissolvenza 150 ms, nessuna molla.

**Aptica su iPhone e Android** (`expo-haptics`; sul Web niente, disattivabile in **Impostazioni → App → Feedback aptico**). Su iPhone: salvataggio → `notificationAsync(Success)`; eliminazione confermata → `impactAsync(Medium)`; errore o importo non valido → `notificationAsync(Error)`; tocco sul `+` e cambio di tab → `selectionAsync()`; pressione lunga sul `+` → `impactAsync(Light)`. Su Android si usano i feedback di sistema tramite `performAndroidHapticsAsync` (rispettando le impostazioni di vibrazione del telefono).

## Componenti (unici, in `frontend/src/ui/`)

Ogni componente ha una sola versione. Le schermate non ridefiniscono stili: se manca una variante, si aggiunge qui.

| Componente | Anatomia e misure | Stati e comportamento |
| --- | --- | --- |
| `PageHeader` | Titolo 30/600 su una riga a sinistra (può essere un selettore: "Novembre ▾"); a destra icone tonde 44 su `surface2`: Ricerca (dove serve), **Da rivedere** con numero su `accent`, **Impostazioni**. Sotto, facoltativo, una riga di chip. Su desktop: titolo 28 + sottotitolo 13,5 `text2`, a destra azioni secondarie con icona e **un solo** pulsante primario. | Nessuna freccia indietro per le pagine della barra laterale. Le pagine di secondo livello su mobile hanno ‹ a sinistra e `…` a destra. |
| `TabBar` | **iOS 26:** `NativeTabs` in **Liquid Glass** nativo, con minimizzazione durante lo scorrimento. **Android:** `NativeTabs` in stile **Material 3** con feedback ripple. **Web mobile:** pillola flottante, margini 14, altezza 70, `tabBg` + sfocatura, bordo `borderStrong`. Cinque posti (Categorie, Conti, `+`, Movimenti, Analisi), icona 21 sopra ed etichetta 10,5/600 sotto, attiva dentro pillola `tabActiveBg` 44×30. | `<TabList>` resta figlio diretto di `<Tabs>` nel fallback a pillola (su iPhone Expo Go). Si nasconde sotto le sheet e nelle pagine di secondo livello. Safe area inferiore rispettata (26 pt dal bordo). |
| `PlusButton` | **iOS 26:** pulsante `+` circolare con **Liquid Glass** interattivo (`GlassView` / `GlassContainer`) integrato con le tab native. **Android:** FAB Material 3 con ripple nativo. **Web mobile:** cerchio 62 `plusBg`, icona 28 `accentInk`, rialzato di 26 sopra la barra, ombra colorata, freccia 20 in basso a destra su `surface3`. | Tocco = card di aggiunta spesa con l'ultima categoria. Pressione lunga o freccia = `SourceMenu`. Aperto: l'icona ruota di 45° e diventa ×. |
| `SidebarNav` (desktop) | Larghezza 240; marchio; pulsante diviso "Nuova spesa · N" + freccia; sezioni dal registro; separatore "Strumenti" (Da rivedere con numero); Impostazioni in fondo. Voce 42 alta, attiva in pillola `tabActiveBg`. | Tasto `N` apre l'aggiunta; la freccia apre `SourceMenu` ancorato. |
| `Chip` / `FilterChip` | Altezza 40, raggio pillola, `surface2`, icona 16 + testo 14/600 + ▾ se apre un selettore. Attivo: `tabActiveBg`/`Fg`. Con conteggio: "Categoria · 3". | Una riga che scorre di lato mostra sempre una sfumatura sul bordo destro (oggi manca: MOV-01). |
| `Segmented` | Contenitore `surface2` raggio pillola, segmenti alti 36, attivo su `surface` (chiaro) / `surface3` (scuro). | Massimo 4 segmenti, etichette di una parola. |
| `Picker` (selettore unico) | **iPhone:** card dal basso con maniglia, titolo, azione "Azzera", ricerca (se > 7 voci, con fuoco automatico), sezioni ("Recenti", "Tutte"), righe 52 con icona e colore veri, spunta a destra; pulsante "Mostra 23 movimenti". **Desktop:** popover 320 ancorato sotto il chip, stessa lista, "Azzera" e "Applica". | Sostituisce tutti i menu di oggi (periodo, conto, categoria, persona, valuta, conto predefinito). Scelta singola: chiude al tocco; multipla: chiude con il pulsante. Esc / tocco sul velo chiude. **Nel codice:** `src/ui/picker.tsx` (`Picker`, `FilterChip` per i filtri, `SelectField` per i moduli); le righe di conti, categorie, persone, valute e mesi si costruiscono con `src/features/pickers/options.tsx`, così lo stesso conto ha la stessa icona e lo stesso colore ovunque. Per i mesi niente ricerca (`searchable={false}`). |
| `Sheet` / `Dialog` | **iPhone:** card dal basso, raggio 30, `sheetBg` opaco, maniglia 38×5, velo `veil`, altezza stabile (non cambia a ogni sotto-pannello). **Desktop:** finestra al centro 448, raggio 28. | Trascinamento della maniglia con molla; tastiera che non copre i campi (`KeyboardAvoidingView` / `keyboardLayoutGuide`). |
| `DetailPanel` (desktop) | Pannello 400–460 a destra, sopra la lista velata (Monty), oppure colonna fissa quando la pagina è una lista (Movimenti). | Esc chiude; ↑ ↓ cambiano elemento nella lista. |
| `Card` / `CardHeader` | Card `surface`, raggio 24, padding 18. Intestazione: titolo 15/600 (eventuale icona `text2`) a sinistra; a destra un'azione di testo ("Tutte ›") **oppure** il cerchio ↗ 32 che porta al dettaglio. | Una sola misura di card. Pagine simili usano le stesse card nello stesso ordine. |
| `KpiCard` | Due varianti. **Piatta** (A): etichetta 12,5, cifra `kpi`, riga "vs mese scorso" con pillola. **Gradiente** (da B, max 3 per schermata, solo Analisi e Conti): raggio 30, padding 18, icona in pillola bianca 17 %, cifra 34, pillola di variazione, mini grafico a quadratini (un tipo per card, mai ripetuto nella stessa schermata). | Tocco = pagina di approfondimento. |
| `Amount` | Cifre `tnum`, segno `−`/`+` esplicito, parte intera `text`, decimali e unità `text2` (più piccoli solo nei numeri `display`/`kpi`), valuta una volta sola. | Entrate `pos` con `+`; uscite e saldi neutri. Legge solo da `src/ui/format.ts` (Hermes). |
| `ListRow` | Altezza ≥ 60; icona 40 (raggio 13) su colore al 16 %; titolo 15/500 una riga con ellissi; sottotitolo 12,5 `text2` ("Categoria · Conto"); a destra importo e, sotto, una pillola di stato (Da ricevere, Restituito, Ricorrente, Più alto del solito). Separatore che parte dopo l'icona. | Premuta: `surface2` + scala. Su iPhone, scorrimento a sinistra = Elimina / Duplica. |
| `CategoryTile` | Cerchio 52 con icona 22, nome 12/500 `text2`, importo 12,5 tabellare. Griglia 4 colonne (mobile) / 4 accanto alla ciambella (desktop). Ultima casella "Nuova" tratteggiata. | Tocco = aggiunta con quella categoria. Pressione lunga = modifica / riordina. |
| `Chart` | Barre sottili con il periodo scelto acceso e il valore in una pillola (selettore Settimana · Mese · Anno); linea cumulativa con mese scorso tratteggiato, giorni futuri tratteggiati, budget come linea ambra; ciambella con spazi tra gli spicchi; barre a tacche per il budget per categoria (da C); barra a tre colori per "di tasca tua / restituiti / in attesa". Griglie tratteggiate `chartGrid`. | Tocco su un elemento = tooltip di confronto, secondo tocco = movimenti che lo compongono. |
| `EmptyState` | Icona 56 su `accentSoft`, titolo 17/650, una frase, al massimo due pulsanti (uno primario). | Ogni lista ne ha uno. |
| `Skeleton` | Blocchi `surface2→surface3` con la forma esatta di ciò che arriva (riga, card, cifra). | Niente spinner, niente salti al caricamento: la pagina ha già la sua altezza. |
| `Toast` | Pillola scura/chiara invertita, alta 44, sopra la barra delle tab: icona ✓, frase, azione "Annulla" in `accent`. | 4 s, si può scorrere via; aptica di successo. |
| `ConfirmDialog` | Icona nel colore dell'azione, titolo con il nome dell'oggetto, frase con l'effetto ("Anche la quota di Luca verrà tolta"), Annulla + azione (`neg` se distruttiva). | Mai testi tagliati nei pulsanti (MOV-02): etichette di una parola. |
| `ActionButton` | Cerchio 52 su `surface2` con icona 20 e parola sotto (11,5/600). Attivo: `tabActiveBg`. | Sei al massimo per riga (dettaglio conto). |
| `Avatar` | Cerchio con l'iniziale su colore della palette categorie, testo nero. 22 nelle pillole, 40 nelle righe. | — |

## Layout

- **Mobile (390):** margine 16, colonna unica, barra delle tab flottante, contenuto che scorre sotto la barra con 140 pt di spazio finale. Safe area in alto e in basso sempre rispettata.
- **Desktop (≥ 1024):** barra laterale 240 + contenuto con margine 32 e griglia a 12 colonne (spazio 16 tra card, 24 tra sezioni). Contenuto che parte sempre alla stessa distanza dalla barra (AUDIT T-08). Schemi ammessi: *griglia + colonna destra 340–380*, *lista + dettaglio 380–400*, *quattro KPI in riga + due colonne*. Mai una colonna da telefono al centro, mai una colonna vuota.
- **Tra 600 e 1024** (iPad, finestre strette): barra laterale compatta (solo icone, 72) e contenuto a due colonne.

## Stati

Ogni schermata prevede: caricamento (`Skeleton`), vuoto (`EmptyState`), errore (card `dangerSurface` con "Riprova"), premuto (scala 0,97 + `surface2`), disabilitato (token `disabledBg` + `disabledText`, mai opacità su un gradiente), selezionato (`tabActiveBg` o spunta `accent`), conferma distruttiva (`ConfirmDialog`), esito (`Toast` con Annulla). Vedi la schermata "Stati" del prototipo.

## Accessibilità

- Contrasto calcolato su tutte le coppie di token, nelle tre direzioni e nei due temi (script nel prototipo; valori WCAG 2.1). Tutte le coppie di testo superano 4,5:1; `text3` (≥ 3:1) si usa solo per assi, segnaposto e decori.
- Aree di tocco ≥ 44 pt; focus visibile da tastiera su Web (anello `accent` 2 px con 2 px di distanza).
- Etichette per lettori di schermo su icone e grafici ("Spesa, 412 euro su 450 di budget").
- Riduci movimento rispettato; aptica disattivabile in Impostazioni.

### Contrasto delle coppie di token

| Coppia | A scuro | A chiaro | B scuro | B chiaro | C scuro | C chiaro |
| --- | --- | --- | --- | --- | --- | --- |
| text / bg | 17.90 | 16.75 | 18.19 | 16.21 | 17.07 | 16.34 |
| text / surface | 16.60 | 18.40 | 16.85 | 18.19 | 16.02 | 18.20 |
| text-2 / surface | 7.11 | 6.42 | 7.50 | 6.31 | 7.03 | 6.73 |
| text-2 / surface-2 | 6.55 | 5.69 | 6.88 | 5.73 | 6.52 | 6.14 |
| text-3 / surface (solo assi e decori) | 3.61 | 3.21 | 3.75 | 3.08 | 3.62 | 3.30 |
| accent / surface | 7.66 | 5.14 | 5.52 | 5.52 | 9.35 | 4.64 |
| accent-ink / accent | 7.66 | 5.14 | 5.19 | 5.52 | 8.55 | 4.64 |
| primary-fg / primary-bg | 17.90 | 18.40 | 5.61 | 4.95 | 8.55 | 18.20 |
| plus-fg / plus-bg | 9.53 | 5.14 | 5.61 | 4.95 | 8.55 | 4.64 |
| pos / surface | 8.34 | 6.11 | 8.48 | 6.11 | 8.45 | 6.11 |
| neg / surface | 5.94 | 5.85 | 6.04 | 5.85 | 6.02 | 5.85 |
| warn / surface | 8.94 | 6.15 | 9.09 | 6.15 | 9.06 | 6.15 |
| pos / pos-soft | 6.56 | 5.37 | 6.71 | 5.37 | 6.66 | 5.37 |
| neg / neg-soft | 5.00 | 5.16 | 5.12 | 5.16 | 5.09 | 5.16 |
| warn / warn-soft | 6.95 | 5.49 | 7.13 | 5.49 | 7.08 | 5.49 |
| tab-active-fg / tab-active-bg | 17.90 | 18.40 | 6.81 | 6.67 | 7.15 | 18.20 |
| bianco / kpi-balance (colore più chiaro) | — | — | 6.21 | 6.21 | — | — |
| bianco 86 % / kpi-balance (più chiaro) | — | — | 4.58 | 4.58 | — | — |
| bianco / kpi-spent (colore più chiaro) | — | — | 6.32 | 6.32 | — | — |
| bianco 86 % / kpi-spent (più chiaro) | — | — | 4.58 | 4.58 | — | — |
| bianco / kpi-budget (colore più chiaro) | — | — | 6.61 | 6.61 | — | — |
| bianco 86 % / kpi-budget (più chiaro) | — | — | 4.87 | 4.87 | — | — |
| bianco / kpi-invest (colore più chiaro) | — | — | 6.60 | 6.60 | — | — |
| bianco 86 % / kpi-invest (più chiaro) | — | — | 4.83 | 4.83 | — | — |


## Glossario (una parola, un significato)

| Parola | Significato | Non usare |
| --- | --- | --- |
| Spesa / Entrata / Trasferimento | Tipi di movimento | Uscita (solo nei grafici), Giroconto |
| Movimento | Qualsiasi riga del registro | Transazione |
| Rimborso | Soldi che una persona ti restituisce per una spesa | Rimborsi ricevuti / quota personale |
| Da ricevere / Restituito | Stato della quota di una persona | In attesa (solo nella barra a tre colori) |
| Prestiti fatti / Da pagare | Soldi prestati da te / debiti tuoi | Prestiti concessi |
| Di tasca tua | Hai pagato − quote da rimborsare | Quota personale |
| Da rivedere | Coda dei movimenti arrivati in automatico | Bozze, Da confermare |
| Categorie | La prima pagina (griglia) | Usare "Gestisci categorie" per la pagina di Impostazioni |

## Cose da evitare

Colori scritti nelle schermate; più di un pulsante primario; più di una sfocatura; card a gradiente fuori da Analisi e Conti; verde o rosso per i saldi dei conti (solo i saldi negativi sono rossi); "·" e trattini lunghi nei testi; testo sotto 11 pt; menu di sistema non stilizzati; campi data da digitare; pulsanti Oggi / Ieri; spinner al posto degli scheletri; emoji come icone; valuta scritta due volte; opacità come stato disabilitato; colonne vuote su desktop.

## Regole aggiunte il 4 dicembre 2026 (revisione desktop del proprietario)

- **Niente "·" né trattini lunghi nei testi.** Si separano le informazioni con una virgola, una frase o una riga a parte ("Ogni mese, Carta"; "Valore in USD"). Niente righe piccole di contorno che ripetono dati già visibili ("7 conti", "Venerdì 4 dicembre, 11 categorie").
- **Decimali attenuati ma colorati.** Un importo rosso o verde ha i decimali dello stesso colore più tenue, mai grigi; uno zero che ha un significato (Entrate 0,00 €) resta del suo colore, come il pallino accanto. Solo gli zeri neutri (una categoria vuota) sono grigi.
- **Periodo.** Una sola card cliccabile con icona calendario e nome del periodo, e accanto un selettore ‹ › della stessa altezza. Il pannello è agganciato alla card (con la punta che la indica), ha le sei modalità in una riga (due righe da tre su iPhone), un riquadro di scelta della stessa misura per ogni modalità, e non cambia niente finché non si preme **Applica**.
- **Un'azione, un'icona.** Nelle intestazioni la modifica è solo la matita; ciò che si fa in modifica (nuovo conto, ordine, preferiti) sta dentro la modalità modifica. Nella pagina di un conto: Aggiungi, Trasferisci, Bilancio, Preferito.
- **Grafici con valori veri.** Asse con cifre tonde in euro ("2.000 €"), date sotto, e la lettura di giorno e importo passando il mouse o il dito (`src/ui/line-chart.tsx`). La ciambella e le barre si disegnano con una breve animazione (ridotta se il sistema lo chiede).
- **Tastiera su desktop.** Le scorciatoie si mostrano come tasti accanto al pulsante (Invio sul salvataggio, Esc accanto alla chiusura), non in una frase. Esc chiude sempre la card in cima (`useEscape` in `src/ui/overlay.tsx`).
- **Card affiancate della stessa altezza.** Su desktop le card in coppia finiscono alla stessa riga; il contenuto si distribuisce, non lascia buchi.
- **Profilo demo** in una card tratteggiata a parte, in fondo alle Impostazioni: è uno strumento temporaneo, non un'impostazione.

