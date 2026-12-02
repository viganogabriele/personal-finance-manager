# Regole della repo

La scansione usa l’albero sintattico TypeScript del codice di Quadra in `frontend/src/`, `frontend/scripts/`, `backend/src/`, `.github/scripts/` e nei file di configurazione JavaScript del frontend. Il controllo sulle traduzioni confronta le chiamate dirette `t(…)` con primo argomento letterale con le chiavi del dizionario inglese. I messaggi costruiti a runtime richiedono un controllo distinto.

| Regola | Occorrenza | Esito |
| --- | --- | --- |
| Importi letti con `normalizeAmountInput` | [wallet-intake.ts:25](../../../frontend/src/features/local-ledger/wallet-intake.ts#L25) | Un `reportedAmount.replace(',', '.')`. Con l’input sintetico inglese `1,234.50` USD si ottiene `1.234.50`. `parseMoney` lo rifiuta e la bozza resta con l’importo da rivedere. Il normalizzatore con lingua inglese produce invece `1234.50`. È un caso condizionato dal formato ricevuto. |
| Accessi `Intl.` in `src/ui/format.ts` | [currency-picker.tsx:20](../../../frontend/src/features/local-ledger/currency-picker.tsx#L20) | Due accessi a `Intl.DisplayNames` sulla stessa riga, uno in `typeof` e uno nel costruttore. Se il metodo è assente, il selettore usa i codici valuta. Su iPhone resta da verificare la disponibilità della ricerca per nome valuta. |
| Voce inglese per le stringhe letterali di `t(…)` | [messages.ts](../../../frontend/src/i18n/messages.ts) | Zero chiavi mancanti. |

I test sulla sostituzione decimale e su `Intl.` falliscono e riportano le posizioni. Il test del dizionario passa.

Dalla cartella `frontend/` esegui `node --test tests/audit-repo-rules.test.mjs`.
