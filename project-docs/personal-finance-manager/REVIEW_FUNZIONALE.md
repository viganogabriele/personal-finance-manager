# Revisione funzionale di Quadra

## Verdetto

- Il registro conserva correttamente le due gambe dei giroconti e regge importazione standard, riapertura e ripristino nei casi verificati.
- Il percorso Web ordinario passa su Chromium, dalla creazione di un conto all’inserimento, modifica, duplicazione ed eliminazione dei movimenti.
- Prima dell’uso quotidiano vanno corretti gli importi interpretati con il separatore sbagliato, le modifiche obsolete dopo un ripristino e la modifica delle rate.
- I riepiloghi possono mostrare zero in una valuta diversa da quella filtrata o perdere precisione su importi grandi.
- L’avvio e i flussi nativi richiedono ancora un collaudo con Expo Go su iPhone.

Revisione del ramo `fix/account-create`, PR #6, al commit `1f569e64fe31d0240177d2fcffbee029d1eb3a88`. La consegna è stata riallineata a `dfd3ed89dc99a2ef7d4ba66fe898b004546d34b7`, che ha aggiornato soltanto la configurazione CI e la relativa documentazione. I riferimenti sono quelli consegnati. Le prove hanno usato archivi e CSV sintetici. Le riproduzioni indicate come «codice» derivano dai chiamanti e dalle condizioni citate. Sono state eseguite anche prove mirate con SQLite in memoria e Chromium, oltre ai controlli qui sotto.

| Controllo | Esito |
| --- | --- |
| Da `frontend/`: `pnpm install --frozen-lockfile`, `CI=1 pnpm exec expo install --check`, `CI=1 pnpm exec expo customize tsconfig.json`, `pnpm exec tsc --noEmit` | Passati con Node 22.23.2 e pnpm 11.15.1. |
| Da `frontend/`: `pnpm test`, `pnpm build:web` | 59 test passati. Export statico e preparazione per l’uso offline riusciti. |
| Dalla radice: `QUADRA_PLAYWRIGHT_PATH=<installazione>/node_modules/playwright node .github/scripts/test-web-release.cjs chromium` | Passato, con dati sintetici e cambi simulati. |
| Da `frontend/`: `scripts/screenshots.cjs` per `/movements,/analysis,/movement` | Sei catture Web sintetiche a 390 e 1280 px. |

## Ordine consigliato di correzione

1. **F-01** — Importi localizzati alterati.
2. **F-02** — Un editor aperto può sovrascrivere i dati ripristinati.
3. **F-03** — Modificare una rata aggira il limite del debito.
4. **F-04** — Riepiloghi inesatti oltre il limite numerico.
5. **F-05** — Il filtro conto mostra un totale in un’altra valuta.
6. **F-06** — Patrimonio in Conti senza conversione.
7. **F-07** — Asse dei grafici con scala errata per JPY e KWD.
8. **F-08** — Subtotale del giorno che cambia al variare delle righe montate.
9. **F-09** — Import con conti omonimi bloccato e conti archiviati riutilizzati.
10. **F-10** — Associazione colonne assente su iPhone.
11. **F-11** — Dati obsoleti passando da una scheda Web all’altra.
12. **F-12** — Filtri mobile incompleti e valuta nascosta.
13. **F-13** — Copia budget con salvataggi parziali.
14. **F-14** — Una ricorrenza ordinaria errata non si può correggere all’origine.
15. **F-15** — Consultazione dello storico lungo.
16. **F-16** — Test Web verdi con copertura disomogenea.
17. **F-17** — Etichette italiane in modalità inglese.
18. **F-18** — Percorsi e istruzioni operative da riallineare.
19. **F-19** — Codice senza chiamanti e percorsi paralleli.

## Schede dei problemi

### F-01 — Il punto o la virgola possono moltiplicare l’importo per 100 · CRITICO

- **Dove** — `frontend/src/ui/format.ts:106–110`, `frontend/src/app/movement.tsx:212–235`. Chiamanti del normalizzatore in `frontend/src/app/account.tsx:268–270`, `frontend/src/features/insights/analysis-screen.tsx:253–265`, `frontend/src/app/debts.tsx:68–73` e `frontend/src/app/subscriptions.tsx:107–119`.
- **Cosa succede** — In italiano, digitare o incollare `12.50` salva 1.250,00 EUR. In inglese, `12,50` produce lo stesso risultato. Quadra dovrebbe interpretare il separatore se il significato è univoco oppure chiedere un input valido prima di scrivere. Peraltro previsione, riconciliazione in Archivio, bozze, rimborsi e controvalore dei debiti usano ancora la sostituzione diretta della virgola, che applica altre regole.
- **Riproduzione** — Verificato con `parseMoney(normalizeAmountInput('12.50', 'it'), 'EUR')`, che restituisce `125000` unità minori. Sul Web desktop crea una spesa EUR e incolla `12.50` nel campo Importo con la lingua italiana. Su iPhone usa un campo con tastiera di sistema, ad esempio un limite budget, e incolla lo stesso testo.
- **Causa e correzione suggerita** — I separatori delle migliaia vengono cancellati senza controllare i gruppi, e l’inserimento rapido ha una seconda implementazione. Usare un solo parser di input, validare raggruppamento e precisione, dichiarare il formato ammesso nel campo e mostrare un errore per valori ambigui. Controllare anche il limite: il tastierino a `movement.tsx:197–208` impedisce oltre 11 cifre mentre lo stesso editor desktop può salvare valori esatti più lunghi.
- **Verifica** — Provare in IT/EN `12.50`, `12,50`, `1.234,50`, `1,234.50`, un raggruppamento invalido, JPY a 0 e KWD a 3 decimali. Verificare l’importo nel registro dopo il salvataggio, includendo il secondo campo di un trasferimento multivaluta.
- **Dipendenze** — Nessuna.

