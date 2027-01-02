# Architecture — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> How this repo is built, generated from the code at backfill and kept current by
> whoever changes the structure. The code wins: when this page is wrong, fix it.
<!-- graffino-agentic:end -->

## Overview

The repository contains the agent workflow, design documentation and a local Python 3 ledger checker.
P35 is a web application with a visual interface. The application stack is recorded
in D-002. React contains the authenticated role shell, the editorial manager workspace and
the member booking UI and the instructor workspace. Express and PostgreSQL own authorization and commercial rules.

## Parts

| Part | Path | Responsibility | Talks to |
|---|---|---|---|
| Workflow | `.claude/` | Plan and build approved changes | Agent instructions |
| Ledger | `docs/agents/` | Store project knowledge | Agents and maintainers |
| Design | `docs/design/` | Store design rules, tokens, registry, mocks and screenshots | Plan and build workflows |
| Checker | `docs/agents/tools/ledger-lint.py` | Validate ledger entries and rebuild indexes | Local Markdown files |
| Shared React shell | `src/main.jsx`, `src/studio/` | Render login, active role, theme, same-origin API requests, CSRF and idempotency headers | Express API |
| Manager workspace | `src/manager/` | Calendar and daily agenda, class operations and attendance, exact member lookup, subscriptions, finance, commerce and reports | C-021–C-028, C-032, C-033 and the shared subscription APIs |
| Member booking UI | `src/member/` | Class calendar, access selection, reservations, cancellations, waitlist and offers | Schedule, commercial catalog, subscription, reservation and waitlist APIs |
| Instructor workspace | `src/instructor/` | Own schedule, participant attendance and closure, monthly pay | C-034, C-035 and C-024 |
| Reception workspace | `src/receptionist/` | Operational agenda, member lookup, QR check-in, subscriptions, collections and receipts | C-036–C-039 and existing commercial APIs |
| HTTP server | `server/` | Serve the production build, authenticate requests and report database health | PostgreSQL through Prisma |
| Database | `prisma/` | Define and migrate accounts, commercial rights, schedules, reservations, attendance, financial records and reminders | PostgreSQL |

## Data flow

1. A maintainer or agent records an entry in the ledger.
2. The checker validates the Markdown and can regenerate indexes with its fix option.
3. The login form requests a CSRF token and submits credentials to the API. On
   success, the server stores a session and sends its token in a secure cookie.
4. The protected API resolves the session against PostgreSQL. The health endpoint
   runs a database query on each request.
5. Argon2id replaces legacy scrypt on successful login (D-014). AccountRole stores distinct grants. The active role belongs to the session, shared across tabs. Each authenticated request resolves current grants from PostgreSQL. Revocation clears affected selections and disabling deletes all sessions through database triggers. Business routes still need their own permission checks (Q-014).
6. Manager and member components call same-origin APIs through `src/studio/http.js`. Writes fetch a CSRF token and use idempotency keys where the API contract requires them. The browser presents server results and does not calculate eligibility, consumption or refunds. MANAGER-only roster reads include member email; other active roles receive the existing response shape (C-021, C-026).

## Conturi, personal și transport tranzacțional

`server/accounts.js` implementează C-004, C-041 și C-042. Migrarea
`20270101000000_accounts_and_staff` adaugă numele nullable, un indicator de
verificare necesară și data verificării. Conturilor istorice nu li se
atribuie o dată fictivă. Tokenurile sunt asociate unui scop și persistate
ca hash. Scrierile referitoare la parolă blochează contul în tranzacție
și șterg sesiunile și tokenurile de resetare. Loginul și noile operații
costisitoare de parolă împart limita de patru operații pe proces.

`server/staff.js` aplică C-043. O blocare PostgreSQL la nivel de tranzacție
serializează scrierile de personal și comanda de inițializare a primului
MANAGER. După blocare, serverul recitește rolul, sesiunea și starea
operatorului. Conturile de personal rămân administrabile după retragerea
ultimului rol profesional. Orarul păstrează aparițiile existente și
folosește regulile C-021 pentru eligibilitatea alocărilor noi.

