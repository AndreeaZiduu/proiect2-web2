# Contracts — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> Promises across a boundary. **Provided:** this repo owns the contract; the text
> lives here only. **Consumed:** a link to the provider's entry plus the fields this
> repo relies on. **External:** what we rely on from a third-party service.
> Changing a provided contract is a PROPOSAL (AGENTS.md → The gate) and the plan
> lists the consumers' files too. Status: `approved` · `proposed` · `superseded-by`.
<!-- graffino-agentic:end -->

## Index
- C-001 · Rolul contului autentificat · provided
- C-002 · Roluri atribuite și rol activ · provided · _proposed_
- C-003 · Autentificare și verificarea disponibilității · provided

---

## Provided

## C-001 · Rolul contului autentificat
- **Status:** approved
- **Interface:** GET /api/me/role folosește cookie-ul de sesiune. La 200 întoarce doar câmpul JSON `role` cu una dintre valorile din D-005 sau null. Sesiunea absentă, invalidă sau expirată produce 401. Erorile interne produc 500 cu mesaj generic.
- **Evidence:** Prototip separat pe feat/account-roles. Ruta lipsește din această ramură.

Pentru utilizare locală, vezi [API.md](../../API.md). C-001 descrie prototipul cu rol unic până la migrarea consumatorilor. D-005 este păstrată doar pentru istoricul acestuia.

## C-002 · Roluri atribuite și rol activ
- **Status:** proposed
- **Interface:** Evoluția aprobată va expune rolurile contului și contextul activ. Ruta, forma exactă a răspunsului și compatibilitatea se stabilesc la planul de autentificare. Va înlocui C-001 după verificare.
- **Evidence:** D-006 și D-008. Impact în server/app.js, server/authorization.js, test/app.test.js și viitoarea selecție de rol din React. [Stadiul API](../../API.md).

## C-003 · Autentificare și verificarea disponibilității
- **Status:** approved
- **Interface:** [API HTTP](../../API.md) documentează GET /health, GET /api/csrf, POST /api/login și GET /api/me, inclusiv cookie-urile și erorile.
- **Evidence:** [Rute](../../server/app.js), [login](../../src/main.jsx), [teste](../../test/app.test.js) și [smoke](../../scripts/smoke.sh). D-004.

## Consumed

No consumed contracts recorded.

## External

No application services identified.
