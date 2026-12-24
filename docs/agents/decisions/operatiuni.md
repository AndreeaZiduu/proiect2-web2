# Finalizarea backendului P35

Parametrii din aceste decizii sunt decizii de produs AMA Pilates aprobate de titulară. Practica NOR rămâne documentată în INTERVIEW.md.

## D-072 · Card QR, check-in și prezență
- **Status:** approved
- **Rule:** Membrul emite cardul propriu cu token semnat valabil 60 de secunde, regenerabil. Recepția și managerul scanează pentru o rezervare existentă, inclusiv punctuală, între 15 minute înainte și 10 minute după începerea clasei, inclusiv. Verificăm drepturile alocate și off-peak la scanare fără debit nou chiar pentru ultimul credit alocat. Instructorul instanței sau managerul poate închide clasa după terminare. Numai managerul corectează prezența ulterior, cu motiv și audit. Prezențele confirmate susțin remunerația și dovada accesului în pro-rata. Istoricul fără dovezi rămâne necunoscut.
- **Why:** Rezervarea și dreptul exercitat sunt evenimente distincte.
- **Evidence:** Aprobarea A din planul pentru finalizarea backendului.
- **Confirmed:** 2026-12-24

## D-073 · Restricția la rezervare după neprezentări
- **Status:** approved
- **Rule:** Păstrăm debitarea unică și politica financiară din D-017, D-034 și D-068. Implicit, trei neprezentări în ultimele 30 zile restricționează rezervarea în avans timp de șapte zile, inclusiv la Unlimited. Managerul poate modifica pragul, perioada, durata sau dezactiva restricția. Refuzăm rezervările și înscrierile noi în lista de așteptare. Păstrăm rezervările și ofertele existente. Corecțiile intră în calcul și reluările nu dublează efectele.
- **Why:** Restricția acoperă inclusiv accesul fără sold numeric.
- **Evidence:** Aprobarea B din planul pentru finalizarea backendului.
- **Confirmed:** 2026-12-24

## D-074 · Politicile de remunerare
- **Status:** approved
- **Rule:** Pentru clasele ținute folosim tariful per participant prezent, implicit la evaluare, sau tariful orar × minute eligibile / 60. O clasă de 50 minute folosește 50 de minute. Zero prezenți în metoda per participant produce zero. Tarifele sunt configurabile per instructor și datate pentru reproducerea raportului. Plătim instructorul efectiv desemnat pentru instanță. Anularea de studio sub pragul configurabil, implicit 24 de ore, generează o compensație fixă configurabilă în ambele metode. Exact la prag nu este târzie. Aplicăm aritmetică exactă și rotunjire la ban. Managerul vede toate rapoartele și instructorul vede numai remunerația proprie. Norma întreagă rămâne evidențiată separat. Tarifele de demonstrație sunt marcate ca atare.
- **Why:** Calculul academic și calculul orar folosesc aceleași evenimente de clasă și politici reproductibile.
- **Evidence:** Aprobarea C din planul pentru finalizarea backendului, în completarea D-021.
- **Confirmed:** 2026-12-24

## D-075 · Indicatorii lunari de ocupare și retenție
- **Status:** approved
- **Rule:** Ocuparea prin rezervări folosește rezervări confirmate / capacitate. Ocuparea efectivă folosește prezențe confirmate / capacitate pentru clase ținute. Expunem ambii indicatori pe clasă și pe ora locală de începere. Retenția lunară este proporția membrilor unici prezenți în luna precedentă care participă și în cea curentă. Pentru cohortă goală rezultatul este indisponibil. Managerul are acces global. Folosim luna calendaristică în Europe/Bucharest.
- **Why:** Rezervările măsoară cererea, iar prezențele măsoară participarea efectivă.
- **Evidence:** Aprobarea D din planul pentru finalizarea backendului.
- **Confirmed:** 2026-12-24

