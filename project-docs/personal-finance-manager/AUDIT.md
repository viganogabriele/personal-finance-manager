# Audit completo di Quadra

Data analisi: 29 dicembre 2026.  
Base controllata: `main` (`d29e086`), esaminati `frontend/`, `backend/`, `modules/`, `plugins/`, `targets/`, `scripts/`, `.github/`.  
Controlli automatici eseguiti: `pnpm exec tsc --noEmit`, `pnpm test` (432/432 verdi), `backend` `tsc --noEmit`, test PostgreSQL backend (`sync-pairing`, `spaces`, `sync`), `pnpm build:web`, `pnpm audit`, scansione segreti in repo e cronologia Git, ispezione visiva di screenshot Web (390 px e 1280 px, tema scuro e chiaro, con dati demo) prima e dopo le correzioni, e test end-to-end `test-web-release.cjs`.

---

## Stato riepilogativo delle correzioni

- **PR #117 (`audit/1-dati-sync-hermes`)**: voci **#1, #2, #3, #11, #12, #13, #14, #29, #30, #31** (integrità dati, importi, sync, Hermes) + 10 nuovi test di regressione.
- **PR #118 (`audit/2-sicurezza-backend`)**: voci **#4 (parte Android `allowBackup="false"`), #5, #15, #16, #32, #33, #34, #35** (sicurezza, backend, rilascio) + nuovi test frontend e PostgreSQL.
- **PR #120 (`audit/3-bug-funzionali-stati`)**: voci **#8, #9, #10, #17, #23, #24, #25, #36** (bug funzionali, stati d'errore, doppi tocchi, `Pressable` annidati, testi/etichette).
- **PR #121 (`audit/4-fluidita-accessibilita-grafica`)**: voci **#7, #18, #19, #20, #21, #22, #26, #27, #28** (tastiera iOS in `Overlay`, `PeriodPanel`/`SourceMenu`, focus tastiera Web, barra laterale desktop e frecce indietro, Riduci movimento, ARIA, aree di tocco ≥ 44 pt, paginazione rimborsi, rifiniture `DESIGN.md`).
- **Chiusa senza modifica (comportamento intenzionale)**: voce **#6** (protezione DoS già verificata da `backend/tests/sync-pairing.test.mjs:151`).
- **Rimandate (con motivo)**:
  - **#4 (parte `space_links` in SQLite/IndexedDB)**: spostare/cifrare i segreti locali di `space_links` fuori dal DB tocca il formato delle sessioni locali degli spazi già collegati; conviene decidere insieme la strategia di migrazione.
  - **#37 (`pnpm audit` frontend)**: tutte le segnalazioni riguardano solo dipendenze di build/CLI (`@expo/cli`, `react-devtools-core`, `@bacons/apple-targets`), mai il bundle runtime dell'app; `backend` ha 0 vulnerabilità. Si aggiornano con le prossime release di Expo SDK senza rompere `expo install --check`.
  - **#38, #39, #40**: toccano flussi d'uso esistenti (`Oggi`/`Ieri` in `Nuova spesa` e `Registra dividendo`, campo filtro `AAAA-MM` in `/archive`, titolo `Categorie` nelle Impostazioni); rimandate a tua conferma prima di cambiarle.

---

## Elenco dei problemi

### Alta gravità (dati, crash, sicurezza)

