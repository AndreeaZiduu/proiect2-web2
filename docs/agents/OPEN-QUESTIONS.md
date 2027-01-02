# Open questions — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> Unknowns. Work that depends on an open question is out of scope until it is
> answered. Only the user answers; an agent never answers by guessing. An agent may
> write a `Proposed answer` the evidence supports; the question stays
> `investigating` until the user confirms it.
> Answered entries stay, with the answer and date, and usually become a D- or PATTERN-.
<!-- graffino-agentic:end -->

## Index
- Q-001 · What should the application do and who will use it? · _investigating_
- Q-002 · What stack and runtime should the application use? · _answered_
- Q-003 · Where and how should releases ship? · _investigating_
- Q-004 · How should we capture screenshots of the web interface? · _answered_
- Q-005 · Ce operații concrete poate efectua fiecare rol? · _investigating_
- Q-006 · Poate aceeași persoană să îndeplinească simultan mai multe roluri? · _answered_
- Q-007 · Cine poate atribui, modifica sau retrage roluri? · _answered_
- Q-008 · Există o ierarhie sau moștenire a permisiunilor între roluri? · _answered_
- Q-009 · Este fezabil un furnizor gratuit de e-mail? · _answered_
- Q-010 · Unde se află enunțul și laboratoarele originale? · _answered_
- Q-011 · Care este orarul real și cum se gestionează excepțiile? · _investigating_
- Q-012 · Ce politici se aplică rezervărilor, anulărilor și listei de așteptare? · _investigating_
- Q-013 · Care sunt regulile reale pentru abonamente și pachete? · _investigating_
- Q-014 · Ce operații revin fiecărui rol în studio? · _investigating_
- Q-015 · Cum aliniem scrypt cu bcrypt sau Argon2 din catalog? · _answered_
- Q-016 · Cum normalizăm datele și aplicăm limitele înghețărilor? · _answered_
- Q-017 · Cum demonstrăm plata în funcție de prezenți dacă NOR plătește pe oră? · _investigating_
- Q-018 · Cum se aplică cerințele academice când practica NOR diferă? · _answered_
- Q-021 · Cum migrăm plata integrală și decontările parțiale ale regularizărilor? · _answered_

### [Conversii](questions/conversii.md)
- Q-019 · Ce convenție de durată și ce demonstrație a upgrade-ului lunar așteaptă evaluatorul? · _investigating_
- Q-020 · Care este unitatea economică a unei înghețări omise care modifică mai multe conversii? · _answered_

---

## Q-001 · What should the application do and who will use it?
- **Status:** investigating
- **Partial answer:** AMA Pilates gestionează abonamente, clase și prezențe pentru rolurile din D-006. NOR Pilates Sibiu trece de la cartonașe la credite digitale pentru a gestiona neprezentările și expirările (1–3). Vezi [interviul](../../INTERVIEW.md).
- **Blocks:** Parametrii rămași în Q-011–Q-014 și Q-016.
- **Who answers:** Titulara proiectului


## Q-002 · What stack and runtime should the application use?
- **Status:** answered
- **Answer:** Stack-ul și runtime-ul sunt stabilite în D-002. Comenzile aplicației se consemnează când sunt disponibile.
- **Confirmed:** 2026-12-12
- **Who answers:** Project owner

## Q-003 · Where and how should releases ship?
- **Status:** investigating
- **Confirmed:** 2026-12-12
- **Partial answer:** GitHub Actions publică în GHCR imaginea aplicației conform D-003 și declanșează deploy-ul prin SSH către instanța aprobată în D-001, după succesul verificărilor CI pentru același commit de pe `main`. Serverul folosește Docker Compose pentru `pull`, aplică migrările și rulează `up`. La final rulează `scripts/smoke.sh`.
- **Blocks:** Versioning and changelog.
- **Who answers:** Project owner

