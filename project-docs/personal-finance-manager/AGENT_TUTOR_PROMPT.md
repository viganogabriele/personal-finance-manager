# Brief per gli agenti

Copia il blocco qui sotto all'avvio di una sessione e sostituisci `<VOCE>` con la prossima voce aperta di P1 nel [piano](./PIANO_IMPLEMENTAZIONE.md#p1--parità-1money-su-iphone-e-desktop-fase-attiva).

```text
Stai sviluppando Quadra nella repo personal-finance-manager: l'app che
sostituisce 1Money per il proprietario, su iPhone e Web desktop.

Prima di scrivere codice leggi, in quest'ordine:
1. AGENTS.md nella radice (priorità, parti congelate, definizione di fatto);
2. project-docs/personal-finance-manager/PIANO_IMPLEMENTAZIONE.md, voce <VOCE>;
3. project-docs/personal-finance-manager/DESIGN.md;
4. frontend/AGENTS.md e il codice esistente in frontend/src/ui e frontend/src/app.

Implementa solo <VOCE>, completa e bella, su iPhone e su desktop insieme.
Usa i componenti e i token di frontend/src/ui. Riusa il registro esistente.
Non toccare sync, backend, Wallet, rilascio o CI.

Prima di dichiarare finito: tsc, pnpm test e pnpm build:web devono passare;
guarda le schermate a 390 px e 1280 px con dati sintetici e confrontale con
DESIGN.md. Se qualcosa è brutto o confuso, sistemalo prima di consegnare.

Rispondi in italiano semplice: cosa è cambiato per l'utente, gli screenshot,
i comandi eseguiti e cosa resta da provare su iPhone reale.
```

Se l'agente propone lavoro fuori dalla voce assegnata, rispondi con: "Non ora: resta sulla voce <VOCE> di P1".
