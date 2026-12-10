# Open questions — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> Unknowns. Work that depends on an open question is out of scope until it is
> answered. Only the user answers; an agent never answers by guessing. An agent may
> write a `Proposed answer` the evidence supports; the question stays
> `investigating` until the user confirms it.
> Answered entries stay, with the answer and date, and usually become a D- or PATTERN-.
<!-- graffino-agentic:end -->

## Index
- Q-001 · What should the application do and who will use it?
- Q-002 · What stack and runtime should the application use? · _answered_
- Q-003 · Where and how should releases ship? · _investigating_
- Q-004 · How should we capture screenshots of the web interface? · _answered_

---

## Q-001 · What should the application do and who will use it?
- **Status:** open
- **Blocks:** Product scope and application vocabulary.
- **Who answers:** Project owner

## Q-002 · What stack and runtime should the application use?
- **Status:** answered
- **Answer:** Stack-ul și runtime-ul sunt stabilite în D-002. Comenzile aplicației se consemnează când sunt disponibile.
- **Confirmed:** 2026-12-10
- **Who answers:** Project owner

## Q-003 · Where and how should releases ship?
- **Status:** investigating
- **Confirmed:** 2026-12-10
- **Partial answer:** GitHub Actions publică în GHCR imaginea aplicației conform D-003 și declanșează deploy-ul prin SSH către instanța aprobată în D-001, după succesul verificărilor CI pentru același commit de pe `main`. Serverul folosește Docker Compose pentru `pull`, aplică migrările și rulează `up`. La final rulează `scripts/smoke.sh`.
- **Blocks:** Versioning and changelog.
- **Who answers:** Project owner

## Q-004 · How should we capture screenshots of the web interface?
- **Status:** answered
- **Answer:** Capture the local production build with Chromium through Playwright, using light and dark browser color schemes at 320 × 720 and 1440 × 900 CSS pixels for login. The command is in [AGENTS.md](../../AGENTS.md#login-screenshots). Compare the screenshots with the approved mock and record the paths in the design registry.
- **Confirmed:** 2026-12-10
- **Who answers:** Project owner
