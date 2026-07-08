# Personal Finance Manager Project Docs

Questa cartella contiene materiale di progetto versionabile e privo di dati reali.

## File

- `PRODUCT_ROADMAP.md`: roadmap prodotto dettagliata, in italiano.
- `COMPETITIVE_RESEARCH.md`: ricerca competitor e feature interessanti, in italiano.
- `PROJECT_CONTEXT.md`: compact English context for future tutor agents.
- `AGENT_TUTOR_PROMPT.md`: English prompt to copy into future chats/agents.
- `fixtures/1money-sample-it.csv`: export 1Money finto, con dati inventati, utile per progettare e testare l'importer.
- `fixtures/README.md`: schema del CSV 1Money e regole privacy per le fixture.

## Dati privati

Eventuali export reali vanno messi in `personal-data/`, che e' ignorata da Git.

Regola: non spostare, copiare o anonimizzare manualmente dati reali dentro questa cartella. Se serve un caso limite osservato nei dati reali, va ricreato con valori inventati.

Nota: i vecchi export reali sono stati eliminati localmente. `personal-data/` resta nel `.gitignore` per sicurezza se in futuro verranno aggiunti nuovi export.

## Lettura consigliata

1. `PROJECT_CONTEXT.md`
2. `PRODUCT_ROADMAP.md`
3. `COMPETITIVE_RESEARCH.md`
4. `fixtures/README.md`
