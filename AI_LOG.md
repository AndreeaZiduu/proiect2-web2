# AI_LOG - Proiect P35

## 2026-12-09 · Configurarea skill-ului Graffino
- Am cerut:  Verificarea skill-ului original și identificarea motivului pentru care lipsea folderul docs/design/
- Am primit: Codex a identificat că proiectul era configurat pentru aplicații fără interfață vizuală, deși skil-ul instalat includea și această componentă.
- Ce am respins sau corectat și de ce: Am aprobat și configurția pentru aplicații cu interfață vizuală și ân urma realizării verificării cu cei trei subagenți am cerut corectarea denumirilor capturilor de ecran și clarificarea regulii de publicare a machetelor..
- Ce am învățat: Întotdeauna trebuie verificate rezultatele agentului, nu doar să accept ce îmi spune el.

## 2026-12-09 · Analiza evaluării proiectului P10
- Am cerut: Verificarea problemelor identificate de către evaluatorul AI la proiectul anterior și găsirea unor soluții pentru a nu le repeta.
- Am primit: Codex a confirmat mai multe probleme, printre care lipsa CI-ului și probleme mari de securitate și a propus 25 de reguli pentru proiectul P35.
- Ce am respins sau corectat și de ce: Am comparat regulile cu cerințele profesorului și am cerut corectarea regulilor marcate ca opționale, dar pe care profesorul le-a marcat ca obligatorii, cum ar fi autentificarea.
- Ce am învățat: Cerințele profesorului trebuie să aibă prioritate și trebuie verificate constant deoarece AI-ul nu este întotdeauna corect, dar și faptul că greșelile anterioare pot fi transformate în reguli pentru proiecte următoare.

## 2026-12-11 · Configurarea și automatizarea deployment-ului
- Am cerut: Ajutor pentru publicarea aplicației pe AWS, conform cerințelor din laborator.
- Am primit: Un plan de configurare a serverului, a bazei de date, a conexiunii HTTPS și a deployment-ului automat pe GitHub Actions
- Ce am respins sau corectat și de ce: Am avut erori de configurare și am cerut identificarea cauzelor și verificarea efectivă a funcționării aplicației.
- Ce am învățat: Cum poate fi publicată o aplicație pe un server extern și cum pot fi publicate automat modificările după integrarea lor în ramura main.

## 2026-12-11 · Evaluarea soluției de backup automat
- Am cerut: O soluție pentru automatizarea copiilor de siguranță ale bazei de date
- Am primit: Un plan pe care l-am considerat mult prea complex pentru aplicația mea, care presupunea utilizarea unor servicii AWS suplimentare.
- Ce am respins sau corectat și de ce: Am respins implementarea soluției complexe și am decis să păstrez backup-ul manula, a cărei restaurare fusese deja verificată.
- Ce am învățat: Că o soluție mai complexă nu este neapărat cea potrivită pentru proiectul meu, ci este mai importantă alegerea unei soluții care corespunde cerințelor și pe care o înțeleg.

## 2026-12-12 · Autentificare și roluri multiple
- Am cerut: Implementarea unui sistem de autentificare pentru cele patru roluri din aplicație.
- Am primit: O soluție care permitea un singur rol pentru fiecare cont creat.
- Ce am respins sau corectat și de ce: Am ales totuși roluri multiple deoarece un instructor poate să fie în același timp și membru.
- Ce am învățat: Cum să am o discuție cu agentul, dar și faptul că un utilizator are mai multe roluri atribuite, dar doar unul activ și reprezintă rolul pe care îl are utilizatorul în acel moment.

## 2026-12-12 · Înghețarea abonamentelor
- Am cerut: Implementarea mecanismului de înghețare temporară.
- Am primit: O soluție care verifică perioadele de înghețare și recalculează data expirării abonamentului.
- Ce am respins sau corectat și de ce: Am cerut verificări suplimentare pentru a evita suprapunerea perioadelor și problemelor cauzate de cereri simultane.
- Ce am învățat: Testele trebuie să verifice toate posibilitățile care se pot întâmpla, chiar și cele mai neobișnuite, deoarece pot produce erori care nu apar în utilizarea normală a aplicației.

## 2026-12-13 · Dezvoltarea interfeței AMA Pilates
- Am cerut: Implementarea în React a mockup-urilor aprobate și proiectarea paginii de înregistrare.
- Am primit: O interfață funcțională pentru autentificare și selectarea rolurilor, precum și mockup-ul paginii de înregistrare.
- Ce am respins sau corectat și de ce: Am observat că aplicația bloca autentificările după mai multe conectări reușite și am cerut corectarea acestei probleme.
- Ce am învățat: Că este importantă testarea manuală a aplicației, chiar dacă testele automate au trecut.

