# Etapa 4 · Conversii

Reguli academice aprobate pentru implementare după 4.0. [Oferta reală](../../../PLANS.md) și [interviul](../../../INTERVIEW.md) rămân sursele pentru NOR.

## D-041 · Catalog și compatibilitate
- **Status:** approved
- **Rule:** Păstrăm cele opt oferte NOR din [PLANS.md](../../../PLANS.md). Oferta academică în RON, în ordinea grup / individual, cuprinde 10 ședințe la 620 / 1100 pentru 7 săptămâni, Unlimited la 900 / 1700 pentru o lună și pachete off-peak de 1, 4, 8, 12 ședințe la 60 / 110, 220 / 390, 400 / 750, 590 / 1040. Cele de 4, 8 și 12 au o lună, 6 săptămâni și respectiv 2 luni. Fără Unlimited off-peak. O ședință unică, inclusiv off-peak, rămâne ofertă cu un credit în catalog (D-022), legată exclusiv de o instanță rezervată, fără valabilitate proprie, activare ca abonament, înghețare sau conversie. Rezervarea se implementează ulterior. Permitem toate direcțiile între produse eligibile distincte pentru același serviciu, inclusiv între proveniențe și între pachete și Unlimited. Excludem grup ↔ individual și același produs chiar după schimbarea tarifului.
- **Why:** Separăm oferta documentată la NOR de produsele și regulile academice (D-015, D-016).
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară la 19.12.2026, [contracte](../CONTRACTS.md).
- **Confirmed:** 2026-12-19

## D-042 · Pro-rata și rotunjire pe lanț
- **Status:** approved
- **Rule:** Un singur motor. Pentru valoarea contractuală V, totalul N și consumul K calculăm în ordine U = V/N, C = U×K, R = V−C, D = P−R, unde P este valoarea contractuală efectiv acordată destinației. Pachetele folosesc ședințele nete din D-033, fără plafon temporal al valorii. Unlimited folosește zile active. Prețurile și decontările sunt Decimal, calculele folosesc fracții exacte în bani cu BigInt, fără floating-point. Pentru restul anterior E (inițial zero) decontăm M = round(D+E, 2) în lei, half-away-from-zero, apoi păstrăm E nou = D+E−M. Audităm D, E anterior, M și E nou. Rotunjim numai la decontare. Restul de cel mult jumătate de ban rămâne în lanț, se arhivează la final și nu constituie credit, plată sau compensare.
- **Why:** Conversiile inverse și repetate nu trebuie să genereze valoare din rotunjiri. La 500 lei pentru 8 ședințe cu 3 consumate rămân 312,50 lei. Pentru 740 lei se achită 427,50 lei.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară la 19.12.2026, [contracte](../CONTRACTS.md).
- **Confirmed:** 2026-12-19

## D-043 · Durata și resetarea unică
- **Status:** approved
- **Rule:** La prima conversie acordăm durata integrală a destinației de la confirmare, indiferent de direcție sau semnul sumei. Nu cumulăm perioadele și afișăm inclusiv scurtarea. Toate conversiile ulterioare păstrează expirarea efectivă ajustată conform D-048. Pachetele primesc mereu toate ședințele la preț integral. Fiecare achiziție independentă începe un lanț nou. Păstrăm rădăcina și impunem în PostgreSQL cel mult o resetare per rădăcină, inclusiv la revenirea la un plan anterior. Folosim D-023 și momentul efectiv exact, fără programare sau antedatare.
- **Why:** Prevenim resetarea artificială inclusiv prin conversii gratuite sau repetate în aceeași zi.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară la 19.12.2026, [contracte](../CONTRACTS.md).
- **Confirmed:** 2026-12-19

## D-044 · Unlimited adaptat și zile active
- **Status:** approved
- **Rule:** La prima conversie a lanțului către Unlimited cu resetare disponibilă acordăm luna și prețul integral. După resetare P = tarif standard × zile active acordate / zilele lunii contractuale calculate de la conversie conform D-023, inclusiv pentru perioade mai lungi. Excludem suspendările viitoare păstrate. Salvăm separat tariful, durata de referință, valoarea exactă ajustată și zilele acordate. La reconversie folosim ultimele două. Numărăm zilele active anterioare și ziua curentă o singură dată pe drept dacă accesul a fost exercitat demonstrabil. O rezervare viitoare nu dovedește prezența. Blocăm cazurile ambigue care ar recupera acces consumat până la reconciliere.
- **Why:** La 300 lei pentru 30 zile, 10 zile costă 100 lei și 45 costă 450 lei. Din 100 lei pentru 10 zile rămân 50 lei după 5 zile active.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară la 19.12.2026, [contracte](../CONTRACTS.md).
- **Confirmed:** 2026-12-19

## D-045 · Direcția comercială și rolul activ
- **Status:** approved
- **Rule:** Comparăm prețul standard al destinației la confirmare cu referința sursei fixată la acordare (D-024). Păstrăm ambele valori, condițiile cumpărate și rezultatul istoric. Creșterea este upgrade, scăderea downgrade, egalitatea între produse distincte echivalență. Semnul decontării provine separat din D-042. Recepția și managerul pot finaliza upgrade sau echivalență cu plată ori zero. Numai managerul finalizează orice downgrade, orice restituire și ajustările retroactive. La downgrade cu plată managerul aprobă, confirmă încasarea și finalizează personal. Membrul consultă și simulează doar pentru sine. Instructorul nu are acces comercial. Aplicăm D-006.
- **Why:** 500 → 900 standard rămâne upgrade chiar la o valoare adaptată de 300. Dacă rămân 375 lei, managerul aprobă restituirea de 75 lei.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară la 19.12.2026, [contracte](../CONTRACTS.md).
- **Confirmed:** 2026-12-19

