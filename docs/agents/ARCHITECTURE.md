# Architecture — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> How this repo is built, generated from the code at backfill and kept current by
> whoever changes the structure. The code wins: when this page is wrong, fix it.
<!-- graffino-agentic:end -->

## Overview

The repository contains the agent workflow, design documentation and a local Python 3 ledger checker.
P35 is a web application with a visual interface.
The application stack is recorded in D-002. The local skeleton implements login,
authentication and a PostgreSQL-backed health check.

## Parts

| Part | Path | Responsibility | Talks to |
|---|---|---|---|
| Workflow | `.claude/` | Plan and build approved changes | Agent instructions |
| Ledger | `docs/agents/` | Store project knowledge | Agents and maintainers |
| Design | `docs/design/` | Store design rules, tokens, registry, mocks and screenshots | Plan and build workflows |
| Checker | `docs/agents/tools/ledger-lint.py` | Validate ledger entries and rebuild indexes | Local Markdown files |
| Login UI | `src/` | Render login, assigned roles, active role and logout. Refresh session state on tab focus or a notification from another tab | Express API |
| HTTP server | `server/` | Serve the production build, authenticate requests and report database health | PostgreSQL through Prisma |
| Database | `prisma/` | Define and migrate the accounts, sessions, plans, subscriptions and freezes | PostgreSQL |

## Data flow

1. A maintainer or agent records an entry in the ledger.
2. The checker validates the Markdown and can regenerate indexes with its fix option.
3. The login form requests a CSRF token and submits credentials to the API. On
   success, the server stores a session and sends its token in a secure cookie.
4. The protected API resolves the session against PostgreSQL. The health endpoint
   runs a database query on each request.
5. Argon2id replaces legacy scrypt on successful login (D-014). AccountRole stores distinct grants. The active role belongs to the session, shared across tabs. Each authenticated request resolves current grants from PostgreSQL. Revocation clears affected selections and disabling deletes all sessions through database triggers. Business routes still need their own permission checks (Q-014).

## Abonamente · D-012 și D-013

Modulul intern [subscriptions.js](../../server/subscriptions.js) primește zile calendaristice normalizate și plafoane explicite. O zi este reprezentată prin YYYY-MM-DD. Limita exclusivă este prima zi din afara intervalului deja normalizat. Aceasta este o reprezentare internă. Conversia datelor introduse de studio, limitele și regulile de calendar rămân în Q-013 și Q-016. Calculul adună duratele validate la expirarea inițială. Nu reconstruiește încă soldul la o dată istorică.

În PostgreSQL folosim DATE pentru zile, TIMESTAMPTZ pentru momentul înregistrării și DECIMAL pentru preț. Cheile externe păstrează legătura cu autorul și abonamentul. Tranzacția READ COMMITTED blochează rândul Subscription prin SELECT FOR UPDATE. Citirea istoricului într-o instrucțiune ulterioară vede scrierile confirmate între timp. Fiecare cale viitoare de scriere trebuie să respecte același protocol. Constrângerile SQL verifică ordinea datelor, dar nu pot preveni singure suprapunerile între rânduri.

Acoperirea actuală este parțială. Nu există rute sau UI pentru aceste operații. Scrierea retroactivă este oprită. Regula pură pentru manager și motiv nu acordă acces. Integrarea trebuie să furnizeze pe server identitatea, rolul activ verificat, dreptul asupra resursei, data de lucru și politica. Este interzisă preluarea lor direct din corpul cererii. Intervalele care trec peste perioada furnizată sau ies din acoperirea sigură sunt blocate până la clarificare.

## State and storage

The workflow and ledger live in repository files. PostgreSQL stores password hashes
and session token hashes. Prisma migrations define the schema.

## Configuration

The checker runs locally without application configuration. The application reads
`DATABASE_URL`, `APP_ORIGIN` and `AUTH_SECRET` from the server environment.

## Build, deploy, runtime

See [stack and commands](../../AGENTS.md#2-stack-and-commands) and
[release](../../AGENTS.md#5-release) for the current setup.

[Local Compose](../../compose.yaml) starts PostgreSQL 16 on an internal network,
then applies Prisma migrations before starting Express on host loopback port 3000.
The local volume belongs to the Compose project. Production uses a separate
Compose file and external volumes. See [verified deployment](../DEPLOY.md).

## Boundaries

See [Contracts](CONTRACTS.md) for application interfaces and external services.
