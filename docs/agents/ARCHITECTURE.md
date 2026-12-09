# Architecture — proiect2-web2

<!-- graffino-agentic:begin v1 -->
> How this repo is built, generated from the code at backfill and kept current by
> whoever changes the structure. The code wins: when this page is wrong, fix it.
<!-- graffino-agentic:end -->

## Overview

The repository contains the agent workflow, design documentation and a local Python 3 ledger checker.
P35 is a web application with a visual interface.
Application structure is pending the product and stack choices.

## Parts

| Part | Path | Responsibility | Talks to |
|---|---|---|---|
| Workflow | `.claude/` | Plan and build approved changes | Agent instructions |
| Ledger | `docs/agents/` | Store project knowledge | Agents and maintainers |
| Design | `docs/design/` | Store design rules, tokens, registry, mocks and screenshots | Plan and build workflows |
| Checker | `docs/agents/tools/ledger-lint.py` | Validate ledger entries and rebuild indexes | Local Markdown files |

## Data flow

1. A maintainer or agent records an entry in the ledger.
2. The checker validates the Markdown and can regenerate indexes with its fix option.

## State and storage

The workflow and ledger live in repository files. Application storage is undefined.

## Configuration

The checker runs locally without application configuration.

## Build, deploy, runtime

See [stack and commands](../../AGENTS.md#2-stack-and-commands) and
[release](../../AGENTS.md#5-release) for the current setup.

## Boundaries

See [Contracts](CONTRACTS.md) for application interfaces and external services.
