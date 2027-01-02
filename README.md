# AMA Pilates · P35

Proiect universitar de gestiune a unui studio real, conform Catalogului Web Avansat, Anul 3, fișa P35 (pp. 99–101). [Aplicație live](https://p35-pilates.duckdns.org) · [Cerințe și dovezi](docs/REQUIREMENTS.md) · [Activități](TODO.md) · [API](API.md) · [Deploy](docs/DEPLOY.md).

## Scop și progres

Revizia live `b1aa440` include Conturi și personal + Brevo din PR #37.
CI a trecut cu 733 de teste în 43 de fișiere și deploy-ul cu 5/5 smoke
tests. Titulara a acceptat verificarea vizuală și cele trei probe reale
de livrare din aplicație. Catalogul live conține două servicii, opt oferte
NOR și 12 produse academice. [Deploy PR #37](docs/DEPLOY.md#pr-37--conturi-și-personal--brevo--2-ianuarie-2027) · [Catalog live](docs/DEPLOY.md#catalogul-live)

- **Interfață.** React oferă autentificare, alegerea rolului activ și spații de lucru pentru MEMBER, MANAGER, INSTRUCTOR și RECEPTIONIST.
- **Backend.** API-ul oferă abonamente, înghețări, conversii pro-rata, orar recurent, rezervări, acces QR, prezențe și penalizări. Include remunerația instructorilor, rapoartele, reminderele de expirare, încasările, regularizările și chitanțele PDF demonstrative. [API](API.md)
- **Validări deschise.** Demonstrația QR de pe telefon, validarea remunerației pe o lună reală, feedbackul clientului, Q-019 și acceptarea vizuală finală a PR #28 rămân deschise. Livrarea automată a notificărilor de expirare și promovare rămâne acoperită cu transport simulat. [Matricea P35](docs/REQUIREMENTS.md)
- **Inițializare locală.** Cu `DATABASE_URL`, `P35_ACCOUNT_EMAIL` și `P35_ACCOUNT_PASSWORD` în mediu, folosește `npm run db:create-manager` pentru primul manager. `npm run db:create-account` creează un cont fără roluri.

## Roluri pentru conturile de test

Exclusiv în baza izolată `app_test`, după migrare, setează în mediu
`DATABASE_URL`, `P35_ACCOUNT_EMAIL` pentru contul sintetic existent și
`P35_TEST_ROLE` (MEMBER, INSTRUCTOR sau RECEPTIONIST). Rulează
`npm run db:assign-test-role` pentru fiecare rol dorit. Comanda este idempotentă,
refuză conturile dezactivate și păstrează parola și rolurile anterioare.
Autentifică-te din nou pentru a testa selecția. Scriptul lipsește din imaginea
de producție. Primul manager se creează exclusiv prin comanda dedicată.

## Conturi, personal și e-mail demonstrativ

Profilul este disponibil din meniul contului. MANAGER accesează **Studio →
Personal** pentru invitații, roluri și starea conturilor. Înscrierea liberă creează un cont cu rolul MEMBER. Prima autentificare
este disponibilă după verificarea adresei. Conturile istorice
își păstrează accesul.

Proiectul universitar folosește `P35_DEMO_MODE=true`. `P35_TEST_EMAILS` primește
lista de destinatari autorizați, separați prin virgule. Transportul Brevo are
nevoie și de `BREVO_SENDER_EMAIL` și `BREVO_API_KEY` în mediul de rulare. În
lipsa cheii, expeditorului sau listei, transportul rămâne oprit. Testele
injectează un transport simulat și nu folosesc aceste valori. Configurația
de producție este activă pentru un singur inbox de test autorizat. O nouă
trimitere reală cere aprobare. [Probe pe live](docs/DEPLOY.md#activarea-brevo-și-probele-manuale-pe-live) · [Limitarea expeditorului](docs/DEPLOY.md#probă-brevo--1-ianuarie-2027).

## Verificarea conturilor în Chromium

Cu PostgreSQL 16 și `DATABASE_URL` pentru baza izolată `app_test`, după
`npm ci`, rulează din rădăcina proiectului cu portul local 34357 liber.

```bash
npm run build
npx --yes --package=playwright@1.65.2 -c 'NODE_PATH="$(dirname "$(dirname "$(command -v playwright)")")" node scripts/check-accounts-ui.js --screenshots'
```

Omiterea opțiunii `--screenshots` păstrează capturile. Proba migrează o schemă
izolată, folosește Express și PostgreSQL real și captează cele opt ecrane în
ambele teme. Verifică înregistrarea, confirmarea și resetarea prin linkuri
simulate, invitația, avertismentul la gestionarea instructorului, confirmarea
autodezactivării, profilul și activarea rolului MEMBER. Schema probei este
eliminată la final.

## Twist și date reale

Twist-ul are acoperire backend. Testul integrat TW13 trece prin rezervări HTTP, înghețare, upgrade, soldul independent și ambele ordini de consum. Demonstrația completă pe live și comparația remunerației cu calculul managerului rămân deschise. [Matricea P35](docs/REQUIREMENTS.md#twist--catalog-p-101)

[Interviul](INTERVIEW.md) și [planurile](PLANS.md) separă oferta NOR de produsele academice. Local, după migrare și verificarea bazei indicate de `DATABASE_URL`, `npm run db:seed-catalog` încarcă serviciile și cele 8 oferte NOR. Apoi `npm run db:seed-academic-catalog` adaugă cele 12 oferte academice. Repetarea comenzilor păstrează prețurile editate. Niciuna nu creează ferestre off-peak sau încasări.

## Pornire locală în cinci minute

Necesită Docker cu Compose v2 sau mai nou, Bash, OpenSSL și portul 3000 liber. Din rădăcina proiectului, cu Docker pornit, folosește un terminal local dedicat. Prima descărcare a imaginilor depinde de conexiune.

```bash
export P35_LOCAL_DB_PASSWORD="$(openssl rand -hex 32)"
export AUTH_SECRET="$(openssl rand -hex 32)"
docker compose up --build --wait
docker compose ps
curl -fsS http://localhost:3000/health
```

Deschide [loginul local](http://localhost:3000/login). Verificarea de sănătate trebuie să întoarcă `{"status":"ok"}`. Compose aplică migrările înaintea pornirii Express. Nu creează conturi. Pentru pornirile următoare folosește `docker compose up` cu aceleași valori. Oprește cu `docker compose down`. Volumul PostgreSQL persistă. Păstrează parola inițială într-un manager de parole pentru a o exporta în sesiunile următoare. Regenerarea ei nu schimbă parola bazei deja inițializate.

[.env.example](.env.example) enumeră cheile fără valori. Parola bazei trebuie să fie compatibilă cu un URL (de exemplu hex), iar AUTH_SECRET trebuie să aibă cel puțin 32 de octeți. Compose construiește DATABASE_URL pentru serviciul intern db, fixează APP_ORIGIN la http://localhost:3000 și nu expune PostgreSQL pe gazdă. Nu folosi credențiale de producție.

## Arhitectura actuală

```mermaid
flowchart LR
  Browser[Browser · React construit cu Vite] -->|local| Web[Node.js 22 · Express]
  Browser -->|HTTPS în producție| Caddy --> Web
  Web --> Prisma --> DB[(PostgreSQL 16)]
```

Relații principale din [schema Prisma](prisma/schema.prisma):

```mermaid
erDiagram
  Account ||--o{ Session : detine
  Account ||--o{ Subscription : detine
  SubscriptionPlan ||--o{ Subscription : defineste
  Subscription ||--o{ SubscriptionFreeze : include
  Account ||--o{ Reservation : rezerva
  ClassOccurrence ||--o{ Reservation : primeste
  Reservation ||--o{ ReservationAllocation : aloca
  Reservation ||--o{ AttendanceEvent : consemneaza
  Subscription ||--o{ ExpiryReminder : genereaza
  RefundObligation ||--o{ RegularizationSettlement : deconteaza
```

## Verificări de dezvoltare

Pe gazdă folosește Node 22.13+ din seria 22 și o instanță PostgreSQL 16 de test, accesibilă separat. Exportă DATABASE_URL exclusiv pentru baza locală dedicată app_test. Suita Vitest și Supertest aplică migrările și curăță datele proprii. Baza p35 din Compose este pentru aplicație.

```bash
npm ci
npm run lint
npm test
npm run build
npm audit --audit-level=high
python3 docs/agents/tools/ledger-lint.py
```

Pe revizia instalată, CI a raportat 699 de teste în 39 de fișiere. [Rularea CI](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/51599752547/job/159485337948)

Pentru dezvoltare urmează [AGENTS.md](AGENTS.md). Cerințele se urmăresc până la cod, test și dovada live. Identificatorii D- și Q- sunt în [registrul Graffino](docs/agents/README.md).