`server/account-mail.js` verifică destinatarii înainte de orice apel Brevo.
Pentru verificare și resetare, serverul pornește trimiterea numai după commit.
Solicitarea publică nu așteaptă răspunsul transportului. `server/account-notifications.js`
revendică persistent și atomic evenimentele eligibile de promovare sau expirare
din aceleași tabele folosite pentru notificările interne. Revendicarea se
confirmă înaintea apelului extern, astfel încât două instanțe și o repornire
să nu emită a doua cerere pentru același eveniment. Un proces întrerupt
între revendicare și apel poate lăsa e-mailul netrimis. Notificarea internă
rămâne disponibilă. Joburile programează e-mail doar când transportul este configurat.
Nicio notificare istorică nu intră automat în coadă la migrare.

## Catalog și activare · D-022–D-024

După migrare, comanda `npm run db:seed-catalog` încarcă în baza indicată de DATABASE_URL cele două servicii și cele opt opțiuni NOR din [PLANS.md](../../PLANS.md). Este o operație explicită, într-o singură tranzacție. Cheile stabile previn duplicatele. La repetare se inserează doar pozițiile lipsă. Prețurile modificate rămân intacte. Comanda separată `npm run db:seed-academic-catalog` folosește serviciile existente și adaugă numai ofertele academice lipsă. Migrările nu rulează aceste comenzi.

Motorul intern primește un instant de activare de la server și o tranzacție Prisma. Verifică titularul activ cu rol MEMBER, apoi salvează condițiile achiziției și expirarea inițială. Duratele comune ambelor servicii sunt o decizie de produs. Cererea pentru o ședință punctuală se confirmă după încasarea integrală, conform C-026. Un pachet off-peak se poate activa numai cu ferestre configurate. Citim planul, serviciul și ferestrele într-o singură instrucțiune și păstrăm condițiile acordate. Datele istorice fără condiții cunoscute rămân citibile cu câmpuri nule.

Listarea pe membru determină starea calendaristică la data cerută (NOT_STARTED, ACTIVE, FROZEN, EXPIRED sau REPLACED). ACTIVE nu garantează soldul sau eligibilitatea pentru o clasă. Aceste verificări și autorizarea HTTP urmează separat.

## Persistența conversiilor · Etapa 4.3

Conexiunile adaptorului Prisma folosesc UTC pentru momentele absolute. Datele comerciale se determină în Europe/Bucharest. OffPeakWindow păstrează ziua ISO (luni = 1) și limitele în minute locale [început, sfârșit). Activarea creează o rădăcină proprie și păstrează prețul de referință, fracția exactă în bani, valabilitatea și, după caz, zilele Unlimited sau ferestrele acordate. Migrarea nu deduce aceste câmpuri pentru achiziții istorice.

SubscriptionConversion leagă sursa și destinația prin aceeași rădăcină, același titular și același serviciu. Cheile unice, indexul parțial pentru resetare și verificarea predecesorului protejează lanțul. Diferența și resturile sunt fracții cu componente întregi NUMERIC. Decontarea este în unități monetare cu cel mult două zecimale. SubscriptionFreeze păstrează legătura spre intervalul transferat sau motivul anulării.

FinancialEntry consemnează o mișcare efectivă, RefundObligation o datorie cu scadență locală, iar FinancialAdjustment o ajustare motivată. În fluxul istoric, activarea și încasarea erau separate. C-026 le confirmă atomic pentru achizițiile noi. Funcțiile și constrângerile SQL din migrări completează relațiile Prisma. C-027 descrie reconcilierea și regularizările financiare.

## Confirmarea conversiilor · C-014

[conversions.js](../../server/conversions.js) reutilizează citirile ordonate și calculul C-013. Simularea este o citire REPEATABLE READ. Confirmarea folosește READ COMMITTED și blochează cheia, membrul, setările, abonamentele în ordinea ID, oferta, serviciul și ferestrele. Blocarea planului FOR UPDATE protejează și inserările de ferestre prin cheia externă. După reverificarea rolului și sesiunii, reluarea autorizată citește rezultatul salvat înaintea verificării stării sursei.

O operație nouă recalculează drepturile și baza financiară la momentul confirmării. Verifică versiunea și suma acceptate, apoi înregistrează în aceeași tranzacție înlocuirea, condițiile acordate, conversia, auditul și efectele asupra înghețărilor și banilor. Calculul următor folosește fracția contractuală exactă și restul anterior. Tariful standard rămâne în purchasePrice și referencePrice. Încasarea curentă folosește momentul confirmării pentru occurredAt și păstrează separat recordedAt.

