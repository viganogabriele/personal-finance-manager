# Collaudo di importazione, backup, previsione e sincronizzazione

Prove del 3 dicembre 2026 sul commit `fc6cf12308db580d14d97a49ee1cb8a72e5919b6`, con soli dati sintetici. Sono passati il confronto con la fixture 1Money, il ripristino cifrato, il calcolo della previsione a 30 giorni e il recupero dei dati sincronizzati in un nuovo profilo Web.

## Importazione 1Money e ripristino

In Chromium e WebKit a 1280 px, ho importato [il CSV sintetico di 1Money](../fixtures/1money-sample-it.csv). Ho confrontato i 12 movimenti esportati da Quadra con la fixture, verificando date, tipi, conti, categorie, importi, valute, tag e note. Per i trasferimenti ho verificato sia l’addebito sia l’accredito. I saldi attesi sono stati calcolati a partire dal CSV.

| Conto | Saldo atteso e osservato |
| --- | ---: |
| Conto Corrente | +1.948,49 EUR |
| Carta Credito | −108,30 EUR |
| Risparmi | −200,00 EUR |
| Conto Deposito | +500,00 EUR |
| Contanti | −2,20 EUR |
| Revolut EUR | −100,00 EUR |
| Revolut USD | +83,51 USD |

Ho ripristinato il backup cifrato in un profilo vuoto per ciascun browser. Dopo la ricarica erano presenti tutti e sette i saldi e il CSV esportato era identico a quello precedente al backup. Il reimport dello stesso file ha aggiunto zero movimenti.

## Previsione a 30 giorni

Il caso di dominio va dal 31 gennaio al 29 febbraio 2028 inclusi. Parte da 1.000 EUR e 500 USD, con una spesa mensile di 100 EUR il 31 gennaio e il 29 febbraio, una spesa annuale di 120 USD il 10 febbraio e un trasferimento da 80 EUR a 100 USD il 20 febbraio. Per il totale usa il cambio fisso di 1,25 USD per EUR. Lo scenario aggiunge un’uscita di 50 USD il 29 febbraio.

| Risultato | Base | Con scenario |
| --- | ---: | ---: |
| Conto EUR | 720 EUR | 720 EUR |
| Conto USD | 480 USD | 430 USD |
| Totale convertito | 1.104 EUR | 1.064 EUR |

Senza il cambio di riferimento la funzione restituisce i saldi per conto e lascia il totale convertito indisponibile. In Chromium a 390 px ho verificato anche lo scenario della schermata per singolo conto. Con una base di 16,00 EUR, l’uscita simulata di 2,50 EUR ha portato il minimo a 13,50 EUR e il riepilogo di base è rimasto a 16,00 EUR.

## Sincronizzazione cifrata

Il test end-to-end con PostgreSQL temporaneo è passato sia con Chromium sia con WebKit, a 390 px. Ha verificato abbinamento e riapertura, modifiche offline, riconciliazione dei conflitti, rotazione e revoca delle credenziali ed eliminazione della copia sul server di prova.

In una prova incrociata, due profili indipendenti, uno Chromium e uno WebKit, hanno confermato offline la stessa bozza da 8,40 EUR e hanno creato una bozza distinta ciascuno. Dopo il ritorno online e la sincronizzazione manuale entrambi mostravano una sola spesa confermata e le due nuove bozze. Un terzo profilo WebKit, collegato con la chiave di recupero, ha recuperato gli stessi dati e i tre saldi verificati, pari a +1.940,09 EUR, −100,00 EUR e +83,51 USD.

## Controlli eseguiti

- Frontend. `pnpm exec tsc --noEmit`, `pnpm test` con 169 test passati e `pnpm build:web`.
- Backend. `pnpm typecheck` e `pnpm test` con 10 test passati su PostgreSQL temporaneo, inclusi ripristino e PowerSync.
- Browser. Lo [script della release Web](../../../.github/scripts/test-web-release.cjs) è passato in Chromium e lo [script del sync](../../../.github/scripts/test-sync-web.mjs) in Chromium e WebKit. Il confronto di tutti i saldi, il recupero tra browser e lo scenario sono stati eseguiti con verifiche mirate locali. I comandi di base sono in [Rilascio](../RILASCIO.md#riprodurre-i-controlli).

Restano il collaudo con Expo Go su iPhone, incluso il sync con il Web, e il confronto con l’archivio personale previsto dalla voce E2.
