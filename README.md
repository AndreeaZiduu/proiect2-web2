# AMA Pilates · P35

Proiect universitar de gestiune a unui studio real, conform Catalogului Web Avansat, Anul 3, fișa P35 (pp. 99–101). [Aplicație live](https://p35-pilates.duckdns.org) · [Cerințe și dovezi](docs/REQUIREMENTS.md) · [Activități](TODO.md) · [API](API.md) · [Deploy](docs/DEPLOY.md).

## Scop și progres

Membrii vor putea urmări abonamentele, rezerva clase și utiliza un card QR. Instructorii, recepția și managerii vor avea interfețe separate. Proiectul include orar recurent, listă de așteptare cu promovare automată, prezențe, penalizări, încasări manuale, documente PDF și rapoarte de ocupare, retenție, expirări și plată a instructorilor.

- **Baza verificată pe main, 75ddcfa.** Login, sesiuni, verificarea PostgreSQL, CI și deploy automat. Vezi [dovezile](docs/DEPLOY.md).
- **Doar local, feat/account-roles.** Prototipul cu rol unic, migrarea și testele lui rămân separate de twist. Nu se publică. D-006–D-010 descriu modelul aprobat cu roluri multiple și un singur rol activ. Pe această ramură, [API-ul](API.md) gestionează autentificarea, rolurile și deconectarea.
- **Inițializare locală.** Cu DATABASE_URL, P35_ACCOUNT_EMAIL și P35_ACCOUNT_PASSWORD în mediu, folosește `npm run db:create-manager` o singură dată, pentru un cont nou. Comanda refuză crearea dacă există deja un manager. `npm run db:create-account` creează un cont fără roluri. Migrarea păstrează conturile existente fără a le acorda roluri.
- **De construit.** Funcțiile de studio, înregistrarea, gestiunea personalului și dashboardurile. E-mailul depinde de proba furnizorului gratuit (Q-009). Loginul, selecția rolului, confirmarea rolului activ și deconectarea sunt implementate în React pe această ramură.

## Roluri pentru conturile de test

Exclusiv în baza izolată `app_test`, după migrare, setează în mediu
`DATABASE_URL`, `P35_ACCOUNT_EMAIL` pentru contul sintetic existent și
`P35_TEST_ROLE` (MEMBER, INSTRUCTOR sau RECEPTIONIST). Rulează
`npm run db:assign-test-role` pentru fiecare rol dorit. Comanda este idempotentă,
refuză conturile dezactivate și păstrează parola și rolurile anterioare.
Autentifică-te din nou pentru a testa selecția. Scriptul lipsește din imaginea
de producție. Primul manager se creează exclusiv prin comanda dedicată.

## Verificarea autentificării în Chromium

Cu PostgreSQL 16 și DATABASE_URL pentru baza izolată app_test, după npm ci,
folosește Playwright la cerere conform AGENTS.md. Rulează din rădăcina proiectului
în Bash, cu portul local 34135 liber.

```bash
npm run build
npx --yes --package=playwright@1.65.2 -c 'NODE_PATH="$(dirname "$(dirname "$(command -v playwright)")")" node scripts/check-auth-ui.js --screenshots'
```

Omiterea opțiunii `--screenshots` păstrează capturile existente. Testul creează
patru conturi sintetice cu zero, unul, două și patru roluri în app_test.
Rulează Express local și verifică loginul, tema, comutarea între taburi,
retragerea unui rol, deconectarea și erorile de conexiune. La final elimină
conturile folosite. Nu modifică datele de producție.

## Twist și date reale

Pe feat/subscription-freezes sunt implementate modelul de date, calculul expirării din intervale normalizate și scrierea tranzacțională internă. Stadiu PARTIAL. Lipsesc integrarea API/UI, contextul de autorizare, pro-rata și validarea reală. Folosește volumul Compose dedicat acestei ramuri. Nu reutiliza baza prototipului cu rol unic.

Pentru un membru cu abonament lunar, înghețări, schimbare de plan și pachet separat, aplicația trebuie să determine la orice dată expirarea, diferența de plată, soldul ședințelor și ordinea consumului. Plata instructorului depinde de prezențele efective și politica de anulare târzie.

Documentarea studioului, a managerului și a instructorului așteaptă acordul pentru utilizarea informațiilor. În INTERVIEW.md vor intra sursa, data, acordul, răspunsurile și feedbackul după demo. PLANS.md va conține planurile și cazurile reale de calcul. Sunt deschise orarul, prețurile, limitele și calendarul înghețărilor, pro-rata, rotunjirea, ordinea consumului, politica de anulare și no-show, intervalele off-peak și plata instructorilor. Vezi [Q-011–Q-014](docs/agents/OPEN-QUESTIONS.md). Datele sintetice sunt rezervate testelor. Nu există seed de studio.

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

Schema locală din [Prisma](prisma/schema.prisma), pe ramura pentru înghețări:

```mermaid
erDiagram
  Account ||--o{ Session : detine
  Account ||--o{ Subscription : detine
  SubscriptionPlan ||--o{ Subscription : defineste
  Subscription ||--o{ SubscriptionFreeze : include
  Account ||--o{ SubscriptionFreeze : inregistreaza
  Account {
    uuid id PK
    string email UK
    string passwordHash
  }
  Session {
    string tokenHash PK
    uuid accountId FK
    datetime expiresAt
  }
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

Pentru dezvoltare urmează [AGENTS.md](AGENTS.md). Cerințele se urmăresc până la cod, test și dovada live. Identificatorii D- și Q- sunt în [registrul Graffino](docs/agents/README.md).