## Q-004 · How should we capture screenshots of the web interface?
- **Status:** answered
- **Answer:** Capture the local production build with Chromium through Playwright, using light and dark browser color schemes at 320 × 720 and 1440 × 900 CSS pixels for login. The command is in [AGENTS.md](../../AGENTS.md#login-screenshots). Compare the screenshots with the approved mock and record the paths in the design registry.
- **Confirmed:** 2026-12-10
- **Who answers:** Project owner

## Q-005 · Ce operații concrete poate efectua fiecare rol?
- **Status:** investigating
- **Partial answer:** D-006–D-010 acoperă conturile și rolurile. Catalogul rezervă înghețările retroactive managerului, cu motiv. D-026 stabilește accesul comercial și D-031 drepturile de înghețare. Restul permisiunilor operaționale rămân în Q-014.
- **Etapa 4:** D-045–D-047 delimitează simularea, confirmarea și încasarea. La downgrade cu plată managerul finalizează personal.
- **Blocks:** Permisiunile pe funcționalități operaționale.
- **Who answers:** Project owner

## Q-006 · Poate aceeași persoană să îndeplinească simultan mai multe roluri?
- **Status:** answered
- **Answer:** Da, cu un singur rol activ, conform D-006 și D-008.
- **Who answers:** Project owner
- **Confirmed:** 2026-12-12

## Q-007 · Cine poate atribui, modifica sau retrage roluri?
- **Status:** answered
- **Answer:** Managerii gestionează rolurile profesionale. Utilizatorii pot activa MEMBER conform D-007 și D-009.
- **Who answers:** Project owner
- **Confirmed:** 2026-12-12

## Q-008 · Există o ierarhie sau moștenire a permisiunilor între roluri?
- **Status:** answered
- **Answer:** Nu. Fiecare context are permisiuni proprii, conform D-006.
- **Who answers:** Project owner
- **Confirmed:** 2026-12-12

## Q-009 · Este fezabil un furnizor gratuit de e-mail?
- **Status:** answered
- **Answer:** Brevo este fezabil pentru trimiterea tranzacțională exclusiv către adrese de test autorizate. La destinatar, Brevo a afișat numele AMA Pilates și a rescris adresa expeditorului pe domeniul `brevosend.com`. Titulara a acceptat limitarea pentru etapa universitară, conform D-088.
- **Evidence:** [Proba independentă din 01.01.2027, ora 19:59](../DEPLOY.md#probă-brevo--1-ianuarie-2027) confirmă fezabilitatea furnizorului. La 02.01.2027 titulara a confirmat [cele trei livrări din aplicația instalată prin PR #37](../DEPLOY.md#activarea-brevo-și-probele-manuale-pe-live), pentru verificarea adresei, resetarea parolei și invitația personalului. Expirarea și promovarea au dovezi automate cu transport simulat.
- **Who answers:** Project owner

## Q-010 · Unde se află enunțul și laboratoarele originale?
- **Status:** answered
- **Answer:** Titulara a furnizat cele patru PDF-uri din ProiectWEB2-lab. Fișa P35 se află la paginile 99–101 din Catalog.
- **Who answers:** Project owner
- **Confirmed:** 2026-12-17

## Q-011 · Care este orarul real și cum se gestionează excepțiile?
- **Status:** investigating
- **Partial answer:** Program variabil (4a). [Fresha](../../PLANS.md) afișează 50 de minute pentru ambele servicii. D-019 permite managerului să gestioneze clase, instanțe, serii, instructori, blocaje și capacități. Vezi [interviul](../../INTERVIEW.md).
- **Blocks:** Limita este 4 persoane conform listei (5a) sau 5 conform vocalului (4e)? Variază după clasă? Care este orarul complet, inclusiv clasele ocupate, cu săli, instructori și reguli de înlocuire?
- **Who answers:** Titulara proiectului


## Q-012 · Ce politici se aplică rezervărilor, anulărilor și listei de așteptare?
- **Status:** investigating
- **Partial answer:** Credit consumat la rezervare și păstrat ca debit la neprezentare, anulare fără pierdere cu 24 de ore înainte, acceptare manuală a listei la NOR (1, 4d, 5c, D-017, D-020). Vezi [interviul](../../INTERVIEW.md).
- **Produs:** D-034 stabilește restituirea unică la minimum 24 de ore efective și păstrarea debitării sub prag.
- **Etapa 4:** În etapa rezervărilor, numai rezervările sursei se reconciliază. Sub 24 ore păstrarea este obligatorie, iar incompatibilitatea blochează conversia. La exact 24 ore aplicăm D-034. Verificăm valabilitatea și întreaga clasă off-peak. Dacă locurile eligibile depășesc drepturile destinației, clienta alege ce păstrează, fără anulare cronologică automată. Neutralizăm doar debitarea transferabilă a sursei și alocăm o singură dată pe destinație, păstrând penalizările. Până la integrare blocăm cazurile ambigue.
- **Etapa 1:** D-073 fixează politica AMA Pilates, inclusiv limita implicită și păstrarea ofertelor active. Întrebările despre practica NOR rămân deschise.
- **Blocks:** Cum reconciliem rezervările viitoare după o înghețare nouă? Ce tratament confirmă NOR la limită și sub prag? Există excepții medicale? Care sunt ordinea promovării, termenul de confirmare și acțiunea la expirare?
- **Who answers:** Titulara proiectului


## Q-013 · Care sunt regulile reale pentru abonamente și pachete?
- **Status:** investigating
- **Partial answer:** [Oferta în RON](../../PLANS.md#22-lista-de-prețuri) și valabilitățile sunt documentate (2, 5a). D-022–D-024 stabilesc pentru aplicație activarea explicită, duratele comune ambelor servicii și păstrarea condițiilor de achiziție. Confirmarea practicii studioului privind activarea și duratele comune rămâne deschisă. NOR nu practică upgrade în cursul perioadei, off-peak sau produse simultane (4a–4b, D-015, D-016). Vezi [interviul](../../INTERVIEW.md).
- **Clarificare academică (Q-018):** Abonamentele simultane (D-039) trebuie implementate integral, cu activare și dezactivare din setări, implicit active la evaluare. La rezervare, aplicația selectează automat abonamentul conform regulii managerului. Clienta poate schimba selecția. Testăm ambele politici de consum.
- **Produs:** D-035–D-040 stabilesc ordinea, eligibilitatea și configurarea. Off-peak rămâne obligatoriu ulterior. Managerul va configura ferestrele [început, sfârșit) care trebuie să cuprindă întreaga clasă.
- **Etapa 4:** D-041–D-050 stabilesc catalogul academic, participarea punctuală fără durată proprie, pro-rata, rotunjirea, înghețările și selecția off-peak ca pachet. Managerul configurează orele înaintea activării. Q-019 separă interpretarea academică de practica NOR.
- **Blocks:** Cum clarificăm achizițiile istorice cu drepturi necunoscute la dezactivarea simultaneității? Ce pachete și excepții confirmă studioul în practică?
- **Who answers:** Titulara proiectului


## Q-014 · Ce operații revin fiecărui rol în studio?
- **Status:** investigating
- **Partial answer:** În aplicație, D-026 și D-031 stabilesc drepturile comerciale și de înghețare. Managerul poate administra orarul (D-019). Plata orară și angajarea cu normă întreagă sunt distincte. Au existat anulări plătite. 20 × 45 RON este un exemplu (1, 4e, 5d, D-021). Vezi [interviul](../../INTERVIEW.md).
- **Etapa 4:** D-045–D-047 și C-013–C-018 stabilesc permisiunile comerciale ale aplicației. Reconcilierea și restituirile revin managerului.
- **Blocks:** Ce operațiuni, inclusiv check-in, revin fiecărui rol? Ce tarife și durate se plătesc pentru 50 de minute? Ce prag și condiții dau drept la plata integrală la anulare sau fără prezenți? Cum validăm o lună reală fără date confidențiale?
- **Who answers:** Titulara proiectului


## Q-015 · Cum aliniem scrypt cu bcrypt sau Argon2 din catalog?
- **Status:** answered
- **Answer:** D-014 aprobă Argon2id și migrarea progresivă a ambelor formate scrypt după autentificare. Catalog p. 4.
- **Confirmed:** 2026-12-13
- **Who answers:** Project owner

## Q-016 · Cum normalizăm datele și aplicăm limitele înghețărilor?
- **Status:** answered
- **Answer:** D-023 și D-028–D-032 stabilesc pentru produs 30 de zile standard pe an calendaristic și membru, minimum 4 zile pe interval, zile separate pe abonament, repartizare la 1 ianuarie, adiacență permisă și blocare pe membru înaintea abonamentului. Prima zi după suspendare este sfârșitul exclusiv. Începutul trebuie să fie valid, chiar dacă intervalul depășește expirarea anterioară. Confirmarea practicilor NOR rămâne în Q-013.
- **Who answers:** Titulara proiectului
- **Clarificare academică (Q-018):** Minimul de 4 zile și plafonul anual de 30 se validează implicit. Numai managerul poate acorda o derogare de la oricare dintre limite, cu justificare obligatorie și istoric (cine, când, de ce). Suprapunerile sunt interzise doar pe același abonament. Două abonamente ale aceluiași membru pot fi suspendate simultan. D-030 păstrează contabilizarea separată a zilelor coincidente în totalul membrului.
- **Aplicare în PR #20:** D-031, C-008 și C-009 acoperă derogările independente și auditul. [Validarea](../../server/subscriptions.js) păstrează minimum o zi inclusiv cu ambele derogări.
- **Confirmed:** 2026-12-17

## Q-017 · Cum demonstrăm plata în funcție de prezenți dacă NOR plătește pe oră?
- **Status:** investigating
- **Evidence:** [Interviu](../../INTERVIEW.md), răspunsurile 1, 4e și 5d. Catalog P35, pp. 100–101.
- **Partial answer:** Profesorul permite configurarea ambelor metode, pe oră și în funcție de participanți. Calculul după participanți trebuie să funcționeze integral și să fie activ implicit (Q-018).
- **Etapa 2:** D-074 fixează algoritmii, regulile AMA Pilates și accesul la raport. Validarea unei luni reale rămâne deschisă.
- **Blocks:** Cum reflectăm prezențele efective în formula academică P35-TW11, validarea P35-F19 și demonstrarea raportului lunar, separat de practica din Q-014?
- **Who answers:** Titulara proiectului, cu profesorul dacă este necesară interpretarea cerinței academice.


## Q-018 · Cum se aplică cerințele academice când practica NOR diferă?
- **Status:** answered
- **Answer:** Cerințele obligatorii și twist-ul se implementează integral și sunt active implicit. Particularitățile studioului pot fi oferite ca opțiuni configurabile. Aplicarea este detaliată în Q-009 (Brevo), Q-013 (abonamente simultane și consum), Q-016 (limite și suprapuneri) și Q-017 (plata instructorilor).
- **Evidence:** Clarificările profesorului din 17.12.2026, comunicate în rezumat de titulara proiectului. Aceste reguli academice nu provin din interviul cu managera NOR.
- **Who answers:** Profesorul, prin titulara proiectului
- **Confirmed:** 2026-12-17

## Q-021 · Cum migrăm plata integrală și decontările parțiale ale regularizărilor?
- **Status:** answered
- **Answer:** Titulara a aprobat supersedarea regulilor afectate. D-078 fixează plata integrală înaintea confirmării achiziției. D-079 permite decontarea integrală sau parțială a regularizărilor ulterioare în ambele sensuri și păstrarea istoricului original. C-026 și C-027 înlocuiesc contractele anterioare.
- **Evidence:** Aprobarea propunerii financiare în planul pentru finalizarea backendului, după etapa 1.
- **Who answers:** Titulara proiectului
- **Confirmed:** 2026-12-24