### F-02 — Un editor aperto prima del ripristino può sovrascrivere il backup · CRITICO

- **Dove** — `frontend/src/features/local-ledger/archive.ts:401–405,445–455,463–475,977–983,1020–1029`, `frontend/src/features/local-ledger/backup.ts:128–135`, `frontend/src/app/movement.tsx:90–101`.
- **Cosa succede** — Se il backup contiene lo stesso ID e la stessa revisione numerica ma un contenuto diverso, il modulo vecchio può modificare o eliminare il movimento appena ripristinato. Il ripristino dovrebbe invalidare i moduli aperti sullo stato precedente.
- **Riproduzione** — Verificata con due archivi SQLite sintetici. Parti dalla stessa spesa in due profili isolati. Cambia la nota una volta per profilo usando due valori diversi, così entrambi hanno revisione 1. Nel profilo A apri l’editor in una scheda, ripristina in un’altra il backup del profilo B, poi dall’editor vecchio salva una terza nota. La scrittura passa. Con l’API la prova è `restoreBackup(copiaB)` seguito da `saveMovement(vecchiaBozza, tag, categoria, 1)`.
- **Causa e correzione suggerita** — Il ripristino reinserisce le revisioni dal file e l’editor confronta solo quella del movimento. Aggiungere una generazione dell’archivio o un identificatore di versione confrontato dentro la transazione anche per eliminazione e modifica in blocco. L’eventuale aggiornamento tra tab migliora la visibilità ma non sostituisce il controllo.
- **Verifica** — Ripetere la prova con Salva, Elimina e metadati in blocco. I tre tentativi con dati obsoleti devono chiedere di riaprire, lasciando intatta la copia ripristinata.
- **Dipendenze** — Nessuna.

### F-03 — Una rata modificata dal registro può superare il debito · CRITICO

- **Dove** — `frontend/src/features/local-ledger/archive.ts:401–459,724–745`, `frontend/src/app/debts.tsx:137–161`.
- **Cosa succede** — Il flusso Da pagare rifiuta una rata superiore al residuo. Lo stesso movimento, modificato dal registro come giroconto ordinario, può portare il debito in positivo. Il vincolo dovrebbe valere anche aggiornando la rata.
- **Riproduzione** — Verificata in SQLite. Crea un debito di 100 EUR e registra una rata di 40 EUR dal conto di cassa. Apri la rata da Movimenti e sostituisci 40 con 150. `saveMovement` accetta la modifica e il conto del debito finisce a +50 EUR, rendendo visibile «Saldo eccedente».
- **Causa e correzione suggerita** — `recordLoanSettlement` verifica il residuo. `saveMovement` protegge il movimento di apertura ma non le rate successive. Preservare il legame della rata con il prestito oppure applicare una validazione condivisa che escluda la vecchia rata dal calcolo. Definire anche il comportamento per duplicazione e giroconti manuali verso il conto del prestito.
- **Verifica** — Con debito 100 e rata 40, provare modifica a 50, a 100 e a 150. Le prime due devono lasciare 50 e 0 di residuo. La terza deve essere rifiutata con entrambe le gambe intatte. Ripetere in due valute e per un prestito concesso.
- **Dipendenze** — Nessuna.

### F-04 — I riepiloghi perdono centesimi o mostrano falsi zeri · CRITICO

- **Dove** — `frontend/src/features/insights/summary.ts:32–65,70–84,88–102`, `frontend/src/features/insights/movements-screen.tsx:88–107`, `frontend/src/features/insights/analysis-screen.tsx:142–149`, `frontend/src/app/(tabs)/index.tsx:98–108`, `frontend/src/app/(tabs)/accounts.tsx:149–166`.
- **Cosa succede** — Saldi per conto corretti possono convivere con un netto mensile inesatto. Se il flusso personale è fuori limite, Analisi lo trasforma in lista vuota e i budget risultano inutilizzati. Home trasforma un errore di aggregazione per valuta in un saldo principale zero. Quadra dovrebbe mantenere il calcolo esatto e rendere esplicito quando non può rappresentare il risultato.
- **Riproduzione** — Verificata in SQLite e con le funzioni di riepilogo. Nello stesso giorno registra sul conto A una spesa e un’entrata da 90.071.992.547.409,91 EUR e sul B una spesa da 0,02 EUR. I conti totalizzano −0,02 EUR mentre `flowTotals` dà −0,01 EUR. `cashFlow` solleva «Minor units must be a safe integer», intercettato da Analisi come lista vuota.
- **Causa e correzione suggerita** — Le aggregazioni della UI sommano `number`, mentre il dominio usa `bigint` e controlla la conversione finale. Riutilizzare aggregazioni esatte anche per il netto e distinguere indisponibilità da zero. Calcolare separatamente le valute affinché un totale fuori limite non nasconda gli altri.
- **Verifica** — Ripetere il caso con un budget EUR e un conto USD valido. Il netto deve essere −0,02 EUR. Ogni lordo oltre capacità deve essere esatto o indicato come fuori limite, e budget e conti non devono mostrare zeri fittizi.
- **Dipendenze** — Nessuna.

