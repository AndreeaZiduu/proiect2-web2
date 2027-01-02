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
- Token source for the approved mocks: [ama-mock.css](mocks/ama-mock.css)
- React uses [the authentication styles](../../src/login.css) and the original local studio photograph.

## Domeniul aprobării

Identitatea vizuală AMA Pilates și valorile de tokens din această pagină au fost
aprobate de titulară la 2026-12-12. Mock-up-urile `DS-p35-login` și
`DS-p35-role-selection` sunt aprobate vizual din 2026-12-12 conform [registrului](registry.yaml).
Starea temporară `DS-p35-active-role` a fost aprobată la 2026-12-13. Titulara a aprobat implementarea React a celor trei stări la 2026-12-13, după testarea manuală a autentificării, selectării rolurilor și deconectării. P35 rămâne identificatorul academic.

Macheta [DS-p35-register](mocks/DS-p35-register.html) a fost aprobată vizual la 2026-12-13 cu indicația permanentă „Parolă (minimum 12 caractere)”. Limita modului demonstrativ este prezentată în [varianta aprobată](mocks/DS-p35-register-demo.html), după confirmarea probei de livrare Q-009.

Titulara a aprobat vizual la 2027-01-01 cele opt machete pentru Conturi și personal + Brevo. Aprobarea include stările și dialogurile administrative prezentate. Galeriile de revizuire rămân în machetele locale. [Registrul ecranelor](registry.yaml).

Imaginile de referință furnizate de titulară ghidează compoziția. Fotografia
folosită în mock-up-uri este un asset local generat special pentru proiect;
mock-up-urile nu încarcă imagini, fonturi sau iconuri din servicii externe.

## Tokens

The values below define the approved AMA Pilates palette and the approved mockups.
Color contrast is checked for semantic text, controls, focus rings and both
themes. Powder rose is decorative; it does not carry status by itself.

### Color
| Token | Light | Dark | Use |
|---|---|---|---|
| `--canvas` | `#FAF6F1` | `#211A17` | Base behind content |
| `--surface` | `#FFFDFB` | `#2E2520` | Cards and form fields |
| `--surface-subtle` | `#F3E9E1` | `#3A3029` | Quiet secondary areas |
| `--surface-glass` | `rgb(255 253 251 / 32%)` | `rgb(46 37 32 / 34%)` | Role cards with strong visible backdrop and blur |
| `--surface-glass-strong` | `rgb(255 253 251 / 42%)` | `rgb(46 37 32 / 42%)` | Main glass panels |
| `--surface-glass-selected` | `rgb(234 216 204 / 44%)` | `rgb(75 57 47 / 44%)` | Selected role state |
| `--surface-toggle` | `rgb(255 253 251 / 86%)` | `rgb(46 37 32 / 84%)` | Theme toggle, preserved appearance |
| `--surface-toggle-hover` | `rgb(234 216 204 / 86%)` | `rgb(75 57 47 / 86%)` | Theme toggle hover, preserved appearance |
| `--theme-toggle-edge` | `rgb(143 125 112 / 82%)` | `rgb(212 173 144 / 62%)` | Theme toggle border, preserved appearance |
| `--theme-toggle-blur` | `1rem` | `1rem` | Theme toggle blur, preserved appearance |
| `--glass-edge` | `rgb(255 255 255 / 78%)` | `rgb(255 245 235 / 72%)` | Fine luminous glass edges |
| `--ink` | `#3E2A20` | `#F7F0E9` | Main text |
| `--muted` | `#6B5A50` | `#D0C1B5` | Supporting text |
| `--outline` | `#8F7D70` | `#A49283` | Borders and input edges |
| `--accent` | `#573720` | `#D6AD90` | Primary action |
| `--accent-hover` | `#432819` | `#E5BEA2` | Hovered primary action |
| `--accent-active` | `#382114` | `#C79678` | Pressed primary action |
| `--on-accent` | `#FFFDFB` | `#251B15` | Text on primary action |
| `--accent-soft` | `#EAD8CC` | `#4B392F` | Soft selected state |
| `--powder` | `#D7B3AF` | `#C99594` | Decorative rose accent |
| `--olive` | `#6D7550` | `#B4BB8A` | Brand accent and focus |
| `--error` | `#9A3938` | `#FFB4AB` | Error text and icon |
| `--error-surface` | `#F8E8E5` | `#482622` | Error message surface |
| `--success` | `#50683D` | `#C1D4A1` | Success text and icon |
| `--success-surface` | `#EBF0E3` | `#2D3927` | Success message surface |
| `--focus` | `#6D7550` | `#B4BB8A` | Keyboard focus ring |
| `--disabled` | `#EAE3DC` | `#403630` | Disabled control surface |
| `--disabled-ink` | `#6A5B51` | `#B7A99D` | Disabled control text |
| `--photo-overlay` | `rgb(48 31 22 / 12%)` | `rgb(33 26 23 / 36%)` | Subtle photo tint; keeps backdrop visible |

### Glass surfaces and theme switch

Glass panels use 42% surface alpha, role cards 32–34%, and a 14 px `backdrop-filter: blur()` so the photo remains visible through overlapping glass layers. Secondary copy on the panels uses the main text color to keep contrast over the variable photo backdrop; text and controls remain fully opaque. Each card uses its own translucent background, luminous edge and shadow; opacity is never applied to a parent. The theme switch keeps its separate surface tokens and existing appearance. It sits at the top right of both screens, shows sun/moon icons and the active `Light` or `Dark` label, and exposes its current state to assistive technology.

