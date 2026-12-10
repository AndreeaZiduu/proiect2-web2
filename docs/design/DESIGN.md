# DESIGN — P35

<!-- graffino-agentic:begin v1 -->
> The design guardrails for this app. Every UI change follows them. A change to a
> token or a rule here is a PROPOSAL (AGENTS.md → The gate).

## Where designs live
**Designs change only in this repo.** A new or changed screen is drawn here, in
Claude Code, as a mock in `mocks/<DS-id>.html` (using the tokens below), and
confirmed before it is built. The places:

| Place | Role | Updated |
|---|---|---|
| `docs/design/` (this repo) | the source: tokens, mocks, screenshots, registry | by Claude Code, in the repo |
| Design board (Source) | where people look at a design and confirm it | published from the repo, one way; never edited, never pulled back |
| Figma (Source, optional) | a snapshot for specific cases | regenerated only on request; can be behind |

When they disagree, the repo is right. A change made on the board or in Figma is lost
at the next publish. Code is built from the repo's mocks and tokens, never from the
board or Figma.

## Procedure for any UI change

1. **Find the design.** Resolve the screen's `DS-` ID in `registry.yaml` and open
   its mock (`mocks/`) and screenshots (`screens/`). A **new or changed screen**
   needs its design first: draw the mock (status `draft`) and build only after the
   project owner approves it (status `approved`). Team addon: the
   screen's ticket has a design subtask, and that subtask is the confirmation. Never
   extrapolate a screen.
2. **Reuse first.** Use an existing component from `registry.yaml` (kind
   `component`). A new component needs a reason in the plan.
3. **Tokens only.** Colors, sizes, spacing, radii, shadows, fonts and durations come
   from the tables below. No raw hex, px or font name in component code.
4. **Cover every state:** default, hover, focus, active, disabled; empty, loading,
   error, success; long text, many items, one item; light and dark.
5. **Screenshot and compare** (command in AGENTS.md section 2): every changed screen,
   light and dark, at the smallest and largest supported size. Save as
   `screens/<DS-id>.<light|dark>.<width>x<height>.png`, using the viewport dimensions
   in CSS pixels. Look at each one before you report.
6. **Record.** Update `registry.yaml` (new DS- ID, status `implemented`, source
   file). A reusable UI practice becomes a `candidate` pattern.

## Guardrails

**Color and contrast**
- Text contrast ≥ 4.5:1 (≥ 3:1 for text ≥ 18.66 px bold / 24 px). Icons, borders of
  inputs and focus rings ≥ 3:1 against their background. Check both themes.
- Color never carries meaning alone: pair it with an icon or text.
- Dark mode uses its own token values, not inverted light values.

**Layout and spacing**
- Spacing comes from the scale only. Align to the grid; equal gaps for equal
  relationships.
- No horizontal scroll at the smallest supported width. Long text wraps or truncates
  with the full value available (tooltip or detail view).

**Typography**
- Only the type scale below. One primary heading per screen. Sentence case for
  labels, buttons and headings.

**Interaction and accessibility**
- Every control is reachable and usable with the keyboard, with a visible focus ring.
- Hit targets ≥ 44 × 44 px on touch, ≥ 24 × 24 px with a pointer.
- Every icon-only control has an accessible name (`aria-label` / accessibility label).
- Motion respects `prefers-reduced-motion` / Reduce Motion; durations from the tokens.

**Copy**
- Plain, short, active voice. Buttons name the action ("Install", not "OK").
- Error text says what happened and what to do next. No raw error codes alone.
- Terms from `CONTEXT.md` only.

**States**
- Empty states explain what will appear and offer the next action.
- Loading shows within 100 ms of a wait; skeletons keep the final layout.
- Destructive actions ask for confirmation or offer undo.

## Publishing to the board
Get the project owner's explicit approval before publishing or republishing any
mock externally, including to a design board or a shared Figma snapshot. Approval
to implement a mock is separate from permission to publish it. Once approved,
**"publish the board"** sends the approved mocks from the repo to the board. The session:
1. Reads the board link from Source. The board must be shared with the claude.ai
   account Claude Code uses. No board yet: ask whether to create one; its link goes
   in Source.
