# Archivio da 20.000 movimenti

**La conferma dell’import e il ripristino JSON superano un secondo in tutte le misure.** Analisi e Movimenti restano sotto un secondo anche partendo dallo stesso archivio completo.

Il test genera un CSV 1Money con 20.000 movimenti dal 1º gennaio 2020 al 23 giugno 2025, sei conti e tre valute (EUR, KWD, JPY). Il CSV contiene già gli accrediti dei rimborsi. Dopo l’import il test aggiunge, fuori dalla misura, 2.000 quote e 2.000 collegamenti a incassi parziali del giorno successivo. Verifica che il ripristino conservi tutto il JSON e controlla i totali per valuta e le quote personali, restituite e ancora in attesa.

## Tempi osservati

Linux ARM64 (Neoverse-N1), Node 22.23.2 e SQLite 3.51.3 in memoria. Misure per operazione in millisecondi, ottenute con `performance.now()`. La prima colonna viene dalla prova mirata, le altre tre dalla suite completa.

| Operazione | Prova mirata | Suite 1 | Suite 2 | Suite finale |
| --- | ---: | ---: | ---: | ---: |
| Anteprima CSV | 967,4 | 678,8 | 401,1 | 402,9 |
| **Conferma import** | **7.784,4** | **3.863,0** | **6.753,0** | **3.683,8** |
| Export JSON | 451,1 | 274,6 | 257,9 | 224,5 |
| **Ripristino JSON** | **3.628,0** | **2.771,5** | **2.690,9** | **1.898,2** |
| Lettura dello snapshot SQLite | 311,0 | 139,0 | 160,8 | 129,8 |
| Calcoli Analisi | 245,2 | 277,1 | 233,9 | 136,8 |
| Calcoli Movimenti | 170,5 | 139,2 | 102,6 | 73,4 |

- **Import.** L’anteprima e la conferma richiamano i metodi del registro sullo stesso CSV. La conferma comprende una nuova lettura e validazione del file e la scrittura transazionale. La somma delle due fasi va da 4,09 a 8,75 s.
- **Ripristino.** Il metodo del registro valida il JSON, salva il punto di ripristino, scrive i record in un archivio inizializzato e ricalcola i saldi.
- **Analisi.** Il test calcola i totali di giugno 2025 in EUR, le entrate senza rimborsi, la ripartizione per categoria, lo storico di sei mesi e i flussi mensili personali.
- **Movimenti.** Il test cerca su tutto lo storico, ordina, proietta la quota personale e calcola i totali per giorno e valuta. Il test replica la parte di ricerca e raggruppamento che sta nella schermata e usa gli stessi calcoli di dominio per quote e totali.

I tempi coprono il registro e i calcoli in Node. Rendering, IndexedDB, cifratura e prestazioni su iPhone richiedono misure a parte. Il test verifica i risultati contabili e segnala le operazioni sopra soglia come diagnostica, poiché i tempi dipendono dalla macchina e dal carico.

Dalla cartella `frontend/` esegui `node --test tests/audit-large-ledger.test.mjs`.
