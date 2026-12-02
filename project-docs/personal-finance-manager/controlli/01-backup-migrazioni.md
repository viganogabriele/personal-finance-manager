# Backup e migrazioni

Il controllo usa il commit `d0b494e21c26f4ef53b158172542a97fd6cb3743` di `main`.

**Tutti e 16 i backup sintetici si ripristinano e si riesportano con gli stessi valori.** Per ogni versione il test confronta tutte le righe e le colonne con i dati attesi, controlla i saldi e verifica i vincoli SQLite con `PRAGMA foreign_key_check`.

| Versione | Dati esercitati per la prima volta |
| --- | --- |
| 1 | Conto, categoria, movimenti, collegamento, batch e riga di import, riconciliazione |
| 2 | Budget, obiettivo di risparmio e trasferimento associato |
| 3 | Persona, quota e rimborso parziale con trattamento predefinito |
| 4 | Bozza manuale in attesa |
| 5 | Trattamento di rimborso esplicito |
| 6 | Regola esercente |
| 7 | Ricorrenza ed eccezione |
| 8 | Durata e fine dell’abbonamento |
| 9 | Prestito personale collegato alla persona e al movimento di apertura |
| 10 | Icona e colore della categoria |
| 11 | Scadenza di una ricorrenza ordinaria |
| 12 | Categoria archiviata |
| 13 | Preferenza e colore della persona |
| 14 | Tipo, inclusione nel saldo, preferito, ordine, descrizione, icona e colore del conto |
| 15 | Ordine della categoria |
| 16 | Cambio manuale per conto |

I backup storici sono costruiti con i campi del loro formato. Il confronto verifica anche i valori di compatibilità aggiunti al ripristino, tra cui `shared` per i rimborsi precedenti alla v5, categorie attive prima della v12, impostazioni predefinite del conto prima della v14 e ordine categoria zero prima della v15.

## Schema SQLite

- Dopo le migrazioni, tutte le 20 tabelle esportate hanno esattamente le colonne elencate in `backupColumns`. Il confronto usa `pragma_table_info` e ignora l’ordine fisico delle colonne. Per `reference_rates` il backup porta le righe manuali dei conti.
- Le quattro tabelle locali escluse dall’export sono `archive_generation`, `rate_refresh`, `restore_history` e `sync_checkpoint`. Il test confronta anche l’insieme completo delle tabelle SQLite.
- Ho confrontato ogni versione dello schema nella storia principale di `main` dal primo merge che lo contiene (`577a1cb`) fino alla base verificata. Le otto revisioni hanno 9, 13, 15, 16, 17, 18, 19 e 20 migrazioni. Ciascuna mantiene, nello stesso ordine, il testo SQL pubblicato nella revisione precedente. Il test salva l’hash SHA-256 dei 20 blocchi pubblicati e ammette aggiunte in coda.

Dalla cartella `frontend/` esegui `node --test tests/audit-backup.test.mjs`.
