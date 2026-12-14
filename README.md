<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/logo-dark.svg">
  <img src=".github/readme/logo-light.svg" width="72" height="72" alt="Logo di Quadra">
</picture>

# Quadra

**Le tue finanze personali, in ordine. Su iPhone e sul computer.**

Registra una spesa in pochi secondi, guarda dove vanno i soldi e sappi quanto avrai a fine mese.
Funziona senza account e senza abbonamenti. I tuoi dati restano sul tuo dispositivo.

[![Expo SDK 58](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)](https://docs.expo.dev/versions/v58.0.0/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](frontend/tsconfig.json)
[![iPhone · Web · Android](https://img.shields.io/badge/iPhone%20%C2%B7%20Web%20%C2%B7%20Android-una%20sola%20app-8B7CF6)](#piattaforme)
[![Local-first](https://img.shields.io/badge/dati-solo%20tuoi-2EA043)](#privacy)
[![Gratis](https://img.shields.io/badge/costo-0%20%E2%82%AC-F5A623)](#principi)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/desktop-home-dark.png">
  <img src=".github/readme/desktop-home-light.png" alt="Home di Quadra su desktop: spese di dicembre per categoria intorno a una ciambella, saldo totale, ritmo del mese e prossime scadenze">
</picture>

<p align="center"><sub>Tutte le immagini usano il profilo demo con dati inventati. Seguono il tema chiaro o scuro del tuo GitHub.</sub></p>

## Perché Quadra

Quadra nasce per sostituire **1Money** dopo il passaggio da Android a iPhone. Fa le stesse cose che si usano ogni giorno e porta con sé lo storico: importi il CSV di 1Money e ritrovi conti, categorie e movimenti.

Poi aggiunge quello che mancava:

- 🧾 **Inserimento rapido** con tastierino e calcolatrice, categorie a griglia, note e `#etichette`, spese divise con altre persone.
- 🍩 **Analisi vere**: ciambella per categoria, andamento rispetto al mese scorso, budget mensili con barra e residuo.
- 📅 **Calendario e previsione**: abbonamenti, rate e stipendi, con il saldo previsto a 30 giorni e il giorno in cui rischi di andare in rosso.
- 💶 **Più valute**: cambi BCE con fonte e data, precisione giusta per ogni valuta (JPY senza decimali, KWD con tre).
- 📈 **Investimenti**: buoni, depositi vincolati ed ETF con versato, valore e guadagno lordo.
- 🤝 **Debiti, prestiti e rimborsi da ricevere**, con giroconti automatici sulle rate.
- 📸 **Scontrini**: carichi una foto, Quadra legge l'importo e tu confermi.
- 🔒 **Blocco con Face ID** o codice, backup cifrato e sincronizzazione cifrata end-to-end facoltativa.

## Uno sguardo

<table>
  <tr>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/mobile-home-dark.png">
        <img src=".github/readme/mobile-home-light.png" alt="Home su iPhone">
      </picture>
      <br><sub><b>Home</b><br>Dove vanno i soldi questo mese</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/mobile-movement-dark.png">
        <img src=".github/readme/mobile-movement-light.png" alt="Nuova spesa su iPhone">
      </picture>
      <br><sub><b>Nuova spesa</b><br>Tastierino, conto e categoria</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/mobile-analysis-dark.png">
        <img src=".github/readme/mobile-analysis-light.png" alt="Analisi su iPhone">
      </picture>
      <br><sub><b>Analisi</b><br>Entrate, uscite e risparmio</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/mobile-accounts-dark.png">
        <img src=".github/readme/mobile-accounts-light.png" alt="Conti su iPhone">
      </picture>
      <br><sub><b>Conti</b><br>Saldi e patrimonio</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>Altre schermate su desktop</b></summary>
<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/desktop-analysis-dark.png">
  <img src=".github/readme/desktop-analysis-light.png" alt="Analisi su desktop: totali del mese, andamento delle uscite rispetto a novembre e budget per categoria">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/desktop-investments-dark.png">
  <img src=".github/readme/desktop-investments-light.png" alt="Investimenti su desktop: valore nel tempo, guadagno lordo e ripartizione tra liquidità e investimenti">
</picture>

</details>

## Piattaforme

| | Stato | Come si usa |
| --- | --- | --- |
| 📱 **iPhone** | Uso quotidiano | Expo Go per le prove, build EAS e TestFlight per Face ID, Apple Pay e widget |
| 🖥️ **Web desktop** | Pronto | Barra laterale e layout su più colonne da 1024 px, funziona anche offline |
| 🤖 **Android** | In arrivo (fase P5) | Stesso codice, APK firmato |

Una sola base di codice in **Expo + React Native + React Native Web**. Ogni schermata viene provata a 390 px e a 1280 px, in tema scuro e chiaro.

## Provalo in due minuti

Servono Node 22 e pnpm.

```bash
cd frontend
pnpm install --frozen-lockfile
pnpm web                     # apre Quadra nel browser
pnpm exec expo start --go    # oppure: inquadra il QR con Expo Go su iPhone
```

Dalla Home vuota scegli **Prova con dati demo**: trovi tre anni di movimenti inventati, con più valute, investimenti, budget, prestiti e abbonamenti. In Impostazioni puoi tornare ai tuoi dati quando vuoi.

Vuoi provare l'import? In **Impostazioni → Importa da 1Money** scegli la [fixture sintetica](project-docs/personal-finance-manager/fixtures/1money-sample-it.csv).

## Principi

1. **Gratis per sempre.** Nessuna API o servizio a pagamento. Ogni servizio esterno ha un piano gratuito senza carta e un ripiego manuale.
2. **Prima il telefono, ma il desktop è di prima classe.** Una colonna da telefono al centro dello schermo non è un layout desktop.
3. **I conti tornano.** Gli importi sono interi in unità minori con valuta esplicita. Spese, entrate e trasferimenti non si sommano mai tra loro.
4. **Bello da usare ogni giorno.** Tema scuro e chiaro, cifre grandi con decimali attenuati, icone e colori per categoria. Le regole sono in [DESIGN.md](project-docs/personal-finance-manager/DESIGN.md).

## Privacy

- L'archivio vive in SQLite sul telefono e in IndexedDB nel browser. Non serve registrarsi.
- Il **backup** è un file JSON cifrato che tieni tu.
- La **sincronizzazione** è facoltativa e self-hosted. Il server conserva solo buste cifrate (AES-256-GCM) e la chiave di recupero resta a te.
- In questa repo ci sono **solo dati sintetici**. Gli export reali vanno in `personal-data/`, che Git ignora.

## Com'è fatta la repo

```text
.
├── frontend/          App Expo (iPhone, Web, Android)
│   ├── src/app/       Schermate con Expo Router
│   ├── src/domain/    Registro: saldi, movimenti, valute (puro TypeScript, testato)
│   ├── src/features/  Import 1Money, budget, previsione, scontrini, sync, blocco…
│   ├── src/ui/        Design system: token, componenti, grafici, formattazione
│   └── tests/         Test con node:test
├── backend/           Server di sync cifrato (Node + PostgreSQL), opzionale
├── project-docs/      Piano, design, roadmap, ricerca e fixture sintetiche
└── .github/           CI manuale e test end-to-end con Playwright
```

## Sviluppo

```bash
cd frontend
pnpm exec tsc --noEmit   # tipi
pnpm test                # test del registro e delle funzioni
pnpm build:web           # export statico in dist/
```

Gli screenshot a 390 e 1280 px si generano con `scripts/screenshots.cjs` e il profilo demo. Tutti i dettagli sono nel [README del frontend](frontend/README.md); il server di sync è descritto nel [README del backend](backend/README.md).

La CI di GitHub parte solo a mano (`gh workflow run quadra-ci.yml --ref <ramo>`), così non consuma minuti a ogni push.

## Dove si va

Il lavoro segue una coda ordinata nel [piano di implementazione](project-docs/personal-finance-manager/PIANO_IMPLEMENTAZIONE.md#coda-dal-13-dicembre-2026):

- [x] **P1** · Parità con 1Money e ridisegno completo
- [x] **P2, P4, P6** · Scadenze in Home, stato del sync, categorie iniziali, guida alla protezione dei dati, accessibilità WCAG AA
- [x] **P7-01** · Blocco con Face ID o codice
- [ ] **P7** · Spese divise su più categorie, analisi per etichetta, riepilogo settimanale, spese scritte a parole
- [ ] **P3** · iPhone nativo: Apple Pay in "Da rivedere", Comandi Rapidi, widget, TestFlight
- [ ] **P6** · Web app sull'homelab, account per la famiglia, rotazione delle chiavi
- [ ] **P5** · Android
- [ ] **P8** · Spazi condivisi in famiglia e prezzi dei titoli

Chi lavora sulla repo (persone o agenti) parte da [AGENTS.md](AGENTS.md).
