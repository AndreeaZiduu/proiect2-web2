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

## D-051 · Reconstituirea și corectarea drepturilor contractuale
- **Status:** approved
- **Rule:** Doar managerul aprobă explicit, după motivare, reconstituire din datele istorice și simularea consecințelor conform D-048. Suma rezultă din calculul demonstrat. Refuzăm fără efecte cazurile nereconstituibile. Păstrăm situațiile anterioară și corectată, calculul, motivul, operatorul și momentul aprobării. Aplicăm drepturile corectate consecvent, respectând consumul, drepturile exercitate, resetarea unică și înghețările fără dublă contabilizare. Nu rescriem conversii sau tranzacții confirmate. La diferență zero păstrăm auditul fără mișcare de bani.
- **Why:** Corectarea trebuie să poată fi demonstrată și la următoarea conversie.
- **Evidence:** Planul 4.7 și clarificarea financiară aprobate de titulară la 19.12.2026, [contracte](../contracts/conversii.md).
- **Confirmed:** 2026-12-19

## D-052 · Obligația retroactivă și scadența locală
- **Status:** approved
- **Rule:** Plafonul și refuzul integral din D-047 rămân obligatorii pentru conversiile comerciale obișnuite. La aprobarea explicită a unei ajustări negative demonstrate conform D-051 recunoaștem integral obligația distinctă, chiar peste disponibil. Evidențiem deficitul managerului la simulare și după aprobare. Scadența este data locală a aprobării în Europe/Bucharest plus 9 zile calendaristice. Pentru conversie rămâne data locală a confirmării plus 9 zile. Întârzierea începe după ziua scadenței. Deficitul nu creează încasări, restanțe ale membrei sau retrageri de drepturi.
- **Why:** Aprobarea stabilește oficial datoria pentru eroarea reconstituită. O bază verificată insuficientă diferă de un istoric neverificabil.
- **Evidence:** Planul 4.7 și clarificarea financiară aprobate de titulară la 19.12.2026, [contracte](../contracts/conversii.md).
- **Confirmed:** 2026-12-19

## D-053 · Restituirea efectivă și titularul dezactivat
- **Status:** approved
- **Rule:** Obligația rămâne activă inclusiv după dezactivarea titularului. Managerul o poate consulta și confirma ca achitată integral o singură dată, inclusiv în deficit, fără reactivare. Serverul stabilește occurredAt la confirmarea curentă. Pentru o restituire anterioară managerul furnizează momentul real, justificarea și dovada documentară. Păstrăm separat recordedAt. După o eroare verificăm rezultatul operațiunii și reconciliem plata fizică fără repetare automată.
- **Why:** O eroare de înregistrare nu anulează o restituire fizică.
- **Evidence:** Planul 4.7 și clarificarea financiară aprobate de titulară la 19.12.2026, [contracte](../contracts/conversii.md).
- **Confirmed:** 2026-12-19

## D-054 · Vizibilitatea istoricului financiar
- **Status:** approved
- **Rule:** Titularul consultă propriul istoric simplificat cu data ajustării, suma, moneda, explicația comercială, starea, scadența și data restituirii efective. Excludem notele interne, dovezile, incidentele tehnice, cheile și auditul. Recepția păstrează accesul individual din C-015 și C-018. Deficitul intern, registrul global de restituiri, aprobările retroactive și reconcilierea sunt rezervate managerului. Instructorul nu are acces comercial.
- **Why:** Explicația comercială trebuie separată de justificarea internă.
- **Evidence:** Planul 4.7 și clarificarea financiară aprobate de titulară la 19.12.2026, [contracte](../contracts/conversii.md).
- **Confirmed:** 2026-12-19

