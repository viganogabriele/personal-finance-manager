# Audit completo di Quadra

Data analisi: 29 dicembre 2026.  
Base controllata: `t3/quadra-complete-audit` (`frontend/`, `backend/`, `modules/`, `plugins/`, `targets/`, `scripts/`, `.github/`).  
Controlli automatici eseguiti in Fase 1: `pnpm exec tsc --noEmit` (verde), `pnpm test` (420/420 verdi), `backend` `tsc --noEmit` (verde), `pnpm build:web` (verde), `pnpm audit`, scansione segreti in repo e cronologia Git, e ispezione visiva di 64 screenshot Web (390 px e 1280 px, tema scuro e chiaro, con dati demo).

Le voci sono ordinate per gravità e priorità di correzione: perdita di dati / crash / importi, sicurezza, bug funzionali, esperienza d'uso / accessibilità, grafica (`DESIGN.md`).

---

## Elenco dei problemi

### Alta gravità (dati, crash, sicurezza)

1. **Crash su iPhone e Android (Hermes) quando si scollega un conto da uno spazio condiviso** — *sospetto*
   - **Dove:** `frontend/src/features/sync/space-detach.ts:50`
   - **Come riprodurre:** Su iPhone o Android, rimuovere un conto da uno spazio condiviso oppure ricevere un sync di spazio condiviso in cui un conto esce dallo spazio.
   - **Effetto:** `structuredClone(source)` non esiste in Hermes (`ReferenceError`), quindi l'app va in crash immediato e blocca lo scollegamento o la sincronizzazione dello spazio.
   - **Correzione:** Sostituire `structuredClone(source)` con `JSON.parse(JSON.stringify(source)) as BackupTables`.

2. **Blocco del sync in conflitto irrisolvibile se due dispositivi creano la stessa persona e uno aggiunge un rimborso** — *sospetto*
   - **Dove:** `frontend/src/features/sync/merge.ts:128-131`
   - **Come riprodurre:** Dispositivo A crea la persona "Marco" e sincronizza. Dispositivo B (offline) crea "Marco" e registra una spesa con quota di rimborso per Marco, poi sincronizza.
   - **Effetto:** `adoptRemoteNames` aggiorna `reimbursement_shares.person_id` ma lascia invariati `reimbursement_shares.id` (che deve valere `JSON.stringify([expense_id, person_id])`) e `reimbursement_receipts.share_id`. La validazione del merge fallisce e costringe a sovrascrivere una copia, rischiando perdita di dati.
   - **Correzione:** Ricalcolare `reimbursement_shares.id` e rimappare `reimbursement_receipts.share_id` in `adoptRemoteNames`.

3. **Cambiare valuta a un conto di investimento lascia i titoli nella vecchia valuta** — *sospetto*
   - **Dove:** `frontend/src/features/local-ledger/archive.ts:1255-1305`
   - **Come riprodurre:** Creare un conto di investimento in EUR con almeno un titolo in `/securities`, poi cambiare la valuta del conto in USD o JPY.
   - **Effetto:** I titoli restano con `currency = EUR`, spariscono dal totale del conto (`accountSecuritiesTotalMinor` li filtra fuori) e le operazioni successive sui titoli falliscono per valuta incompatibile. Con cambio di decimali (es. EUR → JPY) si aggira anche il blocco di sicurezza sugli importi dipendenti.
   - **Correzione:** Includere la tabella `securities` nel controllo `dependentAmount` e impedire il cambio valuta finché il conto contiene titoli (oppure aggiornare coerentemente `securities.currency` nella stessa transazione quando i decimali coincidono).

4. **Chiavi e token degli spazi condivisi salvati in chiaro nel database locale (e `android:allowBackup` attivo)** — *sospetto*
   - **Dove:** `frontend/src/features/local-ledger/schema.ts:363`, `frontend/src/features/sync/space-link.ts:6-57`, `frontend/app.json:21-35`
   - **Come riprodurre:** Aprire IndexedDB (`quadra` → `space_links`) sul Web anche dopo aver chiuso la sessione di sync, oppure estrarre il database SQLite via backup Android.
   - **Effetto:** A differenza del sync personale (protetto da SecureStore su mobile e da chiave di recupero sul Web), i segreti degli spazi condivisi (`token`, `memberKey`, `signingKey`, `spaceKey`, `invites`) sono leggibili in chiaro. Inoltre su Android manca `android:allowBackup="false"`, quindi il DB SQLite può finire nei backup cloud/ADB.
   - **Correzione:** Impostare `android:allowBackup="false"` nel plugin Android (`with-android-system.js`). Per la cifratura/spostamento dei segreti di `space_links` in SecureStore/sessione protetta, verificare se conviene una migrazione dedicata in modo da non rompere eventuali spazi già collegati.