On first access the mock follows `prefers-color-scheme`. A user selection updates
the page without reload and is saved as `ama-pilates-mock-theme` in local storage,
shared by the mock pages on the same origin. React uses `ama-pilates-theme` for the preference and reads roles only from the server.

### Verificarea logoului · 13 decembrie 2026

În Chromium, pe cele trei ecrane la 320 × 720 și 1440 × 900 în ambele teme,
am comparat culoarea CSS cu fotografia redată sub litere, ascunzând logoul
fără a schimba poziția conținutului. Minimele observate au fost 3,69:1
pentru „ama” și 3,97:1 pentru „PILATES”. Eticheta mică rămâne sub 4,5:1.
Am păstrat logoul aprobat. [WCAG 2.2, 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
exceptează logotipurile. Excepția nu se aplică textelor funcționale.

### Typography
| Token | Family | Size / line height | Weight | Use |
|---|---|---|---|---|
| `--font-display` | `Georgia, "Times New Roman", serif` | — | 400 | Wordmark and editorial headings |
| `--font-ui` | `system-ui, sans-serif` | — | 400, 500, 600, 700 | Forms, controls and descriptions |
| `--type-display` | `--font-display` | `clamp(2rem, 4vw, 3rem) / 1.1` | 400 | Main screen title |
| `--type-wordmark` | `--font-display` | `3.5rem / 0.9` | 400 | `ama` wordmark |
| `--type-display-leading` | `1.1` | Main screen title leading |
| `--type-wordmark-leading` | `0.9` | Wordmark leading |
| `--type-body` | `--font-ui` | `1rem / 1.5` | 400 | Body copy |
| `--type-small` | `--font-ui` | `0.875rem / 1.45` | 400 | Supporting copy |
| `--type-label` | `--font-ui` | `0.875rem / 1.3` | 600 | Form labels and controls |
| `--role-title-size` | `--font-display` | `1.25rem / 1.2` | 500 | Role names and state headings |
| `--type-role-copy` | `--font-ui` | `0.875rem / 1.4` | 400 | Optional role descriptions |
| `--type-body-leading` | `1.5` | Default body leading |
| `--brand-label-size` | `0.72rem` | `PILATES` wordmark label |
| `--compact-wordmark` | `3rem` | Wordmark on narrow phones |
| `--wordmark-tracking` | `-0.07em` | Lowercase wordmark |
| `--brand-tracking` | `0.48em` | Spacing in `PILATES` |
| `--link-underline-offset` | `0.2em` | Text link clarity |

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
| `--space-12` | `3rem` |
| `--space-16` | `4rem` |
| `--panel-padding` | `clamp(var(--space-4), 5vw, var(--space-10))` |
| `--viewport-min` | `20rem` |
| `--size-icon` | `1.4rem` |
| `--size-icon-large` | `3rem` |
| `--size-theme-icon` | `1rem` |
| `--password-action-width` | `4.75rem` |
| `--panel-intro-width` | `38rem` |
| `--state-gallery-width` | `70rem` |
| `--state-card-min-width` | `17rem` |
| `--long-copy-width` | `40ch` |
| `--role-card-height-mobile` | `4.5rem` |
| `--role-card-height-desktop` | `8.5rem` |
| `--sr-only-size` | `0.0625rem` |

### Radius, shadow, motion and controls
| Token | Value | Use |
|---|---|---|
| `--radius-control` | `0.75rem` | Inputs and buttons |
| `--radius-card` | `1.25rem` | Role cards |
| `--radius-panel` | `1.75rem` | Login and role panels |
| `--radius-pill` | `999px` | Theme toggle |
| `--line` | `0.0625rem` | Borders |
| `--focus-ring` | `0.1875rem` | Keyboard outline |
| `--focus-offset` | `0.1875rem` | Gap around focus outline |
| `--backdrop-blur` | `0.875rem` (14 px) | Frosted card over photo |
| `--shadow-panel` | `0 1rem 3rem rgb(62 42 32 / 18%)` | Main glass surface |
| `--shadow-card` | `0 0.5rem 1.5rem rgb(62 42 32 / 12%)` | Hovered role card |
| `--lift-small` | `0.0625rem` | Button pressed/hover feedback |
| `--lift-card` | `0.125rem` | Role card hover feedback |
| `--accent-line` | `0.2rem` | State note accent |
| `--motion-reduced` | `1ms` | Reduced-motion fallback |
| `--motion-fast` | `180ms` | Hover and selected feedback |
| `--motion-ease` | `cubic-bezier(0.2, 0.7, 0.2, 1)` | Short transitions |
| `--target` | `2.75rem` | Minimum touch control height |
| `--panel-width-login` | `27rem` | Login panel maximum width |
| `--panel-width-roles` | `55rem` | Role panel maximum width |
| `--layout-breakpoint` | `48rem` | Single to multi-column layout |
| `--compact-breakpoint` | `23rem` | Narrow phone adjustments |

### Screenshot viewports
| Name | Smallest | Largest |
|---|---|---|
| `DS-p35-login`, CSS pixels | 320 × 720 | 1440 × 900 |
| `DS-p35-role-selection`, CSS pixels | 320 × 720 | 1440 × 900 |
| `DS-p35-active-role`, CSS pixels | 320 × 720 | 1440 × 900 |
| `DS-p35-register`, CSS pixels | 320 × 720 | 1440 × 900 |

## Hard-coded values found (to migrate)
| path:line | Value | Should be |
|---|---|---|
