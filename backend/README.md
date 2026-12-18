# Prova di sincronizzazione Quadra

La fase 0.5 confronta due trasporti con lo stesso contratto monetario. Le prove usano esclusivamente dati sintetici e girano su un'istanza PostgreSQL dedicata. L'app distribuita continua a usare il registro locale.

## Confronto dei trasporti

| Aspetto | Node e PostgreSQL | PowerSync Open Edition e PostgreSQL |
| --- | --- | --- |
| Lettura | L'API restituisce all'utente autenticato un'istantanea con revisione. Il prototipo trasmette l'intero archivio a ogni lettura. | Il servizio replica le modifiche dal WAL al database locale. Il flusso di prova seleziona l'unica riga aggregata dell'archivio associato al token. |
| Coda offline | Una coda SQLite separata conserva comando, ID e conflitto. Il client può riprovare dopo chiusura o perdita della risposta. | L'SDK conserva la coda delle operazioni in SQLite. Il connettore inoltra il comando alla stessa API Node. |
| Conflitti | PostgreSQL serializza le modifiche dello stesso archivio. La revisione del movimento include entrambe le variazioni di un giroconto. Un conflitto di importo o cancellazione resta esplicito. | Vale lo stesso contratto Node. Il flusso replica la versione canonica dopo l'accettazione. |
| Accesso e recupero | Un utente con un nuovo dispositivo autorizzato scarica l'archivio. Il backend respinge richieste con un token revocato. | La prova rifiuta le nuove scritture e il rinnovo delle credenziali del dispositivo revocato. Il token firmato di prova dura 90 secondi. Revoca delle letture attive ed eliminazione delle copie locali richiedono ancora una politica di produzione. |
| Esercizio | Un servizio Node e PostgreSQL. Restano da implementare gestione dell'identità, pairing e manutenzione della coda di produzione. | Aggiunge un processo PowerSync, una pubblicazione WAL e il database di stato della replica. Le funzioni essenziali di Open Edition sono Apache 2.0. |
| Cifratura | La prova di confronto usa dati sintetici leggibili. La prova cifrata verifica identità, revisioni e duplicati tecnici sul server. Il client verifica saldi e conflitti. | Un flusso può replicare contenuti cifrati. La gestione di chiavi, revoca e recupero resta nell'app. La prova comparativa usa dati sintetici leggibili. |

## Contratto scelto per l’archivio cifrato

La cifratura end-to-end con chiave di recupero è un requisito di prodotto. Il prototipo cifrato usa Node e PostgreSQL con controllo di revisione. Il server conserva buste AES-256-GCM e ricevute, oltre a identificativi, revisioni e metadati dei dispositivi. Il client verifica i saldi e riconcilia la bozza o il trasferimento dopo la decifratura. Con la stessa bozza e gli stessi valori del primo client, il secondo adotta il movimento già confermato. Un importo diverso rimane un conflitto da risolvere.

Ogni archivio ha una chiave dati casuale. Il client la protegge con una seconda chiave casuale da 256 bit consegnata all’utente come codice di recupero. Il servizio conserva solo la busta della chiave dati. Un nuovo dispositivo deve essere autorizzato e avere il codice di recupero. La perdita del codice e di tutti i dispositivi autorizzati rende irrecuperabile l’archivio sincronizzato. Un backup locale cifrato rimane un percorso di recupero indipendente.

Il prototipo conserva l’operazione e la busta inviata finché la ricevuta non arriva. Se il server ha scritto e la risposta si perde, il client riusa la stessa busta e lo stesso ID. Se la revisione è cambiata, il client legge di nuovo, decifra e decide se riconciliare o mostrare il conflitto. Le buste autenticano anche l’ID dell’archivio e la revisione. Un dispositivo con una revisione già verificata può rifiutare un ritorno indietro. Un dispositivo appena recuperato richiede un riferimento affidabile per rilevare il ripristino di una revisione più vecchia.

L’app sincronizza l’archivio completo usando Node/PostgreSQL. Le modifiche indipendenti si uniscono e i conflitti di riga o tra entità fermano il sync lasciando disponibili le copie. Chi ha già copiato una chiave e una versione cifrata può ancora aprire quella versione. Per proteggere le revisioni future il dispositivo amministratore può ruotare le chiavi e revocare insieme gli altri dispositivi e gli inviti.

## Prova dall’app