5. **Deploy homelab nel workflow di rilascio senza verifica chiave host SSH, quoting fragile e file in `/tmp`** — *sospetto*
   - **Dove:** `.github/workflows/quadra-release.yml:199-205`
   - **Come riprodurre:** Avviare il job `homelab-publish` su un runner GitHub Actions pulito (dove `known_hosts` è vuoto): `-o StrictHostKeyChecking=accept-new` accetta qualsiasi chiave host. Inoltre `'$DEST'` non è validato/escapato e il tarball usa un percorso prevedibile in `/tmp`.
   - **Effetto:** Rischio MITM durante il deploy verso l'homelab, fragile a caratteri speciali in `QUADRA_HOMELAB_DIR` e percorso temporaneo condiviso in `/tmp`.
   - **Correzione:** Usare `QUADRA_HOMELAB_KNOWN_HOSTS` con `StrictHostKeyChecking=yes` (con fallback esplicito o verifica), validare `$DEST` e caricare il tarball in un file temporaneo privato dentro `$DEST`.

6. **Retry idempotente rotto su `POST /sealed/family/claim`** — *sospetto*
   - **Dove:** `backend/src/sync-http.ts:76-82`, `backend/src/sync-store.ts:326-352`
   - **Come riprodurre:** Un familiare invia `POST /sealed/family/claim`, il server salva il nuovo archivio e marca l'invito come `claimed = true`, la connessione cade prima della risposta `200`, e il client riprova con lo stesso invito.
   - **Effetto:** `isActiveFamilyInvite` rifiuta l'invito già marcato `claimed` con `401 invalid_family_invite` prima di arrivare al ramo idempotente di `claimFamily`. L'invito va perso e resta un archivio orfano sul server.
   - **Correzione:** Consentire a `isActiveFamilyInvite` di far passare gli inviti non scaduti lasciando a `claimFamily` (dentro transazione) la verifica di `archiveId` e `token_digest`.

7. **Tastiera iOS che copre i campi dentro `Sheet` e `Picker`** — *sospetto*
   - **Dove:** `frontend/src/ui/overlay.tsx:135-146,158-159`
   - **Come riprodurre:** Su iPhone, aprire un `Sheet` o un `Picker` con un campo di testo in basso (es. rinomina etichetta in `/tags` o ricerca in `Picker`) e toccare il campo.
   - **Effetto:** `sheetSlot` e `centerSlot` hanno `position: 'absolute'` con `bottom: 0`, che in React Native ignora il `paddingBottom` aggiunto da `KeyboardAvoidingView`. La tastiera copre campo e pulsanti.
   - **Correzione:** Rimuovere `position: 'absolute'` da `sheetSlot`/`centerSlot` usando `flex: 1` sopra il velo assoluto.

8. **Schermate `/securities` e `/spaces` bloccate su scheletro infinito se l'archivio locale va in errore** — *sospetto*
   - **Dove:** `frontend/src/app/securities.tsx:118,314-316`, `frontend/src/app/spaces.tsx:62,147`
   - **Come riprodurre:** Aprire `/securities` o `/spaces` quando `useLocalSnapshot()` restituisce `status: 'error'`.
   - **Effetto:** L'utente vede lo scheletro di caricamento all'infinito senza messaggio d'errore e senza pulsante "Riprova".
   - **Correzione:** Estrarre `retry` da `useLocalSnapshot()` e mostrare `<ArchiveStatus status="error" onRetry={retry} />` quando `state.status === 'error'`.

