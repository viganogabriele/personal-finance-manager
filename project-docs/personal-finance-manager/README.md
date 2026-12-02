# Personal Finance Manager Project Docs

Questa cartella contiene materiale di progetto versionabile e privo di dati reali.

**Per iniziare a sviluppare** leggi [AGENTS.md](../../AGENTS.md) nella radice, poi la fase attiva del [piano](./PIANO_IMPLEMENTAZIONE.md) e il [design](./DESIGN.md). Il [brief per gli agenti](./AGENT_TUTOR_PROMPT.md) è il testo da incollare all'avvio di una sessione.

## File, in ordine di importanza

1. [Piano di implementazione](./PIANO_IMPLEMENTAZIONE.md): stato reale, parti congelate e checklist P1 (parità 1Money su iPhone e desktop).
2. [Ridisegno](./RIDISEGNO.md): proposta grafica approvata il 2 dicembre 2026, con il [prototipo](./ridisegno/index.html) a 390 e 1280 px.
3. [Design](./DESIGN.md): palette, tipografia, componenti, grafici e navigazione, dal riferimento Behance scelto dal proprietario.
4. [Brief per gli agenti](./AGENT_TUTOR_PROMPT.md).
5. [Roadmap di prodotto](./PRODUCT_ROADMAP.md): regole di calcolo, migrazione 1Money, rimborsi, privacy, backlog.
6. [Contesto del progetto](./PROJECT_CONTEXT.md) e [ricerca competitiva](./COMPETITIVE_RESEARCH.md).
7. [Rilascio](./RILASCIO.md): controlli CI e criteri per la distribuzione (fase P6, oggi congelata).
8. `fixtures/1money-sample-it.csv` e `fixtures/README.md`: export 1Money finto e risultati attesi.

La proposta iniziale ([PDF](./QUADRA_PROPOSTA.pdf), [HTML](./QUADRA_PROPOSTA.html)) e la [galleria mobile](./QUADRA_MOBILE.html) restano come storia delle idee di prodotto. Per l'aspetto grafico vale [DESIGN.md](./DESIGN.md).

## Dati privati

Eventuali export reali vanno messi in `personal-data/`, che è ignorata da Git.

Regola: non spostare, copiare o anonimizzare manualmente dati reali dentro questa cartella. Se serve un caso limite osservato nei dati reali, va ricreato con valori inventati.
