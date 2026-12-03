# Caccia ai bug di funzionamento (V2-13)

Controllo del 3 dicembre 2026 su tutta l'app: registro e saldi, movimenti (modifica, modifica in blocco, filtri, periodi), analisi, categorie, impegni (debiti, rimborsi, abbonamenti, obiettivi), import 1Money, export, backup e ripristino, preferenze e traduzioni, previsione, sincronizzazione, rischi Hermes/iPhone, navigazione e collegamenti. Solo dati sintetici: il CSV di `scripts/demo-data.mjs` sul Web, a 390 e 1280 px, e piccoli registri SQLite creati nei test.

Per ogni bug: prima un test che fallisce, poi la correzione e il test verde. I test sono in [`frontend/tests/functional-bugs.test.mjs`](../../../frontend/tests/functional-bugs.test.mjs). I bug che si vedono solo nell'interfaccia (B01, B10) sono stati riprodotti con Playwright sul Web, prima e dopo la correzione.

## Bug corretti

| Id | Area | Gravità | Bug | Come si riproduceva | Correzione | Test |
| --- | --- | --- | --- | --- | --- | --- |
| B01 | Movimenti, navigazione | Media | Aprendo Movimenti da un collegamento (per esempio «Saldo del mese» o una categoria dell'Analisi) restavano attivi i filtri della visita precedente (categoria, conto, ricerca, giorno). «Azzera filtri» li toglieva, ma al giro dopo i parametri del collegamento li rimettevano. | Analisi → una categoria → indietro → Home → «Saldo del mese»: la lista restava filtrata sulla categoria. | Un collegamento con parametri riparte da filtri puliti; «Azzera filtri» toglie anche i parametri dall'indirizzo. | Playwright (scenari collegamento e azzeramento) |
| B02 | Movimenti, rimborsi | Media | In «quota personale» il totale Entrate toglieva due volte la parte di un accredito che rimborsa una spesa: era più basso di quello dell'Analisi. | Spesa di 60 € con 30 € da rimborsare, accredito di 100 € che ne rimborsa 30: Entrate 40 € invece di 70 €. | `movementTotals` non toglie di nuovo i rimborsi quando i movimenti sono già in quota personale. | B02 |
| B03 | Analisi, Movimenti, Home | Media | La «Valuta principale» scelta in Impostazioni era ignorata: i totali usavano la valuta con più conti. | Due conti in USD e uno in EUR, valuta principale EUR: i totali erano in dollari. | `primaryCurrency` usa la preferenza quando almeno un conto attivo è in quella valuta. | B03 |
| B04 | Budget | Bassa | Modificando un budget, il limite compariva con il punto (`1234.5`) anche in italiano. Per le valute a tre decimali (KWD) il valore non si poteva salvare senza riscriverlo. | Budget di 1,234 KWD → Modifica → Salva: errore di importo. | Il campo usa `amountInput`, lo stesso formato degli altri importi. | B04 |
| B05 | Movimenti, rimborsi | Alta | Una spesa con un rimborso ancora atteso non si poteva eliminare. Anche «Annulla» dopo averla salvata falliva. | Spesa con una quota da rimborsare → Elimina: errore di vincolo, la spesa restava. | Eliminando la spesa si tolgono le quote senza rimborsi ricevuti. Una quota già rimborsata blocca ancora l'eliminazione, come prima. | B05 (×2) |
| B06 | Movimenti, Da rivedere | Alta | Una spesa confermata da «Da rivedere» non si poteva eliminare. | Conferma di un pagamento in attesa → apri il movimento → Elimina: errore di vincolo. | La bozza collegata passa a «scartata» e perde il collegamento al movimento. Il backup resta valido. | B06 |
| B07 | Categorie, Da rivedere | Media | Dopo aver rinominato una categoria, la conferma di un pagamento in attesa ricreava la categoria con il vecchio nome. | Bozza con categoria «Spesa» → rinomina in «Supermercato» → conferma: ricompare «Spesa». | La rinomina aggiorna anche le bozze in attesa, come già faceva l'unione di categorie. | B07 |
| B08 | Conti, Bilancio | Media | «Bilancio» confrontava il saldo della banca con un saldo che contava anche i movimenti con data futura, e creava una rettifica sbagliata. | Stipendio 1.000 €, affitto da 200 € fra una settimana, la banca oggi dice 990 €: rettifica di +190 € invece di −10 €. | Il saldo di confronto conta solo i movimenti fino alla data del bilancio, sia nella schermata sia nell'archivio. | B08 |
| B09 | Movimenti | Bassa | Modificando un movimento senza toccare la nota, le parole con `#` della nota diventavano tag. | Nota «Fattura #12 ristorante» → Modifica → Salva: la nota perde «#12», compare il tag «12». | Se il campo nota non cambia, si salvano nota e tag come erano. | B09 |
| B10 | Home | Media | Il «Saldo totale» della Home contava anche i conti segnati «fuori dal totale», a differenza della schermata Conti. | Conto Risparmi da 900 € fuori dal totale: Home 7.545,46 €, Conti 6.645,46 €. | La Home esclude quei conti dal totale e dal grafico dei 7 giorni. Dopo: Home 6.645,46 € (+ 465 $ in altre valute), uguale a Conti. | Playwright (scenario conti fuori dal totale) |
| B11 | Home, Analisi | Media | «vs mese scorso» confrontava i giorni passati del mese in corso con tutto il mese precedente: a inizio mese segnava sempre un forte calo. | Il 3 dicembre: 3 giorni di dicembre contro 30 giorni di novembre, circa −87 %. | Per il mese in corso si confrontano gli stessi giorni del mese prima (1–3 novembre). Per un mese finito resta il confronto con tutto il mese precedente. | B11 |

Riepilogo: 2 bug di gravità alta, 7 media, 2 bassa.

## Bug trovati e non corretti

| Area | Bug | Perché non è corretto qui |
| --- | --- | --- |
| Preferenze | «Il mese inizia il» viene salvato ma nessuna schermata lo usa: i mesi partono sempre dal giorno 1. | Serve una decisione del proprietario su come chiamare il periodo (per esempio «27 nov – 26 dic») e su cosa cambia in budget, Home, Movimenti e Analisi. È una funzione, non una correzione minima. |
| Archivio, modifica in blocco | Il filtro «Senza categoria» (`category=none`) mostra anche trasferimenti e riconciliazioni. | Impatto basso: nessun collegamento lo usa. La schermata è in lavorazione in V2-12. |
| Dettaglio conto | «Questo mese» nel dettaglio conto e il «Saldo» nella modifica del conto contano anche i movimenti con data futura. | Minore, e coerente con il saldo mostrato nella lista Conti. Va deciso insieme a come mostrare i movimenti programmati. |
| Analisi | Nel confronto delle note («in aumento») si usa ancora tutto il mese precedente. | Conservativo: segnala meno aumenti, non dati sbagliati. |
| Budget | Modificando un budget si può cambiare la categoria senza chiudere il budget sulla categoria vecchia. | Minore. Cambiarlo tocca il flusso dei budget, oltre una correzione minima. |
| Categorie | Rinomina e cambio di stile di una categoria sono due salvataggi separati. Se il secondo fallisce, il primo resta. | Minore: il caso è raro e non perde dati. |
| Movimenti | La ricerca per importo trova solo l'importo scritto nel formato della lingua dell'app (`12,50` in italiano, non `12.50`). | Minore, ed è una scelta di interfaccia più che un errore. |
| Sincronizzazione (iPhone) | `src/features/sync/client.ts` crea un `TextDecoder` quando il modulo viene caricato. | C'è dal 1° dicembre e l'app funziona su iPhone. Lo segnalo solo come punto da verificare su iPhone reale. |
| Backend | Letto solo in parte (`sync-store.ts`), nessun bug trovato. I test di sincronizzazione con Docker non sono stati lanciati. | Docker non è disponibile in locale e la CI è ferma finché le patch Expo non hanno 24 ore. |

## Aree controllate senza bug

Calcolo dei saldi e dei trasferimenti fra valute, importi in unità minori, previsione a 30 giorni e impegni, debiti e abbonamenti, rimborsi (riparto, ricezione), anteprima e colonne dell'import 1Money, export CSV, versioni del backup, unione della sincronizzazione, calcolatrice. Tutte le rotte a 390 px, anche con parametri non validi, si aprono senza crash né pagine «non trovata». I saldi della schermata Conti coincidono con quelli calcolati dal CSV sintetico.