9. **Doppio tocco rapido può creare movimenti o salvataggi duplicati** — *sospetto*
   - **Dove:** `frontend/src/app/securities.tsx:177-179`, `frontend/src/features/commitments/receive-sheet.tsx:107-110`, `frontend/src/features/accounts/balance-sheet.tsx:76-77`, `frontend/src/features/accounts/valuation-sheet.tsx:48-50`, `frontend/src/features/local-ledger/account-editor.tsx:100-101`, `frontend/src/features/categories/starter-card.tsx:24-25`, `frontend/src/app/apple-pay.tsx:100`
   - **Come riprodurre:** Toccare rapidamente due volte il pulsante di salvataggio prima che React disabiliti il pulsante nel render successivo.
   - **Effetto:** Dividendi, rimborsi, aggiustamenti di saldo o conti duplicati, oppure sovrascrittura di preferenze concorrenti.
   - **Correzione:** Aggiungere un blocco sincrono con `useRef(false)` in ogni handler asincrono di salvataggio.

10. **Pulsante "Riprova" inattivo in `Da rivedere` se fallisce solo la coda bozze** — *sospetto*
    - **Dove:** `frontend/src/app/drafts.tsx:48-55`
    - **Come riprodurre:** Con archivio locale caricato ma errore nel caricamento della coda bozze (`queueState.status === 'error'`), premere "Riprova".
    - **Effetto:** `onRetry` chiama solo `retry()` dello snapshot e non `refreshDraftQueue()`, quindi la schermata resta in errore.
    - **Correzione:** Chiamare sia `retry()` sia `refreshDraftQueue()` in `onRetry`.

---

### Media gravità (logica, sicurezza, usabilità)

11. **Modificare un movimento di dividendo lascia un `security_id` incoerente** — *sospetto*
    - **Dove:** `frontend/src/features/local-ledger/archive.ts:1411-1416`
    - **Come riprodurre:** Registrare un dividendo, poi modificarlo trasformandolo in spesa/trasferimento o spostandolo su un altro conto.
    - **Effetto:** `movements.security_id` rimane puntato al vecchio titolo anche se il movimento non è più un'entrata su quel conto, falsando il conteggio degli interessi ricevuti.
    - **Correzione:** In `saveMovement`, azzerare `security_id = NULL` se il movimento modificato non è più `'income'` o cambia `account_id`.

12. **Cambio valuta del conto concorrente con modifica a `forecast_scenarios` si fonde in silenzio** — *sospetto*
    - **Dove:** `frontend/src/features/sync/merge.ts:152`
    - **Come riprodurre:** Dispositivo A cambia la valuta di un conto; Dispositivo B (offline) crea o modifica uno scenario di previsione su quel conto; poi sincronizzano.
    - **Effetto:** Gli importi dello scenario restano nella vecchia valuta (o scalati di 100× se cambiano i decimali) senza segnalare conflitto.
    - **Correzione:** Aggiungere `'forecast_scenarios'` (e `'securities'`) alle tabelle controllate in `checkCurrencyChanges`.

13. **Modifica in blocco (`updateMovementMetadata`) non blocca i `privateTransfer` altrui negli spazi condivisi** — *sospetto*
    - **Dove:** `frontend/src/features/local-ledger/archive.ts:1502-1531`
    - **Come riprodurre:** In uno spazio condiviso, selezionare in blocco anche un trasferimento privato di un altro membro e cambiarne etichetta o categoria.
    - **Effetto:** La modifica viene accettata localmente e poi scartata silenziosamente al sync successivo.
    - **Correzione:** Rifiutare `movement.privateTransfer` in `updateMovementMetadata` come già fatto in `saveMovement` e `deleteMovement`.

14. **Import CSV broker: più dividendi nello stesso giorno sullo stesso ISIN sommano male le tasse e quantità/prezzi negativi diventano positivi** — *sospetto*
    - **Dove:** `frontend/src/domain/ledger/securities.ts:473-477, 556-565`
    - **Come riprodurre:** Importare un CSV broker con due dividendi + due ritenute nello stesso giorno per lo stesso ISIN, oppure una riga di acquisto con quantità negativa o prezzo negativo.
    - **Effetto:** Le ritenute si accumulano tutte sul primo dividendo bloccando l'import; eventuali storni/righe malformate con quantità o prezzo negativi vengono importati come positivi gonfiando le quote.
    - **Correzione:** Abbinare ogni tassa solo a un dividendo con residuo netto sufficiente e rifiutare `.negative` su `price` e su `quantity` di acquisto.

