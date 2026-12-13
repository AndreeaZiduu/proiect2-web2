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

## C-003 · Autentificare și verificarea disponibilității
- **Status:** approved
- **Interface:** [API HTTP](../../API.md) documentează GET /health, GET /api/csrf, POST /api/login și GET /api/me, inclusiv cookie-urile și erorile.
- **Evidence:** [Rute](../../server/app.js), [login](../../src/main.jsx), [teste](../../test/app.test.js) și [smoke](../../scripts/smoke.sh). D-004.

## C-004 · Înregistrarea publică a membrilor
- **Status:** approved
- **Confirmed:** 2026-12-13
- **Interface:** POST /api/register primește nume, prenume, e-mail, parolă (minimum 12 caractere) și confirmarea parolei. Serverul validează concordanța parolelor, normalizează adresa și garantează unicitatea inclusiv pentru cereri concurente. Respinge alegerea rolului. Creează exclusiv MEMBER cu Argon2id, fără abonament automat. O adresă deja utilizată nu modifică acel cont. Răspunsul public nu dezvăluie existența adresei.
- **Verificare conform D-010:** POST /api/verify-email confirmă explicit adresa înaintea primei autentificări a membrului nou. Tokenul este de unică folosință, valabil 60 de minute și păstrat doar ca hash. GET nu îl consumă. POST /api/resend-verification permite retrimiterea pentru conturile în așteptare. Accesul conturilor existente se păstrează.
- **Evidence:** Planul Etapei 3 aprobat la 2026-12-13, D-007, D-010, D-014 și [macheta](../design/mocks/DS-p35-register.html). Rutele sunt planificate. Implementarea în server/app.js și consumul în src/main.jsx așteaptă confirmarea probei de livrare (Q-009).

## Consumed

No consumed contracts recorded.

## External

No application services identified.