### F-05 — Il filtro per un conto estero mostra 0 EUR · CRITICO

- **Dove** — `frontend/src/features/insights/movements-screen.tsx:68–95,114–121,131–135`, `frontend/src/features/insights/summary.ts:17–25`, `frontend/src/features/insights/rows.tsx:52–61`.
- **Cosa succede** — Il chip conto restringe le righe ma non il totale per valuta. Con EUR come valuta principale, il filtro Dollari può mostrare una spesa di −5,00 USD e contemporaneamente Uscite e Netto a 0 EUR. Anche nello storico del conto destinatario di un giroconto, la riga mostra solo la valuta e l’importo di partenza.
- **Riproduzione** — Confermato in Chromium desktop con un conto EUR, un conto USD e una spesa da 5 USD. In Movimenti seleziona il conto USD. Per il giroconto registra 100 EUR → 110 USD e apri il conto USD. La riga riusa `MovementRow` senza il contesto del conto e mostra 100 EUR.
- **Causa e correzione suggerita** — `summaryCurrency` ignora il conto filtrato e `MovementRow` mostra sempre `fromAmount`. Mostrare il riepilogo nella valuta del conto o totali distinti per valute presenti. Nello storico di un conto mostrare la sua gamba con segno e valuta, nelle liste generali rendere leggibili entrambe le gambe.
- **Verifica** — Il filtro deve mostrare Uscite 5 USD e Netto −5 USD. Il giroconto deve mostrare +110 USD nel conto destinatario e −100 EUR in quello sorgente, restando escluso dai totali di entrate/spese.
- **Dipendenze** — F-04 per le aggregazioni dei totali.

### F-06 — Il patrimonio in Conti ignora i cambi disponibili · IMPORTANTE

- **Dove** — `frontend/src/app/(tabs)/accounts.tsx:149–174`, `frontend/src/app/plan.tsx:37,99–105,211–223`, `frontend/src/domain/ledger/planning.ts:97–116`, `project-docs/personal-finance-manager/PIANO_IMPLEMENTAZIONE.md:68`.
- **Cosa succede** — La cifra principale sotto Patrimonio netto riguarda solo la valuta con più conti. Le altre appaiono come valori separati e la valuta scelta in Obiettivi e valute vale solo per quella schermata. L’accettazione P1.9 richiede un totale convertito con fonte visibile.
- **Riproduzione** — Da codice. Crea saldi 100 EUR e 110 USD. Con un cambio sintetico di 1 EUR = 1,10 USD, Obiettivi e valute mostra 200 EUR. Conti continua a mostrare 100 EUR come cifra principale e 110 USD a parte.
- **Causa e correzione suggerita** — La schermata Conti legge solo lo snapshot dei movimenti e ricalcola il patrimonio in locale. Leggere le quotazioni salvate e riusare `referenceTotal`; mantenere i saldi originali e indicare quando manca un tasso.
- **Verifica** — Con il cambio dell’esempio, controllare 200 EUR e la fonte/data nella schermata Conti. In un profilo senza cambi, controllare che le valute originali siano leggibili e lo stato del totale sia esplicito.
- **Dipendenze** — F-04 per i limiti numerici.

### F-07 — L’asse dei grafici usa sempre due decimali · IMPORTANTE

- **Dove** — `frontend/src/app/(tabs)/index.tsx:168–175`, `frontend/src/features/insights/analysis-screen.tsx:209–213`, `frontend/src/ui/charts.tsx:95–110`.
- **Cosa succede** — I punti sono in unità minori, ma l’asse divide sempre per 100. Un valore di 1.000 JPY corrisponde a 10 sull’asse e uno di 1,000 KWD a 10. Gli importi delle card mantengono la precisione della valuta.
- **Riproduzione** — Da codice. Rendi JPY la valuta principale e registra una sola spesa di 1.000 JPY. Confronta la scala del Flusso di cassa con la card Uscite. Ripeti in Analisi scegliendo KWD e registrando 1,000 KWD.
- **Causa e correzione suggerita** — Sostituire il divisore fisso con `10 ** currencyDecimals[currency]` in entrambi i grafici e assicurarsi che l’asse identifichi la valuta usata.
- **Verifica** — Verificare valori massimi e intermedi per EUR, JPY e KWD su entrambi i grafici.
- **Dipendenze** — Nessuna.

### F-08 — «Mostra altri» altera il totale del giorno · IMPORTANTE

- **Dove** — `frontend/src/features/insights/movements-screen.tsx:21,88–107,150–160`.
- **Cosa succede** — Il totale accanto alla data dipende dalla pagina visibile quando la pagina taglia quel giorno. La cifra dovrebbe rappresentare tutte le righe del giorno che rispettano i filtri.
- **Riproduzione** — Confermato in Chromium. Importa 155 spese EUR da 1 EUR più una spesa USD con la stessa data; nella vista EUR il giorno passa da −149,00 EUR a −155,00 EUR cliccando Mostra altri. Con 155 sole spese EUR il codice produce −150,00 e poi −155,00 EUR.
- **Causa e correzione suggerita** — Il raggruppamento e la somma nascono dopo `slice(0, limit)`. Aggregare prima sul risultato filtrato e limitare o virtualizzare solo la visualizzazione delle righe.
- **Verifica** — Salvare più di 150 righe nello stesso giorno e cambiare pagina e filtri. A filtri invariati il totale del giorno deve restare identico.
- **Dipendenze** — F-04 e F-05 per unità e valuta del totale.