Istoricul păstrează sursa REPLACED și intervalele procesate. Calculul expirării și al plafonului anual include numai intervalele cu processedAt nul, inclusiv cele încheiate. Intervalele viitoare transferate prelungesc o singură dată expirarea inițială a destinației. Cele anulate eliberează zilele pe anii corespunzători.

## Abonamente · D-012 și D-013

Modulul intern [subscriptions.js](../../server/subscriptions.js) primește zile calendaristice normalizate și plafoane explicite. O zi este reprezentată prin YYYY-MM-DD. Limita exclusivă este prima zi din afara intervalului deja normalizat. D-023 fixează data activării în Europe/Bucharest. D-028–D-032 stabilesc limitele și convenția intervalelor. Calculul adună duratele validate la expirarea inițială. Reconstrucția istorică din C-027 folosește dovezile disponibile la data de referință.

În PostgreSQL folosim DATE pentru zile, TIMESTAMPTZ pentru momentul înregistrării și DECIMAL pentru preț. Cheile externe păstrează legătura cu autorul și abonamentul. Tranzacția READ COMMITTED blochează rândul Subscription prin SELECT FOR UPDATE. Citirea istoricului într-o instrucțiune ulterioară vede scrierile confirmate între timp. Fiecare cale viitoare de scriere trebuie să respecte același protocol. Constrângerile SQL verifică ordinea datelor, dar nu pot preveni singure suprapunerile între rânduri.

C-008 și C-009 expun scrierea și istoricul înghețărilor. Serverul verifică rolul și titularul. Operațiile retroactive cer rol activ MANAGER și justificare. C-027 tratează regularizările afectate de înghețările retroactive omise.

## State and storage

The workflow and ledger live in repository files. PostgreSQL stores password hashes
and session token hashes. Prisma migrations define the schema.

## Configuration

The checker runs locally without application configuration. The application reads
`DATABASE_URL`, `APP_ORIGIN` and `AUTH_SECRET` from the server environment.

## Build, deploy, runtime

