# Decisions — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> Constraints the code must obey. Status: `approved` (obey) · `proposed` (do not
> build on it) · `superseded-by <ID>` (kept to explain old code).
> Adding or changing an entry needs the user's OK (AGENTS.md → The gate).
<!-- graffino-agentic:end -->

## Index
- D-001 · AWS Lightsail pentru producția P35
- D-002 · Stack-ul tehnologic P35
- D-003 · GitHub Container Registry pentru imaginea aplicației
- D-004 · Autentificare funcțională în scheletul aplicației
- D-006 · Roluri multiple și autorizare prin rol activ
- D-007 · Înregistrare publică și profil
- D-008 · Autentificare și navigare
- D-009 · Administrarea personalului
- D-010 · Activare și recuperare condiționate de e-mail
- D-011 · Limitele proiectului universitar
- D-012 · Expirarea abonamentului după înghețări
- D-013 · Serializarea înghețărilor pe abonament
- D-014 · Argon2id și migrarea progresivă a parolelor
- D-015 · Oferta și valabilitatea pachetelor
- D-016 · Oferta reală și scenariile academice
- D-017 · Rezervări, anulări și neprezentări
- D-018 · Înghețări cumulate pe membru
- D-019 · Administrarea orarului variabil și a capacității
- D-020 · Lista de așteptare și confirmarea locurilor
- D-021 · Remunerația instructorilor și anulările târzii
- D-022 · Servicii și planuri comerciale
- D-023 · Activarea și valabilitatea calendaristică
- D-024 · Păstrarea condițiilor de achiziție
- D-025 · Catalogul public NOR
- D-026 · Accesul comercial prin rolul activ
- D-028 · Politica standard de înghețare
- D-029 · Alocarea zilelor pe ani calendaristici
- D-030 · Intervale și suprapuneri pe abonament
- D-031 · Eligibilitate și derogări individuale
- D-032 · Serializarea înghețărilor pe membru
- D-033 · Registrul ședințelor
- D-034 · Restituirea la anulare
- D-035 · Politica managerului
- D-036 · Departajarea achizițiilor
- D-037 · Eligibilitatea la momentul clasei
- D-038 · Serializarea utilizărilor
- D-039 · Configurarea simultaneității
- D-040 · Alegerea manuală
- D-080 · Identitatea vizuală AMA Pilates pentru MEMBER și MANAGER
- D-081 · Extensiile de citire ale interfețelor editoriale
- D-082 · Denumirile claselor proprii în agenda instructorului
- D-083 · Identificarea punctuală și orarul operațional al recepției
- D-084 · Cont sintetic RECEPTIONIST pentru verificarea live și prezentare
- D-085 · Dezactivarea propriului cont și alocările instructorului
- D-086 · Tokenuri temporare și invalidarea sesiunilor
- D-087 · Modul demonstrativ și livrarea controlată a e-mailurilor
- D-088 · Expeditorul Brevo și domeniul etapei universitare

### [Conversii](decisions/conversii.md)
- D-041 · Catalog și compatibilitate
- D-042 · Pro-rata și rotunjire pe lanț
- D-043 · Durata și resetarea unică
- D-044 · Unlimited adaptat și zile active
- D-045 · Direcția comercială și rolul activ
- D-048 · Reconcilierea înghețărilor
- D-049 · Configurarea și selecția off-peak
- D-050 · Înlocuire atomică și independența achizițiilor
- D-051 · Reconstituirea și corectarea drepturilor contractuale
- D-052 · Obligația retroactivă și scadența locală
- D-054 · Vizibilitatea istoricului financiar
- D-055 · Sold contractual, obligații și flux de numerar
- D-056 · Reconcilierea indicatorilor pe perioade
- D-057 · Ajustări pozitive neachitate
- D-058 · Conversii care nu agravează deficitul
- D-059 · Înghețări retroactive omise și lanțul afectat
- D-060 · Continuitatea valorilor exacte după corecție
- D-061 · O ajustare economică pentru o înghețare retroactivă omisă
- D-062 · Persistența corecțiilor contractuale aprobate
- D-063 · Actualizarea ferestrelor off-peak cere o listă nevidă

### [Operatiuni](decisions/operatiuni.md)
- D-072 · Card QR, check-in și prezență
- D-073 · Restricția la rezervare după neprezentări
- D-074 · Politicile de remunerare
- D-075 · Indicatorii lunari de ocupare și retenție
- D-076 · Reminderele și raportul expirărilor
- D-077 · Chitanța academică și vizibilitatea financiară
- D-078 · Achiziția obișnuită după plata integrală
- D-079 · Decontarea regularizărilor în ambele sensuri

### [Orar rezervari](decisions/orar-rezervari.md)
- D-064 · Capacitatea și conflictele de orar
- D-065 · Acces operațional și anularea de către studio
- D-066 · Înghețarea și rezervările incompatibile
- D-067 · Alocarea rezervărilor în lanțul conversiei
- D-069 · Promovarea și eligibilitatea pe lista de așteptare
- D-070 · Termenul adaptiv și notificarea promovării
- D-071 · Anulările acceptate la conversia unui abonament