15. **Header di sicurezza HTTP mancanti in `backend/Caddyfile.example`** — *sospetto*
    - **Dove:** `backend/Caddyfile.example:1-16`
    - **Come riprodurre:** Pubblicare Quadra Web usando il `Caddyfile.example` del repo e ispezionare gli header HTTP.
    - **Effetto:** Mancano `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` e `Content-Security-Policy` (minor difesa da clickjacking e XSS sul Web).
    - **Correzione:** Aggiungere un blocco `header` sicuro in `Caddyfile.example` compatibile con la PWA statica e WASM (`sql.js`/`tesseract.js`).

16. **Server di sync senza limiti su frequenza richieste e numero di inviti pendenti** — *sospetto*
    - **Dove:** `backend/src/sync-http.ts:56-145`, `backend/src/sync-store.ts:294-305`, `backend/src/space-store.ts:414-427`
    - **Come riprodurre:** Inviare molte richieste rapide a `/sealed/devices/claim` o `/sealed/spaces/peek`, oppure creare decine di inviti pendenti senza limiti.
    - **Effetto:** Su un homelab con poca RAM, un flood può saturare il pool PostgreSQL o la memoria.
    - **Correzione:** Aggiungere un limite al numero di inviti attivi pendenti per archivio/spazio e un rate limit leggero in memoria sugli endpoint non autenticati.

17. **`Pressable` annidati in `FilterChip` e `TagsScreen` aprono il picker o cambiano pagina al clic sul Web** — *sospetto*
    - **Dove:** `frontend/src/ui/picker.tsx:248-262`, `frontend/src/app/tags.tsx:86-90`
    - **Come riprodurre:** Sul Web, cliccare la `×` dentro un chip filtro attivo (es. in Movimenti) oppure cliccare la matita di rinomina su una riga in `/tags`.
    - **Effetto:** Il clic si propaga al `Pressable` esterno: azzerare un filtro riapre subito il menu; rinominare un'etichetta apre invece la pagina `/tag`. Viola anche WCAG 4.1.2 (pulsante dentro pulsante).
    - **Correzione:** Separare i due `Pressable` come fratelli dentro un `View` contenitore (e fermare la propagazione dove opportuno).

18. **Selettore periodo (`PeriodPanel`) e `SourceMenu` tagliati su schermi bassi e mancato aggiornamento mese/anno con le scorciatoie** — *sospetto*
    - **Dove:** `frontend/src/ui/period-picker.tsx:173-194, 209, 280`, `frontend/src/ui/date-picker.tsx:34`, `frontend/src/components/source-menu.tsx:46-49`
    - **Come riprodurre:** Aprire il selettore periodo su un portatile con finestra alta ~650 px o su iPhone SE / testo grande; oppure a gennaio scegliere "Mese scorso" (o il 1° del mese scegliere "Ieri"); oppure aprire il menu `+` su finestra desktop bassa.
    - **Effetto:** Il pulsante **Applica** del selettore periodo può finire fuori schermo; le scorciatoie che attraversano un mese/anno non spostano il calendario mostrato; le scorciatoie in modalità "Intervallo" non vanno a capo a 390 px.
    - **Correzione:** Limitare `maxHeight` alla viewport con `ScrollView` e posizionamento verso l'alto se necessario; sincronizzare `year`/`month` al cambio esterno; aggiungere `flexWrap: 'wrap'` alle scorciatoie.

19. **Anello di focus tastiera assente sul Web (`DESIGN.md`)** — *sospetto*
    - **Dove:** `frontend/src/global.css:1-4`, `frontend/src/ui/picker.tsx:328`
    - **Come riprodurre:** Navigare l'app Web con `Tab` e aprire la ricerca dentro un `Picker`.
    - **Effetto:** Manca l'anello `:focus-visible` in colore accento richiesto da `DESIGN.md`, e nel campo di ricerca del `Picker` l'outline è soppresso senza bordo alternativo sul contenitore.
    - **Correzione:** Aggiungere `:focus-visible` in `global.css` e uno stato focalizzato visibile su `styles.search` in `picker.tsx`.