See [stack and commands](../../AGENTS.md#2-stack-and-commands) and
[release](../../AGENTS.md#5-release) for the current setup.

[Local Compose](../../compose.yaml) starts PostgreSQL 16 on an internal network,
then applies Prisma migrations before starting Express on host loopback port 3000.
The local volume belongs to the Compose project. Production uses a separate
Compose file and external volumes. See [verified deployment](../DEPLOY.md).

## Boundaries

See [Contracts](CONTRACTS.md) for application interfaces and external services.

### API comercial · C-005, C-007, C-026

Catalogul și activarea folosesc aceeași verificare a planului. La activare,
serverul reverifică rolul și sesiunea în tranzacția de achiziție.
C-026 impune o cheie UUID pentru fiecare activare. Un blocaj tranzacțional PostgreSQL serializează
reîncercările aceluiași operator. ID-ul achiziției derivă din identificatorul
operatorului și cheie prin SHA-256 în format UUIDv8. Istoricul folosește
condițiile salvate la cumpărare și expirarea calculată de motorul din etapa 1A.

### Înghețări · D-028–D-032

La activare copiem eligibilitatea planului în abonament. Pentru o singură
ședință ea este întotdeauna falsă. Migrarea păstrează necunoscute valorile
istorice fără dovezi, inclusiv numărul de zile acordate peste plafon.
Politica centrală `freezePolicy` din `server/subscriptions.js` stabilește
limitele. Administrarea ulterioară a politicii revine exclusiv managerului.

C-008 derivă un UUID din operație, operator și cheia de idempotență.
În READ COMMITTED, blocările consultative tranzacționale PostgreSQL se iau
întâi pe cheie, apoi pe membru. Urmează blocarea abonamentului conform
D-013, reverificarea rolului, sesiunii și titularului, apoi citirea istoricului.
Astfel, două abonamente diferite ale aceluiași membru folosesc același
plafon, iar membrii diferiți pot scrie în paralel. Se persistă o singură
înregistrare per interval. Fiecare an primește zilele sale, iar depășirea
nouă este suma, pe ani, a zilelor cerute care depășesc soldul standard anterior.
C-009 verifică drepturile și citește istoricul și consumul anual în aceeași
tranzacție REPEATABLE READ. C-007 folosește în continuare expirarea inițială
și istoricul abonamentului.

### Sold, selecție și setări · D-033–D-040

C-010 citește într-o tranzacție REPEATABLE READ achiziția, înghețările și operațiile acesteia. Migrarea creează un registru gol. Limita inițială din achiziție rămâne sursa numărului cumpărat. C-011 agregă operațiile pe abonament și tip. O constrângere unică limitează utilizarea și restituirea la câte una pe rezervare. Cheia externă compusă impune ca restituirea să indice utilizarea aceleiași rezervări și aceluiași abonament.

Scrierile folosesc READ COMMITTED pentru ca recitirea după așteptare să vadă modificările confirmate. Ordinea comună este cheia operației, membrul, setările unde se aplică, abonamentele vizate în ordinea ID și reverificarea permisiunilor. C-026 și C-011 țin un blocaj partajat pe rândul unic al politicii. C-012 îl blochează exclusiv înaintea scrierii. Activările membrilor diferiți pot rula simultan. C-026 verifică reluarea achiziției prin cheia de idempotență. C-008 continuă să blocheze doar abonamentul vizat după membru.

C-011 primește tranzacția apelantului pentru ca rezervarea și utilizarea să aibă același rezultat la rollback. Alocarea leagă debitul de rezervare și poate fi transferată la conversie. Simularea înghețării arată rezervările afectate, iar confirmarea aplică doar anulările acceptate și restituirile eligibile.

### Acces și prezențe · D-072, D-073, C-022, C-023

Cardul QR transportă tokenul HMAC de scurtă durată emis pentru rolul activ
MEMBER. Biblioteca `qrcode` convertește tokenul în imagine PNG. Drepturile
sunt verificate în Express la scanare, cu alocarea existentă și ferestrele
cumpărate. `AttendanceEvent` păstrează scanarea, neprezentarea constatată la
închidere sau corecția managerială, în ordine și cu referință la alocare.
`ClassAttendanceClosure` păstrează confirmarea clasei ținute. Migrarea nu
atribuie retroactiv prezențe claselor existente. Conversia și reconstrucția
citesc dovada cunoscută la momentul operației.

Verificarea restricției, compunerea listelor de așteptare și scrierile de
prezență se serializează cu blocajul comun al orarului. Când operațiunea
blochează și membrul, blocajul membrului precede orarul. `BookingScheduleNotice`
leagă notificarea de revizia clasei și de rezervare, în tranzacția reviziei.

### Remunerație, rapoarte și remindere · D-074–D-076, C-024–C-025

PR #30 a fost construit peste PR #29 și integrat după acesta. Cele trei migrări au fost aplicate în același deploy. [Dovezi și ordinea migrărilor](../DEPLOY.md#pr-29-și-30--integrare-și-deploy-final--24-decembrie-2026)

Rapoartele folosesc închiderea clasei și ultima versiune a prezenței cunoscută
la momentul raportării. `InstructorPayRate` păstrează versiunile și ordinea
scrierilor, fără tarife deduse pentru instructorii existenți. Raportul de plată
reproduce calculul pentru data de referință furnizată. Rapoartele de ocupare și
retenție folosesc lunile calendaristice ale studioului.

Jobul de expirare refolosește calculul de valabilitate al abonamentelor și
persistă notificările în `ExpiryReminder`. După o schimbare a expirării,
citirea filtrată de titular nu mai afișează notificarea cu vechiul termen.

### Plata și regularizările · C-026–C-028

Activarea unui abonament și prima încasare integrală se confirmă în aceeași
tranzacție. Pentru o ședință punctuală `Reservation.paymentPending` marchează
o cerere, fără loc confirmat, consum sau obligație a membrului. Încasarea
verifică din nou orarul, drepturile, capacitatea și termenul unei oferte
active, apoi finalizează rezervarea atomic.

`RegularizationSettlement` păstrează mișcări distincte și imuabile către o
obligație sau ajustare verificată. Migrarea păstrează încasările, obligațiile
și legăturile existente. Regularizarea permite decontări în ambele sensuri,
agregate la data raportării. Documentul PDF se generează din încasarea
confirmată și include identificatorul stabil.
