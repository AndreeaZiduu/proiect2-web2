# Etapa 4 · Contracte aprobate, încă neimplementate în 4.0

## Provided

C-013–C-018 folosesc sesiunea, rolul activ verificat pe server, protecțiile HTTP existente și sume în șiruri zecimale. Scrierile financiare și confirmarea conversiei cer Idempotency-Key UUID per operator și operație. După reverificarea accesului, o reluare identică returnează rezultatul inițial înainte de respingerea unei surse deja înlocuite. Date incompatibile sau conflict concurent produc 409. Cereri invalide 400, sesiune absentă 401, rol neautorizat 403, resursă inaccesibilă 404, incompatibilitate comercială ori bază insuficientă 422, eroare internă generică 500.

### C-013 · Simularea conversiei
- **Status:** approved
- **Interface:** POST /api/subscriptions/:subscriptionId/conversions/preview primește targetPlanId. Titularul, recepția și managerul pot simula conform D-045. Răspunsul include eligibilitatea și motivele, proveniența, direcția, tarifele de referință, valorile contractuale, unitățile, consumul, valoarea rămasă, rotunjirea, suma și moneda, drepturile acordate, expirările, resetarea, înghețările păstrate sau anulate, aprobarea necesară și previewVersion opac. Fără scrieri, rezervare sau blocarea drepturilor.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Implementare ulterioară subetapei 4.0.
- **Confirmed:** 2026-12-19

### C-014 · Confirmarea conversiei
- **Status:** approved
- **Interface:** POST /api/subscriptions/:subscriptionId/conversions primește targetPlanId, previewVersion și acceptedDifference. paymentReceived confirmă încasarea numai pentru diferență pozitivă. Operatorul autorizat prin D-045 confirmă acceptarea calculului de către clientă. Serverul aplică D-041–D-050, recalculează după blocaje și răspunde cu conversia, destinația și rezultatul financiar. La modificarea condițiilor relevante returnează 409 PREVIEW_STALE și cere o nouă acceptare. Fără dată impusă de client sau alegerea formulei.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Implementare ulterioară subetapei 4.0.
- **Confirmed:** 2026-12-19

### C-015 · Istoric contractual
- **Status:** approved
- **Interface:** GET /api/me/subscriptions/:subscriptionId/conversions pentru titular și GET /api/members/:memberId/subscriptions/:subscriptionId/conversions pentru recepție și manager. Returnăm achiziția inițială, conversiile, condițiile istorice, expirările, încasările, obligațiile, restituirile și ajustările lanțului într-o citire coerentă. Titularul nu primește audit intern.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Implementare ulterioară subetapei 4.0.
- **Confirmed:** 2026-12-19

### C-016 · Obligații și restituiri
- **Status:** approved
- **Interface:** Exclusiv manager. GET /api/refunds permite filtrare după membru și situație PENDING, OVERDUE sau SETTLED conform D-047. POST /api/refunds/:refundId/settle confirmă restituirea deja efectuată. Suma se citește din obligație. O singură mișcare de restituire per obligație.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Implementare ulterioară subetapei 4.0.
- **Confirmed:** 2026-12-19

### C-017 · Catalog comercial și ferestre off-peak
- **Status:** approved
- **Interface:** GET /api/commercial-catalog oferă catalogul autentificat rolurilor comerciale și membrului, cu proveniența, disponibilitatea și motivele indisponibilității. GET și PUT /api/settings/off-peak sunt rezervate managerului și gestionează ferestrele ofertelor conform D-049. C-005 rămâne exclusiv NOR.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Implementare ulterioară subetapei 4.0.
- **Confirmed:** 2026-12-19

### C-018 · Încasări și reconciliere
- **Status:** approved
- **Interface:** POST /api/subscriptions/:subscriptionId/collections înregistrează o încasare inițială reală prin recepție sau manager conform D-046. GET /api/members/:memberId/financial-history oferă istoricul personalului comercial autorizat. POST /api/financial-reconciliations este rezervat managerului pentru verificarea și soluționarea documentată a incidentelor și ajustărilor. Numai managerul poate confirma încasări istorice documentate. Păstrăm distinct momentele reale și cele ale înregistrării.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Implementare ulterioară subetapei 4.0.
- **Confirmed:** 2026-12-19
