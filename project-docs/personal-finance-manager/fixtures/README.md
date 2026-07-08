# Import Fixtures

Questa cartella contiene solo dati finti e versionabili.

## File

- `1money-sample-it.csv`: esempio anonimo dell'export CSV italiano di 1Money.

## Schema 1Money CSV osservato

Header:

```text
"DATA","TIPOLOGIA","DAL CONTO","AL CONTO/ALLA CATEGORIA","IMPORTO","VALUTA","IMPORTO 2","VALUTA 2","TAG","NOTE"
```

Significato previsto:

- `DATA`: data movimento, nel formato italiano `dd.MM.yyyy`.
- `TIPOLOGIA`: tipo movimento. Valori osservati/importanti: `Spesa`, `Entrata`, `Trasferimento`.
- `DAL CONTO`: conto principale.
- `AL CONTO/ALLA CATEGORIA`: categoria per spese/entrate, conto destinazione per trasferimenti.
- `IMPORTO`: importo nel conto principale.
- `VALUTA`: valuta dell'importo principale.
- `IMPORTO 2`: importo lato categoria o conto destinazione.
- `VALUTA 2`: valuta dell'importo secondario.
- `TAG`: tag opzionale.
- `NOTE`: nota utente.

## Regole privacy

- Eventuali file reali esportati da 1Money vanno messi in `personal-data/`.
- `personal-data/` e' ignorata da Git.
- Non copiare righe reali da `personal-data/` nei file versionati.
- Se serve un caso limite reale, riprodurlo con nomi, importi, date e note inventati.

## Uso consigliato

Questo file va usato per:

- progettare il parser CSV;
- scrivere test automatici;
- documentare il mapping dati;
- provare il wizard di import senza usare dati personali.

Quando l'importer sara' implementato, conviene aggiungere fixture separate per:

- CSV con separatore `;`;
- CSV con BOM UTF-8;
- righe malformate;
- trasferimenti multi-valuta;
- note con virgole e virgolette;
- righe di riepilogo da ignorare.
