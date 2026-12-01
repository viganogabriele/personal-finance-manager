# Piano di implementazione di Quadra

La prima consegna è una base Expo 58 verificata. Subito dopo si costruisce il percorso completo per aprire il CSV sintetico di 1Money su iPhone, esaminare l’anteprima, confermare l’import e ritrovare movimenti e saldi dopo un riavvio. La parità di base con 1Money arriva nella fase 0.2, quando sono pronti anche inserimento manuale, budget, risparmi, debiti, valute e rimborsi.

## Quale documento usare

| Documento | Contiene | Quando aprirlo |
| --- | --- | --- |
| [PDF della proposta](./QUADRA_PROPOSTA.pdf) | Visione del prodotto, schermate, funzioni, esempi e alternative A, B, C | Per capire l’esperienza e decidere la priorità di un modulo |
| [Roadmap di prodotto](./PRODUCT_ROADMAP.md) | Perimetro delle release, stato dello stack, regole di calcolo, migrazione 1Money, privacy, Wallet e ipotesi sul sync | Per risolvere una domanda su cosa deve fare il prodotto |
| Questo piano | Ordine delle consegne, dipendenze, verifiche e decisioni da chiudere prima di ciascuna fase | Per aprire la prossima attività di sviluppo |
| [Brief per gli agenti](./AGENT_TUTOR_PROMPT.md) | Istruzioni riutilizzabili per leggere le fonti, lavorare su una consegna e dimostrarne l’esito | All’avvio di un nuovo lavoro con un agente |
| [Ricerca competitiva](./COMPETITIVE_RESEARCH.md) | Confronti e fonti per valutare alternative | Quando serve verificare un’idea di prodotto |

