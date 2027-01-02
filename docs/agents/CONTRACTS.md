# Contracts — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> Promises across a boundary. **Provided:** this repo owns the contract; the text
> lives here only. **Consumed:** a link to the provider's entry plus the fields this
> repo relies on. **External:** what we rely on from a third-party service.
> Changing a provided contract is a PROPOSAL (AGENTS.md → The gate) and the plan
> lists the consumers' files too. Status: `approved` · `proposed` · `superseded-by`.
<!-- graffino-agentic:end -->

## Index
- C-001 · Rolul contului autentificat · provided · _superseded-by C-002_
- C-002 · Roluri atribuite și rol activ · provided
- C-003 · Autentificare și verificarea disponibilității · provided
- C-004 · Înregistrarea publică a membrilor · provided
- C-005 · Catalogul public NOR · provided
- C-006 · Activarea unui abonament · provided · _superseded-by C-026_
- C-007 · Istoricul abonamentelor · provided
- C-008 · Înregistrarea înghețărilor · provided
- C-009 · Istoricul înghețărilor · provided
- C-010 · Sold și istoric de utilizări · provided
- C-011 · Selecție, utilizare și restituire · provided
- C-012 · Politica de consum · provided
- C-021 · Opțiuni eligibile pentru administrarea orarului · provided
- C-019 · Rezervări și încasarea ședinței punctuale · provided · _superseded-by C-026_
- C-020 · Lista de așteptare și ofertele de loc · provided
- C-022 · Card QR, prezență și restricții de rezervare · provided · _superseded-by C-035_
- C-023 · Notificările rezervărilor reprogramate · provided
- C-024 · Tarife datate și rapoarte lunare · provided
- C-025 · Raport de expirare și remindere interne · provided
- C-026 · Achiziții plătite și rezervarea punctuală · provided · _superseded-by C-037_
- C-027 · Regularizări, restanțe și reconciliere · provided
- C-028 · Chitanțe demonstrative · provided
- C-029 · Disponibilitate și acces pentru MEMBER · provided
- C-030 · Istoricul propriu al claselor și prezenței · provided
- C-031 · Lista documentelor financiare proprii · provided
- C-032 · Căutare exactă a membrului · provided
- C-033 · Citirea intervalelor blocate · provided
- C-034 · Denumirile serviciului și sălii în agenda proprie · provided
- C-035 · Card QR, prezență și lista participanților pentru instructor · provided · _superseded-by C-039_
- C-036 · Identificare exactă și opțiuni pentru recepție · provided
- C-037 · Încasarea punctuală versionată pentru ambele roluri · provided · _superseded-by C-040_
- C-038 · Denumirile serviciului și sălii pentru recepție · provided
- C-039 · Prezențe și numele participanților pentru personalul autorizat · provided
- C-040 · Încasare și confirmarea versionată a anulării la recepție · provided
- C-041 · Profilul contului autentificat · provided
- C-042 · Cererea și confirmarea resetării parolei · provided
- C-043 · Administrarea personalului și acceptarea invitațiilor · provided
- C-044 · Transportul tranzacțional Brevo pentru test · external

### [Conversii](contracts/conversii.md)
- C-013 · Simularea conversiei · provided
- C-014 · Confirmarea conversiei · provided
- C-015 · Istoric contractual · provided
- C-016 · Obligații și restituiri · provided · _superseded-by C-027_
- C-017 · Catalog comercial și ferestre off-peak · provided
- C-018 · Încasări și reconciliere · provided · _superseded-by C-027_

---

## Provided

## C-001 · Rolul contului autentificat
- **Status:** superseded-by C-002
- **Interface:** GET /api/me/role folosește cookie-ul de sesiune. La 200 întoarce doar câmpul JSON `role` cu una dintre valorile din D-005 sau null. Sesiunea absentă, invalidă sau expirată produce 401. Erorile interne produc 500 cu mesaj generic.
- **Evidence:** Prototip separat pe feat/account-roles. Ruta lipsește din această ramură.

C-001 și D-005 rămân doar pentru istoricul prototipului local.

## C-002 · Roluri atribuite și rol activ
- **Status:** approved
- **Interface:** GET /api/me/roles întoarce roles și activeRole (rol atribuit sau null). POST /api/me/active-role selectează un rol atribuit. POST /api/logout invalidează sesiunea. [API HTTP](../../API.md) descrie cererile, cookie-urile și răspunsurile.
- **Evidence:** D-006 și D-008, [server](../../server/app.js), [autorizare](../../server/authorization.js), [teste](../../test/app.test.js). [Consumator React](../../src/main.jsx).
- **Confirmed:** 2026-12-17

