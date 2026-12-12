# API HTTP P35

Baza locală este http://localhost:3000. Pe [live](https://p35-pilates.duckdns.org) se folosește HTTPS. Exemplele folosesc substituenți. Valorile de sesiune, tokenurile și parolele nu se publică. Vezi [contractele](docs/agents/CONTRACTS.md).

| Cerere | Răspuns de succes | Alte răspunsuri |
|---|---|---|
| GET /health | 200 `{"status":"ok"}` după interogarea PostgreSQL | 503 `{"status":"unavailable"}` |
| GET /api/csrf | 200 `{"token":"<token>"}` și cookie __Host-p35-csrf semnat, 15 minute | 500 la eroare internă |
| POST /api/login | 200 `{"authenticated":true}` și cookie __Host-p35-session, 8 ore | 400 date invalide, 401 credențiale greșite, 403 origine sau CSRF invalid, 429 după 10 încercări în 15 minute pe IP |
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

Cookie-urile au HttpOnly, Secure, SameSite=Lax și Path=/. Răspunsurile API nu se păstrează în cache. JSON incorect produce 400, corpul peste 4 KiB produce 413, o rută API necunoscută produce 404. Erorile interne folosesc 500 cu mesaj generic. Rutele de studio și contractul C-002 nu sunt implementate.
