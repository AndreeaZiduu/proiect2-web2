# API HTTP P35

Baza locală este http://localhost:3000. Pe [live](https://p35-pilates.duckdns.org) se folosește HTTPS. Exemplele folosesc substituenți. Valorile de sesiune, tokenurile și parolele nu se publică. Vezi [contractele](docs/agents/CONTRACTS.md).

| Cerere | Răspuns de succes | Alte răspunsuri |
|---|---|---|
| GET /health | 200 `{"status":"ok"}` după interogarea PostgreSQL | 503 `{"status":"unavailable"}` |
| GET /api/csrf | 200 `{"token":"<token>"}` și cookie __Host-p35-csrf semnat, 15 minute | 500 la eroare internă |
| POST /api/login | 200 `{"authenticated":true}` și cookie __Host-p35-session, 8 ore | 400 date invalide, 401 credențiale greșite, 403 origine sau CSRF invalid, 429 după 10 încercări nereușite în 15 minute pe IP (autentificările reușite nu consumă cota și nu șterg eșecurile anterioare) sau când procesul are deja patru autentificări în curs |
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

Cookie-urile au HttpOnly, Secure, SameSite=Lax și Path=/. Răspunsurile API nu se păstrează în cache. JSON incorect produce 400, corpul peste 4 KiB produce 413, o rută API necunoscută produce 404. Erorile interne folosesc 500 cu mesaj generic. Rutele de studio urmează separat.

## Roluri și deconectare · C-002

Toate cererile de mai jos cer sesiunea din cookie. O sesiune absentă, expirată sau invalidată produce 401. Ambele operații POST cer Origin și protecția CSRF de la login (403 la eșec).

| Cerere | Exemplu de corp JSON | Succes | Erori specifice |
|---|---|---|---|
| GET /api/me/roles | — | 200 `{"roles":["MEMBER","INSTRUCTOR"],"activeRole":null}` | — |
| POST /api/me/active-role | `{"role":"INSTRUCTOR"}` | 200 `{"activeRole":"INSTRUCTOR"}` | 400 rol invalid, 403 rol neatribuit |
| POST /api/logout | — | 204 fără corp, șterge sesiunea și cookie-ul | — |

Valorile posibile sunt MEMBER, INSTRUCTOR, RECEPTIONIST și MANAGER. La login, un singur rol se activează automat. Cu mai multe roluri se cere o nouă selecție la fiecare login. Fără rol activ nu există acces la operațiile de studio. Identitatea și lista de roluri rămân accesibile.

Taburile cu același cookie folosesc ultima selecție confirmată de server. Recitește GET /api/me/roles când tabul redevine activ. Sesiunile distincte aleg independent. Retragerea anulează selecția rolului respectiv în toate sesiunile. Dezactivarea contului invalidează toate sesiunile.

## C-005 · Catalogul public NOR

`GET /api/catalog` întoarce 200 cu `{ services: [...] }`. Lista poate fi goală.
Fiecare serviciu include `id, name, type, durationMinutes, plans`. Planurile includ
`id, name, type, price, currency, sessionLimit, validityValue, validityUnit, canActivate`.
Prețurile sunt șiruri zecimale cu minimum două zecimale. Ședințele fără valabilitate
stabilită rămân vizibile cu `canActivate: false`. Produsele academice sunt excluse.

## C-006 · Activarea unui abonament

`POST /api/members/:memberId/subscriptions` acceptă exclusiv corpul JSON
`{ "planId": "<UUID>" }`. Sunt necesare sesiunea cu rol activ MANAGER sau
RECEPTIONIST, originea autorizată și protecția CSRF de la autentificare.
Se pot activa și planuri academice complete prin UUID. Serverul stabilește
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

## C-007 · Istoricul abonamentelor

- `GET /api/me/subscriptions` folosește exclusiv identitatea din sesiunea MEMBER.
- `GET /api/members/:memberId/subscriptions` cere rol activ MANAGER sau RECEPTIONIST.
- INSTRUCTOR nu are acces la istoricul comercial.

Răspunsul 200 conține `{ asOf, subscriptions: [...] }` în ordinea descrescătoare
a datei activării, apoi după ID crescător. Fiecare abonament include
`id, planId, serviceId, planType, serviceType, durationMinutes, purchasePrice,
currency, initialSessionLimit, startDate, originalExpiryDate, effectiveExpiry, state`.
Datele sunt în format YYYY-MM-DD cu expirarea exclusivă. Stările sunt
NOT_STARTED, ACTIVE, FROZEN și EXPIRED. Condițiile istorice necunoscute rămân
`null`. Motivele înghețărilor și identitatea operatorului rămân private.

C-006 și C-007 resping parametrii de interogare. Erorile includ 400 pentru
date invalide, 401 pentru sesiune absentă sau expirată, 403 pentru acces refuzat,
404 pentru cont sau plan inexistent, 409 pentru membru indisponibil, plan
incomplet sau conflict de cheie, 413 pentru corp peste 4 KiB și 500 pentru erori interne.
