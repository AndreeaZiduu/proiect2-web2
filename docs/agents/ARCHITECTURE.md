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
| Login UI | `src/` | Render the React login form and display authentication feedback | Express API |
| HTTP server | `server/` | Serve the production build, authenticate requests and report database health | PostgreSQL through Prisma |
| Database | `prisma/` | Define and migrate the account and session tables | PostgreSQL |

## Data flow

1. A maintainer or agent records an entry in the ledger.
2. The checker validates the Markdown and can regenerate indexes with its fix option.
3. The login form requests a CSRF token and submits credentials to the API. On
   success, the server stores a session and sends its token in a secure cookie.
4. The protected API resolves the session against PostgreSQL. The health endpoint
   runs a database query on each request.

## State and storage

The workflow and ledger live in repository files. PostgreSQL stores password hashes
and session token hashes. Prisma migrations define the schema.

## Configuration

The checker runs locally without application configuration. The application reads
`DATABASE_URL`, `APP_ORIGIN` and `AUTH_SECRET` from the server environment.

## Build, deploy, runtime

See [stack and commands](../../AGENTS.md#2-stack-and-commands) and
[release](../../AGENTS.md#5-release) for the current setup.

The local CI verification reported an end-of-life warning for ESLint 9.39.5.
Lint passed, and the dependency audit reported zero vulnerabilities in that run.
Updating ESLint and checking plugin compatibility remain maintenance work.

## Boundaries

See [Contracts](CONTRACTS.md) for application interfaces and external services.