### F-09 — Importazione ambigua senza risoluzione e riuso silenzioso di conti archiviati · IMPORTANTE

- **Dove** — `frontend/src/features/local-ledger/archive.ts:152–154,252–255,545–562`, `frontend/src/features/import-one-money/preview.ts:157–191`, `frontend/src/app/import.tsx:281–311`.
- **Cosa succede** — Con due conti omonimi nella stessa valuta il CSV resta «da verificare». L’interfaccia elenca il problema senza far scegliere il conto. Archiviare uno dei due non sblocca la riga. Se l’unico omonimo è archiviato, viene invece scelto e aggiornato senza un avviso specifico.
- **Riproduzione** — Confermata a livello archivio per l’ambiguità. Crea due conti EUR chiamati «Conto» e importa una riga di spesa di quel conto. Archivia uno e riapri la stessa anteprima: rimane in revisione. Con un solo conto archiviato, l’indice di importazione lo tratta come conto esistente e la conferma usa il suo ID.
- **Causa e correzione suggerita** — I candidati sono indicizzati per nome e valuta, ignorando lo stato archiviato. Esporre la scelta esplicita per gli omonimi e richiedere conferma per riusare o riattivare un conto archiviato. Rivalidare la scelta nella transazione di conferma.
- **Verifica** — Importare una riga con due candidati, con uno solo attivo e con uno solo archiviato. Controllare il saldo del conto scelto e l’esito di reimportazione e annullamento.
- **Dipendenze** — Nessuna.

### F-10 — I CSV con colonne riordinate si possono recuperare solo sul Web · IMPORTANTE

- **Dove** — `frontend/src/app/import.tsx:101–109`, `frontend/src/features/import-one-money/csv-mapping-form.tsx:3–7`, `frontend/src/features/import-one-money/csv-mapping-form.web.tsx:24–68`, `frontend/README.md:39`.
- **Cosa succede** — Il Web offre «Associa le colonne CSV». Su iPhone viene mostrato solo l’errore di intestazione, anche quando il file ha tutte le colonne necessarie.
- **Riproduzione** — Da codice. Duplica la fixture, scambia le colonne DATA e TIPOLOGIA nell’intestazione e in tutte le righe. Apri il file su entrambe le piattaforme. Il ramo che prepara la mappatura richiede `Platform.OS === 'web'` e il componente nativo restituisce `null`.
- **Causa e correzione suggerita** — L’interfaccia di associazione usa controlli DOM e ha un sostituto nativo vuoto. Riutilizzare il modello di mappatura con controlli Expo compatibili; indicare nel README la disponibilità effettiva fino alla parità.
- **Verifica** — Associare le colonne della fixture riordinata su iPhone e Web, vedere 12 movimenti e 7 conti in archivio vuoto, importare 12 e reimportare 0.
- **Dipendenze** — Nessuna.

### F-11 — Passare a una scheda Web già aperta lascia i dati vecchi · IMPORTANTE

- **Dove** — `frontend/src/features/local-ledger/use-local-snapshot.ts:19–42`, `frontend/src/features/local-ledger/indexed-archive-db.ts:31–48,69–87`, `frontend/src/app/(tabs)/accounts.tsx:62–72`.
- **Cosa succede** — Il salvataggio è persistito e protetto da conflitti di scrittura. La pagina già aperta continua però a mostrare il vecchio archivio quando l’utente torna alla scheda del browser.
- **Riproduzione** — Confermata in Chromium desktop. Apri Conti in due schede della stessa origine e profilo. Nella prima crea «Seconda scheda». Torna alla seconda: il conto è assente. Ricaricandola, appare subito.
- **Causa e correzione suggerita** — La rilettura avviene al focus della rotta o dopo eventi sync. Un cambio di scheda del browser non produce un nuovo focus della rotta. Pubblicare una notifica dopo il commit IndexedDB e ricontrollare la revisione su `visibilitychange` o al focus della finestra. Per gli editor aperti preservare le bozze e mostrare un conflitto.
- **Verifica** — Ripetere con creazione conto, modifica movimento e ripristino. La seconda scheda deve aggiornarsi senza ricarica, e la sostituzione dell’archivio deve invalidare le scritture obsolete.
- **Dipendenze** — F-02 per gli editor aperti.

### F-12 — Su mobile il filtro categoria si può togliere, ma non scegliere · IMPORTANTE

- **Dove** — `frontend/src/features/insights/movements-screen.tsx:49–64,75–85,131–140,191–199,209–226`, `frontend/src/features/insights/analysis-screen.tsx:125–132`.
- **Cosa succede** — Nella lista mobile il selettore di categoria non viene montato. Compare solo il chip per togliere una categoria ricevuta da Analisi. Una valuta ricevuta nei parametri continua a limitare le righe senza chip o comando mobile per azzerarla.
- **Riproduzione** — Da codice e catture Web a 390 px. Registra spese in due categorie e in EUR e USD. Entra direttamente in Movimenti e prova a scegliere la categoria. Da Analisi scegli USD e apri una categoria, poi rimuovi il chip categoria: le spese EUR restano escluse e il filtro valuta è invisibile.
- **Causa e correzione suggerita** — La colonna desktop monta i chip categoria e Azzera filtri. Il ramo mobile non li monta, e nessuno dei due presenta direttamente un controllo valuta. Rendere selezionabili e visibili categoria e valuta, con un azzeramento e reset coerenti quando cambia il tipo.
- **Verifica** — A 390 px e in Expo Go scegliere categoria e valuta direttamente, entrare da Analisi con entrambe valorizzate e rimuoverle separatamente. Ripetere su desktop senza perdere i filtri passati dai link.
- **Dipendenze** — F-05 per il significato del riepilogo.

