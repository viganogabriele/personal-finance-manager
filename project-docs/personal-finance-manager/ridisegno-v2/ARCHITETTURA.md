# Architettura del ridisegno v2 (bozza)

Bozza per la discussione: **nessuna riga di codice e nessuna migrazione** in questa PR. Descrive come l'interfaccia v2 si appoggia al codice che c'è oggi (`frontend/src/`) senza riscrivere il registro (`src/domain/ledger`, `src/features/local-ledger`).

Indice: [Registro delle sezioni](#registro-delle-sezioni) · [Registro delle fonti di inserimento](#registro-delle-fonti-di-inserimento) · [Scontrino](#scontrino) · [Investimenti](#investimenti) · [Temi e token](#temi-e-token) · [Vincoli che restano](#vincoli-che-restano)

## Registro delle sezioni

Oggi tab, barra laterale e Impostazioni elencano le pagine ognuno per conto suo (`components/app-tabs.tsx`, `components/app-tabs.ios.tsx`, `components/sidebar.tsx`, `app/settings.tsx`). Aggiungere una sezione vuol dire toccarli tutti e capita che uno resti indietro (AUDIT T-08, T-14). Nel v2 c'è **una sola lista** da cui tutto il resto si ricava.

File proposto: `src/ui/navigation/sections.ts` (solo dati e tipi, nessuna schermata).

```ts
type SectionId = 'categories' | 'accounts' | 'movements' | 'analysis' | 'commitments'
  | 'review' | 'settings' | 'investments' | 'goals' | 'reports';

type Section = {
  id: SectionId;
  label: string;              // chiave di t('…'), in italiano
  icon: IconName;             // dal set di icone di src/ui
  route: Href;                // percorso Expo Router
  mobile:
    | { kind: 'tab'; order: 1 | 2 | 4 | 5 }   // il 3 è il pulsante +
    | { kind: 'home-link' }                    // chip o card nella Home
    | { kind: 'accounts-segment' }             // segmento dentro Conti
    | { kind: 'header' }                       // icona in alto a destra
    | { kind: 'settings' };                    // riga in Impostazioni
  desktop: { group: 'main' | 'tools' | 'footer'; order: number };
  badge?: 'reviewCount' | 'dueCount';          // numero da mostrare accanto
  enabled: boolean | ((prefs: Preferences) => boolean);
  status?: 'soon';                             // "In arrivo": visibile ma non apribile
};
```

Le sezioni di oggi e del futuro vicino:

| id | Etichetta | Mobile | Desktop | Note |
| --- | --- | --- | --- | --- |
| `categories` | Categorie | tab 1 | main 1 | La Home. |
| `accounts` | Conti | tab 2 | main 2 | Segmento Liquidità · Investimenti quando `investments` è attiva. |
| `movements` | Movimenti | tab 4 | main 3 | |
| `analysis` | Analisi | tab 5 | main 4 | |
| `commitments` | Impegni | home-link (chip "Ti devono", card "Prossimi pagamenti") | main 5 | Rimborsi, prestiti, abbonamenti. Badge `dueCount`. |
| `investments` | Investimenti | accounts-segment | main 6 | Spenta finché non esiste il modello dati. |
| `review` | Da rivedere | header (icona con numero) | tools 1 | La coda `payment_drafts` di oggi (`app/drafts.tsx`). Badge `reviewCount`. |
| `goals` | Obiettivi | home-link | tools 2 | Oggi `savings_goals`; futuro. |
| `reports` | Report | settings | tools 3 | Futuro: esportazione PDF / CSV. |
| `settings` | Impostazioni | header | footer | |

Cosa si ricava dalla lista:

- **Tab bar** (`app-tabs.tsx`, `app-tabs.ios.tsx`): filtra `mobile.kind === 'tab'`, ordina, mette il `PlusButton` al posto 3. `<TabList>` resta figlio diretto di `<Tabs>` (Hermes / iPhone): la lista produce i `<TabTrigger>`, non un contenitore.
- **Barra laterale** (`sidebar.tsx`): raggruppa per `desktop.group`, mostra i badge.
- **Impostazioni**: una sezione "Sezioni" con un interruttore per quelle facoltative (Investimenti, Obiettivi), salvato in `preferences` (tabella già esistente).
- **Intestazioni**: `PageHeader` chiede alla lista le icone `header` e i loro badge.
- **Test**: uno unitario controlla che ci siano esattamente quattro tab, ordini unici, che ogni `route` esista e che ogni `label` abbia la traduzione inglese.

Le etichette dei pulsanti cercati da `.github/scripts/test-web-release.cjs` e `test-sync-web.mjs` arrivano da qui: se cambiano, gli script vanno aggiornati nella stessa PR (regola di AGENTS.md).

## Registro delle fonti di inserimento

Un movimento può arrivare da posti diversi. Oggi l'aggiunta manuale (`features/quick-add`), l'import di 1Money (`features/import-one-money`) e le bozze (`payment_drafts`, con `source IN ('manual','wallet','receipt')`) sono strade separate. Nel v2 sono **fonti** di un registro, e il menu del `+` è costruito da lì.

File proposto: `src/features/sources/registry.ts`.

```ts
type SourceId = 'manual-expense' | 'manual-income' | 'transfer'
  | 'receipt' | 'recurring' | 'import' | 'wallet';

type Source = {
  id: SourceId;
  label: string; hint: string; icon: IconName;
  kind: 'manual' | 'automatic';
  // manual: apre una card e salva subito
  // automatic: produce bozze che finiscono in "Da rivedere"
  open: (ctx: SourceContext) => void;
  available: (platform: Platform, prefs: Preferences) => boolean | 'soon';
  menuOrder: number | null;     // null = non compare nel menu del +
};
```

| Fonte | Tipo | Dove compare | Stato |
| --- | --- | --- | --- |
| Spesa | manuale | tocco sul `+`, prima riga del menu | c'è (quick-add) |
| Entrata | manuale | menu del `+` | c'è |
| Trasferimento | manuale | menu del `+` | c'è |
| Scontrino | automatica | menu del `+` | attiva, vedi [Scontrino](#scontrino) |
| Ricorrente | automatica | menu del `+` (crea la regola), poi bozze alla scadenza | c'è (`recurrences`) |
| Import CSV / 1Money | automatica | menu del `+` (ultima riga) e Impostazioni | c'è |
| Apple Pay / Wallet | automatica | menu del `+` come "In arrivo" | sbloccata il 13 dicembre 2026: voce P3-02 del piano |

Regole comuni:

1. **Le fonti automatiche non scrivono mai direttamente nel registro.** Il salvataggio in archivio richiede una conferma esplicita. Per lo scontrino, «Salva per dopo» scrive una bozza `receipt` in `payment_drafts`.
2. **Una sola card di conferma** per tutte le bozze: la stessa dell'aggiunta manuale, con in cima la fonte ("Da scontrino · 30 nov") e i campi incerti evidenziati. Conferma → movimento; Scarta → bozza `discarded`; Collega → `matched` a un movimento esistente (oggi c'è già).
3. **Doppioni**: prima di proporre una bozza si cerca un movimento con lo stesso importo, conto e data ±2 giorni; se c'è, la card propone "È già questo?".
4. **Categoria proposta** dalle `merchant_rules` (tabella già esistente); la scelta dell'utente aggiorna la regola.
5. Il numero sull'icona **Da rivedere** è il conteggio delle bozze `pending`.

## Scontrino

### Flusso (disegnato nel prototipo, schermate 10 e 11)

1. **Scegli la foto.** Dal menu del `+` → "Scontrino". Su iPhone si apre la fotocamera a tutto schermo con la cornice e il pulsante di scatto; in basso "Galleria". Sul Web si può trascinare, incollare o scegliere un file da disco (PNG, JPG, HEIC, WebP o la prima pagina di un PDF).
2. **Anteprima.** La cornice aiuta a inquadrare lo scontrino. «Rifai» e «Usa» consentono di verificare la foto intera prima di proseguire.
3. **Lettura.** Sul Web uno scheletro occupa la card mentre il browser legge lo scontrino. La prima lettura scarica worker e modello italiano dallo stesso sito di Quadra. Le letture successive possono funzionare offline.
4. **Campi proposti.** Esercente, data, totale, conto (l'ultimo usato con quell'esercente), categoria (da `merchant_rules`), eventuali righe. Ogni campo ha un livello di confidenza: alto = testo normale; basso = bordo `warn` e "Controlla". Il totale si legge dalla riga "TOTALE"/"TOTAL" e si verifica con la somma delle righe; se non torna, il campo è segnato.
5. **Conferma.** Stessa card dell'aggiunta manuale con "Salva spesa". Opzioni «Dividi con…» per i rimborsi e «Allega la foto», spenta di default. «Salva per dopo» manda la bozza in Da rivedere. Le foto allegate restano nell’archivio locale Web o nella cache di Expo Go, che iOS può svuotare. Backup e sincronizzazione includono i dati contabili, senza le foto.
6. **Esito.** Toast "Spesa salvata · Annulla".

Le cifre lette si convertono con `normalizeAmountInput` (`src/ui/format.ts`), mai con `replace(',', '.')`; le date con le funzioni di `format.ts` (niente `Intl` diretto per Hermes).

### Opzioni per l’OCR

| Opzione | Dove gira | Privacy | Costo | Qualità su scontrini italiani | Vincoli |
| --- | --- | --- | --- | --- | --- |
| **A. OCR del sistema** — Apple Vision (`VNRecognizeTextRequest`) su iPhone, ML Kit Text Recognition su Android | sul telefono | ottima: la foto non esce | zero | buona, veloce | Richiede un modulo nativo → **dev build**, non funziona in Expo Go. Le build native sono congelate in P1. |
| **B. Tesseract.js** (WebAssembly) | nel browser (Web) | ottima | zero | discreta; peggiore su carta termica sbiadita | Modello italiano e motore caricati alla prima lettura Web. Tempo variabile in base al dispositivo. |
| **C. Servizio esterno** (Google Vision, Azure, AWS Textract, un modello multimodale) | server di terzi | **la foto esce dal dispositivo**: contiene esercente, luogo, ultime cifre della carta | a consumo | ottima, estrae anche le righe | Chiavi da custodire, backend da esporre, consenso esplicito. Contrario allo spirito "locale prima di tutto". |
| **D. OCR sul server di casa** (homelab) | server proprio | buona | zero a consumo | come B o meglio | Homelab sbloccato il 13 dicembre 2026; resta un'opzione, non una voce del piano. |

Quadra usa il parser TypeScript condiviso per Tesseract.js sul Web e Apple Vision su iPhone. Il modulo Vision accetta un file locale e restituisce testo, confidenza e posizione. La foto e il testo grezzo OCR vengono elaborati sul dispositivo. Vision è implementato e attende la prova con una dev build, come indicato nel [piano V2-11](./PIANO_RIDISEGNO_V2.md#v2-11--scontrino--parti-1-e-2-fatte-parte-3-iphone-da-verificare).

In Expo Go si può scattare o scegliere una foto e compilare i campi con la foto accanto. L’anteprima segnala che la lettura automatica è assente.

## Investimenti

**Approvato dal proprietario il 3 dicembre 2026** (Area I del [piano](../PIANO_IMPLEMENTAZIONE.md#coda-per-gli-agenti)). Questa sezione **sostituisce** la bozza con `holdings`, `holding_lots` e `prices`: dopo la ricerca sulle fonti di prezzi (nessuna fonte gratuita, ufficiale e stabile per azioni ed ETF europei) e le scelte del proprietario, la prima versione tiene **solo ciò che si può sapere senza servizi esterni**. Mockup: [investimenti/index.html](./investimenti/index.html) (6 schermate, scuro e chiaro, mobile e desktop).

### Dove sta nella navigazione

Decisione P7: **dentro Conti** su iPhone, con il segmento Liquidità · Investimenti; **voce propria** nella barra laterale su desktop. Il patrimonio in Conti mostra le due parti ("Liquidità 7.545,46 € · Investimenti 9.752,00 €").

### Idea

Per ogni conto di investimento Quadra mostra tre numeri, che non si mescolano:

| Numero | Cos'è | Da dove viene |
| --- | --- | --- |
| **Versato** | Quanto hai messo | Automatico: il saldo contabile del conto, fatto di trasferimenti dagli altri conti (anche tra valute) |
| **Valore oggi** | Quanto vale ora, lordo e prima delle tasse | A mano, **un numero per conto** e una data (si copia dall'app del broker o dal simulatore). Facoltativo: senza, il conto conta al versato |
| **A scadenza** | "Nel 2029 avrò circa X" | A mano, una volta: data e cifra. Solo promemoria, **mai nel totale** |

Guadagno = valore − versato, sempre scritto "lordo, non realizzato": può scendere fino a zero e, se vendi, si pagano le imposte sul guadagno. **Quadra non calcola tasse né interessi** e non simula buoni o depositi: la cifra la scrive chi la conosce.

### Quando un conto è un investimento

Regola per l'utente: *puoi riavere tutti i soldi domani senza perdere niente?* Sì → liquidità (Conto, Risparmi; gli interessi sono entrate in una categoria "Interessi", per un conto con rendimento giornaliero basta il Bilancio mensile). No, o il valore dipende dal giorno → tipo di conto **Investimenti** (conto titoli, buono postale, deposito vincolato).

### Modello dati (v1, una migrazione)

Nessuna tabella di strumenti, operazioni o prezzi. Il tipo di conto è `accounts.kind = 'investment'` (la colonna esiste già e non ha vincoli). Si aggiunge in coda a `schema.ts`:

```sql
ALTER TABLE accounts ADD COLUMN matures_on TEXT;          -- data di scadenza, AAAA-MM-GG (promemoria)
ALTER TABLE accounts ADD COLUMN maturity_minor INTEGER    -- cifra attesa a scadenza, unità minori della valuta del conto
  CHECK (maturity_minor IS NULL OR maturity_minor >= 0);
CREATE TABLE account_valuations (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  date TEXT NOT NULL,                                     -- AAAA-MM-GG
  value_minor INTEGER NOT NULL CHECK (value_minor >= 0),  -- valore del conto in quel giorno
  PRIMARY KEY (account_id, date)
);
```

Backup: versione **20** solo quando serve (c'è una valutazione o una scadenza), altrimenti si scrive la versione precedente. `readBackupTables` accetta le versioni 1–19 (colonne a `null`, tabella vuota). Chiave di fusione per il sync: `account_valuations` → `account_id`, `date`.

### Cosa si calcola (`src/domain/ledger/investments.ts`, funzioni pure con test)

- **Valore in una data** = ultima valutazione fino a quel giorno **più** i versamenti netti fatti dopo (saldo di oggi − saldo alla data della valutazione). Senza valutazioni = versato. Così un nuovo versamento non fa sembrare una perdita.
- **Guadagno lordo** = valore − versato (con percentuale in punti base, mai in virgola mobile sulle somme).
- **Tempo alla scadenza** in anni e mesi, e **cifra attesa − versato** come guadagno a scadenza.
- **Patrimonio** = liquidità + valore degli investimenti, con i cambi di riferimento già usati dai conti. I conti di investimento restano **fuori** dal chip Saldo della Home e dalla previsione a 30 giorni (non sono liquidità).
- **Andamento**: la linea dei versamenti (vera, dai trasferimenti) e i punti dei valori inseriti, senza interpolazioni.

### Interessi (Area I, ultima voce)

Una categoria di entrata può "contare come rendimento" (preferenza `interest_categories`, elenco di id). Investimenti mostra "Interessi ricevuti quest'anno" (entrate di quelle categorie, da qualunque conto) accanto al guadagno lordo dei conti, senza sommarli.

### Fuori dalla v1

Strumenti con quantità e prezzo, prezzi da internet, dividendi, FIFO, rendimento per periodo e annualizzato, tasse. Per i prezzi non esiste una fonte gratuita e stabile (Yahoo è ufficiosa e senza CORS dal browser, Stooq ha limiti non dichiarati, Twelve Data copre gratis soprattutto gli USA, Alpha Vantage 25 richieste al giorno, EODHD 20). Se un giorno se ne aggiunge una, resterà a richiesta, gratuita, con il prezzo a mano sempre possibile. Dal 13 dicembre 2026 titoli, prezzi a richiesta, dividendi e import CSV dal broker sono la voce P8-04 del piano; il calcolo delle tasse resta fuori.

## Temi e token

Realizzato nella voce V2-01, in modo più semplice della bozza (niente `useTokens()` né `makeStyles()` in 38 file):

1. **`src/ui/theme.ts`** contiene le due tavolozze (`dark`, `light`) della direzione A con gli stessi nomi di prima (`color.bg`, `color.surface`, `color.textSecondary`…) più quelli nuovi (`onAccent`, `selected`, `onSelected`, `tabBar`, `veil`, `dangerSurface`, `chartGrid`…). All'avvio sceglie la tavolozza dalla preferenza salvata sul dispositivo e dall'aspetto del sistema ed esporta `color`, `categoryPalette`, `elevation`, `scheme`. Le schermate continuano a importare `color` e ricevono i valori giusti senza modifiche.
2. **Preferenza**: Impostazioni → App → Aspetto (Automatico, Scuro, Chiaro), salvata con `expo-sqlite/kv-store` su iPhone/Android e in `localStorage` sul Web (`src/ui/theme-preference.ts` e `.web.ts`). È del dispositivo: non entra nel backup né nel sync, e la demo la condivide.
3. **Cambio di tema = ricarica** (`reloadAppAsync` su iPhone, `location.reload()` sul Web): gli stili sono costruiti una volta sola, e l'archivio è su disco, quindi non si perde nulla. In "Automatico" l'app si ricarica quando il sistema cambia aspetto (sul Web non mentre si cambia pagina né nei primi istanti, per non annullare una navigazione).
4. **Web statico**: le pagine sono generate senza finestra, quindi in tema scuro. Il layout principale disegna l'app solo dopo l'idratazione e uno script nell'HTML colora il fondo prima del caricamento, così il tema chiaro non lampeggia scuro e non c'è differenza tra server e client.
5. **Test di guardia** (`tests/design-system.test.mjs`): nessun colore esadecimale o `rgba(` in `src/app/` e `src/components/`; contrasto ≥ 4,5:1 delle coppie di testo in entrambe le tavolozze; registro delle sezioni e delle fonti coerente con le route e tradotto.
6. **Sfocatura e aptica**: `expo-blur` (o Liquid Glass con `expo-glass-effect` su iOS 26) solo per la barra delle tab; sul Web `backdrop-filter`; su Android barra opaca. `expo-haptics` per `+`, tab e menu (`src/ui/haptics.ts`).
7. **Font**: Inter con il peso 300 per le cifre grandi (`Amount` dai 26 pt in su).

## Vincoli che restano

- Hermes: niente `Intl.*` diretto, importi e date solo da `src/ui/format.ts`; `<TabList>` figlio diretto di `<Tabs>`.
- Importi letti con `normalizeAmountInput`.
- Le build native ed EAS richiedono l’autorizzazione del proprietario. Il codice di Apple Vision per V2-11 è stato anticipato su iPhone.
- Solo dati sintetici in test, screenshot e PR.