20. **Nove rotte secondarie assenti da `sections.ts` e freccia indietro `<` su desktop per pagine della barra laterale** — *verificato* (screenshot `desktop_securities.png`, `desktop_spaces.png`, `desktop_drafts.png`, `desktop_settings.png`)
    - **Dove:** `frontend/src/ui/navigation/sections.ts:31-48`, `frontend/src/app/drafts.tsx`, `frontend/src/app/settings.tsx`
    - **Come riprodurre:** Su desktop Web, aprire `/securities`, `/spaces`, `/tags`, `/apple-pay`, `/family-sync`, `/key-rotation`, `/android-download`, `/draft`, `/drafts`, `/settings`.
    - **Effetto:** Nessuna voce risulta attiva nella barra laterale e il titolo della scheda browser torna a `"Quadra"`. Inoltre `/drafts` e `/settings` mostrano una freccia indietro `<` su desktop, in contrasto con `DESIGN.md` ("Nessuna freccia indietro per le pagine della barra laterale").
    - **Correzione:** Aggiungere le 9 rotte in `sections.ts` e nascondere la freccia indietro su desktop in `drafts.tsx` e `settings.tsx`.

21. **Animazioni di pressione ignorano "Riduci movimento"** — *sospetto*
    - **Dove:** `frontend/src/ui/components.tsx:43-50`, `frontend/src/ui/kpi-card.tsx:78`, `frontend/src/components/app-tabs.tsx:91,100`, `frontend/src/components/app-tabs.web.tsx:76,100`
    - **Come riprodurre:** Attivare "Riduci movimento" sul sistema e premere pulsanti, chip, card KPI o tab.
    - **Effetto:** La scala/molla al tocco resta attiva nonostante `DESIGN.md` preveda "niente scala, nessuna molla" con Riduci movimento attivo.
    - **Correzione:** Saltare animazioni e trasformazioni di scala quando `prefersReducedMotion()` è `true`.

22. **Stati ARIA non validi su `Chip`, `ChoiceRow`, scorciatoie `PeriodPanel`, `Bars` e `SpacesScreen`** — *sospetto*
    - **Dove:** `frontend/src/ui/components.tsx:480,629`, `frontend/src/ui/period-picker.tsx:284`, `frontend/src/ui/charts.tsx:161`, `frontend/src/app/spaces.tsx:136`
    - **Come riprodurre:** Ispezionare gli attributi ARIA sul Web o navigare con VoiceOver/TalkBack.
    - **Effetto:** `aria-selected` su `role="button"` e su `role="radio"` (invece di `aria-pressed` / `aria-checked`) e `role="alert"` su notifiche non di errore degradano l'esperienza con i lettori di schermo.
    - **Correzione:** Usare `selectedProps()` su `Chip` e scorciatoie `PeriodPanel`, `checked` su `ChoiceRow`, `accessibilityRole="button"` sulle barre cliccabili e `accessibilityLiveRegion="polite"` in `spaces.tsx`.

23. **Inizializzazione obsoleta del modulo in `/debts?new=1`** — *sospetto*
    - **Dove:** `frontend/src/app/debts.tsx:41-42`
    - **Come riprodurre:** Impostare la valuta principale a USD e aprire direttamente `/debts?new=1` al caricamento.
    - **Effetto:** Se lo snapshot sta ancora caricando al mount, il modulo si apre con valuta `EUR` anziché `USD`; se la pagina è già montata, navigare di nuovo a `?new=1` non riapre il modulo.
    - **Correzione:** Aprire il modulo via effetto quando `state.status === 'ready'` e `openNew === '1'`.

24. **Testo rotto `"tra scaduto"` / `"in matured"` per investimenti già scaduti** — *sospetto*
    - **Dove:** `frontend/src/features/accounts/investments-screen.tsx:199`
    - **Come riprodurre:** Creare un conto di investimento con data di scadenza nel passato e aprire `/investments`.
    - **Effetto:** Mostra `"15 gen 2025, tra scaduto"` (o `"Jan 15, 2025, in matured"`).
    - **Correzione:** Gestire `maturity.remaining.past` come già fatto in `account-detail.tsx:257`.

25. **Pulsante distruttivo "Scollega da questa copia" senza conferma in `/sync` quando bloccato** — *sospetto*
    - **Dove:** `frontend/src/app/sync.tsx:407`
    - **Come riprodurre:** Sul Web con sync configurato, ricaricare la pagina (sessione da sbloccare), aprire `/sync` e toccare "Scollega da questa copia".
    - **Effetto:** Un singolo tocco accidentale cancella subito il checkpoint locale di sync senza finestra di conferma.
    - **Correzione:** Avvolgere il pulsante in `<Confirmed>` come alla riga 368.