### F-13 — La copia dei budget può restare a metà · IMPORTANTE

- **Dove** — `frontend/src/features/insights/analysis-screen.tsx:161–174,199–201`, `frontend/src/features/local-ledger/archive.ts:840–859`.
- **Cosa succede** — Copia i budget salva un limite alla volta. Se una scrittura intermedia fallisce, le precedenti restano committate, l’handler non mostra un errore e non rilegge l’elenco. Dopo ricarica, la presenza del primo limite nasconde il pulsante di copia. Anche Rimuovi non comunica un eventuale errore di scrittura.
- **Riproduzione** — Da codice. Prepara due budget nel mese precedente e lascia vuoto il successivo. In un test di integrazione fai fallire la seconda scrittura, per esempio eliminando in un’altra scheda una categoria appena dopo aver cancellato il suo budget sorgente, quando la prima scheda ha ancora l’elenco precedente. La prima scrittura può già aver completato il suo commit.
- **Causa e correzione suggerita** — Ogni iterazione chiama il metodo atomico per un singolo budget. Introdurre un’operazione di copia atomica per l’intero insieme e far mostrare un errore recuperabile alla schermata, con stato occupato per copia e rimozione.
- **Verifica** — Iniettare un errore sulla seconda scrittura. Dopo il fallimento il mese deve restare vuoto e il pulsante deve consentire un nuovo tentativo. Senza errore, verificare due limiti e nessun duplicato dopo un doppio tocco.
- **Dipendenze** — Nessuna.

### F-14 — Una scadenza ordinaria creata per errore continua a ripetersi · IMPORTANTE

- **Dove** — `frontend/src/app/forecast.tsx:209–237,240–276`, `frontend/src/features/local-ledger/archive.ts:191–219,224–248`, `frontend/src/domain/ledger/forecast.ts:61–64`.
- **Cosa succede** — Dopo la creazione di una scadenza mensile ordinaria, il calendario permette di cambiare o saltare solo la singola occorrenza. Un importo, un conto o una frequenza selezionati per errore continuano a produrre scadenze nei mesi futuri. L’azione Concludi abbonamento funziona solo per gli abbonamenti.
- **Riproduzione** — Da codice. Crea in Calendario una scadenza mensile sintetica da 400 EUR. Salta la prima occorrenza e vai a «30 giorni successivi» fino alla seconda. La stessa regola è ancora attiva.
- **Causa e correzione suggerita** — La schermata crea una regola e poi modifica solo `occurrence_exceptions`; il dominio riserva il termine agli abbonamenti. Dare un modo per chiudere una ricorrenza ordinaria errata o correggerne le occorrenze future conservando quelle già collegate. La previsione deve aggiornarsi con la stessa regola del calendario.
- **Verifica** — Collega la prima occorrenza a una spesa, termina la ricorrenza, poi controlla che la prima spesa resti nel registro e che le scadenze successive spariscano da calendario, Home e previsione.
- **Dipendenze** — Nessuna. Il perimetro P1 richiede una decisione sulla correzione prima di estendere il modello della previsione.

### F-15 — Lo storico lungo monta progressivamente tutte le righe · IMPORTANTE

- **Dove** — `frontend/src/features/insights/movements-screen.tsx:21,68–107,142–160`, `frontend/src/app/account.tsx:177–192`, `frontend/src/ui/components.tsx:39–66`, `frontend/src/features/local-ledger/use-local-snapshot.ts:19–42`, `frontend/src/features/local-ledger/archive.ts:157–177,458–459,821–822,1034–1036`, `frontend/src/features/local-ledger/indexed-archive-db.ts:69–83`, `frontend/src/app/(tabs)/accounts.tsx:124–130`.
- **Cosa succede** — Movimenti e dettaglio conto paginano a vista in una `ScrollView`, tenendo montate tutte le righe già aperte. Ogni focus rilegge tutto lo storico, e l’adattatore Web riapre il database in memoria da IndexedDB. Il salvataggio rapido rilegge tutti i movimenti per saldi e di nuovo per rimborsi. Conti esegue un filtro dello storico per ogni conto.
- **Riproduzione** — Confermata in Chromium desktop con un CSV di 5.000 spese sintetiche EUR nello stesso giorno e una riga USD. Dopo 33 clic su Mostra altri, le 5.000 spese sono tutte presenti come link simultaneamente. La prova locale ha impiegato circa 14 secondi per la sequenza di clic e aggiornamenti. Il dato misura la prova su questa macchina, senza stime per iPhone.
- **Causa e correzione suggerita** — Applicare virtualizzazione come in Archivio, mantenere una cache di lettura coerente con la revisione e creare indici in memoria per conto, categoria e giorno. Profilare separatamente scritture e letture prima di sostituire i controlli di integrità.
- **Verifica** — Caricare 5.000 movimenti, cercare il primo e l’ultimo, cambiare conto e salvare una spesa. Misurare righe contemporaneamente montate, letture complete al cambio di tab e durata di salvataggio prima e dopo. Controllare che ricerca, totali e revisione tra tab conservino il comportamento.
- **Dipendenze** — F-08 per il totale statistico, F-11 prima di introdurre una cache condivisa.

### F-16 — Il Web end-to-end copre i casi felici e può perdere eccezioni · MINORE

