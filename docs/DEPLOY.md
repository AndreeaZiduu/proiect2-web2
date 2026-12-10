# P35 — Deploy pentru infrastructura bootstrap

Producția rulează pe instanța Lightsail `p35-pilates` din Stockholm. Punctul de acces este [p35-pilates.duckdns.org](https://p35-pilates.duckdns.org). Alegerea găzduirii este consemnată în [D-001](agents/DECISIONS.md#d-001--aws-lightsail-pentru-producția-p35).

## 1. Inventariază configurația activă în Lightsail

În consola Lightsail, deschide instanța `p35-pilates`, apoi **Connect → Connect using SSH**. Rulează comenzile în sesiunea de administrare. Ele citesc starea Docker.

```bash
cd /home/ubuntu/p35-bootstrap
sudo docker compose version
sudo docker compose ls
sudo docker ps --format '{{.Names}} | {{.Image}} | {{.Label "com.docker.compose.project"}} | {{.Label "com.docker.compose.service"}}'
```

Pentru fiecare dintre cele trei containere, setează `container` cu numele afișat și rulează blocul următor. Acesta afișează sursele și destinațiile montărilor și digesturile imaginii în uz.

```bash
container='NUMELE_CONTAINERULUI'
sudo docker inspect --format '{{range .Mounts}}{{printf "%s | %s | %s | %s\n" .Type .Name .Source .Destination}}{{end}}' "$container"
image_id=$(sudo docker inspect --format '{{.Image}}' "$container") &&
  sudo docker image inspect --format '{{json .RepoDigests}}' "$image_id"
```

Pentru revizuire, folosește copii ale fișierelor `docker-compose.prod.yml` și `Caddyfile` după eliminarea oricăror valori sensibile. Păstrează `.env` pe server cu permisiuni `600`. Evită ieșirea completă a `docker inspect` și configurația Compose interpolată în capturi sau mesaje. Ele pot include parola bazei de date.

## 2. Puncte obligatorii înainte de deploy

- Verifică identificarea IP-ului clientului prin Caddy. În etapa de deploy, configurează Express să aibă încredere strict în proxy-ul prevăzut de topologie și verifică dacă doi clienți au cote separate la login.
- Completează pașii GitHub pentru secrete la nivel de repository, conform planului aprobat. Activează deploy-ul doar după aprobarea explicită.
- Înainte de publicare, verifică dacă parametrii `scrypt` pentru parole sunt adecvați atât ca protecție, cât și ca timp și memorie pe Lightsail.

## 3. Sugestii pentru revizuirea de securitate

- Adaugă un test de regresie pentru răspunsul `401` la o sesiune expirată și evaluează curățarea rândurilor expirate.
- Evaluează un termen de răspuns pentru interogarea din `/health` când conexiunea există, iar PostgreSQL nu mai răspunde la interogări.