26. **Liste non paginate in `/reimbursements` su archivi lunghi** — *sospetto*
    - **Dove:** `frontend/src/app/reimbursements.tsx:215,314`
    - **Come riprodurre:** Con uno storico pluriennale di entrate/rimborsi, aprire `/reimbursements` e toccare "Collega accredito esistente".
    - **Effetto:** Renderizza tutte le entrate e tutte le quote storiche con `.map()` dentro uno `ScrollView`, causando rallentamenti su telefono.
    - **Correzione:** Paginare entrambe le liste con "Mostra altri" (come in `drafts.tsx` e `commitments-screen.tsx`).

27. **Aree di tocco sotto i 44×44 pt ed etichette screen reader non localizzate** — *sospetto*
    - **Dove:** `frontend/src/features/categories/category-editor.tsx:211-228,313-317`, `frontend/src/app/people.tsx:84-86`, `frontend/src/features/local-ledger/account-editor.tsx:167,180,250`, `frontend/src/features/insights/analysis-screen.tsx:306,718`, `frontend/src/app/movement.tsx:762,830,853,1291,1305`, `frontend/src/app/forecast.tsx:196`, `frontend/src/components/sidebar.tsx:131,139,144`
    - **Come riprodurre:** Toccare i cerchi colore (34×34 su mobile), il tasto `×` della frase (30 pt), i suggerimenti nota (30 pt) o usare VoiceOver su `people.tsx` / `category-editor.tsx` (legge `#6F86FF` e `fork`).
    - **Effetto:** Controlli difficili da premere col pollice e annunci poco chiari per i lettori di schermo.
    - **Correzione:** Portare tutte le aree interattive a ≥ 44 pt (dimensione o `hitSlop`) e usare etichette localizzate.

28. **Simboli `·` e `—` vietati da `DESIGN.md` nei testi visibili e dettagli grafici minori** — *verificato* (screenshot `desktop_.png`, `desktop_forecast.png`, `desktop_securities.png`)
    - **Dove:** `frontend/src/app/(tabs)/index.tsx:507,520`, `frontend/src/app/movement.tsx:757`, `frontend/src/features/insights/analysis-screen.tsx:262`, `frontend/src/features/accounts/account-detail.tsx:207`, `frontend/src/app/securities.tsx:70,333,337,500,504-507,589`, `frontend/src/features/accounts/portfolio.ts:42`, `frontend/src/app/spaces.tsx:218`, `frontend/src/app/forecast.tsx:265`, `frontend/src/features/accounts/valuation-sheet.tsx:74`, `frontend/src/app/family-sync.tsx:113,206,224`, `frontend/src/ui/charts.tsx:196-200`, `frontend/src/ui/trend-charts.tsx:78`, `frontend/src/features/categories/category-tile.tsx:35`, `frontend/src/features/quick-add/keypad.tsx:55`
    - **Come riprodurre:** Aprire Home (Prossime scadenze), Calendario, Titoli e dividendi, Spazi condivisi, Analisi (Etichette), o provocare un errore in `ValuationSheet` / `FamilySync`.
    - **Effetto:** Compaiono `·` e `—` nei testi, messaggi di errore in grigio anziché rosso (`valuation-sheet.tsx`, `family-sync.tsx`), pulsanti di conferma multi-parola che possono andare a capo (`securities.tsx`, `family-sync.tsx`), e qualche testo d'asse a 10–10,5 pt invece di ≥ 11 pt.
    - **Correzione:** Sostituire `·` con `, `, rimuovere `—` dove superfluo, colorare gli errori con `color.negative`, accorciare le etichette di conferma a una parola, portare i testi minimi a 11 pt e usare `radius.button` nel tastierino.

---

### Bassa gravità (rifiniture, edge case, infra)

29. **`deleteCategory` genera un errore SQLite grezzo se esiste una `merchant_rule` associata** — *sospetto*
    - **Dove:** `frontend/src/features/local-ledger/archive.ts:1138-1147`
    - **Effetto:** Eliminare una categoria senza movimenti ma con regola negozio salvata fallisce con `FOREIGN KEY constraint failed`.
    - **Correzione:** Eliminare le `merchant_rules` della categoria dentro `deleteCategory` prima di cancellare la categoria.

