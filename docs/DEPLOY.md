# P35 — Deploy de producție

## Probă Brevo · 1 ianuarie 2027

Titulara a efectuat o singură trimitere sintetică la 19:59 către un inbox
de test autorizat. Brevo a răspuns HTTP 201 și a returnat un identificator
de mesaj. În Transactional Logs au apărut evenimentele Sent, Delivered și
First opening. Titulara a confirmat primirea direct în inbox.

Expeditorul universitar este verificat în Brevo. DMARC este configurat,
domeniul facultății nu este autentificat în Brevo, iar semnătura DKIM
este implicită. Destinatarul a văzut numele AMA Pilates și adresa
rescrisă automat de Brevo pe domeniul `brevosend.com`. Titulara a acceptat
această limitare pentru etapa universitară. Cheia raportată are valabilitate
de un an, acces Restricted și opțiunea Transactional email — All.
Pentru această categorie, contul afișează opțiunile None, Read și All.

Proba confirmă fezabilitatea transportului în condițiile Q-009 și D-088.
Integrarea aplicației a fost [verificată local cu transport
simulat](REQUIREMENTS.md#conturi-și-personal--verificare-locală).
Această probă a precedat [verificarea fluxurilor aplicației în producție](#pr-37--conturi-și-personal--brevo--2-ianuarie-2027).
O nouă trimitere reală cere aprobare.

### Configurarea Brevo înaintea activării în producție

După aprobarea operațională, păstrează `P35_DEMO_MODE=true` și setează
`P35_TEST_EMAILS` la lista explicită de inboxuri de test autorizate,
separate prin virgulă. Setează `BREVO_SENDER_EMAIL` la adresa universitară
verificată și injectează `BREVO_API_KEY` prin configurația protejată a
serverului. Dacă se folosește fișierul `.env` al serviciului, păstrează
permisiunile `600`. Verifică prezența variabilelor fără a afișa valorile.
Compose definește `APP_ORIGIN=https://p35-pilates.duckdns.org`.

Înaintea migrării, fă backupul manual PostgreSQL și verifică restaurarea
într-o instanță izolată. Verificarea livrării din aplicația instalată se face
doar după aprobarea trimiterii și confirmarea inboxului de test.

## PR #37 · Conturi și personal + Brevo · 2 ianuarie 2027

[PR #37](https://github.com/AndreeaZiduu/proiect2-web2/pull/37) a intrat în
`main` prin `b1aa440c3803712e827d959c86d15905daa808b4`, din revizia aprobată
`f367f45df9b43a75d39c587cfa1ed3466593c5d7`. Înainte de merge, titulara a
confirmat backupul PostgreSQL manual de 166488 bytes, cu permisiuni `600`
și SHA-256 verificat. Restaurarea izolată a reușit, inventarele au coincis
și baza temporară a fost eliminată.

- [CI pe main](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/53340894109/job/165192925404)
  a trecut cu 733 de teste în 43 de fișiere. Auditul a raportat cele două
  constatări moderate preexistente.
- [GHCR](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/53340894109/job/165193491186)
  a publicat imaginea cu tagul commitului de merge și digestul
  `sha256:aed978e68f9d8d93e5651231d03159133e2a81d33713f64ec9f4b66e587325a8`.
- [Deploy-ul Lightsail](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/53340894109/job/165193877546)
  a aplicat migrarea `20270101000000_accounts_and_staff`, a pornit serviciul web
  și a verificat SHA-ul instalat. Au trecut 5/5 smoke tests, inclusiv
  autentificarea celor două conturi de test.

### Activarea Brevo și probele manuale pe live

După deploy, titulara a activat Brevo cu `P35_DEMO_MODE=true`, un singur inbox
de test autorizat și expeditorul universitar verificat. A introdus cheia
direct în mediul AWS și a recreat exclusiv serviciul web. Înainte de activare,
`WaitlistNotice` și `ExpiryReminder` aveau câte zero înregistrări cu
`emailPending=true`. După activare, `/health` a indicat `status: ok`, iar
`/api/account-options` a returnat `demoMode=true`.

Titulara a confirmat vizual aceste trei livrări în Brevo Transactional Logs
la 02.01.2027.

| Mesaj | Stare | Ora raportată |
|---|---|---|
| Confirmă adresa | Delivered | 21:08 |
| Resetează parola | Delivered | 21:12 |
| Invitație pentru personal | Delivered | 21:14 |

Înregistrarea, confirmarea adresei și autentificarea ca membru au reușit.
Solicitarea de retrimitere pentru contul deja confirmat a primit răspunsul
neutru, fără livrare suplimentară. După recuperare, autentificarea cu parola
nouă a reușit. Invitația de Instructor a fost emisă către contul de test
existent. Accesarea ei din alt cont a cerut schimbarea identității.
Cu identitatea invitată, acceptarea și comutarea între Membru și Instructor
au reușit.

Titulara a acceptat vizual paginile de înregistrare, recuperarea parolei,
Personal, Profil și dialogurile de administrare. A verificat și interfața
MEMBER, inclusiv cardul digital, notificările și documentele. Livrarea
automată a notificărilor de expirare și promovare rămâne acoperită de
[testele cu transport simulat](REQUIREMENTS.md#conturi-și-personal--verificare-locală).
Validarea livrării automate pe live rămâne deschisă.

## PR #35 · Integrare și deploy RECEPTIONIST · 1 ianuarie 2027

[PR #35](https://github.com/AndreeaZiduu/proiect2-web2/pull/35) a intrat în
`main` prin `f164ef7591903ec6d71efc34d3d96b7243e90c76`, din HEAD-ul aprobat
`d9caaf4db3f1d31f2b0b9f6e86a4ef128194bbfc`. Înainte de merge, PR-ul era
fără conflicte, iar [CI pe PR și secret-scan](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/53136390842)
trecuseră.

- [CI pe main](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/53137136485/job/164546439871)
  a trecut cu 719 teste în 40 de fișiere. Auditul a raportat cele două
  constatări moderate preexistente.
- [GHCR](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/53137136485/job/164546906025)
  a publicat imaginea cu tagul SHA-ului de merge și digestul
  `sha256:0db8c133e91bfe4944a416a16a0e9334bf08624e8bd73dc31e931d80f5b6fc6a`.
- [Deploy-ul Lightsail](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/53137136485/job/164547180640)
  a confirmat SHA-ul instalat. PostgreSQL era healthy, serviciul web a
  pornit, iar Caddy era activ și a reîncărcat configurația. Prisma a găsit
  21 de migrări și zero restante. Setul era identic cu cel din revizia
  instalată anterior, astfel că nu a fost necesar un backup pentru migrare.
- Au trecut toate cele cinci smoke tests pe URL-ul public. `/health` și
  `/login` au răspuns 200, `/api/me` anonim a răspuns 401, iar ambele
  conturi tehnice s-au autentificat.

O verificare prin cereri GET pe [URL-ul live](https://p35-pilates.duckdns.org)
a confirmat că bundle-ul `/assets/index-D9I-U2EL.js` conține interfața
RECEPTIONIST și remedierea C-040. Fișierul este identic octet cu octet cu
bundle-ul verificat local în Chromium. SHA-256 este
`2f92b490749bf6ecf1554e0638ed86a231b5943844c26efcb5a206aca9ae3518`.
La 1 ianuarie 2027, titulara a confirmat crearea contului sintetic
autorizat prin [D-084](agents/DECISIONS.md#d-084--cont-sintetic-receptionist-pentru-verificarea-live-și-prezentare),
cu rol exclusiv RECEPTIONIST, autentificarea live, navigarea între Orar,
Membri și Catalog și afișarea în ambele teme. Proba fizică QR acceptată
a fost efectuată local cu telefonul și camera dispozitivului.

#### Catalogul live

Înainte de populare, cele două categorii ale catalogului RECEPTIONIST
erau goale. `GET /api/catalog` răspundea HTTP 200 cu zero oferte NOR.
Citirea SQL efectuată de titulară a confirmat zero servicii și zero
planuri în producție. [Fluxul automat de deploy](../scripts/deploy-prod.sh)
aplică migrările. Seed-ul catalogului a fost efectuat separat.

La 1 ianuarie 2027, înaintea populării, titulara a restaurat izolat și a
verificat prin SHA-256 backupul
`/var/backups/p35-pre-catalog-20270101T130612Z-WNpSw5.dump`.
[Seed-ul NOR](../scripts/seed-catalog.js) și [seed-ul academic](../scripts/seed-academic-catalog.js)
au fost aplicate atomic, cu inventarul aprobat în [PLANS.md](../PLANS.md).
Verificarea separată după commit a trecut și a confirmat:

- 2 servicii Pilates Reformer, grup și individual, fiecare de 50 de minute.
- 8 oferte NOR și 12 produse academice, cu parametrii aprobați.
- 10 planuri activabile, 4 oferte punctuale prin rezervare și 6 pachete
  off-peak indisponibile până la configurare.
- Zero ferestre off-peak. Cele două oferte punctuale off-peak cer și o
  fereastră eligibilă la rezervare.

După populare, `GET /api/catalog` a returnat HTTP 200 cu două servicii și
opt oferte NOR. Titulara a confirmat vizual afișarea produselor academice în
MANAGER. Rămân de verificat afișarea catalogului după populare în
RECEPTIONIST și datele comerciale în sesiunea MEMBER. Pagina dedicată
catalogului complet în MEMBER, configurarea off-peak și proba fizică USB,
dacă este disponibil un scaner, sunt urmărite în [TODO.md](../TODO.md#finisare-generală).
Demonstrația integrală pe date reale rămâne deschisă.

## PR #29 și #30 · Integrare și deploy final · 24 decembrie 2026

Titulara a confirmat backupul PostgreSQL manual înaintea integrării,
verificarea arhivei, restaurarea în PostgreSQL izolat, eliminarea bazei
temporare și calcularea SHA-256.

- [PR #29](https://github.com/AndreeaZiduu/proiect2-web2/pull/29) a intrat în
  `main` prin `375524ba2f9dea798e1ef8b6ca631c53d8df2649`, cu ramura păstrată.
  [CI și GHCR](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/51598798485)
  au trecut. Deploy-ul a fost omis cu `P35_DEPLOY_ENABLED=false`.
- [PR #30](https://github.com/AndreeaZiduu/proiect2-web2/pull/30) a fost
  mutat pe baza `main` și sincronizat prin merge la
  `4f032a8950e961a03e24f5495d68991fddec36d5`. Diff-ul etapei 2 a rămas
  identic. Au trecut [CI push](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/51599388858)
  și [CI PR, cu secret-scan](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/51599391313).
- După reactivarea comutatorului, PR-ul #30 a intrat în `main` prin
  `0c564e03ec49df7cacdb34c5e9f00b87faf75f05`.
  [CI](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/51599752547/job/159485337948),
  [publicarea GHCR](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/51599752547/job/159486169496)
  și [deploy-ul Lightsail](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/51599752547/job/159486739360)
  au trecut. CI a raportat 699 de teste în 39 de fișiere. Imaginea este
  etichetată cu SHA-ul final și are digestul
  `sha256:2fc8942c4700b2ed69848ce81ca9a81bbe3c1a3541b942d95939d61a2d8b1f41`.

Prisma a găsit 20 de migrări versionate și a aplicat cu succes, în ordine,
cele trei migrări restante:

1. `20261224000000_attendance`
2. `20261224010000_studio_reports`
3. `20261224020000_regularizations`

Scriptul Lightsail a confirmat SHA-ul final după 5/5 smoke tests la
[URL-ul public](https://p35-pilates.duckdns.org): `/health` 200, `/login` 200,
`/api/me` anonim 401 și autentificarea ambelor conturi de test.
`P35_DEPLOY_ENABLED` a rămas `true` la final.

Dovezile acoperă livrarea tehnică. Demonstrația QR de pe telefon, validarea
remunerației pe o lună reală, feedbackul clientului, Q-019 și acceptarea
vizuală finală a PR #28 rămân deschise.

## PR #28 · Randarea interfețelor operaționale

Titulara proiectului a confirmat verificarea manuală pe live a randării
ecranelor MANAGER (orar) și MEMBER (rezervări). Codul de referință este
merge-ul PR #28, `3a2a8a1f8985e7d8bc60b0876db36afaf32b1ae5`.
Confirmarea nu include identificatorul imaginii rulate sau o probă live
a operațiunilor de scriere. Acceptarea vizuală finală rămâne deschisă.

## Etapa 4 · verificare backend și deploy · 22 decembrie 2026

Titulara proiectului a confirmat deploy-ul imaginii
`7996a17d870d1ca54ca506d89c98d6923f05ee65` pe Lightsail. Cele 14 migrări,
inclusiv cele șase adăugate pentru Etapa 4, sunt finalizate; toate containerele
sunt active, PostgreSQL este healthy, iar smoke testele au raportat 5/5 PASS.
Primul cont MANAGER a fost creat prin `npm run db:create-manager`, conform D-009.
Autentificarea managerului și `activeRole=MANAGER` au fost confirmate.

În aceeași sesiune manager, verificările read-only au obținut HTTP 200 pentru
`GET /api/commercial-catalog`, `GET /api/settings/off-peak` și
`GET /api/members/:memberId/financial-history`. Istoricul conversiilor din
C-015 nu a fost verificat live: membrii existenți nu aveau abonamente. Nu au
fost create abonamente sau tranzacții artificiale în producție. Prin urmare,
aceste rezultate confirmă deploy-ul și disponibilitatea endpointurilor, nu o
demonstrație live completă P35-TW13 sau verificarea tuturor fluxurilor API.

După confirmarea verificărilor, `P35_DEPLOY_ENABLED` a fost reactivată cu
valoarea `true`. Schimbarea variabilei nu a declanșat un deploy manual.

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

## Etapa 1 · PR #13 · 13 decembrie 2026

[PR #13](https://github.com/AndreeaZiduu/proiect2-web2/pull/13) a fost integrat
fără bypass după verificarea bazei `7c956195`, a reviziei
`e0236a5d89aa5224fb9df5374fba6f5075ed06e0` și a [CI pe PR](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/49133883803).
Arborele merge commitului `fa9e93a457c23c2feae43434cbccf09462dea036`
este identic cu revizia verificată.

- Titulara a confirmat integritatea backupului manual
  `/var/backups/p35-live-20261213T163921Z.dump` (12.514 bytes, mod `600`)
  și restaurarea în `p35_restore_check_20261213`. Ambele baze aveau
  2 conturi, 20 de sesiuni și 2 migrări înainte de integrare.
- După testele locale, Docker și CI, titulara a acceptat riscul unei
  indisponibilități temporare și a renunțat la proba separată pe Lightsail.
  Deploy-ul automat a rămas activ. Recuperarea se face prin roll-forward.
- [Rularea pe main](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/49135939110)
  a trecut testele, publicarea și deploy-ul. În producție, Prisma a aplicat
  `20261213000000_multi_role_auth` la 16:46 UTC. Smoke testul a confirmat
  versiunea integrală și 5/5 PASS pentru health, login, acces anonim refuzat
  la /api/me și autentificarea fiecărui cont tehnic.
- În timpul livrării, /api/me/roles a răspuns 404. După activare, o probă
  HTTPS independentă a confirmat 200 pentru /health și /login, respectiv
  401 fără sesiune pentru /api/me și /api/me/roles.
- Titulara a verificat pe Lightsail că ambele conturi din producție (2/2)
  folosesc Argon2id. După conversie, repetarea smoke testului a dat 5/5 PASS.
  Toate cele trei containere au raportat `OOM=false` și `Restarts=0`.

### Resurse raportate pe Lightsail pentru PR #13

| Indicator | Înainte de deploy | După deploy |
|---|---:|---:|
| RAM disponibilă din 1.905 MiB | 1.208 MiB | 1.150 MiB |
| Web | 95,38 MiB | 148,9 MiB |
| PostgreSQL | 47,4 MiB | 56,7 MiB |
| Caddy | 12,38 MiB | 13,13 MiB |

Valorile sunt măsurători punctuale. Consumul maxim în timpul autentificărilor
simultane pe Lightsail nu a fost măsurat.

## Etapa 2 · Verificarea rolurilor pe Lightsail după PR #15

După [livrarea interfeței React](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/49142842695)
la revizia `e60db0c6`, titulara a confirmat atribuirea controlată a rolurilor
pe cele două conturi tehnice existente și verificarea manuală a autentificării
și a rolurilor în producție.

| Cont tehnic | Roluri atribuite | Flux verificat |
|---|---|---|
| 1 | MEMBER | Autentificare cu rol unic |
| 2 | MEMBER, INSTRUCTOR | Autentificare cu roluri multiple |

Aceste atribuiri sunt specifice demonstrației. Înregistrarea publică va acorda
exclusiv MEMBER conform D-007. Rolurile profesionale rămân sub controlul
managerilor conform D-009.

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
4. După review, backup, verificarea Argon2id și a migrării din `scrypt` și aprobarea primei activări,
   setează `P35_DEPLOY_ENABLED=true`. Pentru commitul publicat, rulează din
   nou întregul workflow pe `main` sau folosește următorul push aprobat.
   Jobul verifică SHA-ul curent de pe `main` înainte de SSH.

Fluxul de deploy validează existența volumelor și rulează `docker compose pull web`.
Așteaptă PostgreSQL, aplică migrațiile versionate cu imaginea publicată și apoi
pornește versiunea nouă folosind `docker compose up`. O migrare eșuată
oprește trecerea la noul serviciu web. După reîncărcarea Caddy, smoke testul
verifică URL-ul public. Dacă testul eșuează, consultă pasul de deploy și
starea serviciilor înainte de a încerca din nou.

### Etapa 1 · Backup și recuperare prin roll-forward

1. Pentru PR #13 titulara a aprobat verificarea direct după deploy.
   Secțiunile 4 și 5 păstrează proba opțională pentru alte livrări.
   Cu `P35_DEPLOY_ENABLED=true`, integrarea pe main poate declanșa direct
   migrarea și activarea. Obține aprobarea înainte de integrare.
2. Înainte de migrare, creează un backup manual actual conform D-011. Verifică
   integritatea și restaurarea în PostgreSQL izolat. Păstrează copia protejată
   și oprește livrarea dacă verificarea eșuează.
3. Aplică migrarea numai după aprobare. Păstrează conturile, sesiunile și
   rolurile. Primul login reușit cu o parolă scrypt rescrie hash-ul în Argon2id.
   Inclusiv proba de autentificare de după deploy poate declanșa această schimbare.
4. După prima scriere Argon2id, versiunile care verifică doar scrypt nu mai
   pot autentifica acele conturi. Ele ignoră și dezactivările din schema nouă.
   Dacă apar probleme, suspendă livrările automate, limitează accesul la funcția
   afectată și păstrează baza curentă. Corectează implementarea și testează
   versiunea nouă cu Argon2id, ambele formate scrypt, roluri și conturi dezactivate.
   După review și aprobarea publicării și activării, livrează corecția prin CI
   și repetă verificările de sănătate, autentificare și autorizare.
5. Nu construi o imagine suplimentară de rollback, nu inversa migrarea și nu
   reseta parolele. Backupul este o măsură de siguranță pentru incidente de date.
   Restaurarea în producție necesită o decizie separată și reconcilierea
   scrierilor ulterioare copiei, pentru a evita pierderea lor.

## 3. Conturi de test și probă live

La actualizarea conturilor existente, folosește direct proba de login.
Nu recrea cele două conturi tehnice și nu le atribui automat privilegii.
După primul login reușit al fiecăruia, confirmă în sesiunea de administrare
că ambele folosesc Argon2id. Verifică doar numărul de conturi care corespund
celor două adrese și prefixului `$argon2id$`, cu adrese parametrizate din
mediul protejat. Rezultatul așteptat este 2. Nu afișa adrese sau hash-uri.
Repetă proba pentru a verifica autentificarea după conversie. Dacă rămân
conturi scrypt, verificarea lor poate avea durată diferită de cea a unui cont
inexistent. Nu declara conversia completă fără verificare.

### Pregătirea punctuală a celor două conturi tehnice live

Proba pre-merge folosește exclusiv date sintetice. După migrarea aprobată
pe live, proba de login funcționează și fără roluri. Pentru verificarea
selecției de rol se aplică următoarea procedură separată.

1. Titulara identifică cele două conturi tehnice existente și confirmă rolurile
   dorite individual. Atribuirile profesionale cer autorizarea managerului
   conform D-009. Fără aprobare, păstrează conturile fără roluri. Nu acorda
   MANAGER prin această procedură.
2. Folosește o singură sesiune administrativă controlată, fără acces HTTP nou.
   Într-o tranzacție parametrizată blochează cele două conturi în ordinea ID
   și verifică exact două identități distincte, active, din lista de smoke.
   Oprește operația la orice nepotrivire. Introdu exclusiv perechile aprobate
   care lipsesc în AccountRole, fără modificarea conturilor, parolelor sau
   sesiunilor. Verifică diferența față de rolurile inițiale înainte de commit.
   Păstrează doar evidența atribuirilor temporare, fără date personale în Git.
3. Reautentifică ambele conturi. Verifică selecția, comutarea și refuzul 403
   pentru un rol neatribuit. După probă retrage strict atribuirile temporare,
   verifică anularea rolului activ și închide sesiunile. Nu instala scripturi,
   rute sau permisiuni permanente. Comanda de test rămâne exclusiv în app_test.

## 4. Probă opțională înainte de activare

- Verifică separat configurația de producție după lista din Laboratorul 2.
- Confirmă în topologia Caddy că doi clienți au cote separate la login.
- Măsoară timpul și memoria profilului Argon2id pe instanța Lightsail
  înainte de activare. Profilul ales este de 19 MiB, două iterații și paralelism 1
  ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)).
  Verifică și autentificări simultane cu migrare din scrypt pe o copie de test,
  incluzând memoria PostgreSQL, Caddy și a sistemului în bugetul de 2 GB.
- Sugestii pentru revizuirea de securitate: verificarea explicită a
  respingerii sesiunilor expirate pe live, curățarea rândurilor expirate și evaluarea
  unui termen de răspuns pentru interogarea din `/health` pe o conexiune
  deja deschisă.

Înainte de probă verifică memoria disponibilă pe gazdă și starea serviciilor.
Amână dacă bugetul probei nu lasă cel puțin 512 MiB disponibili. Urmărește
MemAvailable, memoria containerelor, CPU și /health pe durata fiecărui lot.
Oprește proba la coborârea sub prag, OOM, eroare internă sau impact asupra
serviciului live. Nu activa versiunea până la rezolvarea problemei.

Pentru proba izolată folosește imaginea candidată construită cu D-014 și
variabila P35_IMAGE setată la referința ei. Proba nu accesează baza de date.

```bash
sudo docker run --rm --network none --cpus=1 --memory=256m --memory-swap=256m "$P35_IMAGE" node --input-type=module -e '
import { randomBytes } from "node:crypto";
import { hashPassword, verifyPassword } from "./server/credentials.js";
const password = randomBytes(32).toString("hex");
const stored = await hashPassword(password);
for (const n of [1, 4, 8, 16, 32]) {
  const started = performance.now();
  const results = await Promise.all(Array.from({ length: n }, () => verifyPassword(password, stored)));
  if (!results.every(Boolean)) throw new Error("Verificare eșuată");
  console.log(n, Math.round(performance.now() - started), "ms",
    Math.round(process.resourceUsage().maxRSS / 1024), "MiB RSS maxim");
}
'
```

Proba de mai sus măsoară algoritmul. Pentru verificarea limitei HTTP,
dacă bugetul permite, folosește separat imaginea candidată și un PostgreSQL 16
temporar pe o rețea Docker internă, fără porturi publice, volume, date sau
secrete de producție. Limitează resursele ambelor containere la bugetul
disponibil și dezactivează swap-ul lor. Rulează loturi de 1, 2, 4, 8, 16 și 32
de autentificări cu date sintetice, separat pentru Argon2id și migrare scrypt.
Respectă cota per IP și diferențiază răspunsurile 429 după mesaj. Confirmă
maximum patru operații costisitoare simultane per proces, refuz temporar 429
la saturare, succes după eliberare, zero erori 5xx, zero OOM și disponibilitate
continuă pe live. Notează timpii și vârfurile de memorie fără date de cont.
Oprește și elimină doar resursele temporare ale probei.

## 5. Imagine candidată înainte de merge

Dintr-un worktree curat al SHA-ului PR, cu Docker Desktop pe Linux containers,
construiește și verifică imaginea. Comenzile de export folosesc un director
temporar. Pentru a transfera exact imaginea testată, nu reconstrui între pași.

```bash
set -eo pipefail
test -z "$(git status --porcelain)"
candidate="p35-candidate:$(git rev-parse --short=12 HEAD)"
docker build --platform linux/amd64 -t "$candidate" .
docker pull postgres:16
bash scripts/check-candidate.sh "$candidate"
bundle=$(mktemp -d)
cp scripts/check-candidate.sh "$bundle/"
docker save --platform linux/amd64 "$candidate" | gzip -1 > "$bundle/candidate.tar.gz"
(cd "$bundle" && sha256sum candidate.tar.gz check-candidate.sh > SHA256SUMS && cat SHA256SUMS)
echo "$candidate $bundle"
```

Transferă cele trei fișiere prin SSH administrativ într-un director privat
nou, separat de Compose. Compară sumele cu cele de pe stația de lucru.
Verifică spațiul pe disc, disponibilitatea aplicației și memoria înainte
de încărcare. Setează P35_IMAGE la tagul candidat exportat. Nu modifica
fișierele ori containerele serviciului live.

```bash
sha256sum -c SHA256SUMS
sudo docker load -i candidate.tar.gz
sudo docker image inspect postgres:16 >/dev/null || sudo docker pull postgres:16
awk '/^MemAvailable:/ {print $2/1024, "MiB disponibili"}' /proc/meminfo
```

Rulează întâi proba izolată din secțiunea 4. Pentru proba HTTP de mai jos
rezervă 384 MiB pentru aplicație și 256 MiB pentru baza temporară, pe lângă
pragul de siguranță de 512 MiB și costul Docker. Monitorizează simultan
memoria gazdei, `sudo docker stats` și sănătatea serviciului live. Scriptul
folosește doar loopback-ul unui spațiu de rețea fără conectivitate externă.
Datele PostgreSQL sunt temporare. Clientul HTTP de test rulează în containerul
web, deci consumul său este inclus în vârful de memorie raportat.

```bash
sudo bash check-candidate.sh "${P35_IMAGE:?Setează tagul candidat}"
```

Verifică rezultatele conform secțiunii 4 și consemnează SHA-ul PR, sumele,
timpii, memoria și rezultatele. Repetă validarea dacă se schimbă intrările
buildului. La merge, CI reconstruiește imaginea de pe main. Testarea
candidatului validează sursele PR-ului, fără garanția unui digest identic
la reconstruire. Dacă este necesară identitatea binară, oprește integrarea
până la aprobarea unui flux de promovare prin digest.