- **Dove** — `.github/scripts/test-web-release.cjs:38–55,165–185,205–266,327–383`, `frontend/tests/format.test.mjs:25–38`, `frontend/tests/local-ledger.test.mjs:26–38`.
- **Cosa succede** — L’asserzione `errors` riguarda solo il primo contesto a 390 px. Eccezioni JS nei contesti lingua e archivio pulito possono sfuggire se le attese DOM continuano a passare. Il test copre le azioni principali sulla larghezza predefinita del browser nel contesto pulito, e simula l’assenza di funzioni Intl in Node, con poca copertura per gli stessi flussi a 390 px e senza esecuzione Hermes. Import concorrente, reimportazione e crittografia sono già coperti. Le etichette del test Chromium sono risultate raggiungibili.
- **Riproduzione** — Da codice. Confronta la registrazione di `pageerror` nel primo contesto con la creazione dei due successivi. La suite attuale è passata anche in presenza dei casi F-01, F-03, F-05 e F-08, che richiedono dati diversi.
- **Causa e correzione suggerita** — Raccogliere e asserire le eccezioni in tutti i contesti. Per i casi di regressione riusare i test di dominio e Chromium con importi localizzati, valute a precisione diversa, budget multivaluta e ripristino con editor aperto. Conservare una prova manuale Expo Go per ciò che dipende dall’ambiente nativo.
- **Verifica** — Eseguire `pnpm test` e `node .github/scripts/test-web-release.cjs chromium` con Playwright configurato, controllando che ciascun contesto asserisca l’assenza di eccezioni. Verificare che un errore volutamente simulato in ciascun contesto faccia fallire il test.
- **Dipendenze** — Nessuna. Aggiungere i casi funzionali specifici insieme alle relative correzioni.

### F-17 — Alcune etichette restano italiane con English · MINORE

- **Dove** — `frontend/src/app/account.tsx:250`, `frontend/src/ui/components.tsx:79`, `frontend/src/app/forecast.tsx:275`, `frontend/src/app/reimbursements.tsx:286`, `frontend/src/i18n/messages.ts:451–452,646,734–736`.
- **Cosa succede** — «Saldo dichiarato · EUR» rimane in italiano. VoiceOver riceve «Indietro» per il pulsante condiviso. Nelle liste di collegamento, i movimenti senza nota usano «Movimento» o «Spesa» come testo italiano dentro un messaggio altrimenti inglese.
- **Riproduzione** — Controllo statico delle chiavi letterali di `t` con TypeScript e lettura dei chiamanti. Imposta English, apri un conto e la riconciliazione. Poi prova il pulsante di ritorno con VoiceOver e il collegamento di un movimento senza nota in Calendario.
- **Causa e correzione suggerita** — Manca la chiave esatta `Saldo dichiarato · {0}` e alcune etichette saltano `t`. Aggiungere le chiavi e tradurre solo il testo dell’interfaccia, mantenendo intatti note e nomi inseriti.
- **Verifica** — Cercare le stringhe in inglese nelle stesse schermate e controllare che anagrafica, nota e nome del conto conservino il testo salvato.
- **Dipendenze** — Nessuna.

### F-18 — Il piano e i comandi puntano a stati o percorsi diversi dal ramo · MINORE

- **Dove** — `AGENTS.md:39–59`, `frontend/README.md:29–42,60,74`, `project-docs/personal-finance-manager/PIANO_IMPLEMENTAZIONE.md:40–51,68`, `frontend/src/features/local-ledger/schema.ts:1–191`, `frontend/src/features/local-ledger/backup.ts:39–41`.
- **Cosa succede** — I percorsi di schermata nel README e nella coda omettono `src/` quando letti come percorsi da `frontend/`. La prima voce aperta del piano descrive già parte del codice presente: Import ha File, Anteprima ed Esito e mostra totali per conto. Il README attribuisce l’associazione CSV a tutte le piattaforme e chiama «Oggi» la Home. AGENTS dà il comando end-to-end senza specificare il percorso di Playwright per l’installazione temporanea, e cita `test-sync-web.mjs` senza directory. Lo schema SQLite ha 13 migrazioni. Versione 10 è il formato JSON del backup.
- **Riproduzione** — Eseguire lo script Web dalla radice con Playwright installato solo in una directory temporanea. La risoluzione di `require('playwright')` richiede `QUADRA_PLAYWRIGHT_PATH` come descritto in RILASCIO. Verificare i percorsi con `git ls-files frontend/src/app .github/scripts` e la versione con `PRAGMA user_version` dopo `LedgerArchive.initialize()`. I link Markdown locali, gli ancoraggi citati e le pagine Expo collegate sono stati risolti.
- **Causa e correzione suggerita** — Allineare guida e coda ai percorsi effettivi. Indicare cosa resta da accettare per Import, distinguere le due versioni e chiarire il requisito Playwright. I comandi per Expo Go, EAS e release sono stati confrontati con documentazione e configurazione pertinente, con esecuzione limitata ai controlli Web indicati sopra.
- **Verifica** — Da un checkout pulito seguire la sequenza del README, poi eseguire export, screenshot ed end-to-end con Playwright temporaneo. Aprire i percorsi della coda senza interpretazioni aggiuntive e verificare la dicitura delle azioni dal menu.
- **Dipendenze** — F-10 per descrivere le piattaforme supportate dall’associazione CSV.

### F-19 — Rami e componenti senza chiamanti rendono ambigue le modifiche · MINORE

