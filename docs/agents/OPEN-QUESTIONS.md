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
- Q-009 · Este fezabil un furnizor gratuit de e-mail?
- Q-010 · Unde se află enunțul și laboratoarele originale? · _answered_
- Q-011 · Care este orarul real și cum se gestionează excepțiile? · _investigating_
- Q-012 · Ce politici se aplică rezervărilor, anulărilor și listei de așteptare? · _investigating_
- Q-013 · Care sunt regulile reale pentru abonamente și pachete? · _investigating_
- Q-014 · Ce operații revin fiecărui rol în studio? · _investigating_
- Q-015 · Cum aliniem scrypt cu bcrypt sau Argon2 din catalog? · _answered_
- Q-016 · Cum normalizăm datele și aplicăm limitele înghețărilor? · _investigating_
- Q-017 · Cum demonstrăm plata în funcție de prezenți dacă NOR plătește pe oră?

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
- **Partial answer:** D-006–D-010 acoperă conturile și rolurile. Catalogul rezervă înghețările retroactive managerului, cu motiv. D-026 stabilește accesul comercial. Restul permisiunilor operaționale rămân în Q-014.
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
- **Status:** open
- **Blocks:** Activarea, invitațiile și recuperarea prin e-mail, până la o probă de livrare conform D-010.
- **Who answers:** Project owner

## Q-010 · Unde se află enunțul și laboratoarele originale?
- **Status:** answered
- **Answer:** Titulara a furnizat cele patru PDF-uri din ProiectWEB2-lab. Fișa P35 se află la paginile 99–101 din Catalog.
- **Who answers:** Project owner
- **Confirmed:** 2026-12-12

## Q-011 · Care este orarul real și cum se gestionează excepțiile?
- **Status:** investigating
- **Partial answer:** Program variabil (4a). [Fresha](../../PLANS.md) afișează 50 de minute pentru ambele servicii. D-019 permite managerului să gestioneze clase, instanțe, serii, instructori, blocaje și capacități. Vezi [interviul](../../INTERVIEW.md).
- **Blocks:** Limita este 4 persoane conform listei (5a) sau 5 conform vocalului (4e)? Variază după clasă? Care este orarul complet, inclusiv clasele ocupate, cu săli, instructori și reguli de înlocuire?
- **Who answers:** Titulara proiectului


## Q-012 · Ce politici se aplică rezervărilor, anulărilor și listei de așteptare?
- **Status:** investigating
- **Partial answer:** Credit consumat la rezervare și păstrat ca debit la neprezentare, anulare fără pierdere cu 24 de ore înainte, acceptare manuală a listei la NOR (1, 4d, 5c, D-017, D-020). Vezi [interviul](../../INTERVIEW.md).
- **Blocks:** Ce se întâmplă exact la 24 de ore și sub prag? Există excepții medicale? Care sunt ordinea promovării, termenul de confirmare și acțiunea la expirare?
- **Who answers:** Titulara proiectului


## Q-013 · Care sunt regulile reale pentru abonamente și pachete?
- **Status:** investigating
- **Partial answer:** [Oferta în RON](../../PLANS.md#22-lista-de-prețuri) și valabilitățile sunt documentate (2, 5a). D-022–D-024 stabilesc pentru aplicație activarea explicită, duratele comune ambelor servicii și păstrarea condițiilor de achiziție. Confirmarea practicii studioului privind activarea și duratele comune rămâne deschisă. NOR nu practică upgrade în cursul perioadei, off-peak sau produse simultane (4a–4b, D-015, D-016). Vezi [interviul](../../INTERVIEW.md).
- **Blocks:** Cum configurăm abonamentele simultane după discuția cu profesorul (D-027)? Ce valabilitate are o ședință cumpărată separat? Ce prețuri, intervale off-peak, ordine de consum, formulă pro-rata și rotunjire folosim pentru scenariile academice? Ce pachete permit înghețări și ce excepții medicale se aprobă?
- **Who answers:** Titulara proiectului


## Q-014 · Ce operații revin fiecărui rol în studio?
- **Status:** investigating
- **Partial answer:** În aplicație, D-026 stabilește drepturile comerciale. Managerul poate administra orarul (D-019). Plata orară și angajarea cu normă întreagă sunt distincte. Au existat anulări plătite. 20 × 45 RON este un exemplu (1, 4e, 5d, D-021). Vezi [interviul](../../INTERVIEW.md).
- **Blocks:** Ce operațiuni, inclusiv check-in, revin fiecărui rol? Ce tarife și durate se plătesc pentru 50 de minute? Ce prag și condiții dau drept la plata integrală la anulare sau fără prezenți? Cum validăm o lună reală fără date confidențiale?
- **Who answers:** Titulara proiectului


## Q-015 · Cum aliniem scrypt cu bcrypt sau Argon2 din catalog?
- **Status:** answered
- **Answer:** D-014 aprobă Argon2id și migrarea progresivă a ambelor formate scrypt după autentificare. Catalog p. 4.
- **Confirmed:** 2026-12-13
- **Who answers:** Project owner

## Q-016 · Cum normalizăm datele și aplicăm limitele înghețărilor?
- **Status:** investigating
- **Partial answer:** D-023 stabilește Europe/Bucharest și intervalele cu început inclusiv și sfârșit exclusiv. Preferința managerului este o lună cumulată anual pe membru, fracționabilă între abonamente (4c, 5b, D-018). Vezi [interviul](../../INTERVIEW.md).
- **Blocks:** Care sunt N zile pe an și M zile pe suspendare? An calendaristic sau 12 luni mobile? Cum împărțim perioadele peste ani? Cum transformăm ultima zi introdusă pentru suspendare în sfârșitul exclusiv? Cum tratăm intervalele adiacente, ultima zi și depășirea expirării? Cum protejăm limita comună la cereri concurente pe abonamente diferite (D-013)?
- **Who answers:** Titulara proiectului

## Q-017 · Cum demonstrăm plata în funcție de prezenți dacă NOR plătește pe oră?
- **Status:** open
- **Evidence:** [Interviu](../../INTERVIEW.md), răspunsurile 1, 4e și 5d. Catalog P35, pp. 100–101.
- **Blocks:** Cum reflectăm prezențele efective în formula academică P35-TW11, validarea P35-F19 și demonstrarea raportului lunar, separat de practica din Q-014?
- **Who answers:** Titulara proiectului, cu profesorul dacă este necesară interpretarea cerinței academice.
