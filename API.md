# API HTTP P35

Baza locală este http://localhost:3000. Pe [live](https://p35-pilates.duckdns.org) se folosește HTTPS. Exemplele folosesc substituenți. Valorile de sesiune, tokenurile și parolele nu se publică. Vezi [contractele](docs/agents/CONTRACTS.md).

| Cerere | Răspuns de succes | Alte răspunsuri |
|---|---|---|
| GET /health | 200 `{"status":"ok"}` după interogarea PostgreSQL | 503 `{"status":"unavailable"}` |
| GET /api/csrf | 200 `{"token":"<token>"}` și cookie __Host-p35-csrf semnat, 15 minute | 500 la eroare internă |
| POST /api/login | 200 `{"authenticated":true}` și cookie __Host-p35-session, 8 ore | 400 date invalide, 401 credențiale greșite, 403 origine sau CSRF invalid, 429 după 10 încercări nereușite în 15 minute pe IP (autentificările reușite nu consumă cota și nu șterg eșecurile anterioare) sau când procesul are deja patru operații costisitoare de parolă în curs |
| GET /api/me | 200 `{"email":"<adresa contului>"}` | 401 pentru sesiune absentă, invalidă sau expirată |

## Exemplu de autentificare în browser

1. Cere GET /api/csrf de pe originea aplicației și păstrează cookie-ul. Folosește câmpul token în antetul următoarei cereri.
2. Trimite cererea de mai jos. Browserul gestionează Origin și cookie-urile.

```http
POST /api/login HTTP/1.1
Origin: http://localhost:3000
Content-Type: application/json
X-CSRF-Token: <token>
Cookie: __Host-p35-csrf=<valoarea primită>

{"email":"<adresa contului>","password":"<parola introdusă>"}
```

3. După succes, solicită GET /api/me cu cookie-ul de sesiune. Serverul returnează exclusiv adresa contului. Exemplu fără sesiune: HTTP 401 și `{"error":"Autentifică-te pentru a continua."}`.

Cookie-urile au HttpOnly, Secure, SameSite=Lax și Path=/. Răspunsurile API nu se păstrează în cache. JSON incorect produce 400, corpul peste 4 KiB produce 413, o rută API necunoscută produce 404. Erorile interne folosesc 500 cu mesaj generic. Rutele de studio și contractele curente sunt descrise mai jos.

## Roluri și deconectare · C-002

Toate cererile de mai jos cer sesiunea din cookie. O sesiune absentă, expirată sau invalidată produce 401. Ambele operații POST cer Origin și protecția CSRF de la login (403 la eșec).

| Cerere | Exemplu de corp JSON | Succes | Erori specifice |
|---|---|---|---|
| GET /api/me/roles | — | 200 `{"roles":["MEMBER","INSTRUCTOR"],"activeRole":null}` | — |
| POST /api/me/active-role | `{"role":"INSTRUCTOR"}` | 200 `{"activeRole":"INSTRUCTOR"}` | 400 rol invalid, 403 rol neatribuit |
| POST /api/logout | — | 204 fără corp, șterge sesiunea și cookie-ul | — |

Valorile posibile sunt MEMBER, INSTRUCTOR, RECEPTIONIST și MANAGER. La login, un singur rol se activează automat. Cu mai multe roluri se cere o nouă selecție la fiecare login. Fără rol activ nu există acces la operațiile de studio. Identitatea și lista de roluri rămân accesibile.

Taburile cu același cookie folosesc ultima selecție confirmată de server. Recitește GET /api/me/roles când tabul redevine activ. Sesiunile distincte aleg independent. Retragerea anulează selecția rolului respectiv în toate sesiunile. Dezactivarea contului invalidează toate sesiunile.

## Conturi, verificare și recuperare · C-004 și C-042

Cererile POST folosesc Origin și CSRF. `GET /api/account-options` întoarce
`{ "demoMode": true }` în modul demonstrativ. Cererile eligibile ca formă de
înregistrare, retrimitere și recuperare primesc același `202 {"accepted":true}`.
`429` aplică limite per IP și per adresă. Răspunsul public nu dezvăluie dacă
există cont ori dacă s-a trimis un e-mail. În modul demonstrativ, un destinatar
din afara listei nu primește e-mail și nu i se creează cont.

| POST | Corp JSON | Succes |
|---|---|---|
| `/api/register` | `{ "email": "<e-mail>", "firstName": "<prenume>", "lastName": "<nume>", "password": "<parolă>", "confirmation": "<parolă>" }` | 202 |
| `/api/resend-verification`, `/api/forgot-password` | `{ "email": "<e-mail>" }` | 202 |
| `/api/verify-email` | `{ "token": "<token>" }` | 204 |
| `/api/reset-password` | `{ "token": "<token>", "password": "<parolă>", "confirmation": "<parolă>" }` | 204 |

Parolele noi au minimum 12 caractere. Verificarea expiră după 60 de minute,
resetarea după 30. Reemiterea înlocuiește tokenul anterior. Linkurile folosesc
`APP_ORIGIN` și transportă tokenul în fragment. Încărcarea paginii nu consumă
tokenul. Confirmarea explicită o face în tranzacția de scriere. Un link indisponibil
produce `409 LINK_UNAVAILABLE`. Resetarea anulează toate sesiunile și linkurile
rămase de resetare. Conturile istorice își păstrează accesul.

## Profilul propriu · C-041

Rutele cer sesiune. Scrierile cer și Origin și CSRF. `GET /api/me/profile` întoarce
`{ email, firstName, lastName, roles, activeRole }`. Citirea C-003 rămâne disponibilă
pe `GET /api/me`.

| POST | Corp | Succes |
|---|---|---|
| `/api/me/profile` | `{ firstName, lastName }` | 204 |
| `/api/me/profile/password` | `{ currentPassword, password, confirmation }` | 204 și invalidarea tuturor sesiunilor și linkurilor de resetare |
| `/api/me/profile/member` | `{}` | 204 pentru personalul autorizat, fără comutarea rolului activ |

## Personal și invitații · C-043

`GET /api/staff` întoarce `{ staff, invitations }` pentru MANAGER activ.
Rândurile includ rolurile, starea, marcajul contului propriu și numărul claselor
viitoare alocate. Scrierile administrative cer aceeași permisiune, Origin și CSRF.