## D-055 · Sold contractual, obligații și flux de numerar
- **Status:** approved
- **Rule:** Pentru același lanț și aceeași monedă, soldul net este suma încasărilor eligibile confirmate din achiziție, conversii și ajustări pozitive minus toate obligațiile recunoscute din conversii și ajustări negative, inclusiv cele achitate. Deducem fiecare obligație o singură dată la recunoaștere. Disponibilul este max(0, sold), deficitul max(0, −sold). Acceptăm deficit numai cu origine demonstrată conform D-052. Verificăm fiecare eveniment în ordinea contractuală, fără a valida retroactiv o conversie peste plafon.
- **Why:** La 400 lei încasați și 600 lei datorați, soldul rămâne −200 lei și deficitul 200 lei inclusiv după restituirea integrală.
- **Evidence:** Planul 4.7 și clarificarea financiară aprobate de titulară la 19.12.2026, [contracte](../contracts/conversii.md).
- **Confirmed:** 2026-12-19

## D-056 · Reconcilierea indicatorilor pe perioade
- **Status:** approved
- **Rule:** Pentru același domeniu și aceeași monedă, fluxul net este suma încasărilor efective minus restituirile efective din FinancialEntry după occurredAt. Folosim recordedAt pentru audit. Recunoaștem obligația la confirmarea conversiei sau la aprobarea ajustării. La data de referință, rămasul de restituit este totalul obligațiilor recunoscute minus plățile efective asociate acestora. Evidențiem separat partea întârziată. Plata scade numerarul și suma neachitată, fără a modifica totalul istoric recunoscut sau soldul contractual. Separăm mișcările incidentelor din D-046 de baza eligibilă.
- **Why:** Pe același perimetru eligibil, soldul net este fluxul net cumulat minus obligațiile neachitate. O obligație din decembrie achitată în ianuarie produce ieșirea de numerar în ianuarie.
- **Evidence:** Planul 4.7 și clarificarea financiară aprobate de titulară la 19.12.2026, [contracte](../contracts/conversii.md).
- **Confirmed:** 2026-12-19

## D-057 · Ajustări pozitive neachitate
- **Status:** approved
- **Rule:** O ajustare pozitivă aprobată blochează conversiile numai pe lanțul afectat până la încasarea efectivă și înregistrarea diferenței. Nu suspendăm accesul sau drepturile acordate. Majorăm soldul o singură dată la încasarea reală. După soluționarea tuturor diferențelor pozitive neachitate reevaluăm eligibilitatea normală. Nu compensăm automat obligații și nu amestecăm achizițiile independente.
- **Why:** O diferență de încasat nu dovedește o intrare de numerar.
- **Evidence:** Planul 4.7 și clarificarea financiară aprobate de titulară la 19.12.2026, [contracte](../contracts/conversii.md).
- **Confirmed:** 2026-12-19

## D-058 · Conversii care nu agravează deficitul
- **Status:** approved
- **Rule:** Aplicăm D-045–D-050 și D-057 inclusiv în deficit. Cu sold verificat, o conversie trebuie să respecte plafonul D-047 și max(0, −(sold + M)) ≤ max(0, −sold), unde M este decontarea semnată. În deficit refuzăm orice restituire comercială suplimentară. La zero putem confirma fără mișcare. La M pozitiv cerem încasarea integrală efectivă și înregistrarea ei atomică, inclusiv când reduce doar parțial deficitul. Obligația existentă rămâne integrală până la plată. Nu transferăm deficitul pe alte lanțuri.
- **Why:** La sold −200 lei, o încasare de 50 lei duce soldul la −150 lei fără să stingă vreo parte din obligația de 600 lei.
- **Evidence:** Planul 4.7 și clarificarea financiară aprobate de titulară la 19.12.2026, [contracte](../contracts/conversii.md).
- **Confirmed:** 2026-12-19

## D-059 · Înghețări retroactive omise și lanțul afectat
- **Status:** approved
- **Rule:** În 4.7.3.9 corecția factuală permisă este exclusiv înregistrarea unei înghețări retroactive omise, inclusiv cu derogările deja aprobate conform D-031. Recalculăm consecințele contractuale și financiare demonstrabile asupra întregului lanț afectat, inclusiv asupra succesorilor, conform D-048 și D-051. Modificarea sau anularea unei înghețări existente rămâne în afara acestui domeniu.
- **Why:** Cerința de retroactivitate din catalogul P35, p. 101, privește înghețările. O omisiune poate afecta și conversiile ulterioare.
- **Evidence:** Propunerea A din analiza 4.7.3.9.1, aprobată de titulară la 20.12.2026, [C-018](../contracts/conversii.md).
- **Confirmed:** 2026-12-20