---

## D-001 · AWS Lightsail pentru producția P35
- **Status:** approved
- **Rule:** P35 folosește instanța AWS Lightsail `p35-pilates` din Stockholm, cu Ubuntu 24.04 LTS și Docker Compose. Caddy asigură accesul HTTPS la https://p35-pilates.duckdns.org.
- **Why:** Reutilizăm instanța, IP-ul static, domeniul și bootstrap-ul pregătite pentru Laboratorul 2.
- **Evidence:** Titulara proiectului a raportat răspunsul HTTPS 200 și disponibilitatea PostgreSQL și a aprobat alegerea Lightsail.
- **Confirmed:** 2026-12-10

## D-002 · Stack-ul tehnologic P35
- **Status:** approved
- **Rule:** P35 folosește React și Vite, Node.js 22 și Express, PostgreSQL 16 și Prisma cu migrări versionate, Vitest și Supertest. Testele de integrare din CI folosesc PostgreSQL real.
- **Why:** Stack-ul acoperă buildul de producție, reutilizează PostgreSQL 16 și permite testarea fluxurilor HTTP cu o bază reală.
- **Evidence:** Stack confirmat de titulara proiectului în planul pentru Laboratorul 2, secțiunile A și B.
- **Confirmed:** 2026-12-17

## D-003 · GitHub Container Registry pentru imaginea aplicației
- **Status:** approved
- **Rule:** Imaginea de producție se publică în GitHub Container Registry. Deploy-ul prin SSH folosește Docker Compose pentru a prelua imaginea asociată commitului verificat din `main`.
- **Why:** Rețeta laboratorului folosește GHCR, iar Lightsail are nevoie de o sursă de imagini pentru `docker compose pull`.
- **Evidence:** Registrul și fluxul de publicare au fost confirmate de titulara proiectului în planul pentru Laboratorul 2.
- **Confirmed:** 2026-12-10

## D-004 · Autentificare funcțională în scheletul aplicației
- **Status:** approved
- **Rule:** Scheletul P35 autentifică utilizatorii pe server. O rută API protejată permite verificarea stării autentificate.
- **Why:** Loginul funcțional face parte din livrarea confirmată și permite verificarea accesului prin testele de integrare și smoke test.
- **Evidence:** Titulara proiectului a confirmat autentificarea funcțională și planul pentru Laboratorul 2.
- **Confirmed:** 2026-12-12

## D-006 · Roluri multiple și autorizare prin rol activ
- **Status:** approved
- **Rule:** Un cont poate avea mai multe roluri distincte din MEMBER, INSTRUCTOR, RECEPTIONIST și MANAGER. Serverul verifică la fiecare operație apartenența și permisiunea rolului activ, fără moștenire sau cumul. Lipsa autentificării produce 401, lipsa permisiunii 403. Retragerea se aplică și sesiunilor existente. Fără roluri nu există acces operațional.
- **Why:** O persoană poate lucra în studio și participa ca membru cu același cont.
- **Evidence:** Confirmarea titularei proiectului pentru alegerea B pentru contexte separate, Q-006 și Q-008. Vezi [matricea](../REQUIREMENTS.md).
- **Confirmed:** 2026-12-17

## D-007 · Înregistrare publică și profil
- **Status:** approved
- **Rule:** Înregistrarea liberă cere nume, prenume, e-mail, parolă și confirmarea parolei. Serverul atribuie exclusiv MEMBER, fără aprobare sau abonament automat. Angajații pot activa acest rol din profil. Se pot modifica numele, prenumele și parola. E-mailul rămâne fix.
- **Why:** Identitatea este independentă de drepturile profesionale și de abonamente.
- **Evidence:** Confirmarea titularei proiectului pentru alegerile 1A, 4A și 5C. Vezi [matricea](../REQUIREMENTS.md).
- **Confirmed:** 2026-12-12

## D-008 · Autentificare și navigare
- **Status:** approved
- **Rule:** Toate rolurile folosesc aceeași pagină cu e-mail și parolă. Unicul rol se activează automat. Dacă există mai multe, utilizatorul alege la fiecare autentificare și poate comuta fără reautentificare. Interfețele sunt separate, iar rolul activ este vizibil.
- **Why:** Acțiunile personale și cele profesionale au contexte clare.
- **Evidence:** Confirmarea titularei proiectului pentru login comun și alegerea 9A. Vezi [matricea](../REQUIREMENTS.md).
- **Confirmed:** 2026-12-12

## D-009 · Administrarea personalului
- **Status:** approved
- **Rule:** Dezvoltatorul creează primul manager prin comanda tehnică. Managerii sunt egali, atribuie și retrag rolurile profesionale, dezactivează și reactivează conturi. Dezactivarea invalidează sesiunile. Un manager nu își poate retrage propriul rol managerial. Ultimul manager activ trebuie protejat inclusiv la operații simultane. Plecarea păstrează rolul de membru dacă există și istoricul.
- **Why:** Studioul poate administra accesul fără pierderea istoricului sau blocarea administrării.
- **Evidence:** Confirmarea titularei proiectului pentru alegerile 6A, 7C și 8A, Q-007. Vezi [matricea](../REQUIREMENTS.md).
- **Confirmed:** 2026-12-12

