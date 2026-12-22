# Etapa 4 · Contracte aprobate

## Provided

C-013–C-018 folosesc sesiunea, rolul activ verificat pe server, protecțiile HTTP existente și sume în șiruri zecimale. Scrierile financiare și confirmarea conversiei cer Idempotency-Key UUID per operator și operație. După reverificarea accesului, o reluare identică returnează rezultatul inițial înainte de respingerea unei surse deja înlocuite. Date incompatibile sau conflict concurent produc 409. Cereri invalide 400, sesiune absentă 401, rol neautorizat 403, resursă inaccesibilă 404, incompatibilitate comercială ori plafon insuficient pentru conversia comercială 422, eroare internă generică 500.

Extinderile 4.7 descriu comportamentul aprobat pentru implementare. Verificăm accesul actual inclusiv la reluare. Protejăm cheile și referințele incidentelor împotriva reutilizării incompatibile. Cererile concurente cu chei diferite nu pot dubla aceeași corectare economică sau plată.

### C-013 · Simularea conversiei
- **Status:** approved
- **Interface:** POST /api/subscriptions/:subscriptionId/conversions/preview primește targetPlanId. Titularul, recepția și managerul pot simula conform D-045. Răspunsul include eligibilitatea și motivele, proveniența, direcția, tarifele de referință, valorile contractuale, unitățile, consumul, valoarea rămasă, rotunjirea, suma și moneda, drepturile acordate, expirările, resetarea, înghețările păstrate sau anulate, aprobarea necesară și previewVersion opac. Fără scrieri, rezervare sau blocarea drepturilor.
- **4.7:** Evaluăm drepturile corectate și D-055–D-058. Distingem baza neverificabilă, plafonul insuficient și ajustarea pozitivă neachitată. Includem în previewVersion starea financiară și contractuală relevantă inclusiv când disponibilul rămâne zero. Protejăm deficitul intern conform D-054.
- **Etapa 5:** D-067 și D-071. selectedReservationIds poate specifica rezervările păstrate. Simularea arată transferurile, anulările și suma rezultată, fără scrieri.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Completări aprobate prin planul 4.7 și clarificarea financiară din 19.12.2026.
- **Confirmed:** 2026-12-19

### C-014 · Confirmarea conversiei
- **Status:** approved
- **Interface:** POST /api/subscriptions/:subscriptionId/conversions primește targetPlanId, previewVersion și acceptedDifference. paymentReceived confirmă încasarea numai pentru diferență pozitivă. Operatorul autorizat prin D-045 confirmă acceptarea calculului de către clientă. Serverul aplică D-041–D-050, recalculează după blocaje și răspunde cu conversia, destinația și rezultatul financiar. La modificarea condițiilor relevante returnează 409 PREVIEW_STALE și cere o nouă acceptare. Fără dată impusă de client sau alegerea formulei.
- **4.7:** Reverificăm și D-051–D-058 sub blocaje. O acceptedDifference diferită de calculul curent produce 409 PREVIEW_STALE cu motiv explicit chiar la versiune validă. Păstrăm 422 pentru incompatibilitățile comerciale, inclusiv agravarea deficitului sau blocajul D-057. Refuzul nu produce scrieri. Pentru o simulare invalidată cerem o simulare validă și o nouă acceptare. Înregistrăm încasarea curentă la confirmarea operatorului, separat de momentul înregistrării.
- **Etapa 5:** D-067 și D-071. Confirmarea leagă selecția și acordul explicit acceptReservationCancellations de simularea curentă. Anulările eligibile, restituirile și transferurile se confirmă atomic cu conversia.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Completări aprobate prin planul 4.7 și clarificarea financiară din 19.12.2026.
- **Confirmed:** 2026-12-19

### C-015 · Istoric contractual
- **Status:** approved
- **Interface:** GET /api/me/subscriptions/:subscriptionId/conversions pentru titular și GET /api/members/:memberId/subscriptions/:subscriptionId/conversions pentru recepție și manager. Returnăm achiziția inițială, conversiile, condițiile istorice, expirările, încasările, obligațiile, restituirile și ajustările lanțului într-o citire coerentă. Titularul nu primește audit intern.
- **4.7:** Urmărim relațiile sursă–destinație de la orice verigă, inclusiv REPLACED, fără cumul cu alte achiziții. Includem efectele înghețărilor, valorile contractuale exacte și corectările aprobate. Păstrăm datele necunoscute ca atare. Selectăm explicit câmpurile autorizate conform D-054.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Completări aprobate prin planul 4.7 și clarificarea financiară din 19.12.2026.
- **Confirmed:** 2026-12-19