1. In **Sincronizzazione cifrata**, prepara la copia. Conserva la chiave di recupero sul dispositivo e scarica il file cifrato di configurazione.
2. Sul server imposta `QUADRA_DATABASE_URL` sul database PostgreSQL dedicato. Da `backend/`, passa il file cifrato a `pnpm --silent sync:provision < sealed.json`. Il comando restituisce la credenziale del primo dispositivo. Conserva la credenziale come un segreto.
3. Avvia `pnpm sync:serve`. L’API si lega a loopback sulla porta 3040 oppure a quella impostata in `QUADRA_SYNC_PORT`. Per una prova da telefono o browser configura il proxy HTTPS. Sul Web servi la build statica e inoltra `/sealed` e `/sealed/*` sulla stessa origine.
4. Nell’app inserisci l’origine, la credenziale e la chiave di recupero. Da **Mostra dispositivi** puoi generare un invito monouso. Sul secondo dispositivo usa **Abbinamento** con l’invito e inserisci la chiave di recupero separatamente.
5. Usa **Sincronizza ora** per inviare modifiche e ricevere l’ultima revisione. Sul Web la credenziale del dispositivo è salvata cifrata nel browser. Dopo la ricarica sbloccala con la chiave di recupero. La chiave dell’archivio rimane in memoria per la sessione. I dati e la scrittura in attesa restano nell’archivio locale.
6. Dal dispositivo amministratore, apri **Dispositivi e sicurezza** → **Rotazione chiave e recupero**. La pagina verifica prima permessi, allineamento con il server e dispositivi attivi. Scegli **Prepara rotazione della chiave**, conserva la nuova chiave e poi conferma. La transazione aggiorna entrambe le buste e revoca gli altri dispositivi e inviti, poi la pagina verifica la nuova chiave sul server e consente di generare subito un codice di abbinamento per riabbinare gli altri dispositivi. La credenziale del dispositivo che esegue la rotazione conserva l’accesso per completare il retry. Se anche quella credenziale è compromessa, il gestore deve autorizzare un nuovo amministratore prima della rotazione.
7. Da **Mostra dispositivi**, un amministratore può preparare e confermare l’eliminazione della copia sul server. L’eliminazione riguarda l’archivio sincronizzato attivo, i dispositivi, gli inviti e le ricevute. Le copie locali restano a disposizione sui dispositivi. La conservazione degli eventuali backup esterni del gestore segue la sua politica di backup.

### Origine Web e API sull’homelab

Per l’installazione privata via HTTPS, gli aggiornamenti con un comando e il backup pianificato, segui la [guida homelab](../project-docs/personal-finance-manager/HOMELAB.md).

Costruisci la Web app con `pnpm --dir frontend build:web`. Copia il contenuto di `frontend/dist` in una cartella servita dal proxy. Usa `backend/Caddyfile.example` sullo stesso host del processo Node, impostando `QUADRA_WEB_HOST` con il nome HTTPS, `QUADRA_WEB_ROOT` con la directory della build e `QUADRA_SYNC_UPSTREAM` con l’indirizzo loopback del processo Node se usi una porta diversa da 3040. Valida la configurazione prima di avviare o ricaricare Caddy.

```sh
caddy validate --config backend/Caddyfile.example --adapter caddyfile
```

