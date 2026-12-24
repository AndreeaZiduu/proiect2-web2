# Decisions superseded — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> Decisions that no longer apply. **Never obeyed**; read only to explain old code or a
> past choice. Each points to the entry that replaced it. `ledger-lint.py --fix`
> keeps this file in sync: superseded entries move here from `DECISIONS.md`, and
> their index lines move here from its index.
<!-- graffino-agentic:end -->

## Index
- D-005 · Autorizarea pe roluri în P35 · _superseded-by D-006_
- D-027 · Achiziții simultane în etapa 1B · _superseded-by D-039_

### [Conversii](decisions/conversii.md)
- D-046 · Încasări dovedite și reconciliere · _superseded-by D-078_
- D-047 · Restituiri în nouă zile calendaristice · _superseded-by D-079_
- D-053 · Restituirea efectivă și titularul dezactivat · _superseded-by D-079_

### [Orar rezervari](decisions/orar-rezervari.md)
- D-068 · Încasarea și restituirea ședinței punctuale · _superseded-by D-078_

---

## D-005 · Autorizarea pe roluri în P35
- **Status:** superseded-by D-006
- **Rule:** Un cont are cel mult un rol dintre MEMBER, INSTRUCTOR, RECEPTIONIST și MANAGER. Scriptul de creare cere rol explicit. Conturile existente rămân temporar fără rol. Serverul citește rolul din PostgreSQL și permite accesul la resurse restricționate doar rolurilor enumerate explicit, fără moștenire. Lipsa autentificării produce 401, iar lipsa permisiunii produce 403.
- **Why:** Separăm verificarea accesului de regulile operaționale încă deschise.
- **Evidence:** Titulara proiectului a aprobat D-005 în planul pentru roluri. Prototipul local rămâne separat pe feat/account-roles.

## D-027 · Achiziții simultane în etapa 1B
- **Status:** superseded-by D-039
- **Rule:** Permitem achiziții intenționate multiple. Configurarea acestei posibilități rămâne deschisă în Q-013.
- **Why:** P35-TW08 cere produse simultane, chiar dacă NOR nu le practică.
- **Evidence:** Aprobarea etapei 1B și [teste API](../../test/subscriptions.api.test.js).
