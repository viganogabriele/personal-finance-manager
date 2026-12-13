# Import Fixtures

Questa cartella contiene solo dati finti e versionabili.

## File

- `1money-sample-it.csv`: esempio anonimo dell'export CSV italiano di 1Money.
- [Scontrino demo](scontrino-demo.png): immagine sintetica del Panificio del Parco. Nel profilo demo, scegli **Scontrino** dal menu del **+** e carica il file. Verifica la data del 13 dicembre 2026 e il totale di 6,80 € prima di salvare.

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
- `IMPORTO 2` e `VALUTA 2`: importo e valuta del conto destinazione per un trasferimento. Per spese ed entrate sono dati sorgente secondari. Il saldo del conto principale usa `IMPORTO` e `VALUTA`.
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

## Risultati attesi

La fixture contiene 12 movimenti (7 spese, 2 entrate e 3 trasferimenti). Il file contiene variazioni, senza saldo iniziale. La seguente tabella indica i delta e, se si ipotizza un’apertura a zero, i saldi risultanti.

| Conto | Valuta | Delta |
| --- | --- | ---: |
| Conto Corrente | EUR | +1.948,49 |
| Carta Credito | EUR | −108,30 |
| Risparmi | EUR | −200,00 |
| Contanti | EUR | −2,20 |
| Revolut EUR | EUR | −100,00 |
| Revolut USD | USD | +83,51 |
| Conto Deposito | EUR | +500,00 |

Il trasferimento EUR → USD accredita 108,50 USD. La spesa successiva addebita 24,99 USD. I 22,90 EUR nel secondo importo della spesa rimangono parte della riga sorgente. Il campo `NOTE` dell’ordine online contiene una virgola da preservare.

## Altre fixture da aggiungere con l’importer

- CSV con separatore `;`;
- CSV con BOM UTF-8;
- righe malformate;
- spese intenzionalmente identiche e file con periodi sovrapposti;
- note con virgolette e righe multiple;
- righe di riepilogo da ignorare.

## Casi sintetici per l’acquisizione dei pagamenti

Questi casi descrivono test futuri, separati dalla fixture 1Money. Usare solo alias di carte, esercenti e importi inventati. [Flusso in roadmap](../PRODUCT_ROADMAP.md#pagamenti-da-wallet-e-categorizzazione)

| Evento sintetico | Risultato atteso |
| --- | --- |
| 8,40 € da Panificio Aurora con carta associata | Una bozza con provenienza Wallet. Una regola locale suggerisce Alimentari. Il saldo cambia alla conferma. |
| Riconsegna dello stesso ID d’invocazione dopo il riavvio | Rimane una sola bozza. |
| Stesso addebito anche nel CSV dell’estratto | Possibile abbinamento da verificare. Dopo il collegamento il saldo contiene un solo addebito. |
| Due acquisti distinti con stesso importo ed esercente | Entrambi restano registrabili. |
| Carta sconosciuta, valuta assente o agente indisponibile | Bozza da completare manualmente. I campi sconosciuti rimangono vuoti. |
