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
- Q-011 · Care este orarul real și cum se gestionează excepțiile?
- Q-012 · Ce politici se aplică rezervărilor, anulărilor și listei de așteptare?
- Q-013 · Care sunt regulile reale pentru abonamente și pachete?
- Q-014 · Ce operații revin fiecărui rol în studio?
- Q-015 · Cum aliniem scrypt cu bcrypt sau Argon2 din catalog?
- Q-016 · Cum normalizăm datele și aplicăm limitele înghețărilor?

---

## Q-001 · What should the application do and who will use it?
- **Status:** investigating
- **Partial answer:** P35 gestionează abonamente, clase și prezențe pentru un studio Pilates. Utilizatori conform D-006. Variabilele reale rămân de documentat.
- **Blocks:** Parametrii și vocabularul studioului.
- **Who answers:** Project owner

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
- **Partial answer:** D-006–D-010 acoperă conturile și rolurile. Catalogul rezervă înghețările retroactive managerului, cu motiv. Restul permisiunilor operaționale rămân în Q-014.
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
- **Status:** open
- **Blocks:** Datele claselor, sălile, capacitățile și înlocuirile.
- **Who answers:** Project owner

## Q-012 · Ce politici se aplică rezervărilor, anulărilor și listei de așteptare?
- **Status:** open
- **Blocks:** Termene, confirmare, neprezentări și penalizări.
- **Who answers:** Project owner

## Q-013 · Care sunt regulile reale pentru abonamente și pachete?
- **Status:** open
- **Blocks:** Prețuri, monedă, expirare, limite anuale și minime, calendar, capete de interval, înghețări peste an, pro-rata, rotunjire, off-peak și ordinea consumului.
- **Who answers:** Project owner

## Q-014 · Ce operații revin fiecărui rol în studio?
- **Status:** open
- **Blocks:** Permisiuni operaționale, check-in, plata instructorilor, anulări târzii și validarea calculului lunar.
- **Who answers:** Project owner

## Q-015 · Cum aliniem scrypt cu bcrypt sau Argon2 din catalog?
- **Status:** open
- **Blocks:** La următoarea etapă de autentificare verificăm acceptarea scrypt sau propunem migrarea cu păstrarea accesului conturilor existente. Catalog p. 4, server/credentials.js și test/credentials.test.js.
- **Who answers:** Project owner

## Q-016 · Cum normalizăm datele și aplicăm limitele înghețărilor?
- **Status:** open
- **Blocks:** Transformarea datelor din formular în zile de suspendare, fusul și ziua de referință, includerea ultimei zile, intervalele adiacente, înghețarea în ultima zi sau peste expirare, împărțirea peste ani și fereastra anuală. Trebuie confirmat dacă limita se aplică per abonament sau pe toate produsele unui membru. Q-013 rămâne deschisă pentru valorile și politicile reale.
- **Who answers:** Project owner