## 2026-12-15 · Documentarea interviului și implementarea catalogului
- Am cerut: Organizarea informațiilor obținute din interviu și implementarea catalogului de servicii pe baza ofertei reale a studioului.
- Am primit: Documentele INTERVIEW.md și PLANS.md completate, și implementarea serviciilor și abonamentelor.
- Ce am respins sau corectat și de ce: Separarea ofertei reale a studioului de produsele obligatorii din cerințele proiectului, deorecea acestea nu coincid în totalitate.
- Ce am învățat: Importanța stabilirii regulilor de business înainte de implementare.

## 2026-12-16 · Implementarea API-ului și a regulilor de înghțare a abonamentelor
- Am cerut: Implementarea API-ului pentru gestionarea abonamentelor și a regulilor de înghețare, conform cerințelor twist-ului.
- Am primit: Un backend funcțional pentru gestionarea abonamentelor, cu verificarea permisiunilor utilizatorilor și a limitelor de înghețare.
- Ce am respins sau corectat și de ce: Am modificat durata minimă de înghțare propusă de agent de la 7 la 4 zile și am decis să amân integrarea unor modificări și funcționalități până la clarificarea unor cerințe cu profesorul.
- Ce am învățat: Faptul că toate testele automate trec nu garantează respectarea integrală a cerințelor și este importantă verificarea conformității implementării cu cerințele obligatorii.

## 2026-12-17 · Soldul ședințelor și politicile de consum ale abonamentelor
- Am cerut: Planificarea și implementarea evidenței ședințelor disponibile, a politicilor de consum și a gestionării abonamentelor simultane, conform cerințelor profesorului.
- Am primit: Un plan de implementare pentru gestionarea soldului ședințelor și a celor două politici de consum, însoțit de întrebări privind regulile de selecție a abonamentelor. După clarificarea acestora, agentul a implementat funcționalitățile și a adăugat 33 de teste automate noi.
- Ce am respins sau corectat și de ce: Pe baza clarificărilor primite de la profesor, am cerut implementarea ambelor politici de consum ale abonamentelor, cu posibilitatea ca managerul să aleagă politica utilizată. De asemenea, am cerut ca membrii să poată selecta manual abonamentul folosit la rezervare și ca posibilitatea de a avea mai multe abonamente active simultan să fie configurabilă, dar activă implicit.
- Ce am învățat: Că este importan să clarific cerințele obligatorii și să analizez propunerile agentului AI pentru a găsi soluții cît mai potrivite și pentru a ajunge la o combinație între cerințele obligatorii ale proiectului care trebuie respectate și nevoile studioului intervievat.

## 2026-12-19 · Conversii și gestionarea istoricului financiar
- Am cerut: Implementarea mecanismului de conversie între abonamente, calcularea diferențelor financiare și gestionarea corectă a istoricului contractual.
- Am primit: Un sistem de simulare și confirmare a conversiilor, cu evidența încasărilor, restituirilor și posibilitatea corectării retroactive a unor operațiuni.
- Ce am respins sau corectat și de ce: Am cerut verificări suplimentare pentru a mă asigura că operațiunile financiare nu sunt înregistrate de două ori, că istoricul abonamentelor este păstrat și că modificările retroactive nu afectează incorect soldurile.
- Ce am învățat: Că este importantă păstrarea unui istoric financiar corect, dar și faptul că modificarea unui abonament poate influența mai multe operațiuni ulterioare.

## 2026-12-21 · Verificarea și publicarea funcționalităților de conversie și gestiune financiară
- Am cerut: Verificarea funcționalităților de conversie a abonamentelor, evidenței financiare și a catalogului comercial, precum și publicarea acestora pe serverul AWS.
- Am primit: Am preferat actualizarea punctuală a dependenței vulnerabile în locul actualizării forțate a mai multor pachete. De asemenea, am verificat integritatea backupului bazei de date și posibilitatea restaurării acestuia înainte de aplicarea migrărilor și am ales să nu introduc date financiare artificiale în producție pentru testarea conversiilor.
- Ce am respins sau corectat și de ce: Am preferat actualizarea punctuală a dependenței vulnerabile în locul actualizării forțate a mai multor pachete. De asemenea, am realizat și verificat personal backup-ul bazei de date înainte de aplicarea migrărilor și am ales să nu introduc date financiare artificiale în producție pentru testarea conversiilor.
- Ce am învățat: Că realizarea unui backup nu este suficientă dacă nu verific și posibilitatea restaurării acestuia. Am înțeles și importanța verificării securității dependențelor și a testării funcționalităților după publicarea aplicației.