## D-076 · Reminderele și raportul expirărilor
- **Status:** approved
- **Rule:** Persistăm notificări interne la 09:00 Europe/Bucharest cu 7, 3 și 1 zi înaintea expirării efective, ținând cont de înghețări, conversii și corecții. Nu duplicăm efectele la reluare sau concurență. Raportul folosește implicit următoarele 30 de zile, cu orizont configurabil. Brevo necesită proba de fezabilitate și destinatari exclusiv de test conform Q-009 și Q-018.
- **Why:** Calendarul notificărilor urmează drepturile efective.
- **Evidence:** Aprobarea E din planul pentru finalizarea backendului.
- **Confirmed:** 2026-12-24

## D-077 · Chitanța academică și vizibilitatea financiară
- **Status:** approved
- **Rule:** Fiecare încasare efectivă confirmată are chitanță PDF academică, fără statut fiscal, cu identificator stabil și unic, emitent, membru, dată, sumă, monedă și operațiune. Accesul este permis managerului, recepției și membrului titular pentru documentele proprii. Expunem separat încasările, obligațiile în ambele sensuri, sumele decontate și deficitele contractuale. Păstrăm istoricul și auditul. Clasificarea drept întârziată cere o scadență aprobată. Politica F privind plata integrală a achizițiilor și decontarea parțială a regularizărilor este aplicată prin D-078 și D-079.
- **Why:** Documentul urmărește o încasare dovedită, iar starea obligației urmărește faptele financiare.
- **Evidence:** Aprobarea F din planul pentru finalizarea backendului, pentru partea compatibilă cu contractele curente.

## D-078 · Achiziția obișnuită după plata integrală
- **Status:** approved
- **Rule:** Recepția și managerul confirmă încasarea integrală și activarea noului abonament în aceeași tranzacție. O ședință punctuală cerută înaintea încasării nu este o rezervare confirmată. Recepția sau managerul verifică eligibilitatea și capacitatea și confirmă rezervarea și încasarea integrală atomic. O ofertă de așteptare folosește termenul deja stabilit. Diferența pozitivă la conversie rămâne integrală conform C-014. La anulare eligibilă sau de studio, suma punctuală încasată devine obligație integrală de restituit. Anularea tardivă sau neprezentarea păstrează încasarea. Păstrăm datele și regulile de reconciliere ale tranzacțiilor istorice, cu documentarea încasărilor reale și prevenirea dublării.
- **Why:** Un drept nou apare după plata integrală, iar încasările vechi rămân verificabile.
- **Evidence:** Aprobarea expresă a propunerii financiare după etapa 1. Înlocuiește D-046 și D-068 pentru cumpărările noi și păstrează istoricul lor.
- **Confirmed:** 2026-12-24

## D-079 · Decontarea regularizărilor în ambele sensuri
- **Status:** approved
- **Rule:** Putem deconta integral sau parțial obligațiile născute din conversii, anulări, corecții și înghețări retroactive. Înregistrăm fiecare mișcare efectivă cu operator, sumă, monedă și momente financiare și de înregistrare. Incidentele dovedite rămân distincte de obligațiile contractuale. Verificăm limita disponibilă la recunoașterea restituirilor comerciale și protejăm plafonul la stingere. Decontarea reduce suma restantă, iar recunoașterea obligației afectează soldul contractual o singură dată. Păstrăm scadența aprobată de nouă zile pentru restituirile aprobate din conversii, anulări punctuale și ajustări retroactive negative; în lipsa unei scadențe aprobate, întârzierea nu se deduce. Managerul poate stinge obligațiile inclusiv după dezactivarea titularului. Înregistrarea unei decontări anterioare cere data reală, justificare și dovadă. La reluare verificăm rezultatul anterior.
- **Why:** Soldul contractual, datoriile în ambele sensuri și fluxul efectiv trebuie să rămână distincte și verificabile.
- **Evidence:** Aprobarea expresă a propunerii financiare după etapa 1. Înlocuiește D-047 și D-053. Păstrează D-052, D-054–D-058 și încasările istorice.
- **Confirmed:** 2026-12-24
