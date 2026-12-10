# AGENTS.md — proiect2-web2

<!-- graffino-agentic:begin v1 -->
## How we work here

**Before any work:** If the branch tracks a remote, run `git fetch --all --prune`
then `git pull --ff-only`. Stop on a non-fast-forward or on changes you did not make.

**Always load** (indexes; open the entry, or its topic file, before you rely on it):
`docs/agents/DECISIONS.md`, `docs/agents/PATTERNS.md`,
`docs/agents/CONTRACTS.md`, `docs/agents/OPEN-QUESTIONS.md`, `CONTEXT.md`.

**Load on demand:**

| When | Load |
|---|---|
| UI work | `docs/design/DESIGN.md`, `docs/design/registry.yaml` |
| You rely on an entry | the entry, or its topic file under `docs/agents/<kind>/` |
| Structural work | `docs/agents/ARCHITECTURE.md` |
| Old code or a past decision needs explaining | `docs/agents/DECISIONS-SUPERSEDED.md`, `PATTERNS-SUPERSEDED.md` (never obeyed) |

**Flow:** a change to more than a few lines, or one with a design choice, starts with
`/plan`. The approved plan runs with `/build`. Small fixes go straight to build, with
tests first where tests exist.

### The gate
Ask yourself: **does this change something already approved?**
- **Do, then report:** add a `candidate` pattern; add or answer an open question
  (only with an answer the user gave); write a `Proposed answer` the evidence
  supports (the question stays `investigating` until the user confirms it); fix a
  typo, link or moved path; code that follows the approved entries.
- **Propose and wait:** change, supersede or delete an `approved` pattern or
  decision; promote `candidate → approved`; add a decision; code that contradicts an
  entry. Use this shape, then stop:

```text
PROPOSAL: <add-decision | change | supersede | promote | delete>
- Existing: <ID and what it says, or "none">
- Proposed: <the new rule>
- Why now: <what changed>
- Impact: <files that follow the old rule>
- If approved: <old ID> → superseded-by <new ID> (kept, not deleted)
```
Before you propose, check `docs/agents/REJECTED.md`: never re-propose a rejected item
without new evidence. A rejected proposal is added there with the reason.

### Hard rules
- Build only from `approved` entries. Unanswered means out of scope: record a Q-,
  never invent a value, a requirement or a behaviour.
- Add nothing nobody asked for. Note it as a suggestion instead.
- Build the smallest change that meets the approved criteria, reusing existing code.
  A new abstraction, dependency, configuration option, extension point or broad
  refactor needs a concrete reason today. Never at the cost of tests or error handling.
- Tests first where the repo has tests. Never change what an existing test asserts
  to make code pass; an assertion you think is wrong goes to the user.
- Never write a secret, token, password or personal data into a file, commit or log.
- Never push, tag, release, or deploy without the user's go for that action.
- When you cite past work, label the intent: **replicate** (only for an `approved`
  pattern) or **for awareness only**. History is not a template.
- The code wins over any document. When they disagree, say so and fix the document.
- Report honestly: a failed check is reported with its output; a skipped step is
  named with its reason.

### Ledger rules
- IDs are one sequence per kind in this repo: `D-`, `PATTERN-`, `C-`, `Q-`. Never renumber.
- A provided contract (C-) lives here only; consumers link to it. Changing one is a
  PROPOSAL, and the plan names the consumer files too.
- Superseded entries stay (`status: superseded-by <ID>`) so old code stays explainable.
  Their index lines live in `DECISIONS-SUPERSEDED.md` / `PATTERNS-SUPERSEDED.md`, not
  in the always-loaded indexes; the lint (`--fix`) moves them.
- After any ledger change: `python3 docs/agents/tools/ledger-lint.py --fix` (next free
  ID: `--next D`). It must pass.
- **Confirmed:** when the user confirms an entry in a plan, set `- **Confirmed:** <date>`
  on it. Any edit to an entry removes its Confirmed line.
- A new reusable practice becomes a `candidate` pattern in the same session.
- A settled constraint becomes a decision PROPOSAL in the same session.
<!-- graffino-agentic:end -->

## 1. What this repo is

P35 is a web application with a visual interface. This repository currently contains the agent workflow, its knowledge ledger and the design documentation.
See `docs/agents/OPEN-QUESTIONS.md` for the application goal and intended users.

## 2. Stack and commands

The ledger checker uses Python 3. The application stack is recorded in D-002.
Use Node.js 22.12 or newer within the Node.js 22 release line. Set `DATABASE_URL`
for local PostgreSQL 16. The integration suite expects a separate database named
`app_test` and applies the versioned migrations before it creates test data.
For local startup, also set `APP_ORIGIN` to the browser origin (for example
`http://localhost:3000`) and supply `AUTH_SECRET` from the environment.
Use `npm run db:create-account` with `P35_ACCOUNT_EMAIL` and
`P35_ACCOUNT_PASSWORD` in the environment to create a login account.

```bash
npm ci
npm run lint
npm test
npm run build
npm run db:migrate
npm start
python3 docs/agents/tools/ledger-lint.py --fix
python3 docs/agents/tools/ledger-lint.py
```

### Login screenshots

With the production build running locally at `http://localhost:3000`, run
these commands from the repository root. Playwright is run on demand.
Run the browser installation once for the pinned Playwright version.
If Chromium reports missing system libraries on Ubuntu, use
`npx --yes playwright@1.65.2 install-deps chromium-headless-shell`.
Compare all four captures against the approved login mock.

```bash
npx --yes playwright@1.65.2 install chromium --only-shell
(
  set -e
  for theme in light dark; do
    for size in 320x720 1440x900; do
      npx --yes playwright@1.65.2 screenshot \
        --browser chromium --color-scheme "$theme" \
        --viewport-size "${size/x/,}" --wait-for-selector '#title' \
        http://localhost:3000/login "docs/design/screens/DS-p35-login.$theme.$size.png"
    done
  done
)
```

## 3. Layout

- `.claude/skills/` holds the planning and building workflows.
- `.claude/agents/` holds the planner and builder definitions.
- `docs/agents/` holds the knowledge ledger, architecture, guide and checker.
- `docs/design/` holds design rules, tokens, the registry, mocks and screenshots.

## 4. Rules for this repo

Run the ledger checker from the repository root.

## 5. Release

The initial branch is `main`. See the open questions for the release workflow.
Get the user's go before pushing, tagging, releasing or deploying.

## 6. Definition of done

- Run the ledger checker and resolve errors.
- Run the relevant application checks once they exist.
- For changed screens, compare light and dark screenshots at the smallest and largest supported sizes with the approved mocks and design rules.
- Record new practices as candidate patterns and unresolved facts as open questions.