## C-003 · Autentificare și verificarea disponibilității
- **Status:** approved
- **Interface:** [API HTTP](../../API.md) documentează GET /health, GET /api/csrf, POST /api/login și GET /api/me, inclusiv cookie-urile și erorile.
- **Evidence:** [Rute](../../server/app.js), [login](../../src/main.jsx), [teste](../../test/app.test.js) și [smoke 5/5 pe 0c564e0](../DEPLOY.md#pr-29-și-30--integrare-și-deploy-final--24-decembrie-2026). D-004.
- **Confirmed:** 2026-12-31


## C-004 · Înregistrarea publică a membrilor
- **Status:** approved
- **Interface:** POST /api/register primește nume, prenume, e-mail, parolă (minimum 12 caractere) și confirmarea parolei. Serverul validează concordanța parolelor, normalizează adresa și garantează unicitatea inclusiv pentru cereri concurente. Respinge alegerea rolului. Creează exclusiv MEMBER cu Argon2id, fără abonament automat. O adresă deja utilizată nu modifică acel cont. Răspunsul public nu dezvăluie existența adresei.
- **Verificare conform D-010:** POST /api/verify-email confirmă explicit adresa înaintea primei autentificări a membrului nou. Tokenul este de unică folosință, valabil 60 de minute și păstrat doar ca hash. GET nu îl consumă. POST /api/resend-verification permite retrimiterea pentru conturile în așteptare. Accesul conturilor existente se păstrează.
- **Mod demonstrativ:** D-087 limitează înregistrarea în mediul universitar la lista de adrese de test. Solicitarea validă pentru o adresă din afara listei primește același răspuns neutru, fără creare sau trimitere. Reemiterea și limitele de solicitare urmează D-086.
- **Confirmed:** 2027-01-01
- **Evidence:** Planul Etapei 3 aprobat la 2026-12-13 și completarea aprobată la 2027-01-01, D-007, D-010, D-014 și [macheta](../design/mocks/DS-p35-register.html). [Rute](../../server/accounts.js), [interfață](../../src/accounts/PublicAccounts.jsx) și [probe HTTP](../../test/accounts.api.test.js). [Proba Q-009 a trecut](../DEPLOY.md#probă-brevo--1-ianuarie-2027).

## C-005 · Catalogul public NOR
- **Status:** approved
- **Interface:** GET /api/catalog expune serviciile cu planuri NOR și disponibilitatea activării. Vezi [API](../../API.md).
- **Evidence:** Etapa 1B, [rute](../../server/app.js) și [teste HTTP](../../test/subscriptions.api.test.js).
- **Etapa 4:** Catalogul public păstrează proveniența NOR. Activarea comercială și cererile pentru ședințe punctuale urmează C-026, iar catalogul comercial autentificat urmează C-017.

## C-006 · Activarea unui abonament
- **Status:** superseded-by C-026
- **Interface:** POST /api/members/:memberId/subscriptions activează planul identificat prin planId pentru un membru eligibil. Antetul Idempotency-Key (UUID) este obligatoriu (400 dacă lipsește sau este invalid). Pentru același operator, cheia identifică o singură achiziție inclusiv la cereri concurente. Schimbarea membrului sau a planului cu aceeași cheie produce 409. D-039 limitează activările noi la dezactivarea simultaneității (409), păstrând confirmările anterioare. Vezi [API](../../API.md).
- **Evidence:** Etapa 1B, [rute](../../server/app.js) și [teste HTTP](../../test/subscriptions.api.test.js).
- **Etapa 4:** Extensie aprobată, de implementat după 4.0. Extindem activarea la produsele academice eligibile cu snapshot-urile D-044, D-045 și D-049. Asociem încasarea reală prin C-018 fără a o deduce din preț. Achizițiile independente respectă D-039.

## C-007 · Istoricul abonamentelor
- **Status:** approved
- **Interface:** GET /api/me/subscriptions și GET /api/members/:memberId/subscriptions separă accesul propriu de cel al personalului. Vezi [API](../../API.md).
- **Evidence:** Etapa 1B, [rute](../../server/app.js) și [teste HTTP](../../test/subscriptions.api.test.js).
- **Etapa 4:** Extensie aprobată, de implementat după 4.0. Expunem legăturile contractuale și starea REPLACED după înlocuire, păstrând istoricul anterior și accesul la C-015.
- **Confirmed:** 2026-12-19

## C-008 · Înregistrarea înghețărilor
- **Status:** approved
- **Interface:** POST /api/subscriptions/:subscriptionId/freezes cere Idempotency-Key UUID, startDate și endExclusive. Se aplică D-028–D-032. Numai managerul cu justificare poate autoriza explicit 1–3 zile prin overrideMinimumDuration sau depășirea plafonului prin overrideAnnualLimit. Ambele câmpuri sunt booleene, implicit false, independente și verificate la reutilizarea cheii. Ambele sunt necesare când se încalcă ambele limite. Vezi [contractul și matricea](../../API.md#c-008--înregistrarea-înghețărilor).
- **Evidence:** [Rute](../../server/app.js), [tranzacție](../../server/freezes.js), [teste](../../test/subscriptions.api.test.js).
- **Etapa 4:** Extensie aprobată, de implementat după 4.0. Protejăm sursa înlocuită de suspendări noi și aplicăm D-048 la modificările retroactive cu impact financiar.
- **Etapa 5:** D-066. POST pe aceeași cale cu sufixul /preview prezintă efectele fără scrieri. Dacă sunt rezervări de anulat, cerem previewVersion și acceptReservationCancellations la confirmare. Recalculăm efectele în tranzacție. O versiune depășită produce 409 PREVIEW_STALE.
- **Confirmed:** 2026-12-19

## C-009 · Istoricul înghețărilor
- **Status:** approved
- **Interface:** GET /api/me/subscriptions/:subscriptionId/freezes pentru titular și GET /api/members/:memberId/subscriptions/:subscriptionId/freezes pentru recepție și manager. Returnăm perioadele, expirarea și consumul anual. Doar personalul autorizat vede auditul intern (overrideMinimumDuration, overrideAnnualLimit, createdById, createdAt și reason). Vezi [API](../../API.md#c-009--istoricul-înghețărilor).
- **Evidence:** [Istoric](../../server/freezes.js) și [teste](../../test/subscriptions.api.test.js). C-007 reflectă starea și expirarea actualizate.
- **Etapa 4:** Extensie aprobată, de implementat după 4.0. Expunem transferurile și anulările cu efectul lor asupra expirării și alocării anuale, fără dublarea zilelor (D-048).
- **Confirmed:** 2026-12-19

## C-010 · Sold și istoric de utilizări
- **Status:** approved
- **Interface:** GET /api/me/subscriptions/:subscriptionId/credits pentru titular și GET /api/members/:memberId/subscriptions/:subscriptionId/credits pentru manager și recepție. Expunem soldul, disponibilitatea, expirarea și istoricul. Autorul este vizibil doar personalului autorizat.
- **Evidence:** Aprobarea etapei 3, [API](../../API.md), [motor](../../server/session-credits.js) și [teste](../../test/subscriptions.api.test.js).
- **Etapa 4:** Extensie aprobată, de implementat după 4.0. După înlocuire disponibilitatea este zero. Soldul istoric și operațiile rămân consultabile.
- **Confirmed:** 2026-12-19

## C-011 · Selecție, utilizare și restituire
- **Status:** approved
- **Interface:** selectEligibleSubscription aplică D-035–D-037 și D-040. consumeSession și refundSession primesc o tranzacție Prisma READ COMMITTED, contextul operatorului autorizat, titularul și identificatori UUID de operație și rezervare generați de server. Consumul primește serviceId, classStart, durationMinutes și opțional selectedId. Restituirea primește cancelledAt și folosește datele utilizării. Momentele sunt Date verificate de apelant. Returnăm operația internă sau null pentru anularea tardivă. O reluare compatibilă întoarce operația existentă. Datele incompatibile produc conflict. Fără rute HTTP.
- **Evidence:** Aprobarea etapei 3, [API](../../API.md), [motor](../../server/session-credits.js) și [teste](../../test/subscriptions.api.test.js).
- **Etapa 4:** Excludem sursele înlocuite pentru utilizări noi. Apelantul furnizează durata verificabilă a clasei pentru eligibilitatea off-peak conform D-049. Integrarea rezervărilor reale este descrisă în completarea Etapei 5 (Q-012).
- **Etapa 5:** D-065 și D-067. Apelantul verificat transmite titularul separat de operator, cu datele instanței citite pe server. Registrul leagă debitul de alocarea aplicabilă și distinge transferul de restituire. Excepția sub 24 de ore cere anularea demonstrabilă a clasei de către studio. [C-019](#c-019--rezervări-și-încasarea-ședinței-punctuale) folosește C-011 la rezervarea cu abonament și la anulare. [C-020](#c-020--lista-de-așteptare-și-ofertele-de-loc) folosește același flux C-019 la confirmarea ofertei. Înscrierea și promovarea verifică eligibilitatea fără consum de credit.

## C-012 · Politica de consum
- **Status:** approved
- **Interface:** GET și PUT /api/settings/consumption exclusiv pentru rolul activ MANAGER. Corpul complet și răspunsul conțin simultaneous (boolean) și policy (UNLIMITED_FIRST sau PACKAGE_FIRST). D-035 și D-039 stabilesc valorile inițiale.
- **Evidence:** Aprobarea etapei 3, [API](../../API.md), [motor](../../server/session-credits.js) și [teste](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## C-021 · Opțiuni eligibile pentru administrarea orarului
- **Status:** approved
- **Interface:** GET /api/schedule-options cere rolul activ MANAGER și întoarce `{ rooms: [{ id, name }], instructors: [{ id, email }] }`. Sunt incluse sălile existente și conturile active cu rol INSTRUCTOR. Celelalte roluri primesc 403; sesiunea absentă primește 401.
- **Evidence:** D-019 și D-064. [Teste API](../../test/schedule.api.test.js).
- **Confirmed:** 2026-12-31


## C-019 · Rezervări și încasarea ședinței punctuale
- **Status:** superseded-by C-026
- **Interface:** POST /api/classes/:id/reservations confirmă atomic rezervarea și alocarea unui abonament sau prețul ședinței punctuale. POST /api/reservations/:id/cancel aplică eligibilitatea restituirii. GET /api/me/reservations listează rezervările titularului. GET /api/classes/:id/reservations permite consultarea listei de către manager, recepție și instructorul clasei. Numai rolul activ MANAGER primește `memberEmail`; RECEPȚIE și instructorii nu primesc acest câmp. POST /api/reservations/:id/single-session/collections înregistrează încasarea manuală prin manager sau recepție. Scrierile cer rol activ, CSRF și Idempotency-Key UUID. Vezi [API](../../API.md).
- **Etapa 1:** D-073 refuză operațiunile noi de rezervare în avans pentru membrul restricționat cu 409 `ADVANCE_BOOKING_RESTRICTED`. Confirmarea unei oferte active existente urmează C-020. C-023 oferă notificările pentru reprogramări pe o rută aditivă.
- **Evidence:** D-034, D-064–D-068 și D-071. [Teste API](../../test/reservations.api.test.js).


## C-020 · Lista de așteptare și ofertele de loc
- **Status:** approved
- **Interface:** Membrul se înscrie prin POST /api/classes/:id/waitlist, își consultă ofertele și notificările prin GET /api/me/waitlist, se retrage prin POST /api/waitlist/:id/withdraw și confirmă prin POST /api/waitlist/:id/confirm. Confirmarea cu abonament consumă dreptul o singură dată. Plata integrală finalizează o cerere punctuală conform C-026. Scrierile cer rol activ, CSRF și Idempotency-Key UUID. Rolul activ MANAGER gestionează politica prin GET și PUT /api/settings/waitlist. Vezi [API](../../API.md).
- **Etapa 1:** D-073 refuză înscrierile noi în intervalul restricției cu 409 `ADVANCE_BOOKING_RESTRICTED`. Înscrierile existente își păstrează poziția și pot fi promovate după restricție. Ofertele active deja emise își păstrează termenul și regulile de confirmare.
- **Evidence:** D-020 și D-069–D-070. [Teste API](../../test/waitlist.api.test.js) și [probe la praguri](../../test/waitlist.test.js).

## C-022 · Card QR, prezență și restricții de rezervare
- **Status:** superseded-by C-035
- **Interface:** `GET /api/me/qr-card` este accesibil titularului MEMBER și livrează tokenul, expirarea și PNG-ul QR. `POST /api/classes/:id/check-ins` este disponibil recepției și managerului. Instructorul desemnat sau managerul poate închide clasa prin `POST /api/classes/:id/attendance/close`. `GET /api/classes/:id/attendance` expune starea operațională recepției, managerului și instructorului clasei. Exclusiv managerul poate corecta ulterior prin `POST /api/reservations/:id/attendance` și poate consulta sau înlocui setările prin `GET/PUT /api/settings/no-show`. Scrierile cer CSRF și Idempotency-Key UUID. Vezi [exemple și erori](../../API.md#c-022--card-qr-prezență-și-restricții-de-rezervare).
- **Evidence:** D-072, D-073, [implementare](../../server/attendance.js) și [probe HTTP](../../test/attendance.api.test.js). Dovada accesului sprijină C-013, C-014 și reconstrucția C-018, cu aceeași formă a contractelor existente.

## C-023 · Notificările rezervărilor reprogramate
- **Status:** approved
- **Interface:** `GET /api/me/reservation-notices` întoarce notificările interne persistate ale titularului MEMBER, cu rezervarea, instanța, revizia, noul început și resursele afectate. Reprogramarea le înscrie în aceeași tranzacție ca schimbarea confirmată.
- **Evidence:** D-064, [orar](../../server/schedule.js), [citire](../../server/reservations.js) și [test HTTP](../../test/attendance.api.test.js).
- **Confirmed:** 2026-12-24

## C-024 · Tarife datate și rapoarte lunare
- **Status:** approved
- **Interface:** Managerul consultă și înregistrează tarife prin `GET/PUT /api/settings/instructor-pay/:id`. PUT adaugă o versiune și cere CSRF și Idempotency-Key UUID. `GET /api/reports/instructor-pay` expune raportul propriu instructorului și raportul global managerului. `GET /api/reports/occupancy` și `GET /api/reports/retention` cer rolul MANAGER. Parametrii și răspunsurile sunt descriși în [API](../../API.md#c-024--tarife-datate-și-rapoarte-lunare).
- **Evidence:** D-074, D-075, [rapoarte](../../server/studio-reports.js) și [probe HTTP](../../test/studio-reports.api.test.js).
- **Confirmed:** 2026-12-24

## C-025 · Raport de expirare și remindere interne
- **Status:** approved
- **Interface:** `GET /api/reports/expiring-subscriptions?days=30` este disponibil managerului. `GET /api/me/expiry-reminders` expune notificările proprii pentru rolul activ MEMBER. Jobul persistă cel mult un reminder per abonament, expirare efectivă și prag. Notificările cu expirare depășită de o schimbare nu mai sunt afișate.
- **Evidence:** D-076, [job și proiecții](../../server/expiry-reminders.js) și [probe HTTP](../../test/studio-reports.api.test.js).
- **Confirmed:** 2026-12-24

## C-026 · Achiziții plătite și rezervarea punctuală
- **Status:** superseded-by C-037
- **Interface:** Activarea prin `POST /api/members/:memberId/subscriptions` păstrează câmpul `subscription` și adaugă `payment`. Cererea valabilă include plata integrală. `POST /api/classes/:id/reservations` și `POST /api/waitlist/:id/confirm` întorc `paymentPending` la cererea punctuală. Recepția și managerul consultă cererile prin `GET /api/classes/:id/payment-requests` și confirmă încasarea integrală prin ruta existentă `POST /api/reservations/:id/single-session/collections`. Pentru rolul activ MANAGER, lista include o versiune opacă `requestVersion`. Încasarea cere `memberId` și `requestVersion` din cererea selectată. Tranzacția verifică titularul, versiunea și starea, preia suma persistentă și întoarce 409 pentru o cerere modificată sau procesată prin altă operațiune. Aceeași operațiune cu aceeași cheie întoarce chitanța existentă. Corpul pentru RECEPTIONIST rămâne neschimbat. Restul operațiilor de rezervare și acces rămân supuse D-064–D-073. Vezi [API](../../API.md#c-026--achiziții-plătite-și-rezervarea-punctuală).
- **Evidence:** D-078 și [teste HTTP](../../test/payment-completion.api.test.js). Înlocuiește C-006 și C-019.


## C-027 · Regularizări, restanțe și reconciliere
- **Status:** approved
- **Interface:** Managerul confirmă o decontare prin `POST /api/regularizations/:id/settlements`, cu sumă, monedă, CSRF și Idempotency-Key UUID. `GET /api/members/:memberId/receivables` expune personalului comercial situația membrului în limita vizibilității aprobate. Rutele istorice de reconciliere, restituire, încasare și istoricul existent continuă să consulte și să gestioneze înregistrările anterioare. Vezi [API](../../API.md#c-027--regularizări-restanțe-și-reconciliere).
- **Evidence:** D-079 și [teste HTTP](../../test/payment-completion.api.test.js). Înlocuiește C-016 și C-018.
- **Confirmed:** 2026-12-24

## C-028 · Chitanțe demonstrative
- **Status:** approved
- **Interface:** `GET /api/financial-entries/:id/document.pdf` răspunde cu PDF pentru o încasare confirmată. Recepția și managerul pot consulta documentele, iar membrul le poate consulta numai pe cele proprii. Identificatorul documentului este stabil și derivă din identificatorul mișcării confirmate.
- **Evidence:** D-077 și [teste HTTP](../../test/payment-completion.api.test.js).
- **Confirmed:** 2026-12-24


## C-029 · Disponibilitate și acces pentru MEMBER
- **Status:** approved
- **Interface:** GET /api/classes adaugă numai sub rol activ MEMBER `availableSeats` (număr sau null) și `bookingState` (direct, waitlist, closed ori unknown). GET /api/me/classes/:id/booking-options returnează `subscriptions` cu `id`, `planId` și `remaining`, `automaticSubscriptionId` și `singleSessions` cu `planId`, `price` și `currency`. Citirile nu dețin locuri, nu promovează oferte și nu expun alți participanți. Rezervarea revalidează la scriere.
- **Evidence:** M1 aprobată, D-081.
- **Confirmed:** 2026-12-28

## C-030 · Istoricul propriu al claselor și prezenței
- **Status:** approved
- **Interface:** GET /api/me/reservations adaugă `serviceId` și `attendanceStatus` (PRESENT, NO_SHOW sau null) în proiecția proprie. Anularea rămâne distinctă. null indică lipsa dovezii. Proiecția listei operaționale rămâne separată.
- **Evidence:** M2 aprobată, D-081.
- **Confirmed:** 2026-12-28

## C-031 · Lista documentelor financiare proprii
- **Status:** approved
- **Interface:** GET /api/me/financial-documents cere MEMBER activ. Parametrii opționali `page` și `limit` identifică o pagină de încasări proprii confirmate, inclusiv ședințe punctuale și regularizări. Întoarce `documents` cu id, dată, operațiune, sumă și monedă și `hasMore`. PDF-ul folosește ruta C-028 și verifică separat titularul.
- **Evidence:** M3 aprobată, D-081.
- **Confirmed:** 2026-12-28

## C-032 · Căutare exactă a membrului
- **Status:** approved
- **Interface:** POST /api/members/lookup cu CSRF și corp `{ email }` caută cu e-mail exact normalizat. Exclusiv MANAGER activ. Returnează cel mult un membru activ cu id și e-mail. Fără căutare după nume sau director global.
- **Evidence:** G1 aprobată, D-081. [Exemple HTTP](../../API.md#c-032--căutare-exactă-a-membrului).

## C-033 · Citirea intervalelor blocate
- **Status:** approved
- **Interface:** GET /api/schedule-blocks?from&through returnează intervalele care se intersectează cu perioada locală validată a studioului. Exclusiv MANAGER activ. Date minime: id, roomId sau instructorId, startsAt și endsAt.
- **Evidence:** G2 aprobată, D-081. [Exemple HTTP](../../API.md#c-033--intervalele-blocate-din-orar).

## C-034 · Denumirile serviciului și sălii în agenda proprie
- **Status:** approved
- **Interface:** Pentru rolul activ INSTRUCTOR, `GET /api/classes?from=…&through=…` adaugă `serviceName` și `roomName` la fiecare instanță proprie deja autorizată, în formatul existent al orarului. Intervalul rămâne inclusiv, în Europe/Bucharest. [API](../../API.md#orarul-claselor).
- **Evidence:** D-065 și D-082, aprobarea titularei. [Rută](../../server/schedule.js) și [probe HTTP](../../test/schedule.api.test.js).
- **Confirmed:** 2026-12-31

## C-035 · Card QR, prezență și lista participanților pentru instructor
- **Status:** superseded-by C-039
- **Interface:** `GET /api/me/qr-card` este accesibil titularului MEMBER și livrează tokenul, expirarea și PNG-ul QR. `POST /api/classes/:id/check-ins` este disponibil recepției și managerului. Instructorul desemnat sau managerul poate închide clasa prin `POST /api/classes/:id/attendance/close`. `GET /api/classes/:id/attendance` expune starea operațională recepției, managerului și instructorului clasei. Exclusiv managerul poate corecta ulterior prin `POST /api/reservations/:id/attendance` și poate consulta sau înlocui setările prin `GET/PUT /api/settings/no-show`. Scrierile cer CSRF și Idempotency-Key UUID. Vezi [exemple și erori](../../API.md#c-035--card-qr-prezență-și-lista-participanților-pentru-instructor).
- **Proiecție INSTRUCTOR:** Doar pentru instructorul activ desemnat, citirea prezențelor adaugă la fiecare rezervare confirmată `firstName` și `lastName`, fiecare nullable. Permisiunea se verifică înainte de proiecție. Forma răspunsului pentru celelalte roluri se păstrează. Proiecția include doar aceste două câmpuri de identitate suplimentare. Versiunea curentă returnează `null` până când etapa Conturi și personal furnizează numele din profilul D-007.
- **Evidence:** Aprobarea explicită a titularei pentru C-035.  D-072, D-073, [implementare](../../server/attendance.js) și [probe HTTP](../../test/attendance.api.test.js). Dovada accesului sprijină C-013, C-014 și reconstrucția C-018, cu aceeași formă a contractelor existente.

## C-036 · Identificare exactă și opțiuni pentru recepție
- **Status:** approved
- **Interface:** Exclusiv RECEPTIONIST activ, `POST /api/reception/members/lookup` primește doar `email` și întoarce `{ member: { id, email } | null }` pentru un cont activ cu rol MEMBER, după normalizare și potrivire exactă. `POST /api/classes/:id/booking-options` primește `memberId` și furnizează opțiunile eligibile C-029 pentru acel membru și instanță, cu reverificarea rolului și a membrului pe server. Ambele rute cer sesiune și CSRF și răspund cu `Cache-Control: no-store`. C-029 și C-032 își păstrează consumatorii.
- **Evidence:** D-083, [rutele](../../server/app.js) și [testele](../../test/schedule.api.test.js).
- **Confirmed:** 2026-12-31

## C-037 · Încasarea punctuală versionată pentru ambele roluri
- **Status:** superseded-by C-040
- **Interface:** Păstrează activarea plătită și fluxurile C-026. Pentru MANAGER și RECEPTIONIST active, lista `GET /api/classes/:id/payment-requests` include `requestVersion`. `POST /api/reservations/:id/single-session/collections` cere ambele câmpuri `memberId` și `requestVersion` pentru ambele roluri, plus CSRF și cheie de idempotență. Răspunde 400 pentru pereche lipsă sau invalidă și 409 pentru titular sau versiune neconcordantă ori pentru cerere deja procesată prin altă operațiune. Suma tranzacției provine din cererea persistentă. Reluarea identică întoarce chitanța deja înregistrată. Corpul vechi al recepției este respins. Citirea chitanțelor istorice urmează C-028.
- **Evidence:** Aprobarea explicită a titularei, D-078. [Tranzacție](../../server/single-session.js) și [test HTTP](../../test/payment-completion.api.test.js).

## C-038 · Denumirile serviciului și sălii pentru recepție
- **Status:** approved
- **Interface:** `GET /api/classes?from=…&through=…` pentru RECEPTIONIST activ adaugă numai `serviceName` și `roomName` la forma existentă. Intervalul rămâne inclusiv, în Europe/Bucharest. Setările managerului și contractul INSTRUCTOR C-034 se păstrează.
- **Evidence:** D-083, [rută](../../server/schedule.js) și [test HTTP](../../test/schedule.api.test.js).
- **Confirmed:** 2026-12-31

## C-039 · Prezențe și numele participanților pentru personalul autorizat
- **Status:** approved
- **Interface:** Păstrează emiterea, validarea QR, închiderea prezențelor, corecția și configurarea neprezentărilor din C-035. `GET /api/classes/:id/attendance` adaugă doar `firstName` și `lastName` pentru rol activ RECEPTIONIST în lista rezervărilor confirmate ale instanței. INSTRUCTOR desemnat păstrează aceeași proiecție, iar MANAGER păstrează forma existentă. Valorile provin din profilul C-041 și pot rămâne `null` pentru conturile istorice. Recepția poate transmite tokenul citit prin camera dispozitivului sau scaner USB pe aceeași rută de check-in cu CSRF și idempotență.
- **Evidence:** Aprobarea explicită a titularei, D-072 și D-073. [Proiecție și rute](../../server/attendance.js) și [teste HTTP](../../test/attendance.api.test.js).
- **Confirmed:** 2026-12-31

## C-040 · Încasare și confirmarea versionată a anulării la recepție
- **Status:** approved
- **Interface:** Păstrează activarea plătită, reluarea cu aceeași cheie, încasarea punctuală versionată pentru MANAGER și RECEPTIONIST și citirea chitanțelor C-028, conform C-037. Exclusiv RECEPTIONIST activ, `POST /api/reservations/:id/cancel/preview` primește `memberId` și întoarce `status`, `effect` și `cancellationVersion` pentru rezervarea respectivă, fără scrieri și cu `Cache-Control: no-store`. `POST /api/reservations/:id/cancel` cere pentru recepție `memberId`, `cancellationVersion` și `Idempotency-Key`. Ambele rute cer sesiune și CSRF. Confirmarea verifică rezervarea și titularul, starea, alocarea și condițiile clasei care determină efectul D-034, inclusiv pragul de 24 de ore, sub blocările tranzacției de anulare. Câmpurile lipsă sau invalide produc 400. La stare modificată sau versiune din altă rezervare, serverul răspunde 409 `CANCELLATION_STALE` fără efecte, iar recepția reia simularea și confirmarea. Reluarea unei anulări reușite cu același operator, aceeași cheie și aceeași rezervare păstrează răspunsul existent. MEMBER și MANAGER păstrează corpul existent și permisiunile din D-065.
- **Evidence:** Aprobarea titularei pentru remedierea PR #35. [Tranzacție](../../server/reservations.js), [dialog](../../src/receptionist/ReceptionistSchedule.jsx), [probe PostgreSQL](../../test/payment-completion.api.test.js) și [probe Chromium](../../scripts/check-receptionist-ui.js).
- **Confirmed:** 2027-01-01

## C-041 · Profilul contului autentificat
- **Status:** approved
- **Interface:** Profilul propriu are o resursă separată de `GET /api/me` din C-003. Titularul consultă e-mailul, numele și prenumele, editează numele și prenumele și își schimbă parola conform D-086. E-mailul este fix. Personalul poate activa rolul MEMBER din profil fără comutarea implicită a rolului activ și fără abonament automat. Scrierile cer sesiune și CSRF. C-039 poate folosi numele nullable din profil în proiecțiile deja autorizate.
- **Evidence:** D-007, D-086, [rutele](../../server/accounts.js), [profilul React](../../src/accounts/Profile.jsx) și [probele HTTP](../../test/accounts.api.test.js).
- **Confirmed:** 2027-01-01

## C-042 · Cererea și confirmarea resetării parolei
- **Status:** approved
- **Interface:** Cererea publică folosește e-mailul normalizat, este limitată și are răspuns neutru pentru o adresă validă. Confirmarea prin POST cere tokenul și parola nouă cu confirmare. GET nu consumă tokenul. Resetarea reușită aplică atomic parola nouă, consumul tokenului și invalidările din D-086. Resetarea nu activează contul și nu verifică adresa în locul C-004. Expedierea respectă D-087 și depinde de Q-009.
- **Evidence:** D-010, D-014, D-086, D-087, [rutele](../../server/accounts.js) și [probele HTTP](../../test/accounts.api.test.js).
- **Confirmed:** 2027-01-01

## C-043 · Administrarea personalului și acceptarea invitațiilor
- **Status:** approved
- **Interface:** MANAGER activ consultă personalul și invitațiile, emite, reemite sau revocă invitații pentru roluri profesionale, retrage roluri și dezactivează ori reactivează conturi. Operațiile din sesiune cer CSRF, iar autorizarea se verifică din nou în tranzacția de scriere. Atribuirea rolului și consumul invitației sunt atomice. Persoana fără cont își stabilește parola. Titularul unui cont existent acceptă autentificat cu identitatea invitată, inclusiv fără rol activ. Acceptarea nu reactivează contul. D-009 și D-085 guvernează retragerea rolurilor și starea contului. Interfața avertizează asupra claselor viitoare afectate și cere confirmare explicită la autodezactivare.
- **Evidence:** D-006–D-010, D-085, D-086, [rutele](../../server/staff.js), [interfața](../../src/manager/ManagerStaff.jsx) și [probele PostgreSQL](../../test/accounts.api.test.js).
- **Confirmed:** 2027-01-01

## Consumed

No consumed contracts recorded.

## External

## C-044 · Transportul tranzacțional Brevo pentru test
- **Status:** approved
- **Interface:** Integrarea condiționată de Q-009 folosește API-ul tranzacțional Brevo și o cheie injectată la rulare. În mediul universitar trimite exclusiv la adresele de test permise de D-087. Pentru promovare și expirare, transportul folosește evenimente persistate și deduplicare persistentă. Rezultatul transportului nu modifică starea, termenul sau notificările interne din C-020, C-023 și C-025. Proba Q-009 a verificat separat acceptarea API și livrarea. Expeditorul afișat urmează limitarea D-088. [API Brevo](https://developers.brevo.com/reference/send-transac-email).
- **Evidence:** D-010, D-070, D-076, D-087, D-088. [Probele manuale pe revizia instalată](../DEPLOY.md#activarea-brevo-și-probele-manuale-pe-live) confirmă trei livrări către inboxul autorizat. [Testele cu transport simulat](../../test/account-mail.test.js) verifică filtrarea destinatarilor, iar [testele cu joburi și PostgreSQL](../../test/accounts.api.test.js) verifică persistarea și deduplicarea notificărilor de promovare și expirare.