## D-046 · Încasări dovedite și reconciliere
- **Status:** approved
- **Rule:** Prețul de achiziție și reluarea activării C-006 nu dovedesc plata. Asociem încasările manuale reale cu achiziția sau conversia și păstrăm suma, moneda, operatorul, momentul financiar, momentul înregistrării și referința disponibilă. Nu generăm încasări istorice. Doar managerul poate înregistra ulterior o încasare istorică verificată documentar. Verificăm întregul lanț inclusiv valoarea transferată. Blocăm conversia afectată de date insuficiente fără pierderea accesului. Pentru M pozitiv activăm numai după acceptarea calculului actualizat și confirmarea integrală a încasării. La zero păstrăm auditul fără mișcare de bani. După eșec verificăm cheia înainte de orice reluare. Încasările fizice rămase fără conversie se înregistrează o singură dată și se semnalează imediat managerului pentru reconciliere sau returnare reală, fără avans automat ori activare retroactivă.
- **Why:** O tranzacție PostgreSQL nu poate anula o încasare fizică.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară la 19.12.2026, [contracte](../CONTRACTS.md).
- **Confirmed:** 2026-12-19

## D-047 · Restituiri în nouă zile calendaristice
- **Status:** approved
- **Rule:** La M negativ managerul aprobă și activează imediat destinația, fixând separat obligația și scadența la data locală + 9 zile calendaristice. Restanța începe după ziua scadenței. Noua obligație nu poate depăși încasările confirmate ale lanțului minus obligațiile anterioare, numărate o singură dată inclusiv după plată. Refuzăm integral dacă baza nu ajunge. Managerul confirmă o singură dată restituirea efectuată. Fără închidere automată, portofel, compensare sau obligație de a cumpăra. Trecerea timpului, expirarea și conversiile ulterioare nu modifică datoria. Întârzierea nu afectează drepturile sau conversiile eligibile.
- **Why:** Termen academic aprobat de titulară, fără atribuire studioului sau interpretare juridică.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară la 19.12.2026, [contracte](../CONTRACTS.md).
- **Confirmed:** 2026-12-19

## D-048 · Reconcilierea înghețărilor
- **Status:** approved
- **Rule:** Implicit toate pachetele multiple și Unlimited permit înghețarea. Aplicăm D-028–D-032, inclusiv 30 zile pe membru și an, minimum 4, derogările și suprapunerile pe abonament. Blocăm conversia în suspendare activă. Păstrăm istoricul și consumul anual încheiat. Prima resetare pornește de la durata nouă fără zilele încheiate. Ulterior scădem din expirarea efectivă toate prelungirile viitoare deja incluse. Reevaluăm intervalele după început și ID pe baza disponibilă la fiecare pas conform D-030. Readăugăm doar zilele transferate, o singură dată. Anulăm la confirmare intervalele neeligibile anunțate în simulare și eliberăm zilele aferente pe ani. Retroactivitatea financiară cere motiv, reconstituire din snapshot-uri, simularea consecințelor și ajustare separată aprobată de manager. Blocăm cazurile nereconstituibile. Păstrăm mișcările istorice intacte.
- **Why:** Din 30 iunie cu 10 zile viitoare incluse, păstrarea a 6 și anularea a 4 dau 26 iunie. Un interval nu își poate justifica propria prelungire.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară la 19.12.2026, [contracte](../CONTRACTS.md).
- **Confirmed:** 2026-12-19

## D-049 · Configurarea și selecția off-peak
- **Status:** approved
- **Rule:** Managerul configurează înainte de activare ziua și intervalele locale Europe/Bucharest ale ofertei, fără ore implicite. Păstrăm ferestrele cumpărate. Fără configurare validă refuzăm activarea și conversia către ofertă. Toată clasa trebuie să încapă într-o fereastră [început, sfârșit), inclusiv pentru participarea punctuală. Fără durată verificabilă produsul este neeligibil pentru clasă. După filtrarea D-037, pachetele off-peak intră în categoria PACKAGE fără prioritate specială. Păstrăm UNLIMITED_FIRST implicit, PACKAGE_FIRST, departajarea după expirare, activare și ID crescător și alegerea manuală reverificată (D-035, D-036, D-040).
- **Why:** Off-peak restrânge eligibilitatea fără o a treia politică de consum.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară la 19.12.2026, [contracte](../CONTRACTS.md).
- **Confirmed:** 2026-12-19

## D-050 · Înlocuire atomică și independența achizițiilor
- **Status:** approved
- **Rule:** Înlocuim o singură sursă activă, neepuizată și eligibilă cu o singură destinație, inclusiv când simultaneitatea este oprită. D-039 continuă să limiteze achizițiile independente. Fără cumul între lanțuri. În READ COMMITTED blocăm cheia, membrul, setările și abonamentele în ordinea ID, stabilizăm condițiile ofertei, reverificăm rolul, reluarea, soldul, înghețările, baza financiară și calculul la momentul curent. Impunem unicitatea sursei și a destinației. Închiderea sursei, acordarea destinației, resetarea, înghețările, efectele financiare și auditul se confirmă împreună sau se anulează integral. Păstrăm drepturile exercitate și istoricul.
- **Why:** Alte cereri nu pot vedea două drepturi active rezultate din aceeași achiziție. Celelalte abonamente rămân independente.
- **Evidence:** Planul revizuit al Etapei 4 aprobat de titulară la 19.12.2026, [contracte](../CONTRACTS.md).
- **Confirmed:** 2026-12-19
