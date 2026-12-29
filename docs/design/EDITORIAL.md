# Sistem vizual editorial AMA Pilates

Titulara a aprobat definitiv identitatea Boutique Pilates + Editorial Luxury + Visual Booking + Soft Glassmorphism la 28 decembrie 2026 ([D-080](../agents/DECISIONS.md#d-080--identitatea-vizuală-ama-pilates-pentru-member-și-manager)).

Referințele vizuale oficiale sunt [MEMBER](mocks/DS-p35-member-editorial-final.html) și [MANAGER](mocks/DS-p35-manager-editorial-final.html). Registrul identifică aceste două machete și capturile care servesc la acceptarea implementării. Variantele anterioare păstrate în worktree au valoare istorică.

| Element | Sistem comun | Adaptarea rolului |
|---|---|---|
| Culoare și lumină | Tokenurile AMA din `ama-mock.css`. Fotografia existentă apare sub stratul cromatic, cu estompare discretă. Antetul folosește 88% opacitate și blur de 18 px. Cardurile operaționale au 94% opacitate. | MANAGER folosește aceeași fotografie într-o introducere compactă. Contrastul dintre suprafețele espresso, salvie și accentele champagne crește în tema dark. |
| Tipografie și spațiere | Georgia pentru titluri editoriale și ore, font de sistem pentru informații și controale. Aceleași trepte de spațiere, aceleași raze și zone tactile de minimum 44 px. | Calendarul MANAGER alocă spațiul vertical în funcție de durata clasei. Detaliile complete rămân în dialog. |
| Antet și navigare | Logo, temă, cont, patru destinații orizontale și bară inferioară cu pictograme pe telefon. | MANAGER grupează Orar, Membri, Finanțe și Studio. Studio oferă legături interne pentru catalog, instructori, rapoarte și configurări. |
| Carduri și stări | Stări etichetate prin text și culoare. Salvie pentru confirmare și recurență, bej pentru așteptare și excepții, roz stins pentru anulări. | Fotografiile de clasă rămân în MEMBER. MANAGER folosește poziția pe axa orară, o margine cromatică și coloane pentru suprapuneri. |
| Dialoguri și formulare | Dialog HTML modal, suprafață aproape opacă, fundal estompat, controale comune și focus vizibil. Panou din partea de jos pe telefon. | MEMBER alege accesul. MANAGER consultă participanții și acțiunile, iar formularele separă erorile de orar, de capacitate și de eligibilitate. |

Fundamentul aprobat este în `mocks/member-editorial.css`, cu finisaje și controale comune în `mocks/ama-editorial.css`. `mocks/manager-editorial.css` adaugă calendarul și reprezentările manageriale. Versiunile aprobate rămân disponibile pentru comparație.

Ultima rafinare folosește `mocks/ama-editorial-final.css` pentru ambele roluri. Fotografia este fixă în raport cu fereastra și rămâne discret vizibilă la derulare. Suprafețele generale au 89% opacitate, cardurile informative 94%, iar calendarul MANAGER și cardul digital QR 97%. Dialogurile și controalele de formular păstrează suprafețele opace din machetele aprobate.

## Acoperirea machetei MANAGER

Referință după sincronizarea remote: `origin/main`, `29b6d2c`. [Contractele și exemplele existente](../../API.md).

- **Orar** — orar, opțiuni pentru sală și instructor, clasă/serie, anulare, listă de participanți (C-019 operațional, C-021, C-026) și prezențe (C-022). E-mailurile exemplificate folosesc domeniul rezervat `example.test` și apar în contextul clasei.
- **Membri** — fișă pentru un membru deja identificat, abonamente și sold (C-007, C-010), activare după plată (C-026), înghețări (C-008/C-009), conversii (C-013–C-015), expirări și remindere (C-025).
- **Finanțe** — istoric, chitanță demonstrativă, obligații și decontări (C-018, C-027, C-028).
- **Studio** — catalog și ferestre off-peak (C-017), consum și simultaneitate (C-012), lista de așteptare (C-020), neprezentări (C-022), instructori eligibili (C-021), tarife și rapoarte (C-024).

La data machetei, calendarul citea în aplicație aparițiile claselor. Ruta de scriere a blocajelor există, iar răspunsul de citire a orarului conține doar `occurrences`. Blocajele deja desenate sunt exemple locale. Pentru afișarea după reîncărcare a fost propus contractul C-033. Rutele de abonamente, sold și istoric financiar cer identificatorul membrului. În `origin/main` lipsește o rută MANAGER de căutare după nume sau e-mail. Macheta afișează direct o fișă de exemplu și explică această limitare.

Catalogul distinge oferta NOR consemnată în interviu de produsele academice AMA Pilates. Prețurile ilustrate provin din [lista comunicată și catalogul academic](../../PLANS.md#22-lista-de-prețuri). În Finanțe, cifrele apar ca date demonstrative, cu fluxul de numerar, obligațiile, mișcările de decontare și deficitele contractuale prezentate separat conform C-027.

## Secvența de implementare aprobată

1. Extrage componentele comune de identitate, temă, stări, formulare și dialog din machetele aprobate și integrează-le în punctele de intrare React existente.
2. Integrează grila MEMBER, dialogul său de rezervare și zonele de acces pe contractele existente. Păstrează verificările de acces și stările distincte pentru plată, ofertă și confirmare.
3. Integrează calendarul MANAGER și agenda adaptivă, apoi adaugă gradual secțiunile pe contractele verificate. Propune separat datele lipsă pentru citirea blocajelor persistate.
4. Verifică fluxurile pe roluri și compară capturile light/dark la 320, 390 și 1440 px cu machetele aprobate.

## Implementare și acceptare

- MEMBER React a fost acceptat vizual în ambele teme în versiunea `faf73e4`. Registrul separă această acceptare de aprobarea machetei D-080.
- MANAGER React folosește cadrul editorial comun și afișează blocajele persistate prin C-033. Fișa consultă un membru activ după e-mail exact prin C-032. Permisiunile și validarea rămân pe server. [Contracte](../../API.md)
- Calendarul MANAGER ordonează evenimentele pe minute locale, alocă coloane distincte la suprapuneri și prezintă detaliile complete în dialog. Pe telefon, aceeași săptămână este accesibilă ca agendă zilnică.
- Capturile React din registru folosesc exclusiv date sintetice. Scenariul Chromium compară Orar, Membri, Finanțe, Studio și dialogul clasei cu macheta D-080. Titulara a acceptat implementarea React MANAGER vizual și funcțional la 2026-12-29, pe baza versiunii `9e48b87`. [Scenariul de verificare](../../scripts/check-manager-ui.js)
