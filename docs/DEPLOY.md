# P35 — Deploy de producție

Producția rulează pe AWS Lightsail, pe instanța `p35-pilates` din Stockholm,
la [p35-pilates.duckdns.org](https://p35-pilates.duckdns.org). Vezi
[D-001 și D-003](agents/DECISIONS.md). Fluxul folosește secțiunea A din
Laboratorul 2.

## Ziua 1 · A — Live

Titulara proiectului a instalat manual pe Lightsail imaginea GHCR pentru commitul
`b9d1ce0c9d769392f550e2c2287b5d57a5b1bed2` și a confirmat că rulează la
[URL-ul de producție](https://p35-pilates.duckdns.org).
[Rularea GitHub Actions pentru acel commit](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/48652813194)
arată că joburile `test` și `publish` au reușit, iar jobul `deploy` a fost omis.

- Aplicația P35 a înlocuit containerul temporar Nginx. Containerele `web`, `db`
  și `caddy` funcționează, PostgreSQL este `healthy`, volumele persistente au
  fost păstrate și migrarea a reușit.
- Titulara proiectului a creat pe Lightsail un nou backup PostgreSQL, a verificat
  arhiva și a restaurat-o în baza temporară separată `p35_restore_check`.
  Restaurarea cu `--exit-on-error` s-a încheiat fără erori. Numărul de
  înregistrări a corespuns bazei live pentru fiecare tabelă verificată.

  | Tabelă | Înregistrări în baza restaurată |
  | --- | ---: |
  | `Account` | 2 |
  | `Session` | 6 |
  | `_prisma_migrations` | 1 |

- Caddy a răspuns inițial cu HTTP 502 deoarece configurația activă încă trimitea
  cererile la `web:80`. După validarea și reîncărcarea Caddyfile, Caddy a folosit
  `web:3000`. Verificările manuale au confirmat HTTP 200 pentru `/health` și
  `/api/csrf` și HTTP 401 pentru `/api/me` fără autentificare.
- La reverificarea publică înainte de integrarea PR-ului #5, `/health`, `/login`
  și `/api/csrf` au răspuns cu HTTP 200, iar `/api/me` fără autentificare a
  răspuns cu HTTP 401.
- Două conturi tehnice cu parole distincte au fost verificate manual în ferestre
  separate de browser, inclusiv sesiunile. Parola primului cont a fost actualizată
  cu funcția existentă `hashPassword`. Fișierul `/etc/p35/smoke-accounts.json`
  aparține `root:root` și are permisiuni `600`.
- `scripts/smoke.sh` a raportat cinci rezultate `PASS`. Au trecut verificările
  pentru `/health`, `/login`, `/api/me` fără autentificare și autentificarea
  fiecăruia dintre cele două conturi.

## Deploy automat verificat · 75ddcfa

[Rularea 48846721672](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/48846721672)
pe main s-a încheiat cu succes pentru `75ddcfaee304712c8e2a9d452da010dda4d904ec`.

| Etapă | Dovadă din GitHub Actions |
|---|---|
| [test](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/48846721672/job/150201033567) | 16 passed (16) |
| [publish](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/48846721672/job/150201425942) | Imagine publicată în GHCR |
| [deploy](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/48846721672/job/150201949397) | Cinci rezultate PASS și mesajul „Versiune verificată” cu SHA-ul integral de mai sus |

Jobul secret-scan a fost omis la acest push și se verifică separat pe PR.
Aceste dovezi privesc exclusiv revizia indicată. Modificările locale cu rol unic
nu fac parte din imaginea verificată. Backupul rămâne manual conform D-011.

## Deploy automat · PR #9 · 256bb742

PR [#9](https://github.com/AndreeaZiduu/proiect2-web2/pull/9) a fost integrat
fără bypass la 2026-12-12 16:08 UTC. Înainte de merge, commitul verificat al
ramurii a rămas `5958f33eabae73c8869a9dedf1ca3f175550a997`; CI era verde.
Merge commitul publicat este
`256bb742fb43069ccc101516985f909b4135737b`.

Titulara proiectului a realizat și verificat manual backupul bazei de producție
înainte de merge:

- Fișierul `/var/backups/p35-live-20261212T160231Z.dump` are 5803 bytes și
  permisiuni `600`.
- `pg_restore` a validat arhiva, iar restaurarea în baza separată
  `p35_restore_check_20261212` a reușit.
- Compararea cu producția a confirmat același număr de înregistrări în ambele
  baze: `Account` 2, `Session` 12 și `_prisma_migrations` 1.

[Workflow-ul de CI și deploy](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/48995636305)
a terminat cu succes pentru merge commit. Joburile `test`, `publish` și `deploy`
au reușit; `secret-scan` a fost omis pentru evenimentul push. Jobul de test a
trecut lint, testele, ledger-lint, build și `npm audit --audit-level=high`.
Logul deploy-ului confirmă aplicarea migrării
`20261212010000_subscription_freezes` și succesul `prisma migrate deploy`.

Smoke testul din deploy a raportat cinci rezultate `PASS`: `/health` HTTP 200,
`/login` HTTP 200, `/api/me` fără autentificare HTTP 401 și autentificarea
fiecăruia dintre cele două conturi de test. A verificat și versiunea integrală
`256bb742fb43069ccc101516985f909b4135737b`. După deploy, verificarea publică
read-only a confirmat din nou HTTP 200 pentru `/health` și `/login`.

## 1. Pregătirea Lightsail

Deschide **Connect → Connect using SSH** în consola Lightsail. În
`/home/ubuntu/p35-bootstrap`, verifică versiunea Compose, disponibilitatea
Python 3 și montările active. Păstrează copii ale fișierelor Compose și Caddyfile
de bootstrap. Fă un backup verificabil al bazei PostgreSQL înainte de prima migrare.

| Volum Docker | Destinație |
|---|---|
| `p35-bootstrap_pgdata` | `/var/lib/postgresql/data` |
| `p35-bootstrap_caddy_data` | `/data` |
| `p35-bootstrap_caddy_config` | `/config` |

Păstrează proiectul Compose `p35-bootstrap`. Evită `docker compose down -v`.
Numai Caddy publică porturi HTTP și HTTPS. Regula SSH permite accesul dedicat
pentru deploy.

În `.env` de pe server, păstrează parola, rolul și baza PostgreSQL existente.
Verifică explicit `POSTGRES_USER` și `POSTGRES_DB` după configurația activă.
Setează `DATABASE_URL` pentru același rol și aceeași bază, folosind serviciul
`db` la portul `5432`. Setează `AUTH_SECRET` cu o valoare aleatoare de minimum
32 de octeți și păstrează permisiunile `600` pentru `.env`. Compose stabilește
originea HTTPS, portul intern `3000` și activarea încrederii în singurul salt
prin Caddy.

Folosește contul separat `p35-deploy`, fără acces direct la Docker și fără
privilegii administrative generale. În `authorized_keys`, configurează cheia
publică de CI cu opțiunile
`restrict,command="/usr/bin/sudo -n /usr/bin/bash /home/ubuntu/p35-bootstrap/scripts/deploy-prod.sh"`.
Configurează cu `visudo` o regulă `NOPASSWD` pentru acea comandă exactă,
inclusiv calea scriptului. Contul de deploy nu primește drept de scriere în
directorul de producție, în configurație sau în scripturile pe care le execută
comanda privilegiată. Administratorul verifică și instalează configurația.

După review, instalează `docker-compose.prod.yml` și scripturile
`scripts/deploy-prod.sh` și `scripts/smoke.sh`. Validează `Caddyfile` cu
`caddy validate` înainte de a-l instala. Pentru montarea activă read-only,
actualizează conținutul fișierului gazdă în loc, păstrând același inode. O
înlocuire care schimbă inode-ul necesită recrearea controlată a containerului
Caddy la cutover, cu aceleași volume. Deploy-ul reîncarcă noua rută către
`web:3000` după pornirea aplicației.

## 2. GHCR și GitHub Actions

1. În **Settings → Secrets and variables → Actions**, adaugă secretul
   `P35_SSH_PRIVATE_KEY`. Adaugă variabila `P35_SSH_KNOWN_HOSTS` cu linia
   cheii publice a gazdei, verificată prin consola Lightsail. Runner-ul
   verifică strict gazda SSH.
2. Lasă `P35_DEPLOY_ENABLED` absentă sau cu valoarea `false` pentru prima
   publicare. Un push aprobat pe `main` rulează CI și publică imaginea în
   `ghcr.io/andreeaziduu/proiect2-web2` cu SHA-ul commitului ca etichetă.
3. Verifică imaginea și setează pachetul GHCR ca public. Verifică accesul
   anonim la imagine de pe Lightsail. Imaginea conține buildul și codul
   aplicației. Configurația serverului se injectează la rulare.
4. După review, backup, verificarea `scrypt` și aprobarea primei activări,
   setează `P35_DEPLOY_ENABLED=true`. Pentru commitul publicat, rulează din
   nou întregul workflow pe `main` sau folosește următorul push aprobat.
   Jobul verifică SHA-ul curent de pe `main` înainte de SSH.

Fluxul de deploy validează existența volumelor și rulează `docker compose pull web`.
Așteaptă PostgreSQL, aplică migrațiile versionate cu imaginea publicată și apoi
pornește versiunea nouă folosind `docker compose up`. O migrare eșuată
oprește trecerea la noul serviciu web. După reîncărcarea Caddy, smoke testul
verifică URL-ul public. Dacă testul eșuează, consultă pasul de deploy și
starea serviciilor înainte de a încerca din nou. Păstrează backupul și
configurația anterioară pentru recuperare manuală.

### Recuperare manuală a serviciului `web`

**Identitatea imaginii de recuperare — PASS.** Imaginea versiunii
`b9d1ce0c9d769392f550e2c2287b5d57a5b1bed2` a fost descărcată pe Lightsail
din GHCR prin digest. Docker a raportat pentru containerul `web` activ
același digest al manifestului `linux/amd64`:
`sha256:a3d87f4be9abc1841db0c7db159a2d2d163e76080545c49c90fb0912c67cca81`.

**Procedură verificată prin analiză.** Rollback-ul nu a fost executat în
producție. Înainte de o revenire aprobată, așteaptă încheierea oricărui deploy,
verifică imaginea în cache-ul Docker, configurația Compose, starea `db` și
compatibilitatea schemei cu imaginea de recuperare. Pentru a recrea doar `web`:

```bash
cd /home/ubuntu/p35-bootstrap &&
rollback_image='ghcr.io/andreeaziduu/proiect2-web2@sha256:a3d87f4be9abc1841db0c7db159a2d2d163e76080545c49c90fb0912c67cca81' &&
sudo env P35_IMAGE="$rollback_image" \
  docker compose --env-file .env -f docker-compose.prod.yml \
  up -d --no-deps --force-recreate --pull never web
```

Comanda folosește imaginea locală și lasă `db`, `caddy` și volumele externe
în loc. Pornirea `web` rulează `npm start`, fără să aplice sau să inverseze
migrări. După revenire, verifică manifestul containerului `web`, starea celor
trei servicii, răspunsurile HTTP și cele cinci rezultate `PASS` ale scriptului
smoke. Autentificările din smoke test creează sesiuni în PostgreSQL.

## 3. Conturi de test și probă live

Pentru imaginea verificată la 75ddcfa, creează conturile cu parole distincte, prin `npm run db:create-account`
din imaginea aplicației conectată la PostgreSQL, după migrare. Comanda
primește `P35_ACCOUNT_EMAIL` și `P35_ACCOUNT_PASSWORD` din mediu. Pentru
primul deploy, pregătește conturile după aplicarea inițială a migrației și
înainte de activarea workflow-ului. Folosește imaginea publicată și comanda
Compose de migrare, păstrând pagina Nginx activă în acest pas.

Dintr-o sesiune de administrare a serverului, setează `P35_IMAGE` la
referința GHCR aprobată cu SHA, apoi rulează comenzile. Repetă pașii de la
`read` la `unset` pentru fiecare cont.

```bash
cd /home/ubuntu/p35-bootstrap
compose=(docker compose --env-file .env -f docker-compose.prod.yml)
"${compose[@]}" pull web
"${compose[@]}" up -d --wait --wait-timeout 60 db
"${compose[@]}" run --rm --no-deps web npm run db:migrate
read -rp 'Adresa contului de test: ' P35_ACCOUNT_EMAIL
read -rsp 'Parola contului de test: ' P35_ACCOUNT_PASSWORD; printf '\n'
export P35_ACCOUNT_EMAIL P35_ACCOUNT_PASSWORD
"${compose[@]}" run --rm --no-deps -e P35_ACCOUNT_EMAIL -e P35_ACCOUNT_PASSWORD web npm run db:create-account
unset P35_ACCOUNT_EMAIL P35_ACCOUNT_PASSWORD
```

Administratorul păstrează pe server o listă JSON de obiecte cu cheile
`email` și `password`, în `/etc/p35/smoke-accounts.json` cu permisiuni
`600`. La fiecare deploy, scriptul citește lista în variabila
`SMOKE_ACCOUNTS`. Rulează aceeași verificare manual, din sesiunea de
administrare, în dimineața prezentării:

```bash
cd /home/ubuntu/p35-bootstrap
sudo bash -c 'SMOKE_ACCOUNTS="$(cat /etc/p35/smoke-accounts.json)" bash scripts/smoke.sh https://p35-pilates.duckdns.org'
```

Scriptul afișează `PASS` sau `FAIL` pentru `/health`, `/login`,
`/api/me` fără autentificare și loginul fiecărui cont. Cookie-urile,
tokenul CSRF și parolele rămân în memorie pe durata verificării.

## 4. Verificări înainte de activare

- Verifică separat configurația de producție după lista din Laboratorul 2.
- Confirmă în topologia Caddy că doi clienți au cote separate la login.
- Măsoară timpul și memoria profilului `scrypt` pe instanța Lightsail
  înainte de activare. Profilul ales este `N=16384, r=8, p=5`.
- Sugestii pentru revizuirea de securitate: verificarea explicită a
  respingerii sesiunilor expirate, curățarea rândurilor expirate și evaluarea
  unui termen de răspuns pentru interogarea din `/health` pe o conexiune
  deja deschisă.

Pentru măsurarea `scrypt`, rulează următoarea probă temporară pe Lightsail.
Folosește două calcule simultane cu date aleatoare și nu accesează aplicația
sau baza de date.

```bash
sudo docker run --rm --cpus=2 --memory=256m node:22-bookworm-slim node -e '
const { randomBytes, scrypt } = require("node:crypto");
const { promisify } = require("node:util");
const derive = promisify(scrypt);
(async () => {
  const started = performance.now();
  await Promise.all(Array.from({ length: 2 }, () =>
    derive(randomBytes(32), randomBytes(16), 64, { N: 16384, r: 8, p: 5 })));
  console.log(Math.round(performance.now() - started) + " ms pentru două calcule");
  console.log(Math.round(process.resourceUsage().maxRSS / 1024) + " MiB RSS maxim");
})().catch(() => { process.exitCode = 1; });
'
```