2. Publishes only the approved mocks to that link (Artifact tool, `publish` with `url` and
   `files`), light and dark, and removes the ones for screens that no longer exist.
   File names are unique and say what they show (`UpdatesList`, not `Main2`).
3. Opens the board and checks the changed screens, light and dark.
4. Reports what it published. Use board comments to revise the mock in the repo.
   Get explicit approval before publishing the revised mock.

**Figma** is regenerated only when someone asks ("regenerate Figma", or for named
screens), from the mocks or screenshots. Frame names are `<DS-id> · <screen>`.

DS- IDs are for the tools (registry, mocks, board, Figma frames). Tickets don't cite
them; a ticket with UI has a design subtask instead (team addon).

<!-- graffino-agentic:end -->

## Source
- Design board: Not configured (published from `mocks/`, never pulled)
- Figma: Not configured (regenerated on request)
- Token source in code: [Login styles](../../src/login.css)

## Domeniul aprobării

Designul `DS-p35-login` este provizoriu. Aprobarea acoperă pagina de login
din scheletul aplicației și deploy-ul inițial din Laboratorul 2.
Designul final al aplicației P35 va necesita o aprobare separată.

## Tokens

The first token values below come from the approved DS-p35-login mock.

### Color
| Token | Light | Dark | Use |
|---|---|---|---|
| `--canvas` | `#edf2ef` | `#101b17` | Login |
| `--surface` | `#ffffff` | `#172820` | Login |
| `--ink` | `#172a23` | `#edf6ef` | Login |
| `--muted` | `#465e53` | `#b6c8bd` | Login |
| `--outline` | `#687e73` | `#82978a` | Login |
| `--accent` | `#205a45` | `#a7e4c3` | Login |
| `--accent-hover` | `#174332` | `#bceecf` | Login |
| `--accent-active` | `#103529` | `#90d7b0` | Login |
| `--on-accent` | `#ffffff` | `#10251b` | Login |
| `--error` | `#9c2c32` | `#ffb6b8` | Login |
| `--error-surface` | `#fff1f1` | `#3a2328` | Login |
| `--success` | `#205a45` | `#a7e4c3` | Login |
| `--success-surface` | `#e8f4ec` | `#20372d` | Login |
| `--focus` | `#2269a2` | `#9ad0ff` | Login |
| `--disabled` | `#e2ebe6` | `#31483b` | Login |

### Typography
| Token | Family | Size / line height | Weight | Use |
|---|---|---|---|---|
| `--heading` | `system-ui, sans-serif` | `2rem / 1.2` | 700 | Login title |
| `--body` | `system-ui, sans-serif` | `1rem / 1.5` | 400, 600, 700 | Form |
| `--small` | `system-ui, sans-serif` | `0.875rem / 1.5` | 400 | Feedback |

### Spacing
| Token | Value |
|---|---|
| `--space-1` | `0.25rem` |
| `--space-2` | `0.5rem` |
| `--space-3` | `0.75rem` |
| `--space-4` | `1rem` |
| `--space-6` | `1.5rem` |
| `--space-8` | `2rem` |
| `--space-10` | `2.5rem` |
| Login panel padding | `clamp(var(--space-6), 7vw, var(--space-10))` |

### Radius, shadow, motion
| Token | Value | Use |
|---|---|---|
| `--radius` | `0.625rem` | Controls and feedback |
| `--panel-radius` | `1.25rem` | Login panel |
| `--line` | `0.0625rem` | Borders |

### Breakpoints / window sizes
| Name | Min | Max |
|---|---|---|
| Login screenshot viewport (CSS pixels) | 320 × 720 | 1440 × 900 |

| Token | Value | Use |
|---|---|---|
| `--target` | `2.75rem` | Minimum control height |
| `--panel-width` | `28rem` | Maximum login panel width |

## Hard-coded values found (to migrate)
| path:line | Value | Should be |
|---|---|---|
