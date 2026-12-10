# Decisions — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> Constraints the code must obey. Status: `approved` (obey) · `proposed` (do not
> build on it) · `superseded-by <ID>` (kept to explain old code).
> Adding or changing an entry needs the user's OK (AGENTS.md → The gate).
<!-- graffino-agentic:end -->

## Index
- D-001 · AWS Lightsail pentru producția P35
- D-002 · Stack-ul tehnologic P35
- D-003 · GitHub Container Registry pentru imaginea aplicației
- D-004 · Autentificare funcțională în scheletul aplicației

---

## D-001 · AWS Lightsail pentru producția P35
- **Status:** approved
- **Rule:** P35 folosește instanța AWS Lightsail `p35-pilates` din Stockholm, cu Ubuntu 24.04 LTS și Docker Compose. Caddy asigură accesul HTTPS la https://p35-pilates.duckdns.org.
- **Why:** Reutilizăm instanța, IP-ul static, domeniul și bootstrap-ul pregătite pentru Laboratorul 2.
- **Evidence:** Titulara proiectului a raportat răspunsul HTTPS 200 și disponibilitatea PostgreSQL și a aprobat alegerea Lightsail.
- **Confirmed:** 2026-12-10

## D-002 · Stack-ul tehnologic P35
- **Status:** approved
- **Rule:** P35 folosește React și Vite, Node.js 22 și Express, PostgreSQL 16 și Prisma cu migrări versionate, Vitest și Supertest. Testele de integrare din CI folosesc PostgreSQL real.
- **Why:** Stack-ul acoperă buildul de producție, reutilizează PostgreSQL 16 și permite testarea fluxurilor HTTP cu o bază reală.
- **Evidence:** Stack confirmat de titulara proiectului în planul pentru Laboratorul 2, secțiunile A și B.
- **Confirmed:** 2026-12-10

## D-003 · GitHub Container Registry pentru imaginea aplicației
- **Status:** approved
- **Rule:** Imaginea de producție se publică în GitHub Container Registry. Deploy-ul prin SSH folosește Docker Compose pentru a prelua imaginea asociată commitului verificat din `main`.
- **Why:** Rețeta laboratorului folosește GHCR, iar Lightsail are nevoie de o sursă de imagini pentru `docker compose pull`.
- **Evidence:** Registrul și fluxul de publicare au fost confirmate de titulara proiectului în planul pentru Laboratorul 2.
- **Confirmed:** 2026-12-10

## D-004 · Autentificare funcțională în scheletul aplicației
- **Status:** approved
- **Rule:** Scheletul P35 autentifică utilizatorii pe server. O rută API protejată permite verificarea stării autentificate.
- **Why:** Loginul funcțional face parte din livrarea confirmată și permite verificarea accesului prin testele de integrare și smoke test.
- **Evidence:** Titulara proiectului a confirmat autentificarea funcțională și planul pentru Laboratorul 2.
- **Confirmed:** 2026-12-10
