# Etapa 4 · Interpretarea cerinței academice

## Q-019 · Ce convenție de durată și ce demonstrație a upgrade-ului lunar așteaptă evaluatorul?
- **Status:** investigating
- **Evidence:** Catalog Web Avansat, pp. 100–101, Q-018 și [matricea P35](../../REQUIREMENTS.md). Enunțul cere pro-rata și pune întrebarea numerică fără a specifica rezultatul. Unlimited are cel mai mare tarif standard în ambele servicii.
- **Partial answer:** Titulara a aprobat D-041–D-044. Pentru 200 lei pe 30 zile, suspendare în [5,15) și schimbare la începutul zilei 20 rămân 21 zile active și 140 lei. Prima conversie la 300 lei pentru 30 zile dă 160 lei și expirare exclusivă în ziua 50. Pe un lanț cu resetarea deja consumată, 21 zile la tariful nou valorează 210 lei, diferența este 70 lei și expirarea exclusivă cade în ziua 41. Folosim doar date de test și același motor. Demonstrația comercială pornește de la pachetul lunar de 4 ședințe către Unlimited cu pachet independent de 10. În producție, deploy-ul backend la `7996a17d870d1ca54ca506d89c98d6923f05ee65` și endpointurile comerciale și de istoric financiar au fost verificate; demonstrația live a conversiilor nu a fost posibilă deoarece membrii existenți nu aveau abonamente. Cerința de evaluare și scenariul live rămân deschise.
- **Evidence live:** Backendul integrat a fost livrat în revizia `0c564e0`. [Dovezi de deploy](../../DEPLOY.md#pr-29-și-30--integrare-și-deploy-final--24-decembrie-2026)
- **Blocks:** Confirmarea interpretării la evaluare și demonstrația completă pe live.
- **Who answers:** Profesorul, prin titulara proiectului.

## Q-020 · Care este unitatea economică a unei înghețări omise care modifică mai multe conversii?
- **Status:** answered
- **Answer:** Titulara a ales varianta B. O singură aprobare produce o singură ajustare pe lanț și monedă conform [D-061](../decisions/conversii.md). Pentru +120 RON și −120 RON din aceeași corecție păstrăm ambele diferențe și auditul, cu rezultat economic zero. Aprobările distincte rămân independente.
- **Evidence:** Confirmarea explicită a titularei din 20.12.2026 pentru 4.7.3.9.3–4.7.3.9.4. În ed8f1f9, [aggregateSettlements](../../../server/contract-reconstruction.js) aplică D-061. [Testele unitare](../../../test/contract-corrections.test.js) verifică semnele și precizia, iar [testul API](../../../test/financial-adjustments.api.test.js) confirmă aprobarea cu rezultat zero și fără mișcare de numerar.
- **Who answers:** Titulara proiectului.