| POST | Corp | Succes |
|---|---|---|
| `/api/staff/invitations` | `{ email, role }` cu un rol profesional | 201, invitația și `deliveryAccepted` |
| `/api/staff/invitations/:id/reissue` | `{}` | 200, invitația actualizată și `deliveryAccepted` |
| `/api/staff/invitations/:id/revoke` | `{}` | 204 |
| `/api/staff/:id/revoke-role` | `{ role }` cu un rol profesional | 204 |
| `/api/staff/:id/disable` | `{}` sau `{ "confirmSelf":true }` pentru contul propriu | 204 |
| `/api/staff/:id/enable` | `{}` | 204 |

`409 LAST_MANAGER` protejează ultimul manager activ. `409 SELF_MANAGER_ROLE`
refuză retragerea propriului rol MANAGER. Un instructor retras ori dezactivat nu
apare la alocări noi. Clasele deja alocate și rezervările se păstrează.

`POST /api/staff/invitations/inspect` primește `{ token }` și răspunde cu
`{ role, expiresAt, mode }`. Modurile sunt `NEW`, `LOGIN`, `EXISTING` și
`WRONG_ACCOUNT`. `POST /api/staff/invitations/accept` acceptă `{ token }` de
la titularul autentificat, inclusiv fără rol activ. Pentru un cont nou,
cererea include numele, prenumele, parola și confirmarea. Succesul este 204.
Ambele rute cer Origin și CSRF. Invitația expiră în 48 de ore. Reemiterea și
revocarea invalidează linkul anterior.

## Livrarea controlată · C-044