Il browser e il telefono devono poter raggiungere l’origine HTTPS scelta e fidarsi del suo certificato. Usa il file di configurazione cifrato per il provisioning e custodisci fuori dai log la credenziale risultante. [Rotte statiche Caddy](https://caddyserver.com/docs/caddyfile/directives/try_files) · [Proxy inverso Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

Per ripetere la prova Web dietro Caddy, avvia Node e Caddy in locale con il database PostgreSQL sintetico e imposta `QUADRA_TEST_SYNC_ORIGIN` sull’origine HTTPS loopback del proxy. Con `QUADRA_TEST_DATABASE_URL` sullo stesso database dedicato, esegui `node .github/scripts/test-sync-web.mjs chromium` dalla radice del repository. Il browser deve fidarsi del certificato. Per un certificato temporaneo puoi impostare `QUADRA_TEST_SYNC_SPKI` sul digest SHA-256 in base64 della sua chiave pubblica, ottenuto dal certificato verificato con la CA di prova.

### Account familiari

1. Da un dispositivo amministratore collegato apri **Sincronizzazione cifrata › Sincronizzazione in famiglia**. Crea un invito e comunica al familiare l’indirizzo HTTPS e il codice. Il codice si usa una volta entro 15 minuti per creare l’archivio.
2. Sul proprio dispositivo il familiare apre la stessa pagina, inserisce indirizzo e codice e genera una chiave di recupero personale. Conserva la chiave prima di confermare. Se perde la risposta dal server, può riprovare con lo stesso codice e la stessa chiave.
3. La copia cifrata parte dal registro locale del familiare. Il suo dispositivo diventa amministratore del proprio archivio e può abbinare altri dispositivi. L’amministratore che ha inviato il codice vede l’etichetta e lo stato dell’accesso. Conserva la propria copia separata.
4. **Revoca accesso** disattiva l’invito e tutti i dispositivi dell’archivio familiare senza cancellare la copia locale o la busta cifrata sul server. Revoca gli accessi familiari attivi prima di eliminare la tua copia sincronizzata, così mantieni la gestione degli accessi fino alla revoca.

### Spazi condivisi

1. Da un dispositivo collegato alla sincronizzazione cifrata apri **Spazi condivisi** e crea lo spazio. Solo un dispositivo attivo di un archivio cifrato su questo server può crearne uno; lo spazio appartiene a quell'archivio.
2. Sposta nello spazio i conti da tenere in comune e crea un invito per ogni persona, scegliendo *Può modificare* o *Può vedere*. Comunica indirizzo e codice (o il link, che porta il codice dopo `#` e quindi non arriva nei log del server). Il codice vale 24 ore, si usa una volta e non contiene chiavi. Chi lo riceve non ha bisogno di un archivio sul server.
3. Chi accetta crea sul proprio dispositivo due coppie di chiavi: X25519 per ricevere la chiave dello spazio, Ed25519 come identità. Registra le chiavi pubbliche con una prova fatta col segreto dell'invito, legata allo spazio, al membro e alla scadenza. Alla sincronizzazione successiva l'app del proprietario controlla la prova e gli dà la chiave dello spazio. La stessa prova contiene l'identità del proprietario, che il nuovo membro fissa. Fino ad allora il nuovo membro vede "Invito accettato".
4. Ogni nuova chiave dello spazio è firmata dall'identità del proprietario. Ogni nuova identità del proprietario (passaggio di proprietà, dispositivo del proprietario perso) è firmata dalla precedente. I membri rifiutano tutto il resto: né il server né un ex membro possono far accettare una chiave inventata.
5. Il server conserva la copia dello spazio cifrata con la chiave dello spazio, le chiavi dello spazio cifrate per le chiavi pubbliche dei membri, le firme, la catena delle identità del proprietario, le impronte SHA-256 delle richieste e delle credenziali. Non riceve mai una chiave privata, la chiave dello spazio o un codice. Ruoli e stati sono applicati dal server: chi può solo vedere non scrive, solo il proprietario invita, dà le chiavi, cambia ruolo, cambia la chiave e passa la proprietà.
6. **Revoca**, **passaggio di proprietà** e **revoca di un dispositivo del proprietario** finiscono con una nuova chiave dello spazio, cifrata solo per chi resta. Il passaggio di proprietà e la perdita di un dispositivo del proprietario annullano anche gli inviti in attesa. Dopo un dispositivo del proprietario perso cambiano anche le chiavi del proprietario, e finché non cambiano il server accetta scritture solo dal proprietario.
7. Le chiavi del proprietario stanno in una cassaforte cifrata con una chiave derivata dalla chiave dell'archivio personale, che il server non ha. Ogni dispositivo dell'archivio del proprietario riceve una propria credenziale da proprietario, legata al dispositivo.

Se a un dispositivo del proprietario manca la chiave pubblica di un membro, la chiave dello spazio non si può cambiare: la pagina **Spazi condivisi** nomina il membro e offre **Revoca e reinvita**. Un conto reso privato da un membro resta privato sui suoi dispositivi anche se un altro membro rimette nello spazio la propria copia.

**Rischi residui, scritti per esteso.**

- **Revocare un solo dispositivo non basta per un dispositivo perso o rubato.** La revoca gli toglie subito l'accesso al server. Però quel dispositivo conosce ancora la chiave dell'archivio personale, quindi con una copia del database potrebbe aprire la cassaforte del proprietario. Solo la **rotazione delle chiavi** (P6-07, *Sincronizzazione cifrata › Rotazione chiave e recupero*) cambia la chiave dell'archivio: dopo, la cassaforte nuova non si apre più con quella vecchia. Per questo la pagina dei dispositivi consiglia la rotazione quando l'archivio gestisce spazi condivisi.
- **Fino a quando la rotazione non è fatta**, chi ha il dispositivo perso, d'accordo con chi controlla il server, potrebbe firmare con la vecchia identità del proprietario una chiave falsa o un nuovo proprietario falso. I membri che hanno già visto la nuova identità li rifiutano; gli altri no, finché non sincronizzano dopo la rotazione.
- **Dopo un passaggio di proprietà**, il vecchio proprietario conosce ancora la sua vecchia identità. D'accordo con il server potrebbe presentare un passaggio diverso ai membri che non hanno ancora sincronizzato dopo quello vero.

Le tabelle `quadra_spaces`, `quadra_space_members`, `quadra_space_member_keys`, `quadra_space_key_proofs`, `quadra_space_credentials` e `quadra_space_operations` si creano all'avvio dell'API aggiornata e rientrano nel dump descritto sotto.

### Backup e ripristino del server

Crea il dump del database dedicato con tutte le tabelle di Quadra. La copia contiene buste cifrate, metadati dei dispositivi, revoche e ricevute usate per riconoscere le scritture ritentate. Custodiscila con accesso riservato. Configura i servizi PostgreSQL `quadra` e `quadra_ripristino` con credenziali fuori dai comandi e punta il secondo a un database vuoto e isolato.

```sh
umask 077
pg_dump --dbname='service=quadra' --format=custom --file=quadra-sync.dump
pg_restore --dbname='service=quadra_ripristino' --no-owner --no-acl --single-transaction quadra-sync.dump
```

Avvia una copia dell’API sul database ripristinato. Prima di renderla raggiungibile dai dispositivi, verifica che revisioni, ultima rotazione, revoche ed eliminazioni corrispondano allo stato atteso. Un dump precedente a una revoca o eliminazione può ripristinare sia i dati sia le autorizzazioni di quel momento. Se lo stato più recente è irrecuperabile, tieni il servizio ripristinato isolato e prepara un nuovo archivio con nuove credenziali da una copia locale verificata, quando disponibile. Confronta con la cronologia locale prima del nuovo abbinamento.

Per la prova automatica, metti `pg_dump` e `pg_restore` nel `PATH`. Usa un database sorgente esclusivamente sintetico in `QUADRA_TEST_DATABASE_URL` e un database vuoto separato in `QUADRA_TEST_RESTORE_DATABASE_URL`. Da radice esegui `node --experimental-strip-types --test backend/tests/sync-pairing.test.mjs`. La prova avvia l’API sui dati ripristinati e verifica busta, revisione, revoca e risposta a un retry già acquisito. Ricrea il database sintetico di destinazione prima di ripetere la prova.

## Verifiche

Con Node 22, da `backend/` esegui `pnpm install --frozen-lockfile`, `pnpm typecheck` e `pnpm test`. I test puri girano senza servizi. Imposta `QUADRA_TEST_DATABASE_URL` su un database PostgreSQL UTF-8 dedicato ai test per attivare le prove HTTP con code SQLite. Installa anche le dipendenze in `frontend/` per la prova cifrata, che riusa la crittografia del client. La prova crea i propri archivi e lascia i dati sintetici in quel database.

Per il confronto PowerSync, usa PostgreSQL con `wal_level=logical` e Docker su Linux. Aggiungi `QUADRA_POWERSYNC_SOURCE_URL` con un ruolo dotato di accesso in lettura alla tabella di replica e permesso `REPLICATION`. Usa `QUADRA_POWERSYNC_STORAGE_URL` per un secondo database dedicato allo stato di replica. Il test esegue PowerSync 1.29.1 sullo stesso host, crea la pubblicazione, firma token temporanei e legge la replica con il client Node.js. Le variabili possono puntare a un ambiente temporaneo locale. Il test usa un socket PostgreSQL di prova e HTTPS resta un requisito per un'installazione di produzione.

Il confronto copre due conferme offline della stessa bozza, riapertura delle code, perdita della risposta dopo commit, tentativo di riuso dell'ID, giroconto, conflitto tra modifica e cancellazione, isolamento di due archivi, recupero su un dispositivo appena autorizzato e revoca delle scritture. Le prove PowerSync usano il client Node.js con SQLite. I client iPhone, Android e Web di PowerSync richiedono prove separate.

[Licenza Open Edition](https://powersync.com/legal/licensing-terms) · [Configurazione self-hosted](https://docs.powersync.com/configuration/powersync-service/self-hosted-instances) · [Integrazione delle scritture](https://docs.powersync.com/handling-writes/write-path/overview)
