# Personal Finance Manager Project Docs

Questa cartella contiene materiale di progetto versionabile e privo di dati reali.

## File

- [Quadra — proposta di prodotto e schermate (PDF)](./QUADRA_PROPOSTA.pdf) · [Versione HTML](./QUADRA_PROPOSTA.html). Visione completa, funzioni da scegliere e criteri per svilupparle con agenti.
- [Quadra — galleria delle schermate mobile](./QUADRA_MOBILE.html). Dodici schermate iPhone in tema scuro, incluse quelle per i rimborsi personali.
- [Roadmap operativa](./PRODUCT_ROADMAP.md), aggiornata al 30 novembre 2026 con audit della repo, versioni, milestone e criteri di verifica.
- [Ricerca competitiva](./COMPETITIVE_RESEARCH.md), con aggiornamenti su concorrenti, idee di prodotto e open banking italiano e il catalogo storico di luglio.
- `PROJECT_CONTEXT.md`: compact English context for future tutor agents.
- `AGENT_TUTOR_PROMPT.md`: English prompt to copy into future chats/agents.
- `fixtures/1money-sample-it.csv`: export 1Money finto, con dati inventati, utile per progettare e testare l'importer.
- `fixtures/README.md`: schema del CSV 1Money e regole privacy per le fixture.

La roadmap v2 del luglio 2026 resta consultabile nella revisione Git `0627c19`.

## Dati privati

Eventuali export reali vanno messi in `personal-data/`, che e' ignorata da Git.

Regola: non spostare, copiare o anonimizzare manualmente dati reali dentro questa cartella. Se serve un caso limite osservato nei dati reali, va ricreato con valori inventati.

Nota: i vecchi export reali sono stati eliminati localmente. `personal-data/` resta nel `.gitignore` per sicurezza se in futuro verranno aggiunti nuovi export.

## Lettura consigliata

1. [Proposta di prodotto (PDF)](./QUADRA_PROPOSTA.pdf)
2. `PRODUCT_ROADMAP.md`
3. `PROJECT_CONTEXT.md`
4. `COMPETITIVE_RESEARCH.md`
5. `fixtures/README.md`