Il PDF riassume i contratti alle pagine 14–15 e illustra rimborsi e pagamenti alle pagine 17–18. La roadmap aggiunge il mapping delle due valute nel CSV, le regole per i doppioni e l’annullamento, la persistenza nei browser, le opzioni di sync e i test di Wallet. Il piano applica quei dettagli in una sequenza verificabile. [Modello e import](./PRODUCT_ROADMAP.md#modello-e-import-1money) · [Privacy e sincronizzazione](./PRODUCT_ROADMAP.md#privacy-supporto-web-e-sincronizzazione) · [Wallet e categorie](./PRODUCT_ROADMAP.md#pagamenti-da-wallet-e-categorizzazione)

## Prima sessione

1. Parti da `main` aggiornato. In un checkout pulito, esegui `git switch main` e `git pull --ff-only`, poi crea il ramo per la fase 0 con `git switch -c feat/quadra-expo-58`.
2. Copia il [brief per gli agenti](./AGENT_TUTOR_PROMPT.md) e usa la consegna qui sotto. Assegna una sola consegna iniziale.
3. Fatti riportare i comandi eseguiti, gli esiti su Web e TypeScript e lo stato della build iPhone. Quando la fase 0 passa, assegna la fase 0.1.1.

```text
Implementa la fase 0 del piano Quadra sul ramo di lavoro corrente.
Parti dal frontend Expo esistente, migra a SDK 58 e rendi ripetibili
installazione, controllo dipendenze, typecheck ed export Web.
Segui AGENTS.md e aggiorna i riferimenti alla versione. Mantieni
il diff limitato alla migrazione e alle verifiche. Riporta i comandi,
gli esiti e se l’avvio su iPhone è stato verificato.
```

## Fase 0 Base Expo

Il frontend attuale usa SDK 57 e mostra il template. Il backend è uno scheletro. La migrazione proposta a Expo 58.1.0 ha passato typecheck ed export Web in una copia temporanea. Node 22.23.2 e pnpm 11.15.1 sono i riferimenti usati nell’audit. La versione effettiva di React Native, React ed Expo Router va allineata con il comando Expo per l’SDK scelto. [Audit e versione](./PRODUCT_ROADMAP.md#stato-verificato-della-repo-e-versioni)

1. In `frontend/` verifica Node e pnpm, installa con `pnpm install --frozen-lockfile` e registra lo stato di partenza. Il controllo delle dipendenze sulla 57 è già risultato non allineato durante l’audit.
2. Migra Expo e le dipendenze con la guida 57 → 58. Porta il lockfile con il manifest. Verifica l’import di Native Tabs, il fallback del tema e il tipo del riferimento a `Pressable` sulla tab Web, emersi nella prova precedente. Aggiorna [AGENTS.md](../../frontend/AGENTS.md) e il [README del frontend](../../frontend/README.md) insieme alla versione effettiva. [Guida di aggiornamento Expo](https://expo.dev/blog/how-to-upgrade-to-sdk-58)
3. Da un’installazione pulita, esegui `pnpm exec expo install --check`, genera le dichiarazioni Expo necessarie al typecheck e verifica `pnpm exec tsc --noEmit` e `pnpm exec expo export --platform web`. Documenta come sono state generate le dichiarazioni, così il controllo si ripete su un altro checkout. Apri la build su iPhone quando c’è un dispositivo di prova. [Generazione dei tipi di Expo Router](https://docs.expo.dev/router/reference/typed-routes/)
4. Chiudi la consegna con manifest e lockfile coerenti, controlli riusciti e stato della prova iOS esplicito. La verifica su dispositivo può proseguire insieme ai calcoli puri della fase 0.1.1. Serve prima di dichiarare pronto il percorso iPhone.

## Fase 0.1 Registro e migrazione del CSV

### 0.1.1 Calcoli in TypeScript

- Implementa nel frontend moduli testabili fuori dalle schermate per importi, date contabili, conti, movimenti e saldi. Condividi queste funzioni tra le piattaforme. Aggiungi un comando di test ripetibile al frontend per i casi di dominio.
- Ogni conto ha ID stabile e valuta. Ogni movimento ha ID e data contabile `YYYY-MM-DD`. Salva gli importi in unità minori intere con valuta esplicita. Spesa ed entrata muovono un conto. Un trasferimento muove entrambi i conti insieme e, se cambia valuta, conserva gli importi originali dei due lati.
- Ricava ogni saldo dalle variazioni registrate, compresi eventuali saldi iniziali e rettifiche. Una carta di credito con saldo proprio è un conto passivo. Il suo pagamento è un trasferimento. Risparmi e giroconti interni restano fuori dalle spese del periodo. [Regole di prodotto](./PRODUCT_ROADMAP.md#un-movimento-produce-una-variazione-verificabile)
- **Accettazione.** Verifica una spesa, un’entrata, un trasferimento EUR e uno EUR → USD. Copri segno, valuta, date impossibili e precisione in centesimi. Calcola i saldi anche dopo una modifica o cancellazione di un movimento.

### 0.1.2 Lettura e anteprima 1Money

- Leggi il file italiano contro lo schema documentato. Gestisci UTF-8 con BOM, date italiane e campi quotati con virgole, doppi apici e nuove righe. Valida intestazione, campo obbligatorio, valuta, data e importo. Associa la riga sorgente a un esito comprensibile.
- Conserva categorie, tag e note. Per spese ed entrate, usa il primo importo per il saldo e conserva il secondo come dato sorgente. Per trasferimenti, il secondo importo alimenta il conto destinazione. Presenta conti e categorie proposti, riga ambigua, conteggi e variazioni per conto e valuta prima di scrivere nel registro.
- **Accettazione.** La fixture produce 12 movimenti, di cui 7 spese, 2 entrate e 3 trasferimenti. Con apertura a zero, Conto Corrente varia di **+1.948,49 EUR** e Revolut USD di **+83,51 USD**. Confronta tutti e sette i conti con la tabella attesa. Gli importi sono variazioni dell’intervallo coperto dal file. [Fixture e risultati](./fixtures/README.md#risultati-attesi)

### 0.1.3 Persistenza, conferma e annullamento

- Crea migrazioni SQLite versionate. Introduci un’interfaccia semplice tra schermate e archivio per salvare e leggere conti, movimenti e import. Usa query parametrizzate. Salva in modo atomico i due lati di un trasferimento e le righe accettate di un import con i relativi riferimenti sorgente.
- Collega il selettore File di iOS all’anteprima. Dopo la conferma, mostra quante righe sono state scritte, saltate o lasciate da rivedere. La conferma ripetuta del medesimo batch riconosce le righe già attive. Per sorgenti sovrapposte, le somiglianze producono candidati da rivedere e le spese identiche ma distinte rimangono registrabili.
- Mostra gli effetti dell’annullamento. Le righe modificate o collegate richiedono una decisione prima di rimuoverle. Il reimport successivo può reinserire soltanto le righe annullate. [Percorso di migrazione](./PRODUCT_ROADMAP.md#il-percorso-di-migrazione)
- **Accettazione.** Importa il file, riavvia e ritrova saldi e cronologia. Reimporta lo stesso file e osserva zero nuove righe attive. Prova due acquisti identici validi, una sovrapposizione ambigua e un errore durante un salvataggio. In caso di errore, l’archivio mantiene i saldi precedenti. Quando si aggiunge una migrazione, prova anche l’aggiornamento di un archivio della versione precedente.

### 0.1.4 Conti, storico, riconciliazione e primo ripristino

- Mostra la lista dei conti, il dettaglio con movimenti e saldo, e la timeline globale. Visualizza chiaramente i conti in valuta originale. Per un import parziale, distingui la variazione calcolata dal saldo effettivo. Consenti di inserire un saldo iniziale o confrontare saldo e scarto a una data prima di salvare una rettifica.
- Esporta un backup JSON con versione, entità e provenienza. Mostra cosa sarà ripristinato e valida l’archivio prima di sostituire i dati esistenti. Il JSON in chiaro serve alla prova sintetica di questa fase.
- **Accettazione.** Il percorso completo va da File a Conti su iPhone. Dopo il ripristino su un’installazione vuota tornano conti, movimenti, note e saldi. Un file corrotto lascia leggibile l’archivio corrente. Una rettifica compare nel conto e resta fuori dal totale delle spese.

## Fase 0.2 Base 1Money su iPhone

| Passo | Lavoro | Accettazione |
| --- | --- | --- |
| 0.2.1 Inserimento e schermate | Home scura, conti, movimenti, scheda dettaglio e azione `+` per spesa, entrata e trasferimento. Aggiungi ricerca, filtri, categorie, note, tag, modifica e duplicazione. Mostra conto e categoria suggeriti prima di salvare. | In modalità aereo creo, correggo e cancello movimenti. Dopo il riavvio saldi e ricerca sono coerenti. Misuro 20 spese con default corretti, con obiettivo di mediana entro 5 secondi. |
| 0.2.2 Analisi, budget, risparmi e valute | Entrate e uscite per periodo e categoria, budget mensile con residuo, obiettivi e accantonamenti. Mostra saldi per valuta e usa cambi di riferimento con fonte, data e cache per i totali aggregati. Conserva l’importo storico. | Toccando un totale vedo le righe che lo compongono. Una spesa da 25 € su un limite di 100 € lascia 75 €. Un giroconto aggiorna i conti senza creare spesa. Un cambio mancante è visibile nel totale. |
| 0.2.3 Crediti, debiti e rimborsi | Dopo aver concordato il flusso reale, collega una quota della spesa a una persona. Mostra importo ricevuto e residuo. Registra o collega l’accredito al conto effettivo. Conserva la relazione tra spesa e accrediti. | Spesa da 60 € su Carta, quota da ricevere di 40 € e accredito di 25 € su Conto corrente producono −60 € su Carta, +25 € su Conto corrente e 15 € da ricevere. Il collegamento a un accredito esistente conserva un solo movimento. |
| 0.2.4 Portabilità e uso personale | Aggiungi export CSV, backup cifrato portabile e ripristino con password. Verifica schermi vuoti, errori, riepiloghi e accessibilità delle azioni principali. | Ripristino un archivio sintetico cifrato su un’installazione pulita. Password errata e file danneggiato lasciano l’archivio corrente intatto. Dopo la prova, l’obiettivo è usare Quadra per due settimane con verifica di saldi e backup. |

Usa la galleria per la gerarchia, le azioni e gli stati visivi. Usa la checklist 1Money per chiudere il perimetro. Prima di completare i rimborsi, chiedi come vengono segnati oggi, se un bonifico paga più spese e se il riepilogo mensile deve mostrare spesa lorda, quota personale o entrambe. I passaggi 0.2.1, 0.2.2 e 0.2.4 possono avanzare mentre si chiarisce quel flusso. [Checklist](./PRODUCT_ROADMAP.md#parità-di-base-con-1money) · [Rimborsi](./PRODUCT_ROADMAP.md#rimborsi-personali) · [Mockup](./QUADRA_MOBILE.html)

## Fase 0.3 Bozze Wallet e revisione Web

1. **Coda da rivedere.** Modella una bozza separata dal movimento confermato. Salvane l’ID, la provenienza e i campi disponibili. Supporta conferma, correzione, scarto o collegamento a un movimento registrato. Una carta sconosciuta richiede selezione manuale. **Accettazione.** Una bozza lascia intatti i saldi. Confermarla due volte o collegarla a un CSV già registrato lascia un solo addebito.
2. **Prova Wallet su iPhone.** In una build nativa prova un App Intent Swift richiamabile da Comandi Rapidi. Misura campi ricevuti, stato di app chiusa, schermo bloccato, assenza di rete, tipo di acquisto e carte compatibili. Se l’intent viene riconsegnato, la stessa invocazione deve lasciare una sola bozza. Documenta i casi supportati su cui costruire la prima funzione. [Criteri Wallet](./PRODUCT_ROADMAP.md#iphone-da-comandi-rapidi-a-da-rivedere)
3. **Regole e agente.** Applica una regola locale esplicita per esercente o alias e mostra da dove arriva il suggerimento. Se non c’è corrispondenza, consenti in seguito un classificatore facoltativo che propone una categoria valida o si astiene. Preferisci elaborazione locale. Un eventuale provider remoto richiede opt-in e dati minimi. **Accettazione.** Regole e salvataggio funzionano con agente disattivato. Categoria inesistente, timeout o modello assente mantengono la bozza modificabile. La conferma usa i campi monetari mostrati, con validazione del registro.
4. **Revisione Web.** Riusa il registro con filtri, conteggi, subtotali, selezione multipla, anteprima delle modifiche e CSV con mapping salvabile. Prova persistenza in Safari e Chrome, ricarica, due schede ed export. Confronta SQLite Web e IndexedDB se il primo non soddisfa i casi d’uso. Indica chiaramente lo stato di una copia locale. **Accettazione.** Lo stesso set sintetico produce gli stessi saldi e le stesse bozze su iPhone e Web. Il ripristino dell’archivio Web è verificabile. [Storage Web](./PRODUCT_ROADMAP.md#sqlite-su-iphone-una-prova-specifica-per-il-web)

## Fase 0.4 Previsione e Android

1. Crea ricorrenze manuali, calendario, notifiche locali e occorrenze con ID stabile. Gestisci fine mese, salto, cambio di importo e collegamento all’addebito effettivo. Una ricorrenza collegata smette di comparire come uscita futura.
2. Proietta il saldo per conto nei prossimi 30 giorni a partire dal saldo noto. Mostra minimo, giorno e movimenti che lo determinano. Uno scenario temporaneo aggiunge o sposta uscite previste. **Accettazione.** Da 530 € con 420 € di bollette il minimo è 110 €. Con 180 € in più prima dello stipendio scende a −70 €. Il registro e il caso di base restano invariati quando lo scenario si chiude.
3. Su Android verifica le funzioni locali con la stessa suite di calcolo e gli stessi dati sintetici. Esegui inserimento manuale, apertura CSV, riconciliazione e ripristino. Le sorgenti disponibili si adattano alle capacità della piattaforma. [Ricorrenze e scenari](./PRODUCT_ROADMAP.md#ricorrenze-liquidità-e-scenari) · [Capacità per piattaforma](./PRODUCT_ROADMAP.md#capacità-per-piattaforma)

## Fase 0.5 Archivio sincronizzato opzionale

1. Prototipa su iPhone e Web con dati sintetici. Confronta Node/Postgres e la soluzione PowerSync/Postgres. Valuta persistenza, isolamento tra archivi, durabilità della coda offline, retry, conflitti monetari, cifratura, recupero chiavi e costi di esercizio prima di scegliere. Requisiti fissi: self-hosting sull’homelab senza servizi a pagamento e più utenti con archivi isolati. [Vincoli di hosting](./PRODUCT_ROADMAP.md#sync-quando-i-flussi-locali-reggono)
2. Porta all’implementazione solo il contratto verificato. Usa ID stabili, protezione da retry duplicati, trasferimenti atomici e stato del sync leggibile. Gestisci modifiche concorrenti, cancellazioni e merge dei dati secondo le regole del registro. Mantieni sempre il percorso con archivio locale ed export.
3. **Accettazione.** Due dispositivi confermano la stessa bozza mentre sono offline. Al rientro risulta un solo addebito. Un trasferimento si vede per intero su ciascun dispositivo. Il ripristino e la revoca del dispositivo sono verificabili. Porta Android sullo stesso archivio dopo lo stesso test. [Opzioni e rischi di sincronizzazione](./PRODUCT_ROADMAP.md#sync-quando-i-flussi-locali-reggono)

## Fase 1.0 Distribuzione e decisioni successive

- Usa Expo Go su iPhone e la build Web per le anteprime quotidiane. Il titolare dispone di un account Apple Developer e non ha un Mac. Prepara la build iOS su EAS cloud e installala via TestFlight verso la fine del collaudo, per provare Wallet e l’avvio offline dell’app autonoma.
- Verifica onboarding da zero, import da storico e demo. Copri VoiceOver, testo dinamico, tastiera Web, italiano e inglese. Prepara TestFlight e build Android, guida per export e ripristino e azioni di gestione account se il sync è attivo.
- **Accettazione.** Una persona nuova completa i tre percorsi con dati sintetici. Sono disponibili gli esiti di import, calcolo, ripristino, funzionamento offline e sincronizzazione per i flussi inclusi nella release.
- Usa il backlog per scegliere le estensioni in base all’uso. Investimenti, OCR, condivisione e collegamento alle banche italiane hanno ciascuno una propria prova e dipendenze. [Backlog di prodotto](./PRODUCT_ROADMAP.md#idee-da-conservare-nel-backlog)

## Come chiudere una consegna

Per ogni PR indica la voce del piano, il percorso visibile per provarla, i comandi eseguiti e gli esiti aggiungendo eventuali verifiche ancora aperte. Includi test di regressione per il calcolo o la persistenza che la consegna modifica. Usa la fixture sintetica per prove, demo e screenshot. Mantieni privati gli export e i backup reali. Quando emerge un dubbio di prodotto, porta un esempio concreto e avanza sui lavori indipendenti. [Fixture e regole sui dati](./fixtures/README.md)
