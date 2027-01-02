# P35 — Cerințe de calitate și verificare

Acest document consemnează regulile generale aprobate pentru P35 în urma evaluării P10. [Commitul P10 evaluat](https://github.com/AndreeaZiduu/proiect-web2/commit/e27ed539a6f9c1509abf6f41e4449199370873ca) este citat **doar pentru informare**. Vezi [scopul și stack-ul](../README.md). REQ-001–025 păstrează starea inițială. [Matricea P35](#matrice-p35) urmărește progresul separat.

**Praguri de testare.** REQ-001 și P35-G08 cer minimum **10 teste relevante în GitHub Actions** pentru revizia predată. P35-DOD02 cere minimum **8 teste dedicate pro-rata și înghețărilor**, inclusiv suprapuneri respinse și lună de 28 de zile (catalog, p. 101). Aceleași teste relevante pot conta la ambele praguri dacă trec în CI. Opt teste singure nu acoperă pragul general. [CI istoric pentru revizia 0c564e0](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/51599752547/job/159485337948) a raportat 699 de teste trecute în 39 de fișiere, inclusiv scenariul P35-TW13 prin HTTP și probele pe PostgreSQL. [CI pentru revizia instalată b1aa440](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/53340894109/job/165192925404) a trecut cu 733 de teste în 43 de fișiere. Reverificăm dovezile pe SHA-ul predat.

Statusul `neimplementat` indică o regulă generală pentru care lipsește încă mecanismul de aplicare. `De verificat` indică o regulă cu dovadă de colectat. `Aplicabil condiționat` indică o regulă care se activează dacă funcționalitatea respectivă intră în scopul aprobat.

## CI, predare și trasabilitate

| ID | Problema identificată la P10 | Regula P35 | Modalitate de verificare | Status inițial |
| --- | --- | --- | --- | --- |
| REQ-001 | Cele 66 de teste treceau local, iar GitHub Actions nu avea nicio rulare. | Minimum 10 teste relevante trec în GitHub Actions pentru commitul predat. | **CI** — verificăm SHA-ul commitului, rezultatul rulării și numărul testelor relevante care au trecut. | neimplementat |
| REQ-002 | Buildul, lintul și verificarea registrului nu erau executate în CI. | CI rulează la fiecare push și pentru fiecare Pull Request. Verifică instalarea din lockfile, `ledger-lint.py`, lintul, buildul și testele relevante, cu comenzile stabilite după alegerea stack-ului. Verificările obligatorii trebuie să treacă înainte de integrare. | **CI** — verificăm existența unei rulări atât la push, cât și pentru Pull Request, execuția fiecărui pas și propagarea eșecurilor. | neimplementat |
| REQ-003 | Documentația declara `OK` pentru fluxuri incomplete și descria o funcție demo absentă. Numărul de teste din README era depășit. | Fiecare `OK` din predare trimite la o dovadă pentru revizia predată. Preluăm numărul testelor din CI și indicăm explicit limitările și verificările rămase. | **Verificare manuală** — comparăm fiecare afirmație cu rezultatul CI, codul, demonstrația sau dovada de acceptare. | de verificat |
| REQ-004 | Raportul distingea verificările live în citire de fluxurile de scriere, verificate doar prin cod și teste locale. | La predare, asociem URL-ul de livrare cu commitul deployat, verificăm fluxurile live în citire și testăm scrierile într-un mediu de test. | **CI / verificare manuală** — probă pe URL, dovada reviziei deployate și rezultat pentru un flux de scriere în mediul de test, dacă există. | de verificat |
| REQ-005 | În istoricul ramurilor feature au intrat directoare `node_modules`. | Dependențele instalate și fișierele generate local rămân în afara Git, conform convențiilor stabilite pentru stack. | **CI** — verificăm lista fișierelor urmărite pentru căile generate. | neimplementat |
| REQ-006 | O decizie nu avea câmpul `Rejected`, iar alta cita o tabelă nefolosită în flux, deși verificatorul registrului trecea. | Verificăm atât structura registrului, cât și corespondența dintre afirmații, cod și teste. | **CI / verificare manuală** — rulăm `ledger-lint.py` și urmărim fiecare dovadă nouă până la implementare sau la testul relevant. | de verificat |
| REQ-007 | O parte semnificativă din commituri a fost concentrată în ultima zi, inclusiv editări cu mesaje generice. | Realizăm minimum 25 de commit-uri distribuite pe minimum 8 zile diferite. Înainte de fiecare commit, prezint modificările și aștept mesajul concis și descriptiv în română de la titulara proiectului. | **Verificare manuală** — examinăm difful înainte de commit și numărăm commit-urile și zilele distincte din istoricul predat. | de verificat |
| REQ-008 | Jurnalul AI descria cererea, livrarea și verificările, cu puține dovezi despre evaluarea critică proprie. | Titulara proiectului redactează personal minimum 10 intrări în `AI_LOG.md`. În fiecare consemnează ce a acceptat, schimbat sau respins din contribuțiile AI, cu motiv și verificare. | **Verificare manuală** — numărăm intrările și revizuim dacă reflectă contribuția proprie și rezultatul verificării. | de verificat |

## Date, reguli de business și integrări

| ID | Problema identificată la P10 | Regula P35 | Modalitate de verificare | Status inițial |
| --- | --- | --- | --- | --- |
| REQ-009 | Sursele erau descrise generic, iar observațiile de teren menționau concordanța fără rezultatul concret. | Inputul uman real este obligatoriu pentru P35. Consemnăm sursa exactă, metoda, momentul, rezultatul concret și decizia sau schimbarea rezultată. Pentru date externe, documentăm și condițiile de reutilizare și transformările aplicate. | **Verificare manuală** — confirmăm că există dovezi de input uman real și urmărim legătura lor cu deciziile sau datele folosite. | de verificat |
| REQ-010 | Date sintetice ajungeau în setul destinat utilizatorilor, iar data importului era afișată drept dată de verificare. | Separăm datele demo de cele publicabile. Păstrăm proveniența și, unde contează, valabilitatea și data verificării distincte de data importului. | **Test / CI** — verificăm că datele demo sunt excluse din configurația de producție și că reimportul păstrează data verificării. | aplicabil condiționat |
| REQ-011 | Ruta CSV folosită de interfață sărea duplicate exacte, dar trata incomplet suprapunerile și genera intervale pentru unele rânduri incomplete. | Un import valid este reproductibil. Căile de import aplică aceleași reguli, detectează conflictele și resping datele invalide cu un mesaj explicit. | **Test** — prin fluxul folosit în aplicație verificăm reimportul, suprapunerile, câmpurile lipsă și datele invalide, inclusiv starea rezultată după eșec. | aplicabil condiționat |
| REQ-012 | Geocodarea era testată separat, dar fluxul din aplicație nu o apela. | O integrare externă se consideră livrată când este conectată la fluxul folosit și comportamentul ei este observabil. | **Test** — pornim din fluxul aplicației și verificăm rezultatul, erorile furnizorului și, dacă sunt cerute, cache-ul și limitele de cereri. | aplicabil condiționat |
| REQ-013 | Motorul de status aplica altă ordine decât specificația atunci când două surse se contraziceau. | Pentru decizii cu reguli concurente, documentăm prioritatea aprobată și testăm cazurile în care regulile ar produce rezultate diferite. | **Test** — cazuri tabelare pentru conflicte și rezultatul așteptat, rulate în CI. | aplicabil condiționat |
| REQ-014 | Testul schimbării orei utiliza un program permanent, iar ora repetată din toamnă nu era acoperită. | Regulile dependente de timp folosesc momente fixe în teste și verifică limitele care schimbă rezultatul. Pentru orare locale, acoperim miezul nopții și ambele tranziții de oră. | **Test** — verificăm rezultatele înainte și după prag, inclusiv la trecerile relevante de fus sau oră. | aplicabil condiționat |
| REQ-015 | Alertele existau în aplicație, iar canalul push lipsea. | Dacă sunt cerute notificări, definim canalul și momentul de livrare în criteriile de acceptare. | **Test** — verificăm declanșarea și rezultatul observabil pe canalul aprobat. | aplicabil condiționat |
| REQ-016 | Testele API foloseau date simulate, iar migrările versionate erau în urma schemei. | P35 folosește obligatoriu o bază de date relațională și migrări versionate. Schema se poate reconstrui doar din migrări, iar cel puțin un flux critic folosește o bază de test reală. | **CI / test** — pornim o bază de date relațională goală, aplicăm migrările versionate și rulăm testul de integrare. | neimplementat |

## Securitate

| ID | Problema identificată la P10 | Regula P35 | Modalitate de verificare | Status inițial |
| --- | --- | --- | --- | --- |
| REQ-017 | Un fișier cu valori sensibile a intrat în istoricul Git. | Scanăm secretele înainte de integrare. Valorile sensibile se gestionează prin mecanismul de configurare al mediului. | **CI** — scanăm modificările din PR și verificăm că o detecție blochează integrarea. | neimplementat |
| REQ-018 | Serverul avea fallback pentru secretul JWT, iar seed-ul publica o credențială privilegiată demo. | Autentificarea este obligatorie în P35. Producția refuză pornirea fără configurarea obligatorie de autentificare. Credențialele privilegiate sunt injectate la rulare. | **Test / CI** — verificăm autentificarea cu date valide și respingerea datelor invalide, eșecul pornirii fără configurare și excluderea conturilor demo din configurația de producție. | neimplementat |
| REQ-019 | Același utilizator putea contribui repetat la pragul de aprobare prin două fluxuri. | Dacă există contribuții unice per utilizator, aplicăm unicitatea în stocare și actualizăm rezultatul atomic prin toate căile de scriere. | **Test** — aceeași contribuție repetată sau concurentă contează o singură dată. | aplicabil condiționat |
| REQ-020 | CORS era permisiv, iar rutele sensibile nu aveau limitare explicită. | API-ul și protecțiile de securitate sunt obligatorii în P35. Stabilim politica CORS, antetele HTTP și limitele rutelor sensibile potrivit operațiilor aprobate. | **Test** — verificăm antetele, o origine permisă, o origine nepermisă și răspunsul la depășirea limitei aprobate. | neimplementat |
| REQ-021 | API-ul accepta date insuficient validate, iar răspunsurile 500 expuneau mesaje interne. | Validarea datelor pe server este obligatorie pentru API-ul P35. Validăm tipurile, limitele și relațiile dintre câmpuri la intrarea în API. Clientul primește un mesaj sigur la eroare internă. | **Test** — trimitem date invalide direct la API și verificăm respingerea înainte de scriere. O eroare internă simulată trebuie să producă un răspuns generic. | neimplementat |
| REQ-022 | Auditul backend a raportat patru intrări de severitate ridicată în lanțul Prisma. | Scanăm dependențele din lockfile în CI. Constatările de severitate ridicată blochează integrarea până la remediere sau la aprobarea unei excepții motivate și cu termen. | **CI / verificare manuală** — verificăm raportul scanării și justificarea oricărei excepții. | neimplementat |

## Interfață și performanță

| ID | Problema identificată la P10 | Regula P35 | Modalitate de verificare | Status inițial |
| --- | --- | --- | --- | --- |
| REQ-023 | Instalarea PWA și fluxul offline erau descrise fără dovadă din browser. | Dacă PWA intră în scop, demonstrăm instalarea și comportamentul offline promis pe browserele țintă. | **Test / verificare manuală** — verificăm manifestul și resursele declarate, instalarea și redeschiderea offline după o vizită online. | aplicabil condiționat |
| REQ-024 | Lipseau capturile aplicației, iar contrastul și comportamentul mobil nu fuseseră evaluate vizual. | Urmăm [procedura vizuală aprobată](design/DESIGN.md). Verificăm fluxul critic pe mobil și cu tastatura și comparăm fiecare ecran modificat cu macheta aprobată, în ambele teme și la dimensiunile suportate. | **Test / verificare manuală** — verificăm navigarea cu tastatura, contrastul, stările cerute și capturile denumite după ecran, temă și dimensiune. | de verificat |
| REQ-025 | Pagina de bun venit adăuga un pas înaintea fluxului principal, iar buildul semnala un bundle inițial mare. | Măsurăm traseul principal după definirea scopului și stabilim un buget măsurabil pentru JavaScript după alegerea stack-ului. | **CI / verificare manuală** — comparăm dimensiunea bundle-ului cu bugetul aprobat și parcurgem traseul critic pe mobil. | de verificat |

## Matrice P35

**Clarificări academice din 17.12.2026.** Potrivit profesorului, cerințele obligatorii și twist-ul trebuie implementate integral și active implicit. Particularitățile NOR pot fi configurabile. Sursa acestor reguli este răspunsul profesorului, separat de interviul cu managera NOR. [Registrul Q-018](agents/OPEN-QUESTIONS.md) detaliază aplicarea, inclusiv permisiunea de a folosi adresa facultății pentru Brevo și restricția de a trimite exclusiv către adrese de test.

Surse: Catalog Web Avansat, Anul 3, pp. 3–11 și fișa P35 pp. 99–101. Laboratorul 2, pp. 12–17 și 20–21. [Dovezi pentru revizia instalată](DEPLOY.md#pr-29-și-30--integrare-și-deploy-final--24-decembrie-2026).

TODO indică lipsa implementării sau a dovezii. PARTIAL indică acoperire incompletă. OK cere fișier și linie, test identificabil și verificarea fluxului conectat la API, interfață și live unde se aplică. Coloana finală indică o probă de executat, cu excepția rezultatelor legate explicit de o rulare. Înlocuiește pașii cu dovezi la verificare. Testele propuse nu se numără ca trecute.

[Dovada PR #28](DEPLOY.md#pr-28--randarea-interfețelor-operaționale) consemnează
randarea MANAGER și MEMBER confirmată manual pe live de titulară. Acceptarea
vizuală finală și demonstrațiile de business sunt deschise.

[Dovada deploy-ului PR #29 și #30](DEPLOY.md#pr-29-și-30--integrare-și-deploy-final--24-decembrie-2026)
leagă revizia `0c564e03ec49df7cacdb34c5e9f00b87faf75f05` de imaginea GHCR,
cele trei migrări și smoke testele 5/5 pe Lightsail. Verificarea de deploy
nu închide probele funcționale, demonstrațiile din interfețe sau validarea
cu datele reale și feedbackul managerului.

### Dovezi locale INSTRUCTOR · 31 decembrie 2026

Titulara a acceptat interfața din `2fbadb9`. Vitest a raportat 712 teste trecute
în 40 de fișiere pe PostgreSQL 16 izolat. Chromium a verificat agenda, prezențele,
închiderea, raportul lunar, izolarea și schimbarea rolului. Capturile acoperă
ambele teme la 320 × 720, 390 × 844 și 1440 × 900. [Probă Chromium](../scripts/check-instructor-ui.js)
și [registru de design](design/registry.yaml#L150).

Buildul complet Docker a produs imaginea locală cu digest
`sha256:f514aeec77db17c63569a552dccafd357ad51e9cade4d0ebd4b9fc1a93e7e110`.
`/health` și `/login` au răspuns HTTP 200. Bundle-ul servit de container a fost
identic cu buildul React testat. Rezultatele se referă la verificări locale.

Agenda proprie consumă C-034, prezențele și închiderea C-035, iar raportul lunar
propriu C-024. Până la etapa Conturi și personal, C-035 returnează `null` pentru
nume și prenume, iar lista afișează „Nume indisponibil”. Validarea remunerației
pe o lună reală rămâne în Q-017.

### Dovezi locale RECEPTIONIST · 31 decembrie 2026

| Cerințe | Cod și contract | Test și dovadă |
|---|---|---|
| F01, F08, F09, T08 | [Orar și operațiuni React](../src/receptionist/ReceptionistSchedule.jsx), [identificare și opțiuni C-036](../server/reservations.js), [orar C-038](../server/schedule.js) | [Scope și căutare exactă](../test/schedule.api.test.js), [opțiuni, rezervări și anulări](../test/reservations.api.test.js), [flux Chromium](../scripts/check-receptionist-ui.js). |
| F07, T07, T08 | [Dialogul QR](../src/receptionist/ReceptionistQr.jsx), [prezențe C-039](../server/attendance.js) | [Eligibilitate, termen și duplicate](../test/attendance.api.test.js), [decodare jsQR cu cadre video simulate, introducerea simulată a codului în câmpul pentru scaner USB, refuz și eliberarea fluxului video](../scripts/check-receptionist-ui.js). [Probă manuală locală cu telefonul și camera fizică](#probă-manuală-locală-qr). |
| F02–F06, F12–F13, F15–F17 | [Catalog și fișă comercială React](../src/receptionist/ReceptionistMembers.jsx), [încasare versionată C-040](../server/single-session.js) | [Titular, versiune, concurență, chitanță și idempotență](../test/payment-completion.api.test.js), [înghețări și conversii](../test/reservations.api.test.js), [vizibilitate financiară](../test/financial-visibility.api.test.js), [flux Chromium](../scripts/check-receptionist-ui.js). |

Vitest a raportat 716 teste trecute în 40 de fișiere pe PostgreSQL 16 izolat.
Chromium a trecut la 320 × 720, 390 × 844 și 1440 × 900 în temele light și
dark. [Registrul capturilor](design/registry.yaml). Buildul complet Docker a
inclus bundle-ul decodorului încărcat la cerere. Imaginea de verificare a
răspuns cu HTTP 200 la `/health` și `/login` local. Auditul npm păstrează cele
două constatări moderate preexistente. C-039 afișează „Nume indisponibil”
până când etapa Conturi și personal furnizează datele din profil.

#### Regresii după review-ul PR #35

- **F08/F09/T08** · [Anulare versionată C-040](../server/reservations.js) și
  [alegerea înregistrării la recepție](../src/receptionist/ReceptionistSchedule.jsx).
  [Testele PostgreSQL](../test/payment-completion.api.test.js) acoperă încasarea
  și anularea concurentă în ambele ordini, pragul de 24 de ore și refuzul
  unei versiuni folosite la altă rezervare. [Chromium](../scripts/check-receptionist-ui.js)
  acoperă alegerea, reîncărcarea și reconfirmarea după conflict.
- **F02–F06/F15–F17** · [Reluarea activării cu încasare](../src/manager/ManagerData.jsx)
  păstrează cheia și cererea în memoria spațiului de lucru. La un rezultat
  ambiguu, operatorul reverifică aceeași înregistrare. Reîncărcarea completă
  sau ieșirea din sesiune șterge această memorie. Operatorul trebuie atunci
  să consulte istoricul și chitanța înainte de o nouă activare.
  [Chromium](../scripts/check-receptionist-ui.js) livrează un răspuns `201`
  incomplet după persistare și verifică existența unui singur abonament și
  unei singure încasări. Același script verifică în [simulările comerciale](../src/receptionist/ReceptionistMembers.jsx)
  intervalele de înghețare anulate și efectele asupra creditelor înainte de acord.
- **F07/T07** · [Dialogul QR](../src/receptionist/ReceptionistQr.jsx) eliberează
  camera întreruptă și readuce focusul în câmpul USB după un refuz.
  [Chromium](../scripts/check-receptionist-ui.js) simulează aceste stări.
  Proba fizică anterioară este consemnată mai jos.

La 1 ianuarie 2027, suita pe PostgreSQL 16 izolat a raportat 719 teste
trecute în 40 de fișiere. Chromium a trecut în ambele teme la 320×720,
390×844 și 1440×900. [Registrul](design/registry.yaml) include 20 de capturi
ale dialogurilor remediate. Buildul Docker complet a trecut, iar imaginea
locală a răspuns HTTP 200 la `/health` și `/login`.

#### Livrare RECEPTIONIST · 1 ianuarie 2027

[PR #35 și dovezile de deploy](DEPLOY.md#pr-35--integrare-și-deploy-receptionist--1-ianuarie-2027)
consemnează revizia instalată pe Lightsail, CI cu 719 teste și 5/5 smoke
tests. URL-ul public servește bundle-ul RECEPTIONIST verificat în Chromium.
La 1 ianuarie 2027, titulara a confirmat contul sintetic cu rol exclusiv
RECEPTIONIST, autentificarea, navigarea Orar, Membri și Catalog și afișarea
în ambele teme. După [backupul verificat și popularea atomică](DEPLOY.md#catalogul-live),
citirea de după commit a confirmat două servicii de câte 50 de minute,
opt oferte NOR, 12 academice, 10 planuri activabile, patru oferte punctuale
și șase pachete off-peak neconfigurate. API-ul public a confirmat cele opt
oferte NOR, iar titulara a verificat afișarea produselor academice în
MANAGER. Rămân verificarea catalogului populat în RECEPTIONIST și
verificarea contextuală în MEMBER, alături de configurarea ferestrelor
off-peak. Proba fizică QR a fost efectuată local cu camera, iar intrarea
prin câmpul USB a fost simulată. DOD01 rămâne parțial până la demonstrația
integrală pe date reale.

#### Probă manuală locală QR

La 31 decembrie 2026, titulara a acceptat vizual interfața RECEPTIONIST
și a confirmat proba pe aplicația locală conectată la API și PostgreSQL.
Membrul a afișat cardul digital pe telefon, iar recepția l-a citit în browser
cu camera fizică. Aplicația a afișat „Prezența a fost înregistrată”, iar
participantul a primit starea „Prezent”. Cardul păstrează valabilitatea de
60 de secunde. Pentru DOD01 rămâne demonstrația integrală pe URL-ul public,
cu orarul și abonamentele reale.

### Conturi și personal · verificare locală

| Cerință aprobată | Cod | Dovadă locală |
|---|---|---|
| C-004 și C-042 · verificare, retrimitere și recuperare | [Rute](../server/accounts.js) · [Fluxuri React](../src/accounts/PublicAccounts.jsx) | [HTTP și PostgreSQL](../test/accounts.api.test.js) verifică duplicate concurente, răspuns neutru, mod demonstrativ, expirare, consum unic și invalidarea sesiunilor. |
| C-041 și C-039 · profil, rolul MEMBER și numele participanților | [Profil](../src/accounts/Profile.jsx) · [Prezențe](../server/attendance.js) | Proba HTTP verifică numele pentru instructorul desemnat și forma neschimbată pentru MANAGER. [Chromium](../scripts/check-accounts-ui.js) exercită profilul și activarea MEMBER. |
| C-043 · invitații, personal și ultimul manager | [Personal](../server/staff.js) · [Interfață](../src/manager/ManagerStaff.jsx) | [HTTP și PostgreSQL](../test/accounts.api.test.js) verifică acceptarea, reemiterea, revocarea, concurența, protecția propriului cont inclusiv cu UUID în majuscule și păstrarea claselor și rezervărilor. |
| C-044 · e-mail autorizat și deduplicare | [Transport](../server/account-mail.js) · [Job](../server/account-notifications.js) | [Transport simulat](../test/account-mail.test.js) și [job concurent](../test/accounts.api.test.js). |
| Compatibilitate cu datele existente | [Migrare](../prisma/migrations/20270101000000_accounts_and_staff/migration.sql) | [Migrare pe schemă populată](../test/accounts-migration.integration.test.js) păstrează granturile și sesiunile anterioare. |
| Capturi pentru ecranele aprobate | [Registrul ecranelor](design/registry.yaml) | [Chromium](../scripts/check-accounts-ui.js), teme light și dark, 320 × 720 și 1440 × 900. |

În timpul remedierilor, suita locală pe PostgreSQL 16.9 a trecut
733 de teste în 43 de fișiere. După ultimele ajustări de interfață, au
trecut cele 13 teste țintite pentru conturi și e-mail. Regresia PostgreSQL
acoperă expirarea invitației în așteptarea blocării contului și revenirea
tranzacției fără atribuirea rolului. Proba notificărilor pornește joburile
reale de promovare și expirare și verifică primirea prin transportul simulat,
filtrarea destinatarilor și deduplicarea persistentă. Chromium verifică
schimbarea fragmentului în același tab, revenirea cu tastatura la crearea
contului și identificarea destinatarului în confirmări, inclusiv revenirea
focusului la închiderea dialogurilor. [Capturile machetelor și ale
implementării](design/registry.yaml) sunt înregistrate pentru ambele teme și
dimensiuni. [Proba Brevo independentă](DEPLOY.md#probă-brevo--1-ianuarie-2027)
confirmă livrarea furnizorului.

### Conturi și personal · validare manuală pe live

Titulara a confirmat probele de mai jos la 02.01.2027, pe revizia `b1aa440`
din PR #37. [Deploy și dovezi de livrare](DEPLOY.md#pr-37--conturi-și-personal--brevo--2-ianuarie-2027)

| Cerință | Dovadă pe live |
|---|---|
| C-004 · înregistrare și verificarea adresei | Mesaj livrat la 21:08, adresă confirmată și autentificare ca membru. Retrimiterea solicitată pentru contul deja confirmat a avut răspuns neutru și zero livrări suplimentare. |
| C-042 · recuperarea parolei | Mesaj livrat la 21:12 și autentificare cu parola nouă. |
| C-043 · invitație către un cont existent | Mesaj livrat la 21:14. Altui cont i s-a cerut schimbarea identității. Contul invitat a acceptat rolul Instructor și a comutat între Membru și Instructor. Protecția ultimului manager și concurența au dovezi locale. |
| C-041 și interfețele afectate | Verificare vizuală acceptată pentru înregistrare, recuperarea parolei, Personal, Profil, dialogurile administrative și interfața MEMBER, inclusiv cardul digital, notificările și documentele. |
| C-044 · livrare controlată | Cele trei mesaje au starea Delivered în Brevo Transactional Logs. Producția folosește un singur inbox de test autorizat și modul demonstrativ. Livrarea automată pentru promovare și expirare rămâne de verificat pe live. |

### Cerințe funcționale · catalog p. 100

| ID | Cerință | Status | Cod (fișier:linie) | Test (nume) | Dovadă live sau pas de verificare |
|---|---|---|---|---|---|
| P35-F01 | Membru, instructor, recepție și manager cu acces distinct | PARTIAL | server/authorization.js | test/authorization.test.js, test/app.test.js | Selecția, schimbarea și revocarea sunt testate și în Chromium prin scripts/check-auth-ui.js. Izolarea INSTRUCTOR a trecut local prin HTTP și Chromium. C-043 verifică local permisiunile de personal și protecția MANAGER. [Pe live](#conturi-și-personal--validare-manuală-pe-live), un cont existent a acceptat rolul Instructor și a comutat între Membru și Instructor. Demonstrația completă a permisiunilor rămâne deschisă. |
| P35-F02 | Abonament lunar nelimitat | PARTIAL | server/subscriptions.js:127 | keeps academic unlimited and ten-credit expiries independent | Consultă drepturile pe o lună reală. |
| P35-F03 | Pachet de 10 ședințe cu expirare | PARTIAL | server/session-credits.js:6 | integrates both policies, ten frozen days, manual choice and independent expiry | Verifică în interfață și live soldul după rezervare. |
| P35-F04 | Acces off-peak | PARTIAL | server/commercial-catalog.js, server/reservations.js, server/attendance.js | [Eligibilitate și scanare HTTP](../test/attendance.api.test.js) | Rezervarea verifică întreaga clasă. Check-in-ul verifică și momentul scanării. Rămâne demonstrația de pe telefon. |
| P35-F05 | Prețuri și reguli de înghețare și upgrade per plan | PARTIAL | scripts/seed-catalog.js, server/conversions.js | [Conversii API](../test/conversions.api.test.js) și [catalog comercial](../test/commercial-catalog.api.test.js) | Tarifele, proveniența ofertelor, eligibilitatea, înghețările și regulile de upgrade sunt acoperite la nivel API. |
| P35-F06 | Abonamente active și istoric pentru membru | PARTIAL | server/session-credits.js:14 | reads purchased credits without reconstructing operations and protects staff metadata | C-007 și C-010 verificate local. Rămâne interfața. |
| P35-F07 | Card digital QR și check-in prin scanare la intrare | PARTIAL | server/attendance.js | [Card și scanare concurentă](../test/attendance.api.test.js) | API-ul verifică rezervarea și drepturile la scanare. [Proba cu telefonul și camera fizică a trecut local](#probă-manuală-locală-qr). Rămâne demonstrația pe URL-ul public. |
| P35-F08 | Clase recurente cu instructor, sală și capacitate | PARTIAL | server/schedule.js, prisma/schema.prisma | [Calendar](../test/schedule.api.test.js), [înlocuirea instructorului și notificarea](../test/attendance.api.test.js) | Agenda INSTRUCTOR afișează doar clasele proprii, cu serviciu și sală. Accesul după realocare este verificat prin API. Rămâne demonstrația cu orarul real. |
| P35-F09 | Rezervări și anulări conform politicii | PARTIAL | server/reservations.js, server/schedule.js | [Testele API de rezervare și anulare](../test/reservations.api.test.js) | Rezervări persistente, verificarea capacității și a drepturilor, restituire la pragul D-034 și audit al operatorului. Fluxul MEMBER este implementat în PR #28. E-mailul opțional către test este verificat cu transport simulat. Rămâne demonstrația live. |
| P35-F10 | Lista de așteptare și promovarea automată | PARTIAL | server/waitlist.js, server/index.js | [Job și promovare FIFO](../test/waitlist.api.test.js) | Înscriere, retragere, promovare automată, prioritate pentru persoanele eligibile și serializare cu rezervările directe. Fluxul MEMBER este implementat în PR #28. [E-mailul de promovare este acoperit cu transport simulat](../test/accounts.api.test.js). Rămâne demonstrația live. |
| P35-F11 | Termen de confirmare a promovării | PARTIAL | server/waitlist.js | [Pragurile termenului adaptiv](../test/waitlist.test.js) | Termen acceptat până la începutul clasei și persistat. Termenul este afișat în fluxul MEMBER din PR #28. Rămâne demonstrația live. |
| P35-F12 | Înghețare pe interval cu prelungirea expirării | PARTIAL | server/freezes.js:70, server/app.js:246 | reports the current freeze through C-007 and preserves the original expiry | C-008 și C-009 verificate local. Rămân interfața și demonstrația live. |
| P35-F13 | Upgrade și downgrade în cursul perioadei cu pro-rata | PARTIAL | server/conversions.js, server/conversion-pricing.js | [Conversii API](../test/conversions.api.test.js) și [P35-TW13](../test/financial-adjustments.api.test.js) | Ambele sensuri și diferențele de plată sunt acoperite în CI. Deploy-ul Etapei 4 este confirmat; istoricul financiar a răspuns HTTP 200, dar istoricul conversiilor și demonstrația live nu au putut fi verificate deoarece membrii existenți nu aveau abonamente. UI rămâne. |
| P35-F14 | Penalizare configurabilă la neprezentare | PARTIAL | server/no-shows.js, server/attendance.js | [Închidere, restricție și corecții](../test/attendance.api.test.js) | Implicit trei neprezentări în 30 de zile restricționează rezervările și înscrierile noi pentru șapte zile. Nu există debit suplimentar. Închiderea prezențelor din interfața INSTRUCTOR a trecut local. Rămâne demonstrația live. |
| P35-F15 | Încasări manuale conform D-011 | PARTIAL | server/collections.js, server/single-session.js | [Plată integrală și confirmare](../test/payment-completion.api.test.js) | Plata și achiziția nouă se confirmă atomic. Cererea punctuală așteaptă plata integrală. C-014 păstrează încasarea integrală a diferenței pozitive. Rămâne proba operațională. |
| P35-F16 | Factură sau chitanță PDF | PARTIAL | server/payment-documents.js | [Chitanță și acces](../test/payment-completion.api.test.js) | PDF academic pentru fiecare încasare confirmată. Rămâne demonstrația din interfața operațională. |
| P35-F17 | Evidența restanțelor | PARTIAL | server/regularizations.js, server/financial-history.js | [Regularizări și solduri](../test/payment-completion.api.test.js) | Proiecția separă creanțele, obligațiile studioului, incidentele și deficitul. Plățile parțiale reduc suma rămasă, fără o scadență dedusă. |
| P35-F18 | Remindere de expirare | PARTIAL | server/expiry-reminders.js | [Praguri, deduplicare și prelungire](../test/studio-reports.api.test.js) | Jobul persistă notificările interne la 09:00 pentru pragurile 7/3/1. Integrarea Brevo pentru remindere este [verificată local cu transport simulat și deduplicare persistentă](../test/accounts.api.test.js). Rămâne verificarea livrării automate pe live. |
| P35-F19 | Plata automată a instructorilor după clasele ținute și participanții prezenți | PARTIAL | server/studio-reports.js | [Ambele metode și anularea târzie](../test/studio-reports.api.test.js) | Metoda implicită este per participant prezent. Politica orară folosește minutele efective. Rămâne validarea unei luni reale. |
| P35-F20 | Raport lunar per instructor | PARTIAL | server/studio-reports.js, src/instructor/InstructorPay.jsx | [Raport, versiuni de tarif și acces](../test/studio-reports.api.test.js) | Raportul propriu INSTRUCTOR a trecut local în Chromium. Rămâne comparația cu calculul manual al managerului. |
| P35-F21 | Ocupare pe clasă și oră | PARTIAL | [C-024](../server/studio-reports.js#L176), [raportul MANAGER](../src/manager/ManagerStudio.jsx#L92) | [Ocupare ponderată și stări HTTP](../test/studio-reports.api.test.js), [raport Chromium](../scripts/check-manager-occupancy.js) | Verificat în previzualizarea locală cu API și date de test: 14 clase și 9 agregate orare pentru decembrie 2026. Testele disting prezența neconfirmată de zero prezențe confirmate și verifică asocierea claselor simultane după ID. Rămâne verificarea live. |
| P35-F22 | Retenție lunară | PARTIAL | server/studio-reports.js | [Cohortă și reveniri](../test/studio-reports.api.test.js) | API-ul numără membri unici din prezențele confirmate ale celor două luni. Cohorta goală are rezultat indisponibil. |
| P35-F23 | Abonamente care expiră | PARTIAL | server/expiry-reminders.js, server/subscriptions.js | [Raport și expirare efectivă](../test/studio-reports.api.test.js) | Orizont inițial de 30 zile, modificabil în cerere. Rămâne demonstrația. |

### Cerințe tehnice · catalog p. 100

| ID | Cerință | Status | Cod (fișier:linie) | Test (nume) | Dovadă live sau pas de verificare |
|---|---|---|---|---|---|
| P35-T01 | Bani în întregi sau decimal pentru pro-rata și plata instructorilor | PARTIAL | server/conversion-pricing.js, server/studio-reports.js | [Pro-rata](../test/conversion-pricing.test.js), [plata orară](../test/studio-reports.api.test.js) | Pro-rata și remunerația folosesc aritmetică exactă și rotunjire la ban. Rămâne validarea remunerației pe o lună reală. |
| P35-T02 | Teste de rotunjire și luni de 28 și 31 de zile | TODO | — | [Teste existente](../test/conversion-pricing.test.js) | Testele există; reconcilierea documentară cu exemplele originale și rezultatele așteptate rămâne de făcut. Nu este declarată îndeplinită doar pe baza existenței testelor. |
| P35-T03 | Regulă recurentă cu excepții | PARTIAL | server/schedule.js, prisma/schema.prisma | [Excepții și editarea seriei](../test/schedule.api.test.js) | Testele API verifică păstrarea unei excepții la editarea seriei și anularea unei apariții. Rămân proba dedicată înlocuirii instructorului și demonstrația în interfață. |
| P35-T04 | Instanțe materializate pentru rezervări | PARTIAL | prisma/schema.prisma, server/schedule.js | [Calendar API](../test/schedule.api.test.js), [Rezervări API](../test/reservations.api.test.js) | Rezervarea referă apariția concretă. Rămâne proba din interfață pe revizia de predare. |
| P35-T05 | Promovare prin job | PARTIAL | server/index.js, server/waitlist.js | automatically advances the queue after an expired offer and preserves its history | Jobul real execută promovarea și expirarea în PostgreSQL izolat. Rămâne verificarea pe live. |
| P35-T06 | Termen de confirmare persistat | PARTIAL | prisma/schema.prisma, server/waitlist.js | limits configuration to managers and preserves the deadline of an existing offer | Termenul rămâne identic la o nouă rulare a jobului și la schimbarea configurației. Rămâne verificarea pe live. |
| P35-T07 | QR semnat | PARTIAL | server/attendance.js | [Semnătură, expirare și roluri](../test/attendance.api.test.js) | API-ul verifică semnătura și expirarea. [Scanarea cardului de pe telefon a trecut local](#probă-manuală-locală-qr). |
| P35-T08 | Validare pe server a abonamentului activ și ferestrei off-peak | PARTIAL | server/subscription-selection.js, server/reservations.js, server/attendance.js | [Rezervare și scanare off-peak](../test/attendance.api.test.js) | Serverul verifică dreptul și fereastra cumpărată la rezervare și la check-in. Rămâne demonstrația în interfață. |

### Twist · catalog p. 101

| ID | Cerință | Status | Cod (fișier:linie) | Test (nume) | Dovadă live sau pas de verificare |
|---|---|---|---|---|---|
| P35-TW01 | Expirare corectă la orice dată după înghețări | PARTIAL | server/subscriptions.js, server/freezes.js | [Scenariul API P35-TW13](../test/financial-adjustments.api.test.js) | Înghețarea [23 martie, 2 aprilie) extinde expirarea de la 19 la 29 aprilie. |
| P35-TW02 | Respingerea înghețărilor suprapuse | PARTIAL | server/subscriptions.js:27, server/freezes.js:70 | serializes competing writes (%j) with a single winner | Suprapunerile pe același abonament sunt respinse. Pe abonamente diferite zilele se adună. Repetă în CI. |
| P35-TW03 | Maximum N zile pe an | PARTIAL | server/subscriptions.js:46, server/freezes.js:70 | serializes competing writes on different plans and rejects the second over budget | N = 30 pe membru și an. Teste locale pentru repartizare, concurență și derogare anuală independentă. Dacă se încalcă și M, ambele autorizări sunt obligatorii. Confirmă în CI. |
| P35-TW04 | Minimum M zile pe înghețare | PARTIAL | server/subscriptions.js:62 | enforces four days, adjacency, overlap and the purchased eligibility snapshot | M = 4 implicit. Pentru 1–3 zile, doar managerul cu justificare și autorizare explicită. Audit și idempotență verificate local în test/subscriptions.api.test.js. Confirmă în CI. |
| P35-TW05 | Retroactiv doar pentru manager cu motiv | PARTIAL | server/subscriptions.js:77, server/freezes.js:70 | requires separate authority for retrospective dates and excess days | Retroactivitatea necesită manager și justificare. Depășirea N necesită și opțiunea explicită. De demonstrat live. |
| P35-TW06 | Upgrade în cursul unui abonament înghețat | PARTIAL | server/conversions.js | [Scenariul API P35-TW13](../test/financial-adjustments.api.test.js) | În timpul suspendării simularea indică SUBSCRIPTION_FROZEN conform D-048. Conversia după suspendare trece și expiră exclusiv la 8 mai. Interpretarea enunțului rămâne în Q-019. |
| P35-TW07 | Suma pro-rata corectă la orice dată | PARTIAL | server/conversion-pricing.js, server/conversions.js, server/contract-reconstruction.js | [TW13 prin HTTP](../test/attendance.api.test.js) și [teste de precizie](../test/conversion-pricing.test.js) | Trecerea de la pachetul de patru la Unlimited cere 697,50 RON. Prezența Unlimited dovedește o singură zi de acces. Rămâne demonstrația live. |
| P35-TW08 | Abonament lunar și pachet separat de 10 ședințe simultan | PARTIAL | server/subscriptions.js | [Scenariul API P35-TW13](../test/financial-adjustments.api.test.js) | Abonamentul de patru ședințe și pachetul de zece sunt activate și încasate separat. La upgrade apar două lanțuri financiare independente, 967,50 RON și 620 RON. |
| P35-TW09 | Soldul ședințelor și expirarea independentă a pachetului | PARTIAL | server/session-credits.js | [Scenariul API P35-TW13](../test/financial-adjustments.api.test.js) | Pachetul are opt ședințe la expirarea exclusivă din 7 mai. Unlimited rămâne activ până la expirarea exclusivă din 8 mai. |
| P35-TW10 | Ordinea de consum stabilită de studio | PARTIAL | server/reservations.js, server/subscription-selection.js, server/session-credits.js | [TW13 prin HTTP](../test/attendance.api.test.js) | Proba folosește instanțe și rezervări reale pentru ambele politici și alegerea manuală. Rămâne demonstrația live. |
| P35-TW11 | Plata pe baza prezenților, distinct de rezervări | PARTIAL | server/studio-reports.js | [Rezervat, prezent și lipsă](../test/studio-reports.api.test.js) | Ambele metode sunt disponibile, iar cea după prezenți este implicită. Rămâne comparația pe date reale. |
| P35-TW12 | Plata clasei anulate târziu | PARTIAL | server/studio-reports.js | [Sub prag și exact la prag](../test/studio-reports.api.test.js) | Raportul include compensația fixă configurată aplicabilă anulării târzii de studio. Rămâne demonstrația. |
| P35-TW13 | Scenariu combinat cu înghețare de 10 zile, upgrade și pachet separat | PARTIAL | server/freezes.js, server/conversions.js, server/reservations.js, server/attendance.js | [TW13 prin HTTP și PostgreSQL](../test/attendance.api.test.js) | Proba verifică înghețarea, upgrade-ul încasat, soldul și expirarea independente, ambele priorități și accesul dovedit. Demonstrația live rămâne deschisă, la fel Q-019. |

#### Exemplul academic de 200 RON pe 30 de zile

Acest exemplu folosește datele sintetice din enunț. O înghețare în [ziua 5, ziua 15) lasă la începutul zilei 20 nouă zile active consumate și 21 rămase, în valoare de 140 RON (200 × 21 / 30).

| Situație conform D-041–D-044 | Valoare acordată la tariful nou | Diferență de plată | Expirare exclusivă |
|---|---:|---:|---|
| Prima conversie, cu resetarea disponibilă | 300 RON | 160 RON | Ziua 50 |
| Conversie pe un lanț cu resetarea consumată | 210 RON | 70 RON | Ziua 41 |

Ambele calcule sunt exercitate în [testele motorului de valabilitate și preț](../test/conversion-validity.test.js). [Q-019](agents/questions/conversii.md#q-019--ce-convenție-de-durată-și-ce-demonstrație-a-upgrade-ului-lunar-așteaptă-evaluatorul) rămâne deschisă pentru confirmarea convenției așteptate de profesor.

### Input uman și variabile · catalog pp. 99–101

| ID | Cerință | Status | Cod (fișier:linie) | Test (nume) | Dovadă live sau pas de verificare |
|---|---|---|---|---|---|
| P35-I01 | Interviu cu managerul și cu un instructor, inclusiv dificultățile sistemului actual | PARTIAL | — | — | [Interviu deschis](../INTERVIEW.md), acord, date și dificultăți. B. M. confirmă ambele roluri în răspunsul 3. |
| P35-I02 | Orar și planuri reale ale studioului | PARTIAL | — | — | [Oferta și disponibilitatea](../PLANS.md) din 4–17 ianuarie 2027. Orarul complet și capacitatea rămân în Q-011. |
| P35-I03 | Reguli reale pentru înghețări, absențe, ordinea consumului și plata instructorilor | PARTIAL | — | — | [Cazuri de calcul](../PLANS.md) și [răspunsurile 1, 2, 4 și 5](../INTERVIEW.md). Separă practicile studioului (Q-013, Q-014) de clarificările academice (Q-018). |

### Definition of Done · catalog p. 101

| ID | Cerință | Status | Cod (fișier:linie) | Test (nume) | Dovadă live sau pas de verificare |
|---|---|---|---|---|---|
| P35-DOD01 | Orar și abonamente reale live, rezervare și check-in QR de pe telefon | PARTIAL | src/receptionist/ReceptionistQr.jsx, server/attendance.js | [Probă manuală locală](#probă-manuală-locală-qr) | Catalogul este populat live. Check-in-ul fizic cu camera a trecut local. Rămâne fluxul integral pe URL-ul public, cu orarul și abonamentele reale. |
| P35-DOD02 | Cel puțin 8 teste pro-rata și înghețări, inclusiv suprapuneri respinse și lună de 28 zile | PARTIAL | test/conversion-pricing.test.js, test/conversion-validity.test.js | Luni de 28 și 31 de zile, rotunjiri și respingerea suprapunerilor | Pragul este demonstrat în CI pe 8d2c23f. Reconfirmă pe SHA-ul predat. |
| P35-DOD03 | Promovare automată cu termen | PARTIAL | server/waitlist.js | withdraws an offer, then promotes the next member even one minute before class | Dovadă cu timp simulat și bază PostgreSQL; rămâne demonstrația live. |
| P35-DOD04 | Plata unei luni reale coincide cu calculul manual al managerului sau diferența este explicată | TODO | — | — | Atașează comparația verificabilă. |
| P35-DOD05 | Validarea regulilor de către manager | TODO | — | — | Înregistrează feedbackul după demo în INTERVIEW.md. |

### Cerințe comune și predare · catalog pp. 3–11

| ID | Cerință | Status | Cod (fișier:linie) | Test (nume) | Dovadă live sau pas de verificare |
|---|---|---|---|---|---|
| P35-G01 | Setup Graffino și registru valid | PARTIAL | AGENTS.md:1 | ledger-lint.py | Rulează ledger-lint pe revizia predată. |
| P35-G02 | API documentat, exemple și contracte C- | PARTIAL | server/app.js:60 | checks a live PostgreSQL connection | Verifică [API.md](../API.md) după fiecare rută nouă. |
| P35-G03 | PostgreSQL, migrări și minimum 6 tabele relaționate | PARTIAL | prisma/schema.prisma:9 | migrates the seven P35 tables with their foreign keys | Testele verifică relațiile inițiale și trecerea peste date existente. Cele trei migrări ale PR #29 și #30 sunt confirmate în [logul Lightsail](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/51599752547/job/159486739360). Migrarea conturilor și a personalului este confirmată în [deploy-ul PR #37](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/53340894109/job/165193877546). |
| P35-G04 | Seed real cu anonimizare după caz | PARTIAL | scripts/seed-catalog.js:12 | loads the eight NOR prices once and preserves subsequent edits | Populare NOR și catalog academic confirmate live. API-ul public livrează cele opt oferte NOR. Rămâne orarul real. |
| P35-G05 | Compose local pentru aplicație și servicii | PARTIAL | compose.yaml:1 | checks a live PostgreSQL connection | docker compose up --build --wait, apoi GET /health pe localhost. Reverifică pe revizia de predare. |
| P35-G06 | Sesiuni, parole protejate, minimum două roluri distincte aplicate pe server | PARTIAL | server/credentials.js, server/app.js | test/credentials.test.js, test/app.test.js | Argon2id, migrare scrypt, rol activ, 401/403 și logout verificate local. Rutele operaționale verifică rolul activ. Pe live au trecut sesiunile celor două conturi tehnice și [autentificarea cu parola resetată și comutarea Membru–Instructor](#conturi-și-personal--validare-manuală-pe-live). Rămâne demonstrația completă a permisiunilor în fluxurile operaționale. |
| P35-G07 | Validare pe server, erori utile, protecții SQL injection și XSS | PARTIAL | server/app.js:50 | validates input on the server | Demonstrează pe toate fluxurile și verifică auditul și secretele. |
| P35-G08 | Minimum 10 teste unitare și de integrare relevante, CI și ledger lint la fiecare push | PARTIAL | .github/workflows/ci.yml | 43 de fișiere de test, 733 de teste trecute și ledger-lint | [CI pe revizia instalată b1aa440](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/53340894109/job/165192925404). Reconfirmă pe SHA-ul predat. |
| P35-G09 | Minimum 4 teste de business sau twist | PARTIAL | server/freezes.js:70 | serializes competing writes (%j) with a single winner | Verifică acoperirea prin DOD02. |
| P35-G10 | Deploy stabil HTTPS, automat la integrare și demonstrație live | PARTIAL | server/app.js:60 | checks a live PostgreSQL connection | [Deploy b1aa440 și smoke 5/5](DEPLOY.md#pr-37--conturi-și-personal--brevo--2-ianuarie-2027). Rămâne demonstrația la susținere. |
| P35-G11 | Repo public creat prin gh, minimum 25 de commituri pe 8 zile | PARTIAL | — | — | Verifică istoricul real. La 75ddcfa există 19 commituri pe 3 zile. |
| P35-G12 | README cu scope, variabile, pornire în 5 minute, .env.example, diagramă și limitări | PARTIAL | README.md:1 | — | Completează datele reale și verifică din clonă curată. |
| P35-G13 | Minimum 8 decizii aprobate și arhitectură actualizată | PARTIAL | docs/agents/DECISIONS.md:1 | ledger-lint.py | Verifică registrul și o decizie bazată pe interviu. |
| P35-G14 | Minimum 10 intrări personale în jurnalul AI | TODO | — | — | Verificare exclusiv de către titulară. |
| P35-G15 | Responsive, contrast, etichete și tastatură | PARTIAL | src/main.jsx, src/login.css | scripts/check-auth-ui.js | Capturi locale în docs/design/screens, în ambele teme la 320 × 720 și 1440 × 900. Verificarea integrală a contrastului rămâne deschisă. |
| P35-G16 | Secrete exclusiv în mediu, fără .env în istoric | PARTIAL | .github/workflows/ci.yml | Gitleaks pe cele 25 de commit-uri față de origin/main și npm audit în CI | Scanarea locală echivalentă nu a găsit secrete. Auditul a raportat zero vulnerabilități. Jobul secret-scan se execută pe PR și rămâne de confirmat înainte de integrare. |
| P35-G17 | Checkpoint, listă de activități și documentele cu numele cerute | PARTIAL | TODO.md:1 | — | Verifică [TODO](../TODO.md) și predarea în termen. |
| P35-G18 | SUBMISSION.md în rădăcină cu self-check, dovezi, conturi de evaluare și limitări | TODO | — | — | Urmează modelul din Catalog p. 9 și Lab 2 pp. 16–17. |
| P35-G19 | Video comentat de 3–5 minute și formular Classroom | TODO | — | — | Arată fluxul și twist-ul pe live, apoi verifică accesul la linkuri. |
| P35-G20 | Susținere live și explicarea codului | TODO | — | — | Repetă demonstrația și o modificare fără AI. După livrare codul se îngheață. |