30. **`parseFrankfurterRates` annulla tutti i cambi se una singola valuta ha formato insolito** — *sospetto*
    - **Dove:** `frontend/src/features/local-ledger/ecb-rate.ts:32-41`
    - **Effetto:** Un tasso con notazione scientifica o >10 decimali fa fallire l'intero aggiornamento dei cambi Frankfurter.
    - **Correzione:** Saltare la singola riga non valida con un `try/catch` per riga.

31. **`sync-contract.ts` rifiuta le bozze con sorgente `'receipt'`** — *sospetto*
    - **Dove:** `frontend/src/domain/ledger/sync-contract.ts:87`
    - **Effetto:** Non impatta il sync attuale (che usa `BackupTables`), ma è incoerente con `payment-draft.ts` e `schema.ts`.
    - **Correzione:** Accettare `'receipt'` insieme a `'wallet'` e `'manual'`.

32. **Permessi troppo ampi in `quadra-release.yml` (`contents: write` a livello workflow)** — *sospetto*
    - **Dove:** `.github/workflows/quadra-release.yml:20-21`
    - **Effetto:** Anche i job `eas-builds` e `homelab-publish` ricevono `contents: write` senza averne bisogno.
    - **Correzione:** Spostare `contents: write` solo sul job `release-web` e mettere `contents: read` al livello superiore.

33. **Contatore tentativi PIN sul Web non sincronizzato tra schede aperte contemporaneamente** — *sospetto*
    - **Dove:** `frontend/src/features/lock/core.ts:30,88-96`
    - **Effetto:** Con due schede aperte, ogni scheda ha una copia in memoria del contatore tentativi PIN.
    - **Correzione:** Rileggere `deps.read()` prima di verificare il codice in `checkLockCode`.

34. **Sostituzione non atomica della cartella APK in `publish-apk.sh`** — *sospetto*
    - **Dove:** `frontend/scripts/publish-apk.sh:29-30`
    - **Effetto:** Breve finestra di 404 durante la pubblicazione di un nuovo APK.
    - **Correzione:** Usare un symlink atomico (`ln -s` + `mv -Tf`) come in `deploy-web.sh`.

35. **`SpaceStore.linkOwnerDevice` non rifiuta il riuso del token personale come token dello spazio** — *sospetto*
    - **Dove:** `backend/src/space-store.ts:248-263`
    - **Effetto:** Manca il controllo di separazione credenziali presente invece in `SpaceStore.create`.
    - **Correzione:** Aggiungere `if (ownerToken === deviceToken) throw new SyncError(400, 'invalid_space_credential')`.

36. **Piccoli difetti di testo, etichette multiple e feedback salvataggio** — *sospetto*
    - **Dove:** `frontend/src/features/insights/movements-screen.tsx:670`, `frontend/src/features/insights/rows.tsx:113` (etichette multiple mostrano `#vacanza famiglia` invece di `#vacanza #famiglia`); `frontend/src/app/people.tsx:92` (pulsante Salva non disabilitato durante il salvataggio); `frontend/src/app/plan.tsx:208` (`'BCE'` non tradotto in inglese); `frontend/src/app/securities.tsx:447` (placeholder CSV non tradotto); `frontend/src/app/archive.tsx:176,189,245`, `forecast.tsx:346`, `plan.tsx:231`, `reimbursements.tsx:457` (doppia chiamata `t(error)` e locale `'it-IT'` fisso nella ricerca archivio).
    - **Correzione:** Formattare ogni tag con `#`, disabilitare il pulsante Salva mentre `busy`, wrappare le stringhe in `t()`, rimuovere doppi `t()` e usare `language`.

37. **Dipendenze segnalate da `pnpm audit` nel frontend (solo toolchain di build/dev)** — *verificato* (`pnpm --dir frontend audit`)
    - **Dove:** `frontend/pnpm-lock.yaml` (2 critical: `shell-quote`, `cross-spawn`; 42 high: `@xmldom/xmldom`, `node-forge`, `browserslist`, `compression`, `ws`, `domutils`).
    - **Effetto:** Verificato con `pnpm why`: **nessuno** di questi pacchetti finisce nel bundle runtime dell'app iOS, Android o Web (sono dipendenze transitive di `@expo/cli`, `react-devtools-core` e `@bacons/apple-targets`). `backend` ha **0 vulnerabilità**.
    - **Correzione:** Si risolvono con gli aggiornamenti di Expo SDK / `@bacons/apple-targets` (nessuna patch manuale forzata necessaria per non rompere `expo install --check`).

