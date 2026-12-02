# Import 1Money con casi strani

**L’import del CSV misto salva quattro righe e scarta quella con la virgola decimale.** Doppioni, saldi per valuta, categorie omonime e annullamento si comportano come previsto.

## Importo con virgola

La fixture in [audit-one-money.test.mjs](../../../frontend/tests/audit-one-money.test.mjs) usa BOM, terminatori CRLF, una riga vuota interna e movimenti dal 31 gennaio al 1º febbraio 2024. La riga 5 racchiude tra virgolette un importo KWD a tre decimali.

```csv
01.02.2024,Spesa,Conto dinari,Incontro,"1,250",KWD,1.250,KWD,prova,Importo con virgola
```

Per il caso richiesto il valore atteso è `1250` unità minori. L’anteprima restituisce `invalid_amount` nella colonna `IMPORTO`. Il parser accetta `1.250` in KWD e `250.00` in JPY quando i decimali in più sono tutti zero. Il [percorso di migrazione](../PRODUCT_ROADMAP.md#il-percorso-di-migrazione) prevede regole esplicite e fixture per abilitare la virgola decimale. Il test di accettazione misto resta rosso per rendere visibile il limite.

## Doppioni e annullamento

Il test del flusso usa le quattro righe con punto, lasciando vuota la riga 5 così da conservare la numerazione della fixture.

- Le due spese identiche alle righe 2 e 4 vengono salvate entrambe. Il reimport dello stesso file ne salta quattro e aggiunge zero movimenti.
- Un secondo file con una delle spese va in revisione. L’anteprima mostra entrambe le corrispondenze e l’import salva la spesa solo dopo la scelta esplicita.
- Le categorie «Incontro» per entrate e spese hanno identificatori distinti. I saldi dopo il primo import sono −24.690 unità minori KWD, +3.456 OMR e −250 JPY.
- Prima dell’annullamento viene modificata l’entrata OMR alla riga 6. L’anteprima la protegge e mostra delta di +24.690 unità minori KWD e +250 JPY. L’annullamento rimuove tre movimenti e conserva la riga modificata e il movimento del secondo file. Reimportando il primo file si ripristinano solo le tre righe annullate.

Dalla cartella `frontend/` esegui `node --test tests/audit-one-money.test.mjs`.