### C-016 · Obligații și restituiri
- **Status:** approved
- **Interface:** Exclusiv manager. GET /api/refunds permite filtrare după membru și situație PENDING, OVERDUE sau SETTLED conform D-047. POST /api/refunds/:refundId/settle confirmă restituirea deja efectuată. Suma se citește din obligație. O singură mișcare de restituire per obligație.
- **4.7:** Filtrele memberId și status acoperă ambele origini din D-052. Identificăm distinct fiecare obligație, originea, suma, moneda, scadența și plata. SETTLED are prioritate, altfel calculăm starea la data locală. Managerul vede deficitul separat. Aplicăm D-053 inclusiv pentru titular dezactivat. Serverul determină titularul, suma și moneda. Pentru plata anterioară cerem occurredAt real, justificare și dovadă. Asociem atomic o singură mișcare REFUND integrală și auditul. O altă cheie pentru o obligație achitată produce 409. API-ul nu transferă bani.
- **Etapa 5:** D-068. Registrul și confirmarea restituirii includ originea SINGLE_SESSION, cu suma și scadența persistate.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Completări aprobate prin planul 4.7 și clarificarea financiară din 19.12.2026.
- **Confirmed:** 2026-12-19

### C-017 · Catalog comercial și ferestre off-peak
- **Status:** approved
- **Interface:** GET /api/commercial-catalog oferă catalogul autentificat rolurilor comerciale și membrului, cu proveniența, disponibilitatea și motivele indisponibilității. GET și PUT /api/settings/off-peak sunt rezervate managerului și gestionează ferestrele ofertelor conform D-049. Lista goală la PUT produce 400 și păstrează configurația, conform D-063. C-005 rămâne exclusiv NOR.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Vezi [rutele](../../../server/app.js) și [testele API](../../../test/commercial-catalog.api.test.js).
- **Confirmed:** 2026-12-19

### C-018 · Încasări și reconciliere
- **Status:** approved
- **Interface:** POST /api/subscriptions/:subscriptionId/collections înregistrează o încasare inițială reală prin recepție sau manager conform D-046. GET /api/members/:memberId/financial-history oferă istoricul personalului comercial autorizat. POST /api/financial-reconciliations este rezervat managerului pentru verificarea și soluționarea documentată a incidentelor și ajustărilor. Numai managerul poate confirma încasări istorice documentate. Păstrăm distinct momentele reale și cele ale înregistrării.
- **4.7:** Păstrăm REPORT și SETTLE pentru incidente. Pentru ajustări aplicăm D-051–D-058. Managerul simulează fără scrieri situația anterioară și cea corectată, efectele asupra drepturilor, soldului și deficitului. La aprobarea explicită reverificăm sub blocaje și cerem o nouă simulare dacă datele relevante s-au schimbat. Înregistrăm atomic ajustarea, auditul și efectele. C-016 gestionează restituirea obligației negative. Managerul înregistrează o singură încasare reală asociată diferenței pozitive. Istoricul distinge încasările inițiale de totalul mișcărilor efective. Pentru manager separăm încasările, restituirile efective, fluxul net, obligațiile totale, plata asociată acestora, rămasul, partea întârziată, soldul contractual, disponibilul și deficitul conform D-055–D-056. Aplicăm D-054 fiecărei proiecții.
- **Aprobare retroactivă (implementată în ed8f1f9):** POST /api/financial-reconciliations cu action APPROVE_RETROACTIVE cere manager autorizat, datele factuale ale simulării, motiv, previewVersion și Idempotency-Key. Serverul recalculează exclusiv din datele verificate sub blocaje, aplică D-059–D-061 și cere o nouă simulare prin 409 PREVIEW_STALE când versiunea nu mai corespunde. Persistăm atomic aprobarea, auditul și efectele, fără mișcări fictive de numerar. Reluarea autorizată a aceleiași cereri restituie rezultatul inițial persistent fără duplicarea efectelor.
- **Etapa 5:** D-066 și D-068. Aprobarea retroactivă cu anulări viitoare cere acceptReservationCancellations și versiunea simulată. Istoricul financiar prezintă separat ședințele punctuale și mișcările lor.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară, [decizii](../decisions/conversii.md). Completări aprobate prin planul 4.7 și clarificarea financiară din 19.12.2026. Titulara a confirmat forma aprobării la 20.12.2026. Vezi [implementarea](../../../server/financial-adjustments.js) și [testele API](../../../test/financial-adjustments.api.test.js).