- **Dove** — `frontend/src/app/archive.tsx:52–59,119–122,210–215,569–572`, `frontend/src/app/(tabs)/movements.tsx:1–2`, `frontend/src/features/local-ledger/dashboard-controls.tsx`, `frontend/src/features/insights/rows.tsx:72–74`, `frontend/src/features/insights/summary.ts:105–109`, `frontend/src/components/hint-row.tsx:14`, `frontend/src/components/web-badge.tsx:11`.
- **Cosa succede** — La tab Movimenti usa `MovementsScreen` mentre Archivio conserva ancora una modalità `movementsOnly` che nessuna rotta usa. Ci sono inoltre componenti del template e utilità senza referenze. Una correzione al ramo sbagliato può superare i controlli senza cambiare la funzione che l’utente usa.
- **Riproduzione** — Verificare con `rg -n 'ArchiveScreen|movementsOnly|dashboard-controls|HintRow|WebBadge|signedAmount|Muted' frontend/src frontend/tests`. Seguendo la rotta `/movements` si arriva all’implementazione Insights. Seguendo `/archive` si usa la modalità Archivio.
- **Causa e correzione suggerita** — Rimuovere i rami e gli export senza chiamanti dopo aver verificato le importazioni risolte da Metro. Conservare la modifica in blocco e la riconciliazione di Archivio. Condividere solo la logica di ricerca e aggregazione effettivamente comune.
- **Verifica** — Eseguire `tsc`, i test, l’export e il Chromium end-to-end. Controllare direttamente `/movements`, `/archive` e un link al dettaglio conto.
- **Dipendenze** — Nessuna.

## Da verificare su iPhone vero

Usa un archivio di prova separato con soli conti e file sintetici. Avvia da `frontend/` con `pnpm exec expo start --go` e apri il QR in Expo Go compatibile con SDK 58. Esegui i seguenti passaggi con build JavaScript della stessa revisione.

1. Apri a freddo e tocca Home, Movimenti, Analisi e Conti, poi il pulsante +. In Home, apri Impostazioni con l’ingranaggio. Le quattro tab e il pulsante devono funzionare e il render degli importi deve proseguire senza eccezioni.
2. Crea «EUR prova», «JPY prova» e «KWD prova» dal pulsante in Conti, cercando i codici valuta. Registra entrata 100,00 EUR, spesa 12,50 EUR e giroconto 10,00 EUR → 1.600 JPY. I saldi attesi sono 77,50 EUR, 1.600 JPY e 0,000 KWD. Prova doppio tocco su Salva e verifica un solo movimento. Poi registra 1,234 KWD e verifica tre decimali. L’opzione di ricerca per codice deve funzionare anche senza `Intl.DisplayNames`.
3. Apri una spesa dallo storico del conto e da Movimenti, modifica la nota, duplica ed elimina la copia. Controlla che l’originale resti e che il saldo si aggiorni al ritorno. Prova + con tastiera aperta su nota, nome conto e importo ricevuto. Tutti i campi e Salva devono restare raggiungibili. Con VoiceOver e testo ingrandito verifica che data, conto e importo siano leggibili.
4. Appena dopo la mezzanotte locale, crea due spese con Oggi e Ieri. Muoviti tra due mesi nel calendario, includendo il passaggio 31 gennaio → febbraio. Quadra deve salvare il giorno locale; una ricorrenza iniziata al 31 deve cadere l’ultimo giorno di febbraio e tornare al 31 a marzo. Cambia lingua e verifica la persistenza alla riapertura.
5. Con archivio vuoto, apri la fixture 1Money originale da File, annulla una prima selezione e riprova. Attesi 12 movimenti e 7 conti, poi 0 al reimport. Da Backup, export e riconciliazione annulla il gruppo importato e ricontrolla saldi e righe ammesse all’annullamento.
6. Esporta un backup cifrato di prova e salvalo in File. Aprilo attraverso «Apri backup JSON», prova una password sintetica errata, poi quella esatta. Verifica contatori, conferma in una copia di prova pulita e confronta i saldi. Riapri in modalità aereo con il progetto già caricato e controlla che i dati locali siano ancora disponibili.
7. Registra una spesa lorda da 60 EUR, una quota condivisa di 40 EUR e un rimborso di 25 EUR. Attesi 15 EUR residui e 20 EUR di costo personale usato dal budget. Registra un debito da 100 EUR e paga 40 EUR. Attesi 60 EUR residui e un giroconto nel registro.
8. Aggiungi un abbonamento con rinnovo domani, poi aprilo da Prossimi pagamenti. Abilita i promemoria locali se il dispositivo di prova lo consente. Verifica il permesso o un errore comprensibile, la scadenza visibile senza notifiche e l’assenza di blocchi all’avvio. Dopo aver concluso l’abbonamento il rinnovo deve sparire e il registro deve restare invariato.