## D-010 · Activare și recuperare condiționate de e-mail
- **Status:** approved
- **Rule:** Dacă un serviciu gratuit este fezabil, verificăm e-mailul înainte de prima autentificare, folosim linkuri temporare pentru resetare și invitații comune pentru personal. Angajatul nou își stabilește parola, cel cu cont acceptă invitația autentificat înainte de atribuirea rolului. Evaluăm Brevo, apoi alt furnizor gratuit. Dacă niciunul nu funcționează, transmitem manual linkurile de activare ale personalului și amânăm restul fluxurilor dependente de e-mail.
- **Why:** Un singur mecanism de invitație păstrează conturile existente și evită parole comunicate de manager.
- **Evidence:** Confirmarea titularei proiectului pentru alegerile 2A, 3A și 10A+B, Q-009. Vezi [matricea](../REQUIREMENTS.md).
- **Confirmed:** 2026-12-12

## D-011 · Limitele proiectului universitar
- **Status:** approved
- **Rule:** Păstrăm D-001–D-003, DuckDNS și backupul manual verificat. Nu automatizăm backupul. Prioritizăm twist-ul și cerințele obligatorii. Înregistrăm încasările manual, fără Stripe. Domeniu propriu, servicii și dependențe suplimentare doar cu necesitate demonstrată și aprobare.
- **Why:** Catalogul permite încasări manuale. Limităm costurile și complexitatea pentru examen.
- **Evidence:** Confirmarea titularei proiectului pentru aprobarea explicită a încasărilor manuale și a limitelor de infrastructură, Catalog p. 100. Vezi [matricea](../REQUIREMENTS.md).
- **Confirmed:** 2026-12-17

## D-012 · Expirarea abonamentului după înghețări
- **Status:** approved
- **Rule:** Păstrăm expirarea inițială și intervalele de înghețare. Recalculăm determinist expirarea efectivă din istoric, conform politicii validate.
- **Why:** Repetarea calculului trebuie să ofere același rezultat. Istoricul explică prelungirile.
- **Evidence:** Aprobare explicită a planului pentru twist. [Calcul și teste](../../test/subscriptions.test.js). Convențiile reale sunt deschise în Q-013.
- **Confirmed:** 2026-12-17

## D-013 · Serializarea înghețărilor pe abonament
- **Status:** approved
- **Rule:** În tranzacție blocăm abonamentul înainte de citirea istoricului, apoi reverificăm limitele și suprapunerile înainte de salvare.
- **Why:** Cererile concurente pot altfel valida același istoric și accepta două intervale incompatibile.
- **Evidence:** Aprobare explicită a planului pentru twist. [Concurență PostgreSQL](../../test/subscriptions.integration.test.js).
- **Confirmed:** 2026-12-17

## D-014 · Argon2id și migrarea progresivă a parolelor
- **Status:** approved
- **Rule:** Parolele noi folosesc Argon2id. Păstrăm verificarea ambelor formate scrypt existente și actualizăm hash-ul la autentificarea reușită, în aceeași tranzacție cu sesiunea.
- **Why:** Catalogul, p. 4, cere bcrypt sau Argon2. Conturile existente trebuie să își păstreze accesul.
- **Evidence:** Aprobare explicită pentru etapa 1, Q-015, [implementare](../../server/credentials.js) și [teste](../../test/app.test.js).
- **Confirmed:** 2026-12-13

