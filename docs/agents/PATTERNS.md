# Patterns — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> How we build things here. Copy only `approved` entries. `candidate` = seen once or
> not yet confirmed; agents add these freely. Promotion needs the user's OK.
<!-- graffino-agentic:end -->

## Index
- PATTERN-001 · Test HTTP pe PostgreSQL migrat · candidate

---

## PATTERN-001 · Test HTTP pe PostgreSQL migrat
- **Status:** candidate
- **How:** Aplică migrările versionate pe baza de test înainte de rularea cererilor HTTP. Creează conturile cu parole distincte generate pentru test și șterge datele de test la final.
- **Example:** [test/app.test.js](../../test/app.test.js)