Căile externe verifică lista exactă de test. Câmpul `deliveryAccepted` confirmă
doar acceptarea cererii de către Brevo. Furnizorul și primirea în inbox au fost
verificate separat în [proba Q-009](docs/DEPLOY.md#probă-brevo--1-ianuarie-2027).
Jobul revendică persistent o singură încercare pe eveniment eligibil. Un rezultat
ambiguu nu este retrimis automat. Ofertele și reminderele interne rămân disponibile.

## C-005 · Catalogul public NOR

`GET /api/catalog` întoarce 200 cu `{ services: [...] }`. Lista poate fi goală.
Fiecare serviciu include `id, name, type, durationMinutes, plans`. Planurile includ
`id, name, type, price, currency, sessionLimit, validityValue, validityUnit, canActivate`.
Prețurile sunt șiruri zecimale cu minimum două zecimale. Ședințele unice rămân vizibile cu `canActivate: false`. Produsele academice sunt excluse.

## C-006 · Activarea unui abonament

Contract istoric. Fluxul curent este descris în C-040.

`POST /api/members/:memberId/subscriptions` acceptă exclusiv corpul JSON
`{ "planId": "<UUID>" }`. Sunt necesare sesiunea cu rol activ MANAGER sau
RECEPTIONIST, originea autorizată și protecția CSRF de la autentificare.
Se pot activa și planuri academice complete prin UUID. Ședințele unice sunt
excluse. Un pachet off-peak necesită ferestre configurate, păstrate la activare.
Activarea nu atestă încasarea. Serverul stabilește
data în Europe/Bucharest și salvează condițiile achiziției. Răspunsul 201
conține `{ subscription }` în formatul C-007 la momentul activării.

Antetul `Idempotency-Key` este **obligatoriu**. Lipsa lui sau o valoare
UUID invalidă produce 400, fără activare. Generează un UUID nou pentru fiecare
achiziție intenționată. La reîncercare, același operator trebuie să reutilizeze
cheia inițială pentru același membru și același plan. Inclusiv cererile
concurente primesc aceeași confirmare 201 pentru un singur abonament.

Cheile sunt separate pe conturi de operator. În cadrul aceluiași cont,
refolosirea cheii pentru alt membru sau alt plan produce 409. Serverul
reverifică drepturile de acces și la reîncercare.

Cu simultaneitatea dezactivată, un produs valabil neepuizat, inclusiv înghețat, împiedică o nouă activare (409). Expirarea sau epuizarea eliberează această restricție. În lipsa condițiilor istorice necesare, verificarea rămâne nedeterminată și operația se oprește cu 409. Reluarea unei activări confirmate păstrează răspunsul inițial.

## C-007 · Istoricul abonamentelor

- `GET /api/me/subscriptions` folosește exclusiv identitatea din sesiunea MEMBER.
- `GET /api/members/:memberId/subscriptions` cere rol activ MANAGER sau RECEPTIONIST.
- INSTRUCTOR nu are acces la istoricul comercial.

Răspunsul 200 conține `{ asOf, subscriptions: [...] }` în ordinea descrescătoare
a datei activării, apoi după ID crescător. Fiecare abonament include
`id, planId, serviceId, planType, serviceType, durationMinutes, purchasePrice,
currency, initialSessionLimit, startDate, originalExpiryDate, effectiveExpiry, state`.
Datele sunt în format YYYY-MM-DD cu expirarea exclusivă. Stările sunt
NOT_STARTED, ACTIVE, FROZEN, EXPIRED și REPLACED. Condițiile istorice necunoscute rămân
`null`. Motivele înghețărilor și identitatea operatorului rămân private.

În lanțurile convertite, istoricul include `rootSubscriptionId`, `sourceId` și `targetId` pentru identificarea legăturilor. O sursă REPLACED păstrează soldul istoric și are disponibil zero. Pe destinație, `purchasePrice` reprezintă tariful planului la acordare. Valoarea contractuală ajustată și încasarea efectivă se păstrează separat.

Citirile C-007 resping parametrii de interogare. Erorile includ 400 pentru
date invalide, 401 pentru sesiune absentă sau expirată, 403 pentru acces refuzat,
404 pentru cont sau plan inexistent, 409 pentru membru indisponibil, plan
incomplet sau conflict de cheie, 413 pentru corp peste 4 KiB și 500 pentru erori interne.

## C-008 · Înregistrarea înghețărilor

`POST /api/subscriptions/:subscriptionId/freezes` cere sesiune, rol activ, origine
autorizată, protecție CSRF și antet `Idempotency-Key` UUID. Exemplu pentru patru
zile consecutive, cu reluarea accesului la 4 ianuarie.

```json
{
  "startDate": "2026-12-31",
  "endExclusive": "2027-01-04"
}
```

Datele civile YYYY-MM-DD se interpretează în Europe/Bucharest. Serverul
stabilește autorul, momentul și limitele. Sunt acceptate suplimentar doar
`reason` (justificare administrativă nevidă) și două câmpuri booleene,
`overrideMinimumDuration` și `overrideAnnualLimit` (ambele
implicit false). Nu transmiteți diagnostice sau documente medicale.

| Operație | MEMBER | INSTRUCTOR | RECEPTIONIST | MANAGER |
|---|---|---|---|---|
| Istoricul propriu prin /me | Da | Nu | Nu | Nu |
| Istoricul unui membru prin /members | Nu | Nu | Da | Da |
| Suspendare obișnuită proprie | Da | Nu | Nu | Nu |
| Suspendare pentru un membru | Nu | Nu | Da | Da |
| Început anterior zilei curente | Nu | Nu | Nu | Da, cu motiv |
| Interval de 1–3 zile | Nu | Nu | Nu | Da, explicit și cu motiv |
| Depășirea plafonului anual | Nu | Nu | Nu | Da, explicit și cu motiv |

O suspendare retroactivă necesită `reason`. Depășirea plafonului cere în plus
`overrideAnnualLimit: true`, inclusiv la operații retroactive. Exemplu de
derogare pentru o perioadă de 40 de zile, după discuția directă cu managerul.

```json
{
  "startDate": "2027-01-02",
  "endExclusive": "2027-02-11",
  "overrideAnnualLimit": true,
  "reason": "Prelungire individuală convenită cu membrul"
}
```

**Reguli de produs D-028–D-032.** Minimum 4 zile consecutive pe interval,
maximum 30 de zile standard pe membru și an calendaristic. Minimumul se
verifică o singură dată. În primul exemplu se consumă o zi în 2026 și trei
în 2027. Pe abonamente diferite, două intervale simultane de 10 zile
consumă 20. Pe același abonament sunt permise intervalele adiacente.
Începutul trebuie să fie cel puțin data activării și strict anterior
expirării efective anterioare. Sfârșitul poate depăși acea expirare.
Pentru 1–3 zile managerul trebuie să trimită `overrideMinimumDuration: true`
și `reason`. Dacă intervalul depășește și plafonul anual, sunt obligatorii
ambele autorizări explicite. Nicio derogare nu permite intervale sub o zi
sau suprapuneri pe același abonament.

Răspunsul 201 cuprinde `freeze`, `originalExpiryDate`, `effectiveExpiry`
și `annualUsage` în formatul C-009. Refolosirea aceleiași chei de către
același operator pentru aceeași operație returnează înregistrarea existentă
cu situația recalculată la citire. Schimbarea abonamentului, datelor,
justificării sau derogării cu aceeași cheie produce 409. Cheile sunt
separate de C-006. C-007 afișează starea și expirarea actualizate.

## C-009 · Istoricul înghețărilor

- `GET /api/me/subscriptions/:subscriptionId/freezes` folosește membrul din sesiune.
- `GET /api/members/:memberId/subscriptions/:subscriptionId/freezes` verifică asocierea abonamentului cu membrul indicat.

Răspunsul 200 cuprinde `asOf`, `freezeEligible`, `originalExpiryDate`,
`effectiveExpiry`, `freezes` în ordine cronologică și `annualUsage` pentru
anul curent și anii cu suspendări pe oricare abonament al membrului.
Fiecare an include `year`, `usedDays` (inclusiv derogări) și
`remainingDays` (minimum zero). Fiecare interval include `id`, `startDate`,
`endExclusive`, `days` și `excessDays` (numai zilele noi peste plafon,
însumate pentru anii afectați). Personalul autorizat vede și `createdAt`,
`createdById`, `reason`, `overrideAnnualLimit` și `overrideMinimumDuration`.
Ultimul câmp este false pentru operațiile anterioare introducerii derogării. Datele istorice necunoscute
rămân null. Eligibilitatea necunoscută nu permite o nouă suspendare.

Ambele contracte resping parametrii de interogare. Erorile de domeniu
includ un câmp `code`. Se folosesc 400 pentru date invalide sau motiv lipsă,
401 pentru sesiune absentă, 403 pentru acces refuzat, 404 pentru abonament
inexistent sau străin și 409 pentru conflict. Exemple de conflicte sunt
`FREEZE_OVERLAP`, `MINIMUM_DURATION_NOT_MET`, `ANNUAL_LIMIT_EXCEEDED`,
`OUTSIDE_VALIDITY`, `INELIGIBLE` și `KEY_CONFLICT`.

În C-009, intervalele procesate păstrează `conversionId` și indică transferul prin `transferredToId` sau anularea prin `cancellationReason`. Aceste înregistrări istorice sunt excluse din recalcularea expirării și a consumului anual. O înghețare nouă pe o sursă înlocuită produce 409.

## C-010 · Sold și istoric de utilizări

- `GET /api/me/subscriptions/:subscriptionId/credits` cere rolul activ MEMBER și abonamentul propriu.
- `GET /api/members/:memberId/subscriptions/:subscriptionId/credits` cere MANAGER sau RECEPTIONIST.
- Răspunsul 200 conține `asOf, planType, state, effectiveExpiry, history`. Pentru condiții cunoscute include și `purchased, debited, refunded, consumed, remaining, available`. Pentru condiții istorice necunoscute, `planType` este null și câmpurile de calcul sunt omise.
- La pachete, `consumed = debited - refunded`, iar `remaining = purchased - consumed`. În afara stării ACTIVE, disponibilul este zero. La UNLIMITED numărăm utilizările, cu purchased și remaining null, iar available este null cât timp accesul este activ. Eligibilitatea unei clase se verifică separat.
- Istoricul conține `kind` (USE sau REFUND), `reservationId, classStart, createdAt`. Numai personalul autorizat vede `createdById`. Nu expunem identificatorii interni ai operațiilor sau ai compensărilor.
- UUID sau parametri de interogare invalizi produc 400, sesiunea absentă 401, rolul nepermis 403, abonamentul inexistent sau străin 404 și membrul indisponibil 409.

## C-011 · Operații interne

Vezi [contractul motorului](docs/agents/CONTRACTS.md#c-011--selecție-utilizare-și-restituire). Nu există rute HTTP de debitare sau restituire. Calendarul și rezervările vor furniza datele verificate ale instanței.

## C-012 · Politica de consum

`GET /api/settings/consumption` citește configurația. `PUT /api/settings/consumption` o înlocuiește cu exact două câmpuri JSON, `simultaneous` boolean și `policy` din UNLIMITED_FIRST sau PACKAGE_FIRST. Ambele răspund 200 cu obiectul salvat. Implicit simultaneitatea este activă și prioritatea este UNLIMITED_FIRST.

Ambele cer rolul activ MANAGER. PUT cere originea autorizată și protecția CSRF. Parametrii de interogare și datele invalide produc 400, lipsa sesiunii 401, iar lipsa autorizării 403. Limita corpului JSON este 4 KiB (413). Politica se aplică selecțiilor viitoare. Dezactivarea simultaneității păstrează drepturile existente.

## C-015 · Istoric contractual

Titularul consultă propriul lanț prin `GET /api/me/subscriptions/:subscriptionId/conversions`.
Recepția și managerul folosesc `GET /api/members/:memberId/subscriptions/:subscriptionId/conversions`.
Citirea funcționează de la orice verigă, inclusiv una REPLACED, și include achiziția,
conversiile, condițiile istorice, expirările, încasările, obligațiile și ajustările.
Achizițiile independente au istorice distincte. Proiecția titularului exclude auditul
intern. Managerul vede indicatorii financiari ai lanțului verificat.

## C-016 · Registrul și achitarea restituirilor

Contract istoric. Fluxul curent este descris în C-027.

`GET /api/refunds` cere rol activ MANAGER și acceptă filtrele `memberId` și
`status` (PENDING, OVERDUE, SETTLED). `refunds` conține obligațiile din conversii
și ajustări retroactive verificabile. Scadența se calculează în zile calendaristice
în Europe/Bucharest.

`POST /api/refunds/:refundId/settle` înregistrează plata integrală deja efectuată.
Cere manager activ, origine autorizată, CSRF și `Idempotency-Key` UUID. Trimiteți
`{}` pentru plata curentă sau `occurredAt`, `reason` și `evidence` pentru plata
istorică documentată. Suma și moneda provin din obligație. Răspunsul 201 include
identificatorul plății și starea SETTLED. Reluarea autorizată cu aceeași cheie
returnează rezultatul inițial. O cheie diferită pentru o obligație achitată produce
409. Plata modifică numerarul și obligațiile neachitate. Soldul contractual rămâne
cel stabilit la recunoașterea obligației.

## C-018 · Încasări și reconciliere

Contract istoric. Fluxul curent este descris în C-027.

Cele trei rute cer sesiune și rol activ. Pentru POST sunt obligatorii originea autorizată și protecția CSRF. Scrierile cer și `Idempotency-Key` UUID. Folosiți aceeași cheie la reluarea aceleiași operații după o întrerupere. După reverificarea accesului, reluarea identică întoarce același rezultat (201), iar datele incompatibile produc 409. Sumele încasate sau restituite sunt șiruri pozitive cu două zecimale, iar moneda trebuie să corespundă înregistrării. Folosiți o referință unică a mișcării în `evidence`, fără date personale. O referință deja folosită produce 409.

### Încasarea inițială

`POST /api/subscriptions/:subscriptionId/collections` permite recepției și managerului să confirme o sumă primită efectiv pentru achiziția inițială. Corpul conține `amount`, `currency` și opțional `evidence`. Pentru o încasare istorică doar managerul poate furniza `occurredAt` (UTC ISO 8601 cu milisecunde și Z) împreună cu referința documentară obligatorie. Serverul păstrează separat `recordedAt`. Răspunsul conține `entry`.

Activarea nu atestă plata. Încasările parțiale se adună numai pe achiziția respectivă, până la prețul contractual. Lipsa prețului sau depășirea acestuia produce 422. Un istoric fără rădăcină contractuală rămâne neverificat inclusiv după documentarea unei încasări.

### Istoricul financiar

`GET /api/members/:memberId/financial-history` oferă recepției și managerului `entries`, `obligations`, `adjustments` și `chains`. În fiecare lanț, `collected` însumează încasările inițiale, iar `fullyPaid` indică achitarea integrală a achiziției. `refundable` este plafonul dovedit al lanțului după verificarea transferurilor, încasărilor și obligațiilor, inclusiv cele deja plătite. Valoarea null indică o bază nedemonstrată. Drepturile existente rămân intacte.

### Corectarea unei înghețări omise

Managerul folosește `POST /api/financial-reconciliations` cu `action: PREVIEW_RETROACTIVE`, `subscriptionId`, `startDate`, `endExclusive`, `reason` și opțional `overrideMinimumDuration` și `overrideAnnualLimit`. Simularea nu scrie date. Pentru `APPROVE_RETROACTIVE` transmiteți aceleași date factuale și `previewVersion`. La 409 `PREVIEW_STALE` reluați simularea. Serverul recalculează suma. La zero, istoricul păstrează aprobarea fără mișcare de numerar, obligație sau câmp de stare a plății.

### Reconcilierea manuală

`POST /api/financial-reconciliations` este rezervat managerului. Pentru `REPORT` și `SETTLE` trimiteți `subscriptionId`, `amount`, `currency`, `evidence`, `occurredAt` și `action`. Răspunsul conține `entry` și `adjustmentId`.

- `REPORT` cere și `originalOperationKey` pentru operația eșuată și `reason`. Verificați întâi rezultatul operației inițiale. O cheie deja folosită de o mișcare financiară, o conversie sau o aprobare retroactivă, inclusiv una fără numerar, produce 409 `KEY_CONFLICT`. Încasarea fizică rămasă fără conversie și ajustarea se înregistrează atomic. Incidentul apare imediat în istoric cu `settlementId` null. Suma rămâne în afara bazei rambursabile a abonamentului.
- `SETTLE` cere și `adjustmentId`. Confirmați numai mișcarea efectiv realizată, cu propria referință și o cheie nouă. Pentru un incident REPORT se înregistrează o singură returnare integrală. Pentru o ajustare retroactivă pozitivă verificată se înregistrează o singură încasare integrală. Obligațiile contractuale negative se achită prin C-016. API-ul înregistrează operațiuni efectuate în afara aplicației.

Erorile uzuale sunt 400 pentru cereri invalide, 401 pentru sesiune absentă, 403 pentru acces refuzat, 404 pentru resurse inexistente, 409 pentru conflicte și 422 pentru incompatibilități financiare. Erorile interne produc un răspuns generic 500.

## C-013 · Simularea conversiei

`POST /api/subscriptions/:subscriptionId/conversions/preview` primește exclusiv `{"targetPlanId":"<uuid>"}`. Sunt obligatorii sesiunea, originea autorizată și protecția CSRF. Membrul poate simula pentru propriile abonamente. Recepția și managerul pot simula pentru titularul identificat prin abonament. Simularea citește o singură imagine coerentă a datelor, fără a rezerva drepturi, prețuri sau bani.

Răspunsul 200 conține `eligible`, sursa, destinația, proveniența NOR sau ACADEMIC, tarifele de referință, direcția comercială, consumul, valorile contractuale și suma semnată `difference`. Aceasta este exprimată în moneda contractului cu două zecimale. `financialAction` poate fi COLLECT, REFUND sau NONE. `managerApprovalRequired` este adevărat pentru orice downgrade și orice restituire, inclusiv la EQUIVALENT.

Valorile intermediare zecimale sunt pentru afișare, cu maximum zece zecimale prin trunchiere. `exactBani` păstrează fracțiile exacte în bani prin șirurile întregi `numerator` și `denominator`, inclusiv diferența înaintea decontării și resturile anterior și nou. Numai decontarea se rotunjește monetar.

Expirările sunt exclusive în calendarul Europe/Bucharest. Răspunsul include resetarea, ședințele sau zilele acordate, ferestrele off-peak, înghețările păstrate sau anulate, zilele eliberate și avertismentele. `previewVersion` identifică opac calculul și condițiile relevante. Simularea nu constituie confirmarea operației.

Erorile sunt 400 pentru cerere invalidă, 401 pentru sesiune absentă, 403 pentru lipsa permisiunii, 404 pentru resurse inexistente sau inaccesibile, 409 pentru sursă înlocuită și 422 pentru neeligibilitate. Respingerea comercială include `eligible: false`, `code` și `reasons`. Prezența confirmată prin C-022 dovedește accesul la alocarea existentă. Mai multe prezențe pe același drept Unlimited folosesc o singură zi civilă. Utilizările viitoare nealocate și utilizările Unlimited din ziua curentă pentru care dovada rămâne ambiguă produc `AMBIGUOUS_ACCESS`.

## C-014 · Confirmarea conversiei

`POST /api/subscriptions/:subscriptionId/conversions` cere sesiune, rol activ RECEPTIONIST sau MANAGER, protecția CSRF și antetul `Idempotency-Key` UUID. Operatorul confirmă că titulara a acceptat simularea C-013. Se trimit exclusiv `targetPlanId`, `previewVersion` și `acceptedDifference` (diferența semnată în formatul zecimal cu două cifre din simulare). Numai la diferență pozitivă se adaugă `paymentReceived: true`, după încasarea integrală.

Recepția poate confirma upgrade și echivalență cu plată sau zero. Managerul confirmă personal orice downgrade și orice restituire. La succes, răspunsul 201 include `conversion`, `destination` și `financial`. Acțiunea financiară este COLLECT cu `entryId`, NONE fără mișcare de bani sau REFUND cu `obligationId` și `dueDate` (data locală plus nouă zile calendaristice). REFUND creează o obligație. Plata ei se evidențiază separat.

La 409 `PREVIEW_STALE`, `reason` distinge condițiile schimbate (`CONDITIONS_CHANGED`) de suma acceptată incorect (`ACCEPTED_DIFFERENCE_MISMATCH`). Pentru o incompatibilitate comercială sau financiară care împiedică recalcularea, 422 păstrează motivul C-013. În ambele cazuri cereți o simulare validă și o nouă acceptare. Lipsa confirmării încasării pozitive produce 422 `PAYMENT_CONFIRMATION_REQUIRED`.

După pierderea răspunsului, reluați cererea identică cu cheia inițială. Serverul reverifică accesul înainte de a restitui rezultatul inițial. Datele incompatibile, cheile asociate incidentelor și o nouă operație pe o sursă înlocuită produc 409. Anularea tranzacției nu anulează o încasare fizică. Verificați cheia înainte de orice reluare sau raportare conform C-027.

Celelalte erori sunt 400 pentru cerere invalidă, 401 pentru sesiune absentă, 403 pentru acces refuzat, 404 pentru resursă inexistentă și 500 pentru eroare internă.

## C-017 · Catalog comercial și ferestre off-peak

`GET /api/commercial-catalog` cere rol activ MEMBER, RECEPTIONIST sau MANAGER.
Răspunsul grupează ofertele în `services[].plans`, cu `source` (NOR sau ACADEMIC),
`canActivate` și `unavailableReason`. Motivele sunt `OFF_PEAK_NOT_CONFIGURED`,
`BOOKING_REQUIRED` pentru oferta punctuală și `INCOMPLETE_PLAN` pentru date
contractuale insuficiente. Pentru o ofertă activabilă motivul este null.
`GET /api/catalog` rămâne public și servește ofertele NOR.

`GET /api/settings/off-peak` oferă managerului activ lista `plans` cu `planId`
și `windows`, inclusiv ofertele off-peak încă neconfigurate. Prin
`PUT /api/settings/off-peak`, managerul transmite `{ planId, windows }` și
înlocuiește atomic ferestrele ofertei. Ruta cere origine autorizată și CSRF.
Fiecare fereastră conține `weekday` (1 luni, 7 duminică), `startMinute` inclusiv
și `endMinute` exclusiv, între 0 și 1440, în Europe/Bucharest. Ferestrele sunt
evaluate individual. Cererile invalide sau cu duplicate exacte primesc 400.
O listă goală primește 400 `INVALID_REQUEST` și păstrează ferestrele existente.
Oferta inexistentă primește 404. O ofertă de alt tip primește 422.
Răspunsul PUT conține `planId` și ferestrele salvate. Achizițiile existente
își păstrează ferestrele contractuale.

## Orarul claselor

Cerințele de acces urmează D-019 și D-064–D-065. Rutele de scriere cer rolul
activ MANAGER și protecția CSRF existentă.

| Rută | Intrare și rezultat |
|---|---|
| GET /api/schedule-options | Exclusiv rolului activ MANAGER. Întoarce `{ rooms: [{ id, name }], instructors: [{ id, email }] }` cu sălile și instructorii activi eligibili. |
| GET /api/classes | `from` și `through` sunt date locale inclusive. Instructorul vede clasele proprii și primește `serviceName` și `roomName` pentru aceste instanțe (C-034). Membrii văd clasele neanulate. Recepția și managerul văd orarul complet al intervalului. Recepția primește și `serviceName` și `roomName` (C-038). |
| POST /api/rooms | `name` creează o sală. |
| POST /api/classes | `roomId`, `instructorId`, `serviceId`, `date`, `time`, `durationMinutes` și `capacity`. `repeatThrough` opțional materializează săptămânal până la data inclusivă. |
| PATCH /api/classes/:id | Modifică datele unei apariții viitoare și păstrează o revizie. |
| PATCH /api/class-series/:id | Modifică aparițiile viitoare care nu sunt excepții. Primește câmpurile clasei fără `date` și `repeatThrough`. |
| POST /api/classes/:id/cancel | Anulează o apariție viitoare și păstrează istoricul. |
| POST /api/schedule-blocks | `date`, `time`, `durationMinutes` și exact unul dintre `roomId` și `instructorId`. |

Orele sunt date în Europe/Bucharest. O oră inexistentă sau ambiguă la
schimbarea orei este respinsă. Intervalele adiacente sunt permise.
Suprapunerile pe sală sau instructor răspund cu 409 SCHEDULE_CONFLICT.

### Disponibilitatea informativă și opțiunile de acces MEMBER

Vezi [C-029](docs/agents/CONTRACTS.md#c-029--disponibilitate-și-acces-pentru-member).

### C-036 · Identificare și opțiuni de rezervare pentru recepție

`POST /api/reception/members/lookup` primește `{ "email": "<e-mail exact>" }`
și întoarce `{ member: { id, email } | null }`. Potrivirea este exactă după
normalizare și include doar membri activi. `POST /api/classes/:id/booking-options`
primește `{ "memberId": "<UUID>" }` și returnează opțiunile eligibile C-029
pentru membrul și instanța selectate. Ambele rute cer rol activ RECEPTIONIST,
sesiune, CSRF și răspund cu `Cache-Control: no-store`.

## C-019 · Rezervări

Contract istoric. Fluxul curent este descris în C-040.

POST /api/classes/:id/reservations cere `Idempotency-Key` UUID. Membrul
rezervă pentru sine. Recepția și managerul trimit `memberId`. Cererea poate
specifica fie `selectedId` pentru un abonament, fie `singleSessionPlanId`.
La alegerea implicită se aplică C-011. Serverul citește ora, durata,
serviciul și capacitatea din instanță. Un loc indisponibil produce 409.

POST /api/reservations/:id/cancel cu o cheie UUID anulează rezervarea și
restituie creditul la minimum 24 de ore efective. Recepția și managerul
pot anula în numele titularului. Anularea clasei de către studio restituie
creditele active indiferent de prag. GET /api/me/reservations arată
rezervările titularului, cu serviciul și prezența proprie conform [C-030](docs/agents/CONTRACTS.md#c-030--istoricul-propriu-al-claselor-și-prezenței), iar GET /api/classes/:id/reservations arată lista
operațională managerului, recepției și instructorului clasei. Numai MANAGER
activ primește `memberEmail`; RECEPȚIE și instructorul primesc numai `id` și
`memberId`.

Pentru o ședință punctuală, recepția sau managerul poate confirma încasarea
reală prin POST /api/reservations/:id/single-session/collections cu aceeași
protecție de idempotență și un câmp opțional `evidence`. Serverul folosește
prețul și moneda fixate la rezervare. Restituirea se confirmă prin C-016,
cu originea `SINGLE_SESSION`. Istoricul financiar listează distinct aceste
operațiuni.

### Rezervări afectate de înghețări sau conversii

POST /api/subscriptions/:subscriptionId/freezes/preview simulează anulările
și consecințele asupra creditelor. Trimite apoi `previewVersion` și
`acceptReservationCancellations: true` la confirmare dacă există anulări.
Reconcilierea C-027 cere același acord la aprobarea retroactivă cu anulări viitoare.

C-013/C-014 acceptă `selectedReservationIds` pentru selecția rezervărilor
transferate. Simularea prezintă `reservationsToTransfer` și
`reservationsToCancel`, când se aplică. Pentru anulări, C-014 cere
`acceptReservationCancellations: true` și versiunea cu selecția acceptată.
Sub 24 de ore rezervarea trebuie transferată sau conversia este refuzată.

## C-020 · Lista de așteptare

Membrul se înscrie pentru o clasă ocupată prin POST /api/classes/:id/waitlist
cu un corp gol sau cu o alegere explicită `selectedId` ori `singleSessionPlanId`.
GET /api/me/waitlist returnează numai înscrierile proprii, starea, termenul și
notificările persistate. Interfața poate reciti acest endpoint periodic și
la revenirea în aplicație.

POST /api/waitlist/:id/confirm confirmă o ofertă proprie activă, cu un corp gol
pentru alegerea inițială sau o alegere nouă explicită. Cu abonament, locul și
consumul se confirmă în aceeași tranzacție. O ședință punctuală returnează
`paymentPending: true` până la confirmarea plății conform C-026. POST /api/waitlist/:id/withdraw, cu un corp gol,
eliberează locul și încheie înscrierea. Scrierile cer CSRF și o cheie UUID
`Idempotency-Key`. În caz de ofertă indisponibilă sau prioritate a listei
serverul răspunde 409. Înscrierile temporar neeligibile sunt sărite la promovare,
păstrând poziția. Refuzul, expirarea și revocarea încheie înscrierea.

Jobul din server caută periodic locuri și acordă oferte FIFO persoanelor
eligibile. Oferta reține locul până la termen. Creditul se consumă la
confirmare. Promovările se opresc la începutul clasei. GET și PUT
/api/settings/waitlist cer rolul activ MANAGER. PUT înlocuiește configurația
completă cu `longAboveMinutes`, `mediumFromMinutes`, `shortFromMinutes` și
`offerMinutes` (patru durate). Implicit pragurile sunt 120, 30, 10. Duratele
sunt 30, 15, 5 și 2 minute. Prima limită este strictă, iar pragurile de
30 și 10 sunt incluse în intervalele lor superioare. Termenul persistat
este limitat de ora clasei. Configurația se aplică ofertelor noi.

<a id="c-022--card-qr-prezență-și-restricții-de-rezervare"></a>

<a id="c-035--card-qr-prezență-și-lista-participanților-pentru-instructor"></a>

## C-039 · Card QR și prezențe

Rutele cer sesiune și rol activ. Pentru scrieri trimiteți și `Origin` autorizat,
cookie și antet CSRF și `Idempotency-Key` UUID.

| Rută | Rol activ | Corp / răspuns 200 |
| --- | --- | --- |
| `GET /api/me/qr-card` | MEMBER | `{ token, expiresAt, qrDataUrl }`. QR în format PNG data URL. Tokenul este opac pentru consumator și expiră după 60 de secunde. |
| `POST /api/classes/:id/check-ins` | RECEPTIONIST, MANAGER | `{ "token": "<token>" }` → `{ reservationId, status: "PRESENT", recordedAt }`. |
| `GET /api/classes/:id/attendance` | RECEPTIONIST, MANAGER, instructorul clasei | `{ occurrenceId, closedAt, reservations: [{ reservationId, memberId, status }] }`. Starea necunoscută este `null`. |
| `POST /api/classes/:id/attendance/close` | MANAGER, instructorul clasei | `{}` → `{ occurrenceId, closedAt, present, noShows }`. |
| `POST /api/reservations/:id/attendance` | MANAGER | `{ "status": "PRESENT", "reason": "Justificarea verificată" }` → `{ reservationId, status, recordedAt }`. Starea poate fi și `NO_SHOW`. |
| `GET /api/settings/no-show` | MANAGER | `{ enabled, threshold, windowDays, restrictionDays }`. |
| `PUT /api/settings/no-show` | MANAGER | De exemplu `{ "enabled": true, "threshold": 3, "windowDays": 30, "restrictionDays": 7 }`. Înlocuiește configurația integral. |

C-039 înlocuiește C-035. Pentru RECEPTIONIST activ sau INSTRUCTOR activ desemnat,
fiecare rezervare confirmată din răspunsul `GET …/attendance` adaugă numai
`firstName` și `lastName` (șir sau `null`). Ambele sunt momentan `null`, până
când etapa Conturi și personal furnizează datele din profil (D-007). Accesul
la o clasă atribuită altui instructor sau realocată primește `403`. Celelalte
roluri primesc forma existentă a răspunsului.

Scanarea este permisă de la 15 minute înainte până la 10 minute după început,
inclusiv limitele. Serverul verifică rezervarea și drepturile, inclusiv întreaga
clasă și momentul efectiv pentru off-peak. Se folosește creditul deja alocat.
Tokenul invalid sau expirat produce 400 `INVALID_QR`. Lipsa permisiunii produce
403. Lipsa clasei sau rezervării produce 404. Conflictul de stare produce 409,
inclusiv `CHECK_IN_UNAVAILABLE`, `ALREADY_CHECKED_IN`, `CLASS_CLOSED`,
`CLOSURE_UNAVAILABLE` și `KEY_CONFLICT`. Dreptul neeligibil produce 422.

La închiderea unei clase eligibile după terminare, rezervările confirmate rămase
fără scanare primesc starea `NO_SHOW`. Clasele începute înaintea introducerii
evidenței de prezență păstrează istoricul necunoscut. Corecția ulterioară
adaugă un eveniment auditat și actualizează rezultatul calculat.
Reluarea aceleiași scrieri compatibile returnează rezultatul original.
O nouă scanare pentru o rezervare deja marcată prezentă returnează 409.

Pentru restricție, ferestrele sunt durate de 24 de ore, raportate la finalul
claselor cu neprezentări confirmate. Un nou prag atins poate prelungi restricția.
Rezervările C-026 și înscrierile C-020 noi primesc 409
`ADVANCE_BOOKING_RESTRICTED`. Ofertele active rămân confirmabile după regulile
existente.

## C-023 · Notificările rezervărilor reprogramate

`GET /api/me/reservation-notices` cere rol activ MEMBER și returnează
`{ notices: [{ reservationId, occurrenceId, revisionId, recordedAt, startsAt,
durationMinutes, roomId, instructorId }] }`. Sunt returnate numai notificările
rezervărilor titularului, în ordine descrescătoare a momentului înregistrării.

## C-024 · Tarife datate și rapoarte lunare

Managerul consultă versiunile prin `GET /api/settings/instructor-pay/:id` și
înregistrează o versiune cu `PUT`, CSRF și cheie de idempotență UUID. Exemplu
demonstrativ:

```json
{
  "effectiveFrom": "2028-01-01",
  "mode": "HOURLY",
  "rate": "45.01",
  "lateCancellationMinutes": 1440,
  "lateCancellationCompensation": "18.50",
  "demonstration": true
}
```

Metoda implicită este `PARTICIPANT`. Pragul implicit este 1440 de minute.
Versiunile sunt ordonate după data aplicabilă clasei și ordinea înregistrării.
Sumele sunt în RON, exprimate cu două zecimale. Remunerația orară se
rotunjește o singură dată pe clasă și totalul însumează sumele rezultate.
Un tarif indisponibil este semnalat prin `RATE_MISSING` și total `null`.
O versiune cu `employment: "FULL_TIME"` înregistrează separat norma întreagă,
cu rate nule și fără calcul salarial. În raport, liniile `FULL_TIME` sunt
excluse din totalul claselor plătibile.

`GET /api/reports/instructor-pay?month=2028-02` include `asOf` pentru
reproducere, instructorii, totalul și liniile pe clasă. Managerul poate filtra
cu `instructorId`. Instructorul vede numai rezultatul propriu.

`GET /api/reports/occupancy?month=2028-02` include rânduri pe clasă și agregare
pe ora locală. Agregatele împart totalul persoanelor la suma capacităților.
Clasele anulate ies din ocupare. Valoarea efectivă este disponibilă după
închidere. `GET /api/reports/retention?month=2028-02` include dimensiunile
cohortelor, numărul de reveniri și raportul dintre reveniri și cohorta lunii
precedente. Raporturile folosesc șiruri zecimale cu patru poziții sau `null`
când numitorul este zero. Ambele rute cer rolul activ MANAGER.

## C-025 · Raportul expirărilor și reminderele

`GET /api/reports/expiring-subscriptions?days=30` cere rol activ MANAGER.
Orizontul acceptat este între 1 și 366 de zile, inclusiv ziua calculată la
capăt. `GET /api/me/expiry-reminders` returnează `{ reminders }` pentru
membrul din sesiune. Jobul pornește automat și verifică pragurile 7, 3 și
1 în ziua locală, începând la 09:00 Europe/Bucharest. O repornire în aceeași zi
poate recupera emisia, iar cheia persistentă previne duplicatele.

<a id="c-026--achiziții-plătite-și-rezervarea-punctuală"></a>

## C-040 · Achiziții plătite, rezervare punctuală și anulare la recepție

C-040 păstrează regulile C-037 pentru activare și încasarea punctuală. Pentru
`POST /api/members/:memberId/subscriptions`, trimiteți `planId` și
`payment: { amount, currency, evidence? }` după confirmarea plății. Ruta
cere rolul activ MANAGER sau RECEPTIONIST, CSRF, originea autorizată și
`Idempotency-Key` UUID. Suma și moneda trebuie să coincidă cu termenii citiți pe server. Răspunsul
201 păstrează `subscription` și adaugă `payment`. O cerere fără plata
integrală confirmată primește 422 `PAYMENT_CONFIRMATION_REQUIRED`.

Pentru oferta punctuală, rezervarea nouă sau cererea bazată pe o ofertă
activă răspunde cu `paymentPending: true`, fără participare confirmată.
Recepția și managerul consultă `GET /api/classes/:id/payment-requests`.
Încasarea integrală se confirmă pe ruta existentă
`POST /api/reservations/:id/single-session/collections`. Pentru ambele
roluri active, lista include `requestVersion`, iar încasarea cere
`memberId` și `requestVersion` din rândul ales. Perechea lipsă sau
invalidă răspunde cu 400. `amount` și `evidence` rămân opționale. Serverul verifică titularul, versiunea și starea în tranzacție
și preia suma și moneda persistente. Dacă operatorul trimite `amount`,
aceasta trebuie să coincidă exact. O cerere modificată, expirată sau
procesată prin altă operațiune întoarce 409 `PAYMENT_REQUEST_STALE`.
Repetarea aceleiași operațiuni cu cheia inițială întoarce aceeași
chitanță (201). Refolosirea cheii pentru o altă operațiune întoarce
409 `KEY_CONFLICT`. Capacitatea și, unde se aplică, termenul ofertei
se verifică la confirmare. Cererea rămâne în lista membrului în starea
„În așteptarea plății” până la încasarea confirmată sau anulare.

Pentru anularea la RECEPTIONIST, `POST /api/reservations/:id/cancel/preview`
primește `{ memberId }` și răspunde cu `{ status, effect, cancellationVersion }`
și `Cache-Control: no-store`. Efectul indică anularea cererii neplătite,
restituirea sau reținerea creditului, respectiv înregistrarea obligației de
restituire sau păstrarea încasării. Confirmarea pe `POST /api/reservations/:id/cancel`
trimite `{ memberId, cancellationVersion }` și o cheie de idempotență UUID.
Ambele rute cer sesiune și CSRF. Versiunea este legată de rezervare, titular
și efectul calculat. Serverul o reverifică în tranzacție înaintea scrierilor.
O modificare întoarce 409 `CANCELLATION_STALE`. Recepția încarcă din nou
datele și cere confirmarea efectului actual. Același operator poate relua
anularea reușită a aceleiași rezervări cu cheia inițială.
MEMBER și MANAGER folosesc în continuare corpul gol la anulare.

## C-027 · Regularizări, restanțe și reconciliere

Managerul folosește `POST /api/regularizations/:id/settlements`, cu
`{ "amount": "30.00", "currency": "RON" }`, pentru decontări integrale
sau parțiale. Se aplică protecțiile CSRF și idempotență. Pentru decontări
anterioare se trimit momentul ISO `occurredAt`, `reason` și `evidence`.
Răspunsul include identificatorul mișcării, sensul și soldul rămas.
După o decontare parțială, același flux gestionează restul obligației.
`GET /api/refunds` listează obligațiile, iar ruta istorică
`POST /api/refunds/:refundId/settle` înregistrează o stingere unică integrală.
După o decontare parțială, înregistrează plățile rămase prin
`POST /api/regularizations/:id/settlements`.

`GET /api/members/:memberId/receivables` întoarce `memberDebts`,
`studioDebts`, `incidents`, `movements` și `contractualDeficits` cu
vizibilitatea rolului activ. Sumele rămân asociate monedei. Fără o scadență
aprobată, starea unei sume neachitate este în așteptare.

## C-028 · Chitanțe demonstrative

`GET /api/financial-entries/:id/document.pdf` livrează documentul academic
pentru încasările confirmate, inclusiv încasările dintr-o regularizare.
Fișierul `receipt-<id>.pdf` are emitent, membru, dată, sumă, monedă și
operațiune. Membrul poate accesa exclusiv documentele proprii.

## C-031 · Lista documentelor financiare proprii

`GET /api/me/financial-documents?page=1&limit=20` cere rol activ MEMBER și
returnează `{ documents: [{ id, occurredAt, operation, amount, currency }], hasMore }`.
Include încasările proprii cu document C-028, inclusiv ședințele punctuale plătite. Folosește
ID-ul din listă la descărcarea PDF prin C-028. Vezi [contractul C-031](docs/agents/CONTRACTS.md#c-031--lista-documentelor-financiare-proprii).

## C-032 · Căutare exactă a membrului

`POST /api/members/lookup` cere rol activ MANAGER, origine autorizată și CSRF.
Corpul conține exact `{ email }`. Căutarea elimină spațiile exterioare și
transformă literele în minuscule. Răspunsul 200 conține `{ member: { id, email } }`
pentru un membru activ, respectiv `{ member: null }` când nu există o potrivire.

## C-033 · Intervalele blocate din orar

`GET /api/schedule-blocks?from=YYYY-MM-DD&through=YYYY-MM-DD` cere rol activ
MANAGER. Răspunsul conține `{ blocks: [{ id, roomId, instructorId, startsAt, endsAt }] }`
pentru orice blocaj care se intersectează cu perioada, inclusiv blocajele
începute înaintea primei zile. Datele sunt civile, în Europe/Bucharest.