---

### Voci segnalate ma da NON cambiare senza tua conferma (cambiano flussi o grafica d'uso)

38. **Pulsanti rapidi `Oggi` / `Ieri` in `Nuova spesa` e `Registra dividendo`** — *verificato* (screenshot `mobile_movement.png`, `desktop_securities.png`)
    - **Dove:** `frontend/src/app/movement.tsx:876-877`, `frontend/src/app/securities.tsx`
    - **Nota:** `DESIGN.md` indica tra le "Cose da evitare" i pulsanti `Oggi / Ieri`, ma sono un flusso rapido di inserimento quotidiano. **Rimandata a tua conferma** prima di rimuoverli.

39. **Campo filtro manuale `Periodo (AAAA-MM)` in `Backup ed export`** — *sospetto*
    - **Dove:** `frontend/src/app/archive.tsx:451`
    - **Nota:** `DESIGN.md` vieta campi data da scrivere a mano; è dentro i filtri opzionali della pagina di servizio `/archive`. Si può sostituire con un `Picker` di mesi (verificando prima che non rompa i test E2E).

40. **Titolo pagina `Categorie` nelle Impostazioni vs glossario `DESIGN.md`** — *sospetto*
    - **Dove:** `frontend/src/app/categories.tsx:28,60`
    - **Nota:** Il glossario di `DESIGN.md` suggerisce `"Gestisci categorie"` per distinguerla dalla prima tab `"Categorie"`. **Rimandata a tua conferma** (tocca etichette visibili e test E2E).

---

## Zone controllate e risultate a posto

- **Motore contabile (`frontend/src/domain/ledger/`)**: aritmetica esatta in unità minori con `BigInt`, nessun floating point su saldi/totali/divisioni, date UTC sicure rispetto a fusi orari e anni bisestili, ripartizione proporzionale dei rimborsi corretta.
- **Migrazioni e backup (`schema.ts`, `backup.ts`, `encrypted-backup.ts`)**: migrazioni append-only, ripristino retrocompatibile testato dalla v1 alla v25, cifratura AES-256-GCM con `scrypt` e AAD, export CSV protetto da formula injection (`=`, `+`, `-`, `@`, fullwidth, newline).
- **Compatibilità Hermes su `Intl.*`**: nessun uso diretto non protetto di `Intl.*` in tutta l'app (`format.ts` controlla `typeof Intl.DisplayNames === 'function'`).
- **Sicurezza sync personale, PIN e moduli nativi**: PIN hashato con `scrypt` + sale casuale e confronto a tempo costante; `LockGate` copre l'app in background; `FLAG_SECURE` attivo su Android; backend sync tutto con query SQL parametrizzate, nessuna SQL injection, controllo ruoli e isolamento tra archivi/spazi verificati; zero segreti o `personal-data` nella repo e nella cronologia Git; Service Worker mette in cache solo asset statici e mai `/sealed/*` o dati utente.
- **Traduzioni (`frontend/src/i18n/`)**: 2.251 chiavi inglesi verificate automaticamente: **0 chiavi duplicate**, **0 placeholder mancanti**, **0 stringhe `t(...)` senza traduzione inglese**.
- **Design system e contrasto**: zero colori scritti a mano nelle schermate, zero `ActivityIndicator` al posto degli scheletri, `<TabList>` figlio diretto di `<Tabs>`, tema chiaro e scuro coerenti e leggibili in tutti gli screenshot controllati (Home, Conti, Movimenti, Analisi, Investimenti, Impegni, Da rivedere, Impostazioni, Calendario, Scontrino, Importa, Backup).

---

## Cosa non è stato possibile verificare

- **iPhone reale (Expo Go e build nativa)**: fluidità delle animazioni, gesture (trascinamento sheet, swipe sulle righe), aptica, tastiera iOS reale, Face ID / Touch ID, Apple Pay / Wallet App Intents, Comandi Rapidi, widget iOS, Apple Vision OCR, VoiceOver e Dynamic Type di sistema.
- **Android reale / emulatore**: Material 3 `NativeTabs` e FAB, `FLAG_SECURE`, ML Kit OCR, widget adattivi, scorciatoie icona, Condividi con Quadra, TalkBack.
- **Build nativa EAS / TestFlight e server homelab reale**: non eseguiti in questo ambiente.