## D-015 · Oferta și valabilitatea pachetelor
- **Status:** approved
- **Rule:** Folosim prețurile în RON din [oferta NOR](../../PLANS.md#22-lista-de-prețuri) pentru Reformer 1:1 și grup, la ședință sau în pachete de 4, 8 și 12. Valabilitățile comunicate sunt o lună, șase săptămâni și respectiv două luni. Convențiile rămân în Q-013 și Q-016.
- **Why:** Lista primită de la manageră clarifică oferta descrisă inițial.
- **Evidence:** INTERVIEW.md, răspunsurile [1](../../INTERVIEW.md#1-abonamente-neprezentări-și-plata-instructorilor--10-decembrie-2026), [2](../../INTERVIEW.md#2-valabilitatea-și-suspendarea-abonamentelor--11-decembrie-2026), [4a](../../INTERVIEW.md#4a-oferta-și-calendarul-claselor), [5a](../../INTERVIEW.md#5a-prețurile-pachetelor). Vezi [datele și sursele](../../PLANS.md).
- **Confirmed:** 2026-12-17

## D-016 · Oferta reală și scenariile academice
- **Status:** approved
- **Rule:** Separăm oferta NOR de abonamentul lunar nelimitat, pachetul de 10 ședințe, accesul off-peak, produsele simultane, ordinea de consum și schimbarea planului în ambele sensuri cu pro-rata. Păstrăm aceste cerințe P35 și indicăm separat proveniența parametrilor (Q-013).
- **Why:** Studioul reînnoiește pachetele după consum. Catalogul pp. 100–101 cere și scenarii suplimentare, conform priorităților D-011.
- **Evidence:** INTERVIEW.md, răspunsurile [4a](../../INTERVIEW.md#4a-oferta-și-calendarul-claselor), [4b](../../INTERVIEW.md#4b-două-abonamente-active-și-trecerea-la-un-pachet-mai-scump). Vezi [datele și sursele](../../PLANS.md).
- **Confirmed:** 2026-12-17

## D-017 · Rezervări, anulări și neprezentări
- **Status:** approved
- **Rule:** Rezervarea dintr-un pachet NOR consumă un credit. Neprezentarea păstrează debitarea unică. Termenul comunicat pentru anulare fără pierdere este de 24 de ore. Penalizarea rămâne configurabilă (P35-F14). Q-012 urmărește cazurile-limită.
- **Why:** Studioul folosește credite digitale pentru a gestiona neprezentările.
- **Evidence:** INTERVIEW.md, răspunsurile [1](../../INTERVIEW.md#1-abonamente-neprezentări-și-plata-instructorilor--10-decembrie-2026), [4d](../../INTERVIEW.md#4d-anularea-fără-pierderea-creditului). Vezi [datele și sursele](../../PLANS.md).
- **Confirmed:** 2026-12-17

## D-018 · Înghețări cumulate pe membru
- **Status:** approved
- **Rule:** Pentru politica propusă de manageră cumulăm înghețările anual pe membru, inclusiv fracționat pe abonamente diferite. O lună este reperul propus. Q-013 și Q-016 păstrează deschise N, M, fereastra anuală și excepțiile medicale. Păstrăm D-012, D-013, interdicția suprapunerilor și retroactivitatea exclusiv pentru manager cu motiv.
- **Why:** Preferința exprimată acoperă mai multe pachete. Aplicarea concurentă între abonamente necesită evaluare separată.
- **Evidence:** INTERVIEW.md, răspunsurile [2](../../INTERVIEW.md#2-valabilitatea-și-suspendarea-abonamentelor--11-decembrie-2026), [4c](../../INTERVIEW.md#4c-durata-unei-înghețări-și-excepțiile-medicale), [5b](../../INTERVIEW.md#5b-limita-anuală-și-durata-minimă-a-unei-suspendări). Vezi [datele și sursele](../../PLANS.md).
- **Confirmed:** 2026-12-17

## D-019 · Administrarea orarului variabil și a capacității
- **Status:** approved
- **Rule:** Managerul trebuie să poată administra ușor și oricând orarul, adăuga clase, modifica o singură instanță sau o serie recurentă, schimba instructorul, bloca intervale indisponibile și configura capacitatea. Păstrăm regulile recurente, excepțiile și instanțele concrete. În [PLANS.md](../../PLANS.md) consemnăm disponibilitățile Fresha cu data și sursa. Capacitatea reală rămâne în Q-011.
- **Why:** Programul depinde de instructori. Lista indică 4 persoane, iar vocalul 6 menționează 5. Titulara a aprobat aceste operațiuni ca cerințe de produs.
- **Evidence:** INTERVIEW.md, răspunsurile [4a](../../INTERVIEW.md#4a-oferta-și-calendarul-claselor), [4e](../../INTERVIEW.md#4e-plata-instructorului-când-se-anulează-o-clasă), [5a](../../INTERVIEW.md#5a-prețurile-pachetelor). Vezi [datele și sursele](../../PLANS.md).
- **Confirmed:** 2026-12-15

## D-020 · Lista de așteptare și confirmarea locurilor
- **Status:** approved
- **Rule:** Documentăm acceptarea sau refuzul manual la NOR. P35 cere promovare automată printr-un job cu termen de confirmare persistat. Ordinea, durata și expirarea rămân în Q-012.
- **Why:** Captura confirmă înscrierea după preferințe. Interviul nu confirmă ordinea cronologică sau termenul (Catalog p. 100).
- **Evidence:** INTERVIEW.md, răspunsul [5c](../../INTERVIEW.md#5c-ordinea-și-confirmarea-pe-lista-de-așteptare). Vezi [datele și sursele](../../PLANS.md).
- **Confirmed:** 2026-12-15

## D-021 · Remunerația instructorilor și anulările târzii
- **Status:** approved
- **Rule:** Pentru plata orară înmulțim orele eligibile cu tariful orar. Evidențiem separat angajarea cu normă întreagă. Păstrăm prezențele efective, raportul lunar și cerința de calcul pentru anulări târzii. Q-014 și Q-017 urmăresc tarifele, eligibilitatea și rolul prezențelor.
- **Why:** Studioul a plătit unele clase anulate. Exemplul numeric descrie metoda, fără să confirme un tarif real.
- **Evidence:** INTERVIEW.md, răspunsurile [1](../../INTERVIEW.md#1-abonamente-neprezentări-și-plata-instructorilor--10-decembrie-2026), [4e](../../INTERVIEW.md#4e-plata-instructorului-când-se-anulează-o-clasă), [5d](../../INTERVIEW.md#5d-exemplu-de-calcul-al-plății-lunare). Vezi [datele și sursele](../../PLANS.md).
- **Confirmed:** 2026-12-15

## D-022 · Servicii și planuri comerciale
- **Status:** approved
- **Rule:** Service descrie activitatea și durata ședinței. SubscriptionPlan asociază oferta comercială unui serviciu. Păstrăm UNLIMITED, PACKAGE și OFF_PEAK. Ședința separată este un PACKAGE cu un credit. Separăm produsele NOR de cele academice. Produsele incomplete nu se activează.
- **Why:** Cele două servicii au prețuri distincte, iar Catalogul P35 cere și produse care lipsesc din oferta studioului.
- **Evidence:** Aprobarea etapei 1A, D-015, D-016, [oferta reală](../../PLANS.md#22-lista-de-prețuri), [catalog](../../scripts/seed-catalog.js).
- **Confirmed:** 2026-12-17

## D-023 · Activarea și valabilitatea calendaristică
- **Status:** approved
- **Rule:** Valabilitatea începe la activarea explicită, în data civilă din Europe/Bucharest. Începutul este inclusiv, sfârșitul exclusiv. Adunăm zile, săptămâni sau luni. Pentru luni limităm o singură dată ziua la ultima zi existentă a lunii rezultate. Aplicăm ambelor servicii o lună pentru 4 ședințe, 6 săptămâni pentru 8 și 2 luni pentru 12. Valabilitatea unei ședințe separate rămâne în Q-013.
- **Why:** La activarea pe 31 ianuarie 2027 pentru o lună, 28 februarie este prima zi fără acces. Aplicarea acelorași durate ambelor servicii este o alegere de produs a titularei.
- **Evidence:** Aprobarea etapei 1A, [interviu, răspunsul 2](../../INTERVIEW.md#2-valabilitatea-și-suspendarea-abonamentelor--11-decembrie-2026), [teste calendaristice](../../test/subscriptions.test.js).
- **Confirmed:** 2026-12-17

## D-024 · Păstrarea condițiilor de achiziție
- **Status:** approved
- **Rule:** La activare păstrăm prețul Decimal, moneda, creditele inițiale, tipul planului, serviciul, tipul și durata ședinței, data activării și expirarea inițială. Modificările catalogului nu recalculează aceste condiții. Drepturile de acces se citesc din achiziție. Pentru achizițiile istorice păstrăm necunoscute condițiile nedocumentate.
- **Why:** Schimbarea ofertei nu trebuie să afecteze valabilitatea, accesul sau baza financiară pentru calculul pro-rata al unui produs deja cumpărat.
- **Evidence:** Aprobarea etapei 1A, [motorul de activare](../../server/subscriptions.js), [testele de integrare](../../test/catalog.integration.test.js).
- **Confirmed:** 2026-12-17

## D-025 · Catalogul public NOR
- **Status:** approved
- **Rule:** Expunem doar planurile NOR. Cele incomplete rămân vizibile cu activarea dezactivată.
- **Why:** Separăm oferta studioului de produsele academice obligatorii.
- **Evidence:** Aprobarea etapei 1B și [teste API](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-026 · Accesul comercial prin rolul activ
- **Status:** approved
- **Rule:** Managerul și recepționerul pot activa abonamente și consulta istoricul membrilor. Membrul vede doar istoricul propriu. Instructorul nu are acces comercial.
- **Why:** Aplicăm D-006 inclusiv conturilor cu mai multe roluri.
- **Evidence:** Aprobarea etapei 1B și [teste API](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-028 · Politica standard de înghețare
- **Status:** approved
- **Rule:** Politica serverului stabilește N = 30 zile standard pe membru pe an și M = 4 zile consecutive pe suspendare. Orice durată de cel puțin M este admisă în limita disponibilă. Configurarea ulterioară din setările studioului va fi rezervată managerului.
- **Why:** Valori aprobate pentru produs. Interviul 4c și 5b indică o lună orientativă, fără un minim numeric.
- **Evidence:** Aprobarea etapei 2, [motor](../../server/freezes.js) și [teste HTTP](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-029 · Alocarea zilelor pe ani calendaristici
- **Status:** approved
- **Rule:** Cumulăm toate abonamentele membrului pe ani calendaristici în Europe/Bucharest. Împărțim zilele la 1 ianuarie. Verificăm M pe întregul interval și N separat în fiecare an afectat.
- **Why:** D-018 cere un plafon comun și permite fracționarea.
- **Evidence:** Aprobarea etapei 2, [motor](../../server/freezes.js) și [teste HTTP](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-030 · Intervale și suprapuneri pe abonament
- **Status:** approved
- **Rule:** Început inclusiv, sfârșit exclusiv. Începutul aparține perioadei de la activare până la expirarea efectivă exclusivă. Sfârșitul o poate depăși. Acceptăm adiacența. Respingem suprapunerile pe același abonament. Pe abonamente diferite cumulăm separat fiecare zi coincidentă.
- **Why:** Două suspendări simultane a câte 10 zile consumă 20. Doar abonamentele vizate se prelungesc.
- **Evidence:** Aprobarea etapei 2, [motor](../../server/freezes.js) și [teste HTTP](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-031 · Eligibilitate și derogări individuale
- **Status:** approved
- **Rule:** Păstrăm eligibilitatea planului la achiziție. Un singur credit sau eligibilitatea necunoscută împiedică înghețarea. Membrul poate suspenda direct abonamentele proprii. Recepția și managerul pot opera pentru membri. Instructorul nu are acces. Doar managerul poate înregistra retroactiv cu justificare. Numai managerul poate autoriza explicit, cu justificare, un interval sub M (cel puțin o zi) sau depășirea lui N, inclusiv într-o singură suspendare. Pentru încălcarea ambelor limite sunt necesare ambele autorizări independente. Păstrăm tipul fiecărei derogări conform clarificării profesorului din 17.12.2026 (Q-016). Condițiile sunt cumulative. Păstrăm autorul, momentul, perioada, justificarea administrativă și zilele suplimentare. Nu cerem diagnostice sau documente medicale. Zilele suplimentare intră în total, disponibilul standard rămâne minimum zero.
- **Why:** Derogarea individuală decisă în afara aplicației nu modifică politica și nu exceptă celelalte validări. Vezi [matricea](../../API.md#c-008--înregistrarea-înghețărilor).
- **Evidence:** Aprobarea etapei 2, [motor](../../server/freezes.js) și [teste HTTP](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-032 · Serializarea înghețărilor pe membru
- **Status:** approved
- **Rule:** Înaintea blocării abonamentului din D-013, blocăm tranzacțional membrul. Reverificăm permisiunile și istoricul înaintea salvării.
- **Why:** Două scrieri pe abonamente distincte nu pot rezerva simultan aceleași zile disponibile.
- **Evidence:** Aprobarea etapei 2, [motor](../../server/freezes.js) și [teste HTTP](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-033 · Registrul ședințelor
- **Status:** approved
- **Rule:** Păstrăm utilizările și restituirile în SessionCreditEntry. Soldul pachetului este limita cumpărată minus utilizările nete. Separăm soldul rămas de cel disponibil. Numărăm utilizările nelimitate fără sold numeric. Nu generăm operații istorice.
- **Why:** P35-TW09 cere istoricul fiecărei achiziții și expirarea independentă.
- **Evidence:** Aprobarea titularei pentru 3A și 3B din 17.12.2026. [Contracte](CONTRACTS.md) și [teste](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-034 · Restituirea la anulare
- **Status:** approved
- **Rule:** O rezervare confirmată consumă o ședință. La minimum 24 de ore efective înainte de clasă, inclusiv la limită, restituim o singură dată. Sub prag debitarea rămâne. Check-in-ul și neprezentarea nu mai debitează.
- **Why:** Titulara a precizat limita din D-017 pentru aplicație.
- **Evidence:** Aprobarea titularei pentru 3A și 3B din 17.12.2026. [Contracte](CONTRACTS.md) și [teste](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-035 · Politica managerului
- **Status:** approved
- **Rule:** Managerul configurează UNLIMITED_FIRST (implicit) sau PACKAGE_FIRST. Prioritatea se aplică între produse eligibile.
- **Why:** Q-018 cere ambele politici. Titulara a ales valoarea implicită.
- **Evidence:** Aprobarea titularei pentru 3A și 3B din 17.12.2026. [Contracte](CONTRACTS.md) și [teste](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-036 · Departajarea achizițiilor
- **Status:** approved
- **Rule:** Pentru același tip, inclusiv UNLIMITED, alegem expirarea efectivă cea mai apropiată, apoi activarea cea mai veche, apoi ID-ul crescător.
- **Why:** Rezultatul trebuie să fie determinist indiferent de ordinea istoricului.
- **Evidence:** Aprobarea titularei pentru 3A și 3B din 17.12.2026. [Contracte](CONTRACTS.md) și [teste](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-037 · Eligibilitatea la momentul clasei
- **Status:** approved
- **Rule:** Verificăm titularul, serviciul cumpărat, starea la data clasei și soldul. Restituirea se face pe achiziția originală fără prelungire. Pentru off-peak managerul va configura intervale cu început inclusiv și sfârșit exclusiv. Întreaga clasă trebuie să încapă. Fără configurare produsul este neeligibil.
- **Why:** D-012 și D-024 protejează accesul după înghețări și modificări ale ofertei. Q-013 păstrează parametrii deschiși.
- **Evidence:** Aprobarea titularei pentru 3A și 3B din 17.12.2026. [Contracte](CONTRACTS.md) și [teste](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-038 · Serializarea utilizărilor
- **Status:** approved
- **Rule:** Blocăm tranzacțional operația, membrul și abonamentele relevante în ordine stabilă. Reverificăm permisiunile și eligibilitatea după așteptare. Impunem unicitatea efectului pe rezervare și a restituirii pe debit. Serializăm modificarea setărilor cu activările și consumul.
- **Why:** Ultimul credit nu poate fi alocat de două ori. Păstrăm compatibilitatea cu D-032.
- **Evidence:** Aprobarea titularei pentru 3A și 3B din 17.12.2026. [Contracte](CONTRACTS.md) și [teste](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-039 · Configurarea simultaneității
- **Status:** approved
- **Rule:** Managerul poate dezactiva simultaneitatea, activă implicit. Păstrăm drepturile existente. Un abonament valabil neepuizat, inclusiv înghețat, împiedică o activare nouă când opțiunea este oprită. Produsele expirate și pachetele epuizate nu o împiedică. Nu deducem condiții istorice necunoscute.
- **Why:** Înlocuiește D-027 conform Q-018 și precizărilor titularei.
- **Evidence:** Aprobarea titularei pentru 3A și 3B din 17.12.2026. [Contracte](CONTRACTS.md) și [teste](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-040 · Alegerea manuală
- **Status:** approved
- **Rule:** Clienta poate selecta orice abonament propriu eligibil în locul selecției automate. Reverificăm alegerea la confirmare și refuzăm un produs devenit neeligibil fără înlocuire automată.
- **Why:** Q-013 și Q-018 cer posibilitatea schimbării la rezervare.
- **Evidence:** Aprobarea titularei pentru 3A și 3B din 17.12.2026. [Contracte](CONTRACTS.md) și [teste](../../test/subscriptions.api.test.js).
- **Confirmed:** 2026-12-17

## D-080 · Identitatea vizuală AMA Pilates pentru MEMBER și MANAGER
- **Status:** approved
- **Rule:** Interfețele MEMBER și MANAGER folosesc identitatea comună Boutique Pilates, Editorial Luxury, Visual Booking și Soft Glassmorphism. Singurele referințe vizuale pentru acceptarea implementării acestor roluri sunt [MEMBER final](../design/mocks/DS-p35-member-editorial-final.html) și [MANAGER final](../design/mocks/DS-p35-manager-editorial-final.html), în temele light și dark la 320, 390 și 1440 px. Păstrăm compozițiile aprobate, fundalul fotografic discret pe întreaga pagină, tipografia, spațierea și componentele comune. Stările și permisiunile din aplicație urmează contractele API aprobate.
- **Why:** Cele două roluri trebuie să fie recognoscibile drept părți ale aceleiași aplicații, cu densitate și acțiuni potrivite responsabilităților fiecărui rol.
- **Evidence:** Aprobarea vizuală finală a titularei din 28 decembrie 2026, [sistemul editorial](../design/EDITORIAL.md) și [registrul designului](../design/registry.yaml).
- **Confirmed:** 2026-12-28

## D-081 · Extensiile de citire ale interfețelor editoriale
- **Status:** approved
- **Rule:** MEMBER poate citi disponibilitatea agregată și opțiunile eligibile pentru propria rezervare, istoricul propriu cu prezența dovedită și lista încasărilor proprii cu documente. MANAGER activ poate căuta un membru activ după e-mail exact și lista blocajele din interval. Scrierile rămân autoritare și urmează regulile existente. C-029–C-033 descriu limitele de vizibilitate.
- **Why:** Machetele aprobate au nevoie de proiecții reale pentru disponibilitate, istoric, chitanțe, fișa membrului și blocaje persistate.
- **Evidence:** Titulara a aprobat separat M1, M2, M3, G1 și G2 în planul Graffino. G1 și G2 sunt aprobate pentru etapa MANAGER.
- **Confirmed:** 2026-12-28

## D-082 · Denumirile claselor proprii în agenda instructorului
- **Status:** approved
- **Rule:** Pentru rolul activ INSTRUCTOR, `GET /api/classes` adaugă denumirile serviciului și sălii exclusiv la instanțele alocate contului curent. Păstrăm limitele D-065 și accesul MANAGER la opțiunile de administrare din C-021.
- **Why:** Agenda și detaliul clasei au nevoie de denumiri lizibile.
- **Evidence:** Aprobare explicită a titularei pentru D-082 și C-034. [Rută](../../server/schedule.js), [test](../../test/schedule.api.test.js).
- **Confirmed:** 2026-12-31

## D-083 · Identificarea punctuală și orarul operațional al recepției
- **Status:** approved
- **Rule:** Recepția activă identifică un membru activ după e-mail exact, consultă opțiunile eligibile pentru acel membru și instanță și vede denumirile serviciului și sălii în orarul operațional. C-036 și C-038 păstrează permisiunile celorlalte roluri.
- **Why:** Recepția are nevoie de date suficiente pentru rezervări și încasări, cu acces limitat la operațiune.
- **Evidence:** Aprobare explicită a titularei. [Rute](../../server/reservations.js) și [probe HTTP](../../test/schedule.api.test.js).
- **Confirmed:** 2026-12-31

## D-084 · Cont sintetic RECEPTIONIST pentru verificarea live și prezentare
- **Status:** approved
- **Rule:** Titulara autorizează punctual crearea administrativă pe Lightsail a unui singur cont sintetic nou pentru verificarea live și prezentare. Crearea contului și atribuirea exclusivă a rolului RECEPTIONIST sunt atomice. O adresă deja existentă oprește operațiunea fără modificări. Parola se introduce la un prompt ascuns, se procesează în memorie și se stochează numai ca hash Argon2id. O citire separată confirmă contul activ și rolul unic. Aprobarea este limitată la acest cont și la acest scop. D-009 continuă să guverneze administrarea personalului.
- **Why:** Verificarea manuală a interfeței live și prezentarea proiectului necesită o identitate de test dedicată.
- **Evidence:** Aprobarea explicită a titularei pentru excepția administrativă punctuală după integrarea PR #35. [Procedura pentru conturile tehnice existente](../DEPLOY.md#3-conturi-de-test-și-probă-live).
- **Confirmed:** 2027-01-01

## D-085 · Dezactivarea propriului cont și alocările instructorului
- **Status:** approved
- **Rule:** MANAGER se poate dezactiva după confirmare explicită, numai dacă rămâne cel puțin un alt manager activ. D-009 continuă să interzică retragerea propriului rol MANAGER și protejează ultimul manager activ la operații simultane. După retragerea rolului INSTRUCTOR sau dezactivarea contului, alocările viitoare rămân până la realocarea explicită de către MANAGER. Interfața avertizează dacă există asemenea clase. Alocările noi exclud instructorul neeligibil. Clasele și rezervările existente se păstrează.
- **Why:** Managerul poate retrage accesul fără blocarea administrării sau schimbarea automată a orarului.
- **Evidence:** Aprobarea titularei pentru etapa Conturi și personal + Brevo. D-009 și C-021.
- **Confirmed:** 2027-01-01

## D-086 · Tokenuri temporare și invalidarea sesiunilor
- **Status:** approved
- **Rule:** Tokenurile de verificare a adresei, resetare a parolei și invitație a personalului expiră după 60 de minute, 30 de minute și, respectiv, 48 de ore. Sunt de unică folosință, persistate numai ca hash și consumate atomic. Reemiterea invalidează linkul anterior. MANAGER poate revoca invitațiile neacceptate. Schimbarea parolei din profil verifică parola curentă. Schimbarea sau resetarea parolei invalidează toate sesiunile și toate tokenurile de resetare rămase active. Linkurile folosesc originea configurată a aplicației, iar solicitările de e-mail sunt limitate.
- **Why:** Linkurile vechi își pierd efectul la rotație, iar schimbarea credențialelor închide accesul obținut anterior.
- **Evidence:** Aprobarea titularei pentru etapa Conturi și personal + Brevo. D-010 și C-004.
- **Confirmed:** 2027-01-01

## D-087 · Modul demonstrativ și livrarea controlată a e-mailurilor
- **Status:** approved
- **Rule:** Proiectul universitar rulează în modul demonstrativ. În acest mod, serverul permite înregistrarea numai pentru lista explicită de adrese de test și afișează limita în formular. Pentru o adresă validă din afara listei răspunde neutru, fără a crea cont sau a trimite e-mail. Restricția de înregistrare aparține configurației mediului. În proiectul universitar toate căile de trimitere, inclusiv joburile, aplică lista explicită înainte de apelul extern și blochează implicit destinatarii neautorizați. Notificările de promovare și expirare se deduplică persistent, inclusiv după repornire. Integrarea Brevo este condiționată de Q-009.
- **Why:** Demonstrația academică folosește adrese controlate, iar reluarea aplicației păstrează evidența notificărilor deja expediate.
- **Evidence:** Aprobarea titularei și clarificarea profesorului consemnată în Q-018. D-010, D-070 și D-076.
- **Confirmed:** 2027-01-01


## D-088 · Expeditorul Brevo și domeniul etapei universitare
- **Status:** approved
- **Rule:** Păstrăm AWS Lightsail și `p35-pilates.duckdns.org` conform D-001 și D-011. În etapa actuală nu achiziționăm un domeniu propriu și nu modificăm DNS-ul facultății. Folosim expeditorul universitar verificat în Brevo cu numele AMA Pilates și acceptăm că Brevo rescrie adresa afișată la destinatar pe `brevosend.com`. D-087 continuă să limiteze trimiterea la destinatari de test autorizați. Proba din Q-009 a consumat autorizarea punctuală. Orice nouă trimitere reală cere aprobare.
- **Why:** Proba a confirmat livrarea în inboxul de test în configurația actuală.
- **Evidence:** Aprobarea explicită a titularei și [rezultatul probei](../DEPLOY.md#probă-brevo--1-ianuarie-2027).
- **Confirmed:** 2027-01-01