Fonti per il controllo iPhone. Il router e i moduli usati per archivio, file e cifratura hanno supporto dichiarato per Expo Go. La documentazione distingue i promemoria locali dalle notifiche remote e indica che App Intents richiede una build nativa. Il lockfile include Expo 58.1.0, Router 58.0.33 e React Native 0.88.1. [Expo SDK 58](https://docs.expo.dev/versions/v58.0.0/) · [Router](https://docs.expo.dev/versions/v58.0.0/sdk/router/) · [SQLite](https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/) · [Crypto](https://docs.expo.dev/versions/v58.0.0/sdk/crypto/) · [DocumentPicker](https://docs.expo.dev/versions/v58.0.0/sdk/document-picker/) · [FileSystem](https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/) · [Sharing](https://docs.expo.dev/versions/v58.0.0/sdk/sharing/) · [Notifications](https://docs.expo.dev/versions/v58.0.0/sdk/notifications/) · [App Intents](https://docs.expo.dev/versions/v58.0.0/sdk/app-intents/)

## Problemi grafici bloccanti

Nelle catture Web controllate a 390 e 1280 px, i controlli osservati erano raggiungibili e gli importi sintetici leggibili. La combinazione tra tastierino fisso di Quadra e tastiera di iOS nel modulo trasferimento resta una prova mirata del punto 3 sopra. Il codice mantiene entrambi nell’albero quando il campo Importo ricevuto acquisisce il focus (`frontend/src/app/movement.tsx:324–327,414–458,508–512`).

## Fuori perimetro

- **Sync** — Dopo l’adozione della copia remota, il messaggio indica «Conti e storico» (`frontend/src/app/sync.tsx:230–241`). La pagina Sync conserva un link con quel nome alla stessa rotta, ma dalle impostazioni bisogna cercare «Backup, export e riconciliazione» (`frontend/src/app/(tabs)/explore.tsx:24–28`). I flussi in `.github/scripts/test-sync-web.mjs` sono stati letti, compreso il controllo finale sulle eccezioni, con il relativo invocatore in `.github/scripts/test-backend.sh`. Le prove con Docker e backend sono rimaste fuori dall’esecuzione locale di questa revisione.
- **Wallet** — L’assenza di App Intents in Expo Go è prevista. Il bridge iOS verifica `ExecutionEnvironment.StoreClient` prima del caricamento (`frontend/src/features/local-ledger/wallet-bridge.ios.tsx:1–11`). La prova TestFlight del README richiede una build separata.
- **Rilascio** — `frontend/README.md:74` descrive APK e simulatore come output ordinari di CI. Sul ramo aggiornato il workflow dichiara il push su main e l’avvio manuale (`.github/workflows/quadra-ci.yml:6–14`). I due job di build richiedono anche `native=true` (`.github/workflows/quadra-ci.yml:109,153`). La verifica Linux genera i bundle JavaScript e verifica i progetti in temporaneo (`.github/workflows/quadra-ci.yml:78–85`), mentre la firma e la distribuzione seguono il processo manuale descritto in RILASCIO.

## Cosa ho controllato e va bene

- **A · Compatibilità** — Nel ramo della PR il format degli importi e delle date evita `Intl.NumberFormat.formatToParts` e `Intl.DateTimeFormat`, e `TabList` è figlio diretto di `Tabs`. Gli accessi DOM e IndexedDB sono nei file Web o protetti. Expo fornisce TextEncoder/TextDecoder nel runtime usato dall’SDK. Il selettore valuta ha una via di ricerca per codice quando `Intl.DisplayNames` manca.
- **B · Calcoli** — Il registro somma con `bigint`, valida date contabili e precisione, e mantiene entrambe le unità dei trasferimenti. I test coprono 0 e 3 decimali, fine mese, tassi per USD, JPY, KWD e CHF, flusso personale e scenario con movimenti futuri. I problemi di aggregazione lato UI sono nelle schede F-04–F-08.
- **C · Archivio** — Conferma e annullamento CSV e ripristino sono transazionali. La fixture importa 12 movimenti e produce 7 saldi attesi, il reimport registra 0. I test leggono backup vecchi con nuovi campi mancanti, verificano password e integrità e migrano una base SQLite v1. Web Locks e controllo revisione IndexedDB proteggono la persistenza concorrente; il caso speciale del ripristino è F-02.
- **D · Stati** — Conti, Home e Movimenti mostrano lo stato di apertura e offrono Riprova in caso di errore. Movimenti, import, debiti e abbonamenti usano una guardia per l’operazione in corso, e le creazioni principali mantengono lo stesso ID durante un nuovo tentativo. Le eccezioni di coerenza e feedback sono F-02, F-11 e F-13.
- **E · Prestazioni** — Archivio usa `FlatList`. Movimenti e dettaglio conto limitano il primo gruppo di righe, e parte delle selezioni usa `useMemo`. La prova di crescita a 5.000 righe è in F-15.
- **F · Flussi** — Chromium ha verificato creazione conto, spesa, entrata, modifica, duplicazione dalla Home, eliminazione, budget, import, riapertura offline, backup, ripristino, pagamento e abbonamento. Le due gambe del trasferimento e l’annullamento import sono verificati anche a livello di dominio. Per rimborsi, storico del conto e varianti delle scadenze sono stati seguiti chiamanti e test.
- **G · Testi** — Il dizionario e il cambio lingua persistono sul Web. Le chiavi letterali passate a `t` e i principali testi costruiti in modo indiretto sono stati confrontati con `messages.ts`; le mancanze confermate sono in F-17.
- **H · Manutenzione** — L’archivio e le primitive monetarie sono condivisi fra nativo e Web. I due percorsi di persistenza sono selezionati per piattaforma. La logica rimasta senza chiamanti è in F-19.
- **I · Verifiche** — Passano test Node, export statico e Chromium. Gli script di sync, backend e rilascio sono stati letti e confrontati con i percorsi pertinenti; F-16 dettaglia la copertura dei flussi locali.
- **J · Documenti** — I link relativi e gli ancoraggi dichiarati esistono, le pagine Expo collegate si aprono, i comandi locali principali sono stati eseguiti. Le discrepanze nei percorsi, nella coda e nel rilascio sono in F-18 e Fuori perimetro.
