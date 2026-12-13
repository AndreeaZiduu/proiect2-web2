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
- **Evidence:** D-006 și D-008, [server](../../server/app.js), [autorizare](../../server/authorization.js), [teste](../../test/app.test.js). Integrarea React urmează separat.
- **Confirmed:** 2026-12-13

## C-003 · Autentificare și verificarea disponibilității
- **Status:** approved
- **Interface:** [API HTTP](../../API.md) documentează GET /health, GET /api/csrf, POST /api/login și GET /api/me, inclusiv cookie-urile și erorile.
- **Evidence:** [Rute](../../server/app.js), [login](../../src/main.jsx), [teste](../../test/app.test.js) și [smoke](../../scripts/smoke.sh). D-004.

## Consumed

No consumed contracts recorded.

## External

No application services identified.
