# P35 · Activități

Ordinea aprobată urmează Laboratorul 2, pp. 13 și 20. [Matricea](docs/REQUIREMENTS.md) păstrează criteriile individuale.

## Checkpoint · 13 decembrie 2026, 23:59
- [x] Schelet live, HTTPS, login, health, CI pe PostgreSQL, deploy automat și migrări inițiale.
- [x] Fișa citită, README, diagramă, Compose local, matrice P35, registru și listă de activități pregătite local.
- [ ] Documentează cu acord interviul managerului și al instructorului. Leagă cel puțin o decizie de un răspuns real. Completează variabilele din README și PLANS.md.
- [x] Primul /plan pentru twist a fost aprobat. Păstrează separat prototipul cu rol unic, fără publicare.
- [ ] Verifică pe revizia predată existența documentelor, istoricul pe minimum trei zile și predarea checkpointului.

## Nucleu · obiectiv 20 decembrie
- [x] 4.7.3.9 · Simulare, aprobare tranzacțională și aplicarea ajustărilor pentru înghețări retroactive omise (D-059–D-062, ed8f1f9). [CI verificat](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/50741047535). Q-019 rămâne deschisă.
- [x] Model, intervale normalizate, expirare și teste locale pentru limite și concurență.
- [x] Etapa 4 · Conversii și pro-rata, integrare financiară 4.7, C-017 și scenariul API P35-TW13. [Validarea consolidată a codului](https://github.com/AndreeaZiduu/proiect2-web2/actions/runs/50747965633) a trecut cu 640 de teste pe `8d2c23f`.
- [ ] PR unic din `feat/stage4-conversions` în `main` după aprobarea raportului. Verifică rezultatele joburilor de testare și scanare a secretelor pe PR. Q-019 rămâne deschisă.
- [ ] Integrează în rezervări durata verificată a clasei și selecția C-011. Leagă prezențele și check-in-ul de rezervări, apoi expune fluxurile de membru și personal în UI și verifică demonstrația live.
- [x] Machete aprobate pentru login și selectarea rolului. API C-002, deconectare și Q-015 implementate local.
- [x] Integrare locală React pentru DS-p35-login, DS-p35-role-selection și DS-p35-active-role, cu C-002 și C-003.
- [ ] Planifică separat dashboardul membrului.
- [ ] Completează accesul D-007 și matricea rol × rută pe operațiile de studio confirmate în Q-014.
- [ ] Clase recurente, rezervări concurente, promovare automată cu termen, QR, prezențe și penalizări.
- [ ] Interfața pentru încasări și istoricul financiar, PDF, restanțe, remindere și rapoarte. Verifică o lună reală cu managerul.
- [x] Conturi și personal + Brevo · PR #37 instalat la `b1aa440`. Verificarea vizuală și livrarea pentru înregistrare, recuperare și invitație sunt confirmate pe live. Protecția ultimului manager și notificările automate rămân acoperite prin teste locale. [Validarea pe live](docs/DEPLOY.md#activarea-brevo-și-probele-manuale-pe-live) · [Dovezi locale](docs/REQUIREMENTS.md#conturi-și-personal--verificare-locală).
- [ ] Seed real autorizat, demo live cu managerul, feedback și corecții.

## Finisare generală

- [ ] INSTRUCTOR · Localizează în limba română selectorul de lună din raportul de remunerație.
- [ ] MANAGER · Grupează catalogul pe servicii, compactează denumirile și aliniază uniform prețurile și butoanele.
- [ ] RECEPTIONIST · Încarcă la cerere soldurile abonamentelor istorice din fișa membrului.
- [ ] RECEPTIONIST · Verifică afișarea catalogului populat pe live și testează un scaner USB fizic dacă este disponibil.
- [ ] Securitate · Verifică și remediază cele două constatări moderate preexistente din `minimatch` și `@isaacs/nonrecursive-glob-match`.
- [ ] MEMBER · Adaugă o pagină dedicată abonamentelor și ofertelor disponibile, alimentată prin API. Verifică și afișarea contextuală a catalogului populat pe live.
- [ ] Infrastructură · Reevaluează înainte de predare oportunitatea unui domeniu propriu pentru aplicație și expeditor.
- [ ] Brevo · Verifică live livrarea automată pentru expirarea abonamentelor și promovarea de pe lista de așteptare, după aprobarea trimiterilor către inboxul de test.

## Configurare înainte de evaluare

- [ ] MANAGER · Confirmă zilele și intervalele off-peak în Europe/Bucharest, configurează ferestrele aprobate conform D-049/C-017 și verifică eligibilitatea înainte de evaluare.

## Predare · 10 ianuarie 2027, 23:59
- [ ] Verifică toate rândurile matricei, inclusiv testele CI, securitatea, accesibilitatea și smoke pe live. Actualizează README, API și arhitectura.
- [ ] SUBMISSION.md cu dovezi, limitări, pași pentru twist și acces de evaluare conform instrucțiunilor profesorului. Video pe live de 3–5 minute cu voce. Formular Classroom. Jurnalul AI rămâne exclusiv al titularei.
- [ ] După termen, îngheață codul. Verifică raportul AI din 12 ianuarie și pregătește eventualul RESPONSE.md până pe 13 ianuarie.
