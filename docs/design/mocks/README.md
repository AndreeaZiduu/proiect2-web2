# Previzualizare mock-up-uri AMA Pilates

Mock-up-urile sunt HTML local și nu trimit date către aplicație. Fotografia,
stilurile și iconurile sunt în repo; nu este necesară conexiune la servicii de
imagini sau fonturi.

Din rădăcina proiectului, pornește un server static local:

```bash
python3 -m http.server 8000 --directory docs/design
```

Deschide în browser:

- `http://localhost:8000/mocks/DS-p35-login.html`
- `http://localhost:8000/mocks/DS-p35-role-selection.html`

La prima accesare, tema urmează preferința sistemului. Comutatorul din colțul din
dreapta sus schimbă imediat tema și memorează alegerea în local storage, comun
celor două pagini de pe `localhost`. Deschide „Stări și note pentru review-ul
mock-up-ului” sub fiecare ecran pentru exemplele de încărcare, eroare, succes,
controale dezactivate și conținut lung.

Selectarea rolului este simulată numai în pagină. Cele patru carduri sunt o
mostră vizuală; aplicația trebuie să afișeze doar rolurile atribuite utilizatorului.
Lista de stări documentează separat comportamentul aprobat pentru conturi cu zero
sau un singur rol.

Capturile pentru review sunt în `../screens/`, la 320 × 720 și 1440 × 900 pentru
fiecare temă. Oprește serverul local cu `Ctrl+C`.
