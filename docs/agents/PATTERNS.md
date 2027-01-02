# Patterns — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> How we build things here. Copy only `approved` entries. `candidate` = seen once or
> not yet confirmed; agents add these freely. Promotion needs the user's OK.
<!-- graffino-agentic:end -->

## Index
- PATTERN-001 · Test HTTP pe PostgreSQL migrat · candidate
- PATTERN-003 · Verificarea scrierilor concurente pe PostgreSQL · candidate
- PATTERN-004 · Testarea rolului activ între taburi și sesiuni · candidate
- PATTERN-005 · Verificarea vizuală a ecranelor autentificate · candidate
- PATTERN-006 · Reverificarea permisiunilor în tranzacția de business · candidate
- PATTERN-007 · Verificarea așteptării unei scrieri concurente · candidate
- PATTERN-008 · Verificarea rollback-ului prin constrângeri PostgreSQL · candidate
- PATTERN-009 · Dovezi operaționale versionate · candidate
- PATTERN-010 · Finisaje comune pentru machetele editoriale · candidate
- PATTERN-011 · Eliberarea camerei după un răspuns întârziat · candidate
- PATTERN-012 · Reluarea unei scrieri plătite cu rezultat ambiguu · candidate
- PATTERN-013 · Revendicarea persistentă a unei notificări externe · candidate

---

## PATTERN-001 · Test HTTP pe PostgreSQL migrat
- **Status:** candidate
- **How:** Aplică migrările versionate pe baza de test înainte de rularea cererilor HTTP. Creează conturile cu parole distincte generate pentru test și șterge datele de test la final.
- **Example:** [test/app.test.js](../../test/app.test.js)

## PATTERN-003 · Verificarea scrierilor concurente pe PostgreSQL
- **Status:** candidate
- **How:** Lansează simultan scrieri incompatibile. Verifică numărul de succese, motivul exact al refuzului și rândurile persistate. Curăță exclusiv datele create în test.
- **Example:** [Înghețări concurente](../../test/subscriptions.integration.test.js).

## PATTERN-004 · Testarea rolului activ între taburi și sesiuni
- **Status:** candidate
- **How:** Folosește clienți HTTP cu același cookie pentru taburi și autentificări distincte pentru sesiuni independente. Verifică schimbarea rolului, retragerea și reatribuirea fără restaurarea selecției vechi.
- **Example:** [test/app.test.js](../../test/app.test.js)

## PATTERN-005 · Verificarea vizuală a ecranelor autentificate
- **Status:** candidate
- **How:** Rulează buildul React cu Express și PostgreSQL în app_test. Creează conturi sintetice cu rolurile necesare, folosește autentificarea reală și capturează stările fără datele de conectare. Elimină conturile în blocul finally.
- **Example:** [scripts/check-auth-ui.js](../../scripts/check-auth-ui.js)

## PATTERN-006 · Reverificarea permisiunilor în tranzacția de business
- **Status:** candidate
- **How:** Verifică sesiunea și rolul activ în tranzacția care citește auditul sau înregistrează operația. Pentru o scriere, repetă verificarea după așteptarea blocărilor. Testează retragerea drepturilor între autentificarea HTTP și tranzacție.
- **Example:** [Înghețări](../../server/freezes.js) și [teste de retragere a rolului](../../test/subscriptions.api.test.js).

## PATTERN-007 · Verificarea așteptării unei scrieri concurente
- **Status:** candidate
- **How:** Menține o modificare neconfirmată, pornește operația concurentă și verifică prin pg_blocking_pids că așteaptă tranzacția curentă înainte de commit. Verifică rezultatul după eliberarea blocării.
- **Example:** [Schimbarea politicii în timpul activării](../../test/subscriptions.api.test.js).

## PATTERN-008 · Verificarea rollback-ului prin constrângeri PostgreSQL
- **Status:** candidate
- **How:** Într-o schemă de test izolată, adaugă temporar CHECK (false) NOT VALID pe tabela unde trebuie să eșueze scrierea. Compară starea înainte și după refuz, elimină constrângerea în finally și verifică reluarea cu aceeași cheie. Nu modifica fluxul de producție.
- **Example:** [Confirmarea conversiilor](../../test/conversions.api.test.js)

## PATTERN-009 · Dovezi operaționale versionate
- **Status:** candidate
- **How:** Păstrează evenimentul inițial și adaugă corecțiile cu operator, motiv, ordine și moment. Pentru o reconstituire la o dată anterioară, selectează numai versiunile cunoscute atunci. Validează asocierea cu înregistrarea economică aplicabilă la momentul operației.
- **Example:** [Prezență și corecții](../../server/attendance.js), [citirea istorică](../../server/class-timing.js).

## PATTERN-010 · Finisaje comune pentru machetele editoriale
- **Status:** candidate
- **How:** Păstrează macheta confirmată ca referință. Încarcă aceleași tokenuri și controale pentru variantele de rol, cu stiluri dedicate doar compoziției și densității operaționale.
- **Example:** [Sistemul editorial AMA Pilates](../design/EDITORIAL.md).

## PATTERN-011 · Eliberarea camerei după un răspuns întârziat
- **Status:** candidate
- **How:** Invalidează cererea video când dialogul se închide. Dacă browserul livrează fluxul după închidere, oprește imediat toate pistele. La detectare sau închidere, oprește și bucla de citire a cadrelor.
- **Example:** [Dialogul QR](../../src/receptionist/ReceptionistQr.jsx) și [proba Chromium cu permisiune întârziată](../../scripts/check-receptionist-ui.js).

## PATTERN-012 · Reluarea unei scrieri plătite cu rezultat ambiguu
- **Status:** candidate
- **How:** Păstrează cererea și cheia în memoria spațiului de lucru până la validarea răspunsului. În caz de rezultat ambiguu, blochează o nouă încasare pentru același membru și permite reverificarea aceleiași operațiuni. Verifică printr-o probă care persistă operațiunea și întrerupe răspunsul livrat interfeței.
- **Example:** [Acțiunea comună](../../src/manager/ManagerData.jsx) și [proba Chromium](../../scripts/check-receptionist-ui.js).

## PATTERN-013 · Revendicarea persistentă a unei notificări externe
- **Status:** candidate
- **How:** Pentru notificări suplimentare cu alternativă internă, revendică evenimentul în PostgreSQL înaintea apelului extern. Verifică eligibilitatea și fă cel mult o încercare la un rezultat ambiguu. Păstrează efectul intern independent și testează două joburi concurente și o nouă instanță după reluare.
- **Example:** [Jobul de e-mail](../../server/account-notifications.js) și [testul de concurență](../../test/accounts.api.test.js).