## D-060 · Continuitatea valorilor exacte după corecție
- **Status:** approved
- **Rule:** Recalculăm în ordine contractuală valorile exacte și resturile de rotunjire ale lanțului afectat conform D-042 și D-051. Păstrăm distinct istoricul original și situația corectată, inclusiv resturile matematice ale fiecărei versiuni. Conversiile viitoare folosesc situația corectată demonstrabilă. Nu rescriem conversiile sau tranzacțiile confirmate.
- **Why:** O corecție poate schimba și fracțiunea de ban transmisă conversiei următoare. Suma decontată singură nu permite reconstituirea calculului.
- **Evidence:** Propunerea B din analiza 4.7.3.9.1, aprobată de titulară la 20.12.2026, [C-018](../contracts/conversii.md).
- **Confirmed:** 2026-12-20

## D-061 · O ajustare economică pentru o înghețare retroactivă omisă
- **Status:** approved
- **Rule:** Pentru o singură înghețare omisă aprobată conform D-059, pe același lanț contractual și în aceeași monedă, recunoaștem o singură ajustare economică. Suma este totalul diferențelor individuale demonstrabile de decontare (corectată minus anterioară pentru fiecare conversie afectată). Păstrăm integral diferențele, valorile exacte, resturile matematice și situațiile before și corrected conform D-042 și D-060. Regula acoperă semne identice, semne opuse și rezultat zero, cu audit fără mișcare de numerar la zero conform D-051. Nu compensăm obligații, ajustări sau incidente deja recunoscute și nici efectele unor aprobări distincte.
- **Why:** Recalcularea unei singure omisiuni poate modifica mai multe decontări succesive. Stabilim valoarea corecției o singură dată, fără a adăuga separat valorile propagate între conversii.
- **Evidence:** Alegerea comercială a titularei proiectului din 20.12.2026, varianta B pentru [Q-020](../questions/conversii.md), aplicabilă [C-018](../contracts/conversii.md).
- **Confirmed:** 2026-12-20

## D-062 · Persistența corecțiilor contractuale aprobate
- **Status:** approved
- **Rule:** Pentru fiecare aprobare D-061 legăm înghețarea omisă și ajustarea financiară de o singură ContractCorrection. Snapshot-ul versionat al ajustării păstrează lanțul complet anterior și corectat. Materializăm relațional baza expirării, valoarea exactă, drepturile Unlimited aplicabile și restul la capătul lanțului din momentul aprobării. Legăm explicit versiunile succesive pe rădăcină. Verificăm concordanța, unicitatea și imutabilitatea în PostgreSQL. Conversia următoare folosește exclusiv restul aplicabil, verificat de check_conversion_chain(). Păstrăm istoricul original și permitem asocierea ulterioară a plății reale.
- **Why:** D-060 cere continuitate demonstrabilă inclusiv când se schimbă fracțiunea transmisă. Originalul rămâne disponibil pentru audit.
- **Evidence:** Modelul restrâns P3 și migrarea incrementală aprobate de titulară pentru 4.7.3.9.3–4.7.3.9.4, [C-018](../contracts/conversii.md).
- **Confirmed:** 2026-12-20

## D-063 · Actualizarea ferestrelor off-peak cere o listă nevidă
- **Status:** approved
- **Rule:** În C-017, PUT /api/settings/off-peak cu windows: [] răspunde 400 INVALID_REQUEST și păstrează configurația existentă.
- **Why:** Titulara a confirmat comportamentul implementat în Activitatea B.
- **Evidence:** Clarificarea explicită a titularei proiectului din 21.12.2026 pentru [C-017](../contracts/conversii.md), în aplicarea D-049.
- **Confirmed:** 2026-12-21
