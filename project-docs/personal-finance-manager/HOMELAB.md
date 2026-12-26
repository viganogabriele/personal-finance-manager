# Quadra Web sull’homelab

L’app Web e il sync possono essere serviti dallo stesso indirizzo HTTPS. Sul server Linux servono una copia del repository, Node 22.23.2, pnpm 11.15.1 e Caddy. Il sync è facoltativo e usa il processo Node e il database PostgreSQL dedicato già descritti nella guida. [Guida al sync](../../backend/README.md#prova-dallapp)

## Prima pubblicazione

1. Crea una cartella per le build fuori dal repository. Il tuo utente pubblica le build e Caddy le legge.

   ```bash
   sudo install -d -m 0755 -o "$(id -un)" /srv/quadra
   bash frontend/scripts/deploy-web.sh /srv/quadra
   ```

2. Sul server aggiungi `backend/Caddyfile.example` alla configurazione Caddy, per esempio copiandolo in `/etc/caddy/quadra.caddy` e aggiungendo `import /etc/caddy/quadra.caddy` al Caddyfile principale. Imposta queste variabili per il processo Caddy (con il servizio systemd, tramite `sudo systemctl edit caddy`):

   ```ini
   [Service]
   Environment=QUADRA_WEB_HOST=http://:8080
   Environment=QUADRA_WEB_BIND=127.0.0.1
   Environment=QUADRA_WEB_ROOT=/srv/quadra/current
   Environment=QUADRA_SYNC_UPSTREAM=127.0.0.1:3040
   ```

   Se usi systemd, valida la configurazione con le stesse variabili e riavvia Caddy per caricare l’ambiente. Cambia la porta 8080 se è già occupata.

   ```bash
   QUADRA_WEB_HOST=http://:8080 QUADRA_WEB_BIND=127.0.0.1 \
     QUADRA_WEB_ROOT=/srv/quadra/current QUADRA_SYNC_UPSTREAM=127.0.0.1:3040 \
     sudo --preserve-env=QUADRA_WEB_HOST,QUADRA_WEB_BIND,QUADRA_WEB_ROOT,QUADRA_SYNC_UPSTREAM \
     caddy validate --config /etc/caddy/Caddyfile
   sudo systemctl restart caddy
   curl --fail --head http://127.0.0.1:8080/
   ```

3. Collega l’homelab e i dispositivi al piano personale gratuito Tailscale. Abilita MagicDNS e i certificati HTTPS nella console Tailscale. Sul server esegui `sudo tailscale serve --bg 8080`, poi verifica l’indirizzo con `tailscale serve status`. Apri l’indirizzo HTTPS da un dispositivo autorizzato della tua rete Tailscale. Serve funziona anche dietro CGNAT e lascia le porte del router chiuse. [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) · [Piano personale](https://tailscale.com/pricing)

   Il ripiego manuale senza Tailscale è usare il profilo HTTPS di Caddy con un nome DNS raggiungibile, per esempio un servizio di DNS dinamico gratuito e i certificati automatici di Caddy. Controlla prima che il DNS punti al server e che il router possa inoltrare le porte di cui ha bisogno Caddy. Imposta `QUADRA_WEB_HOST` al nome e rimuovi l’override di `QUADRA_WEB_BIND`. Usa un indirizzo stabile: l’archivio locale del browser è legato all’origine. Prima di cambiarla esporta un backup cifrato di Quadra. [HTTPS automatico di Caddy](https://caddyserver.com/docs/automatic-https)

4. Installa Quadra come app sui vari dispositivi:
   - **iPhone (PWA):** apri Quadra in Safari e dal menu **Condividi** scegli **Aggiungi alla schermata Home**.
   - **Android (PWA):** apri Quadra in Chrome e dal menu **⋮** scegli **Aggiungi alla schermata Home** (o **Installa app**).
   - **Android (APK firmato):** per widget, OCR ML Kit, scorciatoie, riquadro Impostazioni rapide e biometria con `FLAG_SECURE`, apri `/android-download` (anche da **Impostazioni › Scarica per Android**) e segui [Quadra su Android](./ANDROID.md#5-guida-per-i-familiari-installazione-e-aggiornamenti).
   - **Desktop:** usa **Installa** dal menu di Chrome o Edge.

   Apri **Prova con dati demo**, visita Movimenti, poi verifica che l’app si riapra offline dopo il primo caricamento. Se usi il sync, inserisci l’indirizzo HTTPS di Quadra come indirizzo server. [Installazione da Safari](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios) · [Guida al sync](../../backend/README.md#prova-dallapp)

## Aggiornamento Web

Dal checkout della versione che vuoi pubblicare esegui un comando:

```bash
bash frontend/scripts/deploy-web.sh /srv/quadra
```

Prima di aggiornare esporta un backup cifrato di Quadra. La build precedente resta attiva fino a quando la nuova è pronta. Lo script conserva le versioni in `/srv/quadra/releases` e aggiorna in modo atomico il collegamento `current`. Caddy continua a servire la stessa origine senza essere riavviato. Conserva almeno la versione precedente e rimuovi manualmente le versioni superate controllando prima `readlink /srv/quadra/current`. Questo comando aggiorna l’export Web. Per un aggiornamento dell’API sync usa la procedura di servizio del tuo host.

Se devi tornare indietro, ripunta `current` a una versione effettivamente presente in `releases`. Apri Quadra online per scaricare il service worker della versione ripristinata. Poi chiudi tutte le schede e le finestre della PWA, riapri e prova Movimenti. In Chromium puoi verificare l’attivazione in **Application › Service Workers** senza cancellare i dati del sito. Se la nuova versione ha già migrato l’archivio locale a uno schema più recente, usa una build compatibile. Puoi provare il backup precedente in un profilo del browser separato prima di decidere come recuperare i dati.

```bash
cd /srv/quadra
flock -n .deploy.lock bash -ec '
  test -s "$1/index.html"
  ln -s "$1" .rollback
  mv -Tf .rollback current
' _ releases/NOME_VERSIONE_PRECEDENTE
```

## Backup giornaliero del sync

Il database contiene le copie cifrate sincronizzate e i metadati dei dispositivi. Conserva a parte anche il backup cifrato esportato dall’app e la chiave di recupero. Se usi solo il Web locale, l’archivio è nel browser e il server non ha una copia da salvare.

Configura un servizio PostgreSQL `quadra` in `~/.pg_service.conf` per l’utente che fa i backup e la password in `~/.pgpass` con permessi `0600`. Usa `pg_dump` della stessa versione principale del server o più recente. Crea la cartella privata, poi verifica il comando manuale:

```bash
install -d -m 0700 "$HOME/quadra-backups"
bash backend/scripts/backup-sync.sh "$HOME/quadra-backups"
```

Per programmarlo crea questi due file in `~/.config/systemd/user/`. Negli esempi il repository sul server è in `~/quadra`. Cambia il percorso se necessario.

```ini
# quadra-sync-backup.service
[Unit]
Description=Backup del database sync di Quadra

[Service]
Type=oneshot
ExecStart=/bin/bash %h/quadra/backend/scripts/backup-sync.sh %h/quadra-backups
```

```ini
# quadra-sync-backup.timer
[Unit]
Description=Backup giornaliero di Quadra

[Timer]
OnCalendar=*-*-* 03:00:00
Persistent=true

[Install]
WantedBy=timers.target
```

```bash
sudo loginctl enable-linger "$(id -un)"
systemctl --user daemon-reload
systemctl --user enable --now quadra-sync-backup.timer
systemctl --user start quadra-sync-backup.service
journalctl --user -u quadra-sync-backup.service -n 10
```

Il comando pubblica un file `.dump` solo dopo il completamento del dump e il controllo del suo indice. Tieni una copia su un supporto separato e rimuovi regolarmente i dump scaduti secondo la tua politica di conservazione. Il comando manuale funziona anche senza systemd. [Servizi PostgreSQL](https://www.postgresql.org/docs/current/libpq-pgservice.html) · [File password PostgreSQL](https://www.postgresql.org/docs/current/libpq-pgpass.html)

## Prova di ripristino

Configura `quadra_ripristino` su un database nuovo, vuoto e isolato. Imposta `dump` al percorso del file che hai scelto.

```bash
pg_restore --list "$dump"
pg_restore --no-password --dbname='service=quadra_ripristino' \
  --no-owner --no-acl --single-transaction "$dump"
```

Avvia una copia isolata dell’API sul database ripristinato. Prima di collegare i dispositivi, controlla revisione, revoche ed eliminazioni come descritto nella guida backend. La prova sintetica verifica anche che ripetere una scrittura già acquisita restituisca la stessa ricevuta. [Verifica e ripristino del server](../../backend/README.md#backup-e-ripristino-del-server)