1. **[Risolta — PR #117]** **Crash su iPhone e Android (Hermes) quando si scollega un conto da uno spazio condiviso** — *verificato con test*
   - **Dove:** `frontend/src/features/sync/space-detach.ts:50`
   - **Correzione:** Sostituito `structuredClone(source)` con `JSON.parse(JSON.stringify(source)) as BackupTables`. Test in `frontend/tests/audit-2026-12.test.mjs`.

2. **[Risolta — PR #117]** **Blocco del sync in conflitto irrisolvibile se due dispositivi creano la stessa persona e uno aggiunge un rimborso** — *verificato con test*
   - **Dove:** `frontend/src/features/sync/merge.ts:128-131`
   - **Correzione:** Rimappati `reimbursement_shares.id` e `reimbursement_receipts.share_id` in `adoptRemoteNames`. Test in `frontend/tests/audit-2026-12.test.mjs`.

3. **[Risolta — PR #117]** **Cambiare valuta a un conto di investimento lascia i titoli nella vecchia valuta** — *verificato con test*
   - **Dove:** `frontend/src/features/local-ledger/archive.ts:1255-1305`
   - **Correzione:** Aggiunta `securities` al controllo `dependentAmount` (blocca cambio decimali) e aggiornata `securities.currency` nella stessa transazione quando i decimali coincidono. Test in `frontend/tests/audit-2026-12.test.mjs`.

4. **[Parzialmente risolta — PR #118; parte `space_links` rimandata]** **Chiavi e token degli spazi condivisi salvati in chiaro nel database locale (e `android:allowBackup` attivo)** — *sospetto*
   - **Dove:** `frontend/src/features/local-ledger/schema.ts:363`, `frontend/src/features/sync/space-link.ts:6-57`, `frontend/plugins/with-android-system.js`
   - **Correzione applicata:** Impostato `android:allowBackup="false"` in `with-android-system.js` (test in `audit-2026-12.test.mjs`).
   - **Rimandata:** Spostare i segreti di `space_links` in SecureStore (mobile) / sessione protetta (Web) richiede di cambiare il formato di salvataggio locale degli spazi condivisi: da concordare prima.

5. **[Risolta — PR #118]** **Deploy homelab nel workflow di rilascio senza verifica chiave host SSH, quoting fragile e file in `/tmp`** — *sospetto*
   - **Dove:** `.github/workflows/quadra-release.yml:199-205`
   - **Correzione:** Verifica chiave host tramite `QUADRA_HOMELAB_KNOWN_HOSTS` e `StrictHostKeyChecking=yes`, validazione `QUADRA_HOMELAB_DIR`, upload tarball in file privato dentro `$DEST` e pulizia con `trap`.

6. **[Chiusa — comportamento intenzionale]** **Retry su `POST /sealed/family/claim`** — *verificato*
   - **Dove:** `backend/src/sync-http.ts:76-82`, `backend/src/sync-store.ts:413`
   - **Esito:** `backend/tests/sync-pairing.test.mjs:151` verifica esplicitamente che un invito familiare già riscattato venga rifiutato con `401` prima di leggere il body da 32 MB (protezione DoS intenzionale). Non modificata.

7. **[Risolta — PR #121]** **Tastiera iOS che copre i campi dentro `Sheet` e `Picker`** — *sospetto*
   - **Dove:** `frontend/src/ui/overlay.tsx:160-161`
   - **Correzione:** Rimosso `position: 'absolute'` da `sheetSlot` e `centerSlot` (sostituito con `flex: 1, width: '100%'`) così il `paddingBottom` di `KeyboardAvoidingView` solleva davvero il contenuto sopra la tastiera iOS.

8. **[Risolta — PR #120]** **Schermate `/securities` e `/spaces` bloccate su scheletro infinito se l'archivio locale va in errore** — *sospetto*
   - **Dove:** `frontend/src/app/securities.tsx`, `frontend/src/app/spaces.tsx`
   - **Correzione:** Usato `<ArchiveStatus status={...} onRetry={retry} />` quando `state.status !== 'ready'`.

9. **[Risolta — PR #120]** **Doppio tocco rapido può creare movimenti o salvataggi duplicati** — *sospetto*
   - **Dove:** `securities.tsx`, `receive-sheet.tsx`, `balance-sheet.tsx`, `valuation-sheet.tsx`, `account-editor.tsx`, `starter-card.tsx`, `apple-pay.tsx`
   - **Correzione:** Aggiunto blocco sincrono con `useRef(false)` in tutti gli handler di salvataggio asincroni elencati.

10. **[Risolta — PR #120]** **Pulsante "Riprova" inattivo in `Da rivedere` se fallisce solo la coda bozze** — *sospetto*
    - **Dove:** `frontend/src/app/drafts.tsx:48-55`
    - **Correzione:** `onRetry` chiama sia `retry()` sia `refreshDraftQueue()`.

---

### Media gravità (logica, sicurezza, usabilità)

11. **[Risolta — PR #117]** **Modificare un movimento di dividendo lascia un `security_id` incoerente** — *verificato con test*
    - **Dove:** `frontend/src/features/local-ledger/archive.ts`
    - **Correzione:** Azzerato `security_id = NULL` in `saveMovement` se il movimento cambia tipo o conto. Test in `audit-2026-12.test.mjs`.

12. **[Risolta — PR #117]** **Cambio valuta del conto concorrente con modifica a `forecast_scenarios` si fonde in silenzio** — *verificato con test*
    - **Dove:** `frontend/src/features/sync/merge.ts:152`
    - **Correzione:** Aggiunte `forecast_scenarios` e `securities` a `checkCurrencyChanges`. Test in `audit-2026-12.test.mjs`.

13. **[Risolta — PR #117]** **Modifica in blocco (`updateMovementMetadata`) non blocca i `privateTransfer` altrui negli spazi condivisi** — *verificato con test*
    - **Dove:** `frontend/src/features/local-ledger/archive.ts`
    - **Correzione:** Rifiutato `movement.privateTransfer` in `updateMovementMetadata`. Test in `audit-2026-12.test.mjs`.

14. **[Risolta — PR #117]** **Import CSV broker: più dividendi nello stesso giorno sullo stesso ISIN sommano male le tasse e quantità/prezzi negativi diventano positivi** — *verificato con test*
    - **Dove:** `frontend/src/domain/ledger/securities.ts`
    - **Correzione:** Rifiutati prezzi negativi e quantità negative su acquisti; migliorato abbinamento ritenute sui dividendi dello stesso giorno/ISIN. Test in `audit-2026-12.test.mjs`.

15. **[Risolta — PR #118]** **Header di sicurezza HTTP mancanti in `backend/Caddyfile.example`** — *sospetto*
    - **Dove:** `backend/Caddyfile.example`
    - **Correzione:** Aggiunti `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` e `Content-Security-Policy` compatibile con la PWA e WASM.

16. **[Risolta — PR #118]** **Server di sync senza limiti su frequenza richieste e numero di inviti pendenti** — *verificato con test*
    - **Dove:** `backend/src/sync-http.ts`, `backend/src/sync-store.ts`, `backend/src/space-store.ts`
    - **Correzione:** Limite di 20 inviti pendenti attivi per archivio/spazio e rate limit leggero per IP sugli endpoint pubblici di claim/peek. Test in `backend/tests/sync-pairing.test.mjs`.

17. **[Risolta — PR #120]** **`Pressable` annidati in `FilterChip` e `TagsScreen` aprono il picker o cambiano pagina al clic sul Web** — *sospetto*
    - **Dove:** `frontend/src/ui/picker.tsx`, `frontend/src/app/tags.tsx`
    - **Correzione:** Separati i `Pressable` come fratelli dentro un `View` contenitore.

18. **[Risolta — PR #121]** **Selettore periodo (`PeriodPanel`) e `SourceMenu` tagliati su schermi bassi e mancato aggiornamento mese/anno con le scorciatoie** — *sospetto*
    - **Dove:** `frontend/src/ui/period-picker.tsx`, `frontend/src/ui/date-picker.tsx`, `frontend/src/components/source-menu.tsx`
    - **Correzione:** Clamping `maxHeight` alla viewport con `ScrollView`, sincronizzazione `year`/`month` al cambio esterno e `flexWrap: 'wrap'` sulle scorciatoie.

19. **[Risolta — PR #121]** **Anello di focus tastiera assente sul Web (`DESIGN.md`)** — *sospetto*
    - **Dove:** `frontend/src/global.css`, `frontend/src/ui/picker.tsx`
    - **Correzione:** Aggiunto `:focus-visible` in `global.css` (con colore accento scuro/chiaro) e bordo `color.accent` sul campo ricerca di `Picker` quando focalizzato.

20. **[Risolta — PR #121]** **Nove rotte secondarie assenti da `sections.ts` e freccia indietro `<` su desktop per pagine della barra laterale** — *verificato con screenshot prima/dopo*
    - **Dove:** `frontend/src/ui/navigation/sections.ts`, `frontend/src/app/drafts.tsx`, `frontend/src/app/settings.tsx`
    - **Correzione:** Aggiunte tutte le 9 rotte in `sections.ts` e nascosta la freccia indietro su desktop in `drafts.tsx` e `settings.tsx`.

21. **[Risolta — PR #121]** **Animazioni di pressione ignorano "Riduci movimento"** — *sospetto*
    - **Dove:** `frontend/src/ui/components.tsx`, `frontend/src/ui/kpi-card.tsx`, `frontend/src/components/app-tabs.tsx`, `frontend/src/components/app-tabs.web.tsx`
    - **Correzione:** Saltate molla e scala di pressione quando `prefersReducedMotion()` è `true`.

22. **[Risolta — PR #121]** **Stati ARIA non validi su `Chip`, `ChoiceRow`, scorciatoie `PeriodPanel`, `Bars` e `SpacesScreen`** — *sospetto*
    - **Dove:** `components.tsx`, `period-picker.tsx`, `charts.tsx`, `spaces.tsx`
    - **Correzione:** Usati `selectedProps()`, `checked` sui radio, `accessibilityRole="button"` sulle barre interattive e `accessibilityLiveRegion="polite"` per le notifiche di `spaces.tsx`.

23. **[Risolta — PR #120]** **Inizializzazione obsoleta del modulo in `/debts?new=1`** — *sospetto*
    - **Dove:** `frontend/src/app/debts.tsx`
    - **Correzione:** Apertura del modulo in `useEffect` quando `state.status === 'ready'` con la `primary_currency` corretta.

24. **[Risolta — PR #120]** **Testo rotto `"tra scaduto"` / `"in matured"` per investimenti già scaduti** — *sospetto*
    - **Dove:** `frontend/src/features/accounts/investments-screen.tsx`
    - **Correzione:** Gestito `maturity.remaining.past` separatamente.

25. **[Risolta — PR #120]** **Pulsante distruttivo "Scollega da questa copia" senza conferma in `/sync` quando bloccato** — *sospetto*
    - **Dove:** `frontend/src/app/sync.tsx`
    - **Correzione:** Avvolto in `<Confirmed>`.

26. **[Risolta — PR #121]** **Liste non paginate in `/reimbursements` su archivi lunghi** — *sospetto*
    - **Dove:** `frontend/src/app/reimbursements.tsx`
    - **Correzione:** Paginate le quote con anteprima da 25 elementi e pulsante "Mostra tutte".

27. **[Risolta — PR #121]** **Aree di tocco sotto i 44×44 pt ed etichette screen reader non localizzate** — *sospetto*
    - **Dove:** `category-editor.tsx`, `people.tsx`, `account-editor.tsx`, `analysis-screen.tsx`, `movement.tsx`, `sidebar.tsx`
    - **Correzione:** Aumentati `hitSlop` e dimensioni a ≥ 44 pt e localizzate le etichette di colori/icone.

28. **[Risolta — PR #121]** **Simboli `·` vietati da `DESIGN.md` nei testi visibili e dettagli grafici minori** — *verificato con screenshot prima/dopo*
    - **Dove:** `index.tsx`, `movement.tsx`, `analysis-screen.tsx`, `account-detail.tsx`, `securities.tsx`, `spaces.tsx`, `forecast.tsx`, `valuation-sheet.tsx`, `family-sync.tsx`, `charts.tsx`, `trend-charts.tsx`, `category-tile.tsx`, `keypad.tsx`
    - **Correzione:** Sostituiti `·` con `, `, errori in `color.negative`, etichetta singola parola nel `ConfirmDialog` di `family-sync.tsx`, testi minimi ≥ 11 pt e `radius.button` nel tastierino.

---

### Bassa gravità (rifiniture, edge case, infra)

29. **[Risolta — PR #117]** **`deleteCategory` genera un errore SQLite grezzo se esiste una `merchant_rule` associata** — *verificato con test*
30. **[Risolta — PR #117]** **`parseFrankfurterRates` annulla tutti i cambi se una singola valuta ha formato insolito** — *verificato con test*
31. **[Risolta — PR #117]** **`sync-contract.ts` rifiuta le bozze con sorgente `'receipt'`** — *verificato con test*
32. **[Risolta — PR #118]** **Permessi troppo ampi in `quadra-release.yml` (`contents: write` a livello workflow)** — *risolta*
33. **[Risolta — PR #118]** **Contatore tentativi PIN sul Web non sincronizzato tra schede aperte contemporaneamente** — *verificato con test*
34. **[Risolta — PR #118]** **Sostituzione non atomica della cartella APK in `publish-apk.sh`** — *risolta*
35. **[Risolta — PR #118]** **`SpaceStore.linkOwnerDevice` non rifiuta il riuso del token personale come token dello spazio** — *verificato con test*
36. **[Risolta — PR #120]** **Piccoli difetti di testo, etichette multiple (`#tag1 #tag2`), pulsante Salva in `people.tsx`, `'BCE'` e placeholder CSV tradotti, locale ricerca archivio** — *risolta*
37. **[Rimandata — solo dev/build]** **Dipendenze segnalate da `pnpm audit` nel frontend** — *verificato* (`@expo/cli`, `react-devtools-core`, `@bacons/apple-targets`; 0 impatto runtime; `backend` 0 vulnerabilità).

---

### Voci rimandate a tua conferma (cambiano flussi o etichette d'uso)

38. **[Rimandata]** **Pulsanti rapidi `Oggi` / `Ieri` in `Nuova spesa` e `Registra dividendo`** (`movement.tsx:876-877`, `securities.tsx`) — `DESIGN.md` li sconsiglia, ma sono un flusso quotidiano di inserimento rapido.
39. **[Rimandata]** **Campo filtro manuale `Periodo (AAAA-MM)` in `Backup ed export`** (`archive.tsx:451`) — dentro i filtri opzionali della pagina di servizio.
40. **[Rimandata]** **Titolo pagina `Categorie` nelle Impostazioni vs glossario `DESIGN.md` (`Gestisci categorie`)** (`categories.tsx:28,60`) — cambia un'etichetta visibile.

---

## Zone controllate e risultate a posto

- **Motore contabile (`frontend/src/domain/ledger/`)**: aritmetica esatta in unità minori con `BigInt`, nessun floating point su saldi/totali/divisioni, date UTC sicure rispetto a fusi orari e anni bisestili, ripartizione proporzionale dei rimborsi corretta.
- **Migrazioni e backup (`schema.ts`, `backup.ts`, `encrypted-backup.ts`)**: migrazioni append-only, ripristino retrocompatibile dalla v1 alla v25, cifratura AES-256-GCM con `scrypt` e AAD, export CSV protetto da formula injection.
- **Compatibilità Hermes su `Intl.*`**: nessun uso diretto non protetto di `Intl.*` in tutta l'app.
- **Sicurezza sync personale, PIN e moduli nativi**: PIN hashato con `scrypt` + sale casuale e confronto a tempo costante; `LockGate` copre l'app in background; `FLAG_SECURE` attivo su Android; backend sync tutto con query SQL parametrizzate e controllo ruoli; zero segreti o `personal-data` nella repo e nella cronologia Git; Service Worker mette in cache solo asset statici e mai `/sealed/*` o dati utente.
- **Traduzioni (`frontend/src/i18n/`)**: 0 chiavi duplicate, 0 placeholder mancanti, 0 stringhe `t(...)` senza traduzione inglese.
- **Design system e contrasto**: zero colori scritti a mano nelle schermate, zero `ActivityIndicator` al posto degli scheletri, `<TabList>` figlio diretto di `<Tabs>`, tema chiaro e scuro coerenti.

---

## Cosa non è stato possibile verificare

- **iPhone reale (Expo Go e build nativa)**: fluidità reale delle animazioni, gesture (trascinamento sheet, swipe sulle righe), aptica, tastiera iOS reale, Face ID / Touch ID, Apple Pay / Wallet App Intents, Comandi Rapidi, widget iOS, Apple Vision OCR, VoiceOver e Dynamic Type di sistema.
- **Android reale / emulatore**: Material 3 `NativeTabs` e FAB, `FLAG_SECURE`, ML Kit OCR, widget adattivi, scorciatoie icona, Condividi con Quadra, TalkBack.
- **PowerSync Docker test locale (`powersync.test.mjs`)**: fallito solo per permessi bind-mount di Docker rootless su `/quadra-service.json` (non legato al codice Quadra).
- **Build nativa EAS / TestFlight e server homelab reale**.
