# Personal Finance Manager Project Docs

Questa cartella contiene materiale di progetto versionabile e privo di dati reali.

Per iniziare a sviluppare, apri la [prima sessione del piano](./PIANO_IMPLEMENTAZIONE.md#prima-sessione). Include la consegna da assegnare per la migrazione Expo.

## File

- [Quadra — proposta di prodotto e schermate (PDF)](./QUADRA_PROPOSTA.pdf) · [Versione HTML](./QUADRA_PROPOSTA.html). Visione completa, funzioni da scegliere e criteri per svilupparle con agenti.
- [Quadra — galleria delle schermate mobile](./QUADRA_MOBILE.html). Quattordici schermate iPhone in tema scuro, incluse bozze Wallet, revisione della categoria e rimborsi personali.
- [Piano di implementazione](./PIANO_IMPLEMENTAZIONE.md), con ordine delle consegne, dipendenze e criteri di accettazione.
- [Roadmap operativa](./PRODUCT_ROADMAP.md), aggiornata al 30 novembre 2026 con audit della repo, versioni, milestone e criteri di verifica.
- [Ricerca competitiva](./COMPETITIVE_RESEARCH.md), con FinEye, alternative gratuite, automazioni e open banking italiano.
- [Contesto del progetto](./PROJECT_CONTEXT.md) e [brief per gli agenti](./AGENT_TUTOR_PROMPT.md).
- `fixtures/1money-sample-it.csv`: export 1Money finto, con dati inventati, utile per progettare e testare l'importer.
- `fixtures/README.md`: schema del CSV 1Money e regole privacy per le fixture.

La roadmap v2 del luglio 2026 resta consultabile nella revisione Git `0627c19`.

## Dati privati

Eventuali export reali vanno messi in `personal-data/`, che e' ignorata da Git.

Regola: non spostare, copiare o anonimizzare manualmente dati reali dentro questa cartella. Se serve un caso limite osservato nei dati reali, va ricreato con valori inventati.

Nota: i vecchi export reali sono stati eliminati localmente. `personal-data/` resta nel `.gitignore` per sicurezza se in futuro verranno aggiunti nuovi export.

## Lettura consigliata

1. [Proposta di prodotto (PDF)](./QUADRA_PROPOSTA.pdf) per capire cosa costruire.
2. [Piano di implementazione](./PIANO_IMPLEMENTAZIONE.md) e [brief per gli agenti](./AGENT_TUTOR_PROMPT.md) per iniziare.
3. [Roadmap](./PRODUCT_ROADMAP.md) e [fixture](./fixtures/README.md) per le regole del prodotto.
4. [Contesto](./PROJECT_CONTEXT.md) e [ricerca competitiva](./COMPETITIVE_RESEARCH.md) per le decisioni ancora aperte.
