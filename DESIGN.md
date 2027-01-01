# Design system

This file is the reference for every visual decision on the site, the alert email and the unsubscribe page. The values in it live in one machine-readable file, [`design/tokens.json`](design/tokens.json). Change a value there, run `npm run build`, and update the matching table here.

- [How to use it](#how-to-use-it)
- [Reference research](#reference-research)
- [Our system](#our-system)
- [Components](#components)
- [Rules](#rules)

## How to use it

| Need | Use |
| --- | --- |
| A colour, size, space, duration or easing in page markup | A Tailwind utility generated from the tokens, such as `bg-raised`, `text-fg-muted`, `text-heading`, `p-6`, `duration-fast`, `ease-settle`. The theme is reset with `--*: initial`, so only token utilities exist. |
| The same value in hand-written CSS | The CSS variable, such as `var(--color-line)` or `var(--duration-enter)`. Every token is emitted on `:root` by `@theme static`. |
| A value in the email (inline styles only) | `import tokens from '../../design/tokens.json'` and read `tokens.color.fg`, `tokens.text.body.desktop` and so on. Email clients ignore CSS variables and web fonts, so the email reads the JSON. |
| A new component | Compose the existing components in `site/styles.css`. Add a token only when no existing one fits, and add its row and source to this file in the same change. |

`npm run build` runs `scripts/build-site.js`. It writes `site/theme.css` from `design/tokens.json`, compiles `site/styles.css` with the Tailwind CLI into `public/assets/site.css`, bundles `site/*.ts` with esbuild into `public/assets/*.js`, and copies the Geist fonts and their licence into `public/assets/fonts/`. `site/theme.css` is generated and ignored by git. The built files in `public/assets/` are committed because the Pages project serves `public/` as is, and `test/design-tokens.test.ts` fails when they differ from a fresh build.

## Reference research

Measured on 24 December 2026 in Google Chrome 157.0.8103.50, driven by Playwright 1.66.1. Each home page was loaded at 1440 × 900 (desktop) and at 390 × 844 with an iPhone user agent and touch (phone). Values are `getComputedStyle` results and rules read from the stylesheets each page loaded. Raw output, scripts and screenshots are in the Project store under `internal/design/research/`.

What each site served on that day:

| Site | Page title | What the page is |
| --- | --- | --- |
| spacexsi.com | SpaceX Super Intelligence | Product page for the Grok AI models, light theme |
| resend.com | Resend · Email for developers | Email API marketing page, dark theme |
| cursor.com | AI Coding Agent for Building Ambitious Software \| Cursor | Product page with a "Cursor is now Grok Build" hero, light theme, with a dark theme in its CSS |

### spacexsi.com

**Fonts.** `xVf` (variable, weights 200 to 800, self-hosted woff2) for all text, preceded by a `Greek Tau` face that maps U+03C4 to local Helvetica Neue, Arial, Roboto or Segoe UI. `geistMono` (`GeistMono_Variable` woff2, weights 100 to 900) as the mono face. `cursorDisplay` (weight 500) for product wordmarks.

**Type scale.**

| Element | Desktop (1440) | Phone (390) |
| --- | --- | --- |
| `h1.font-display` "Frontier AI models…" | 32px / 40px, 500, tracking normal | 24px / 32px |
| `h2#home-grok-title` and other section `h2` | 32px / 40px, 500 | 24px / 32px |
| `h3.font-display.text-lg` news titles | 20px / 32px, 400 | 18px / 32px |
| `p.font-display.text-lg` hero lead | 20px / 32px, 400 | 18px / 32px |
| `p.text-eyebrow-lead` "Scale faster" | 14px / 16px, 500, `#0055ff` | same |
| Nav triggers `a#…-Enterprise-trigger` | 14px / 20px, 500, opacity 0.6 | hidden in menu |
| Buttons `a.relative.isolate` "Open Grok" | 14px / 20px, 500 | same |
| `span.bg-cobalt` "NEW" badge | 11px / 15.71px, 600, 0.275px | same |
| Body (`body`) | 16px / 24px, 400 | same |

**Colours** (`:root` variables, with the element that uses them).

| Role | Value | Where |
| --- | --- | --- |
| Page background | `#f4f5f6` (`--color-paper`) | `body` |
| Card background | `#ffffff` | product cells in the 1px-gap grid |
| Text | `#000000` | `h1`, `h2` |
| Secondary text | `oklab(0 0 0 / 0.6)` (`--color-secondary`) | footer links, product descriptions |
| Border | `#e0e1e2` (`--color-slate`) | `--color-border` |
| Hairline | `oklab(0 0 0 / 0.08)` | `div.border-primary/8.border-t` section rules |
| Signal | `#ff1a1a` (`--color-signal`) | `span.bg-signal`, an 8 × 1px tick at the left end of each section rule |
| Link and eyebrow | `#0055ff` (`--color-cobalt`) | `p.text-eyebrow-lead`, "NEW" badge |
| Accent | `#ff6308` (`--color-sunset`) | `--color-accent` |
| Background hover | `#d5d9e2` (`--color-dove`) | `--color-background-hover` |
| Secondary button | `#e0e1e2` background, `#000000` text | "Contact sales", "Grok for business" |
| Primary button | `#000000` background, `#ffffff` text | "Try Grok", "Open Grok" |
| Success, warning, error | `#21c45d`, `#e7b008`, `#ef4343` | `--color-success`, `--color-warning`, `--color-error` |

**Spacing.** Tailwind `--spacing: .25rem` (4px). Most frequent computed paddings, margins and gaps on desktop: 8px (61 uses), 24px (47), 16px (37). At 390: 24px (61), 8px (60), 16px (41).

**Borders and radius.** Every `--radius-*` token (`sm` to `3xl`) is `0px`, and no visible element has a non-zero radius. Borders are 1px. `ul.grid.gap-px` draws table lines with a 1px gap (4 columns of 307.25px at 1440, 1 column at 390). Section rules start with `span.bg-signal.h-px.w-2`, an 8 × 1px `#ff1a1a` tick at the top left.

**Layout grid.** `header.fixed` is 64px tall at both widths. Content container: `max-width: 1280px` with 24px side padding at 1440 (1232px content). At 390 the content is 358px wide (16px each side). Grids at 1440: `ul.grid.gap-px` 4 × 307.25px, `ul.grid.sm:grid-cols-2` 2 × 616px, `div.@container.grid.gap-12` 367px and 801px with a 64px gap. At 390 these collapse to 1 column with 1px, 24px or 48px gaps.

**Motion.**

| Value | Where |
| --- | --- |
| `--default-transition-duration: .15s`, `--default-transition-timing-function: cubic-bezier(.4,0,.2,1)` | Colour transitions on 60 elements, such as `a.group/menu-row` |
| 0.15s `cubic-bezier(0.22, 1, 0.36, 1)` (`--ease-settle`) | `color, background-color, border-color, scale` on 21 elements |
| `--ease-out: cubic-bezier(0,0,.2,1)`, `--ease-in-out: cubic-bezier(.4,0,.2,1)` | `:root` |
| `transition: opacity .4s var(--ease) calc(var(--i)*var(--step)), transform .4s …` | Staggered entrance of graphic parts |
| `opacity .4s` and `transform .4s` from `translateY(4px)`, delayed by `calc(var(--at)*1ms)` | `.JPNsOG_day` and `.JPNsOG_copy` timeline cells |
| `cell-in .32s cubic-bezier(.22,1,.36,1) both` | Grid cell entrance |
| `--animate-pulse: pulse 2s cubic-bezier(.4,0,.6,1) infinite` | `:root` |
| `@media (prefers-reduced-motion: reduce)` | 10 rule blocks |

### resend.com

**Fonts.** `Inter Website` (Inter variable, 100 to 900) for body and UI. `domaine` (Domaine Display, weights 400, 500, 700) for the hero `h1`. `aBCFavorit` (ABC Favorit, 400 and 500) for section headings. `Commit Mono Website` for code.

**Type scale.**

| Element | Desktop (1440) | Phone (390) |
| --- | --- | --- |
| `h1.font-domaine` "Email for developers" | 96px / 96px, 400, -0.96px (-0.01em) | 64px / 64px, -0.64px |
| `h2.font-domaine` "Email reimagined…" | 76.8px / 76.8px, 400 | not measured |
| `h2.font-display.text-[3rem]` "Integrate this afternoon" | 56px / 67.2px, 400, -2.8px (-0.05em) | 48px / 57.6px, -2.4px |
| `h2.font-display.text-xl` "Test mode" | 20px / 26px, 400 | 20px / 26px |
| `h3.font-display.text-xl` "Faster time to inbox" | 20px / 20px, 400 | 20px / 32px |
| `p.text-base.md:text-[1.125rem]` hero lead | 18px / 27px, 400, `#a1a4a5` | 16px / 28px |
| Buttons `a.rounded-2xl` "Get started" | 16px / 24px, 600 (14px / 20px in the header) | same |
| Nav `button.h-[58px]` "Features" | 14px / 20px, 500, `#a1a4a5` | in menu |
| Code `pre` | Commit Mono 16px / 24px, `rgba(241, 247, 254, 0.71)` | same |
| Small labels `span` "View on GitHub" | 12px / 16px, 400 | same |

**Colours.** Dark theme on `color-scheme: dark`. The gray scale resolves to:

| Token | Value | Where |
| --- | --- | --- |
| `body` background | `#000000` | page |
| `--gray-1` | `#141517` | |
| `--gray-2` | `#191b1e` | |
| `--gray-3` | `#212629` | `.border-default`, the code panel header `border-bottom` |
| `--gray-6` | `#3b4345` | |
| `--gray-7` | `#434a4d` | |
| `--gray-9` | `#6e7679` | |
| `--gray-10` | `#878d8f` | |
| `--gray-11` | `#a1a4a5` | `.text-gray-11`, hero lead, nav |
| `--gray-12` | `#f0f0f0` | `body` text, `h1` |
| Delivered badge | text `rgba(70, 254, 165, 0.83)` on `rgba(34, 255, 153, 0.118)` | event log `span.items-center.font-medium` |
| Bounced badge | text `rgb(255, 149, 146)` on `rgba(255, 23, 63, 0.176)` | event log |

The hero `h1` fills its text with `linear-gradient(to right bottom, #fff 30%, rgba(255,255,255,.5))`, and "this afternoon" in the second `h2` uses another gradient. We do not use either (see [Rules](#rules)).

**Spacing.** Most frequent values on desktop: 16px (156 uses), 8px (148), 4px (131), 14px (106), 24px (88), 12px (71), 32px (67), 48px (38), 96px (14). Sections are `section.mx-auto.px-6.py-12.sm:py-24`: 96px top and bottom at 1440, 48px at 390.

**Borders and radius.** Buttons `a.rounded-2xl`: 16px radius, 2px border `oklab(1 0 0 / 0.05)`, background `linear-gradient(104deg, rgba(253,253,253,.05) 5%, rgba(240,240,228,.1) 100%)`, `backdrop-filter: blur(25px)`. Code panel `header.flex.h-16.border-b.border-default`: 1px `#212629` bottom border.

**Layout grid.** `header.sticky` is 58px tall at 1440, set by the 58px nav buttons (`button.h-[58px]`). Container `max-width: 1280px`, 24px padding at 1440. At 390, `section.max-w-5xl.px-6` has 24px padding (342px content). Grids at 1440: `div.grid.grid-cols-1.gap-12` 2 × 600px with a 32px gap, `div.relative.z-20.mt-12` 3 × 357px with an 80px gap.

**Motion.**

| Value | Where |
| --- | --- |
| `--default-transition-duration: .15s`, `--default-transition-timing-function: cubic-bezier(.4, 0, .2, 1)` | 53 elements, mostly links |
| `--animate-fade-in: fade-in .2s ease`, `--animate-open-slide-up-fade: … .2s` | Menus and popovers |
| `hero-text-slide-up-fade 1s ease-in-out`: opacity 0 → 1, `translateY(16px)` → 0 | Hero text block |
| `header-slide-down-fade 1s ease-in-out`: `translateY(-16px)` → 0 | Header |
| `webgl-scale-in-fade 1s ease-in-out`: `scale(.7)` → 1 | Hero 3D object |
| `pulse 2s cubic-bezier(.4, 0, .6, 1) infinite` | `--animate-pulse` |
| `@media (prefers-reduced-motion: reduce)` | 12 rule blocks |

### cursor.com

**Fonts.** `CursorGothic` (400 and 700, with italics) for everything. `berkeleyMono` (Berkeley Mono) for code. `EB Garamond` for a quote block. Lato and `system-ui` inside product screenshots built in HTML.

**Type scale.** The root font size is 16px at 1440 and 15px at 390, and every step is set in rem, so phone sizes are 0.9375 × desktop unless a step changes.

| Element | Desktop (1440) | Phone (390) |
| --- | --- | --- |
| `h2.type-xl.sm:type-2xl` "Try Cursor now." | 72px / 79.2px, 400, -2.16px (-0.03em) | 48.75px / 56.06px, -1.22px |
| `h2.type-lg` "The new way to build software." | 36px / 43.2px, -0.72px (-0.02em) | 33.75px / 40.5px |
| `h2.type-md-lg` | 26px / 32.5px, -0.325px | 24.38px / 30.47px |
| `h3.type-base.md:type-md` feature titles | 22px / 28.6px, -0.11px (-0.005em) | 15px / 22.5px (`type-base`) |
| `h2.type-md` "Stay on the frontier" | | 20.625px / 26.81px, -0.103px |
| Body | 16px / 24px | 15px / 22.5px |
| `a.nav__btn` "Models" | 14px / 21px, tracking normal | in menu |
| `h2.type-sm` "Trusted every day…" | 14px / 21px, +0.14px (+0.01em) | 13.125px / 19.69px |
| `p.type-xs` cookie text | 12px / 18px, +0.12px | 11.25px / 16.88px |

**Colours.** `:root` light theme and `[data-theme=dark]`/`.theme-dark`:

| Token | Light | Dark |
| --- | --- | --- |
| `--color-theme-bg` | `#f7f7f4` | `#14120b` |
| `--color-theme-fg` | `#26251e` | `#edecec` |
| `--color-theme-card-hex` | `#f2f1ed` | `#1b1913` |
| `--color-theme-card-02-hex` | `#ebeae5` | `#201e18` |
| `--color-theme-card-03-hex` | `#e6e5e0` | `#26241e` |
| `--color-theme-accent` | `#f54e00` | |
| `--color-theme-text-sec` | fg at 60% | |
| `--color-theme-border-02` | fg at 10% | |

**Spacing.** `--g: calc(10rem / 16)` (10px) is the grid gap and horizontal unit, `--v: 1rem * 1.4` (22.4px) the vertical unit. `.section { padding: var(--spacing-v3) var(--spacing-g2) }` and `.section { padding-block-end: var(--spacing-v6) }`. Most frequent computed values at 1440: 8px (249 uses), 6px (83), 4px (82), 10px (65).

**Borders and radius.** Buttons `a.btn` are fully rounded (`border-radius: 3.35544e+07px`). `--radius-md: 8px`.

**Layout grid.** `#site-header` is 52px tall at 1440 (`--site-header-height: 52px`) and 56px at 390, with 18.75px side padding at 390. `.container` computes to `max-width: 1300px` (70px margins at 1440, 353px content at 390). `a.card.card--large` uses a 24-column grid with a 10px column gap (`--g`). Text blocks use `div.max-w-prose` (65ch, 658.32px at 1440).

**Motion.**

| Value | Where |
| --- | --- |
| `--duration: .14s`, `--duration-slow: .25s`, `--ease-out-spring: cubic-bezier(.25, 1, .5, 1)` | `:root` |
| `--default-transition-duration: .15s`, `cubic-bezier(.4, 0, .2, 1)` | 32 elements, such as `button.agent-sidebar__row` |
| `.6s ease-out both site-banner-fade-in` (opacity from 0) | Hero banner |
| `@media (prefers-reduced-motion: reduce)` | 11 rule blocks |

**Focus.** `:focus-visible { outline: 2px solid var(--color-theme-fg); outline-offset: .3ch }` (15 rules). Resend sets `outline-offset: 2px` in 22 rules.

## Our system

A black ground, a near-white grotesk, a mono face for data, square corners and 1px rules. The single colour is a red signal that marks the thing the page is about: an email going out, a section start, the next launch. Each choice below names the site its value comes from.

### Fonts

| Role | Font | Source and licence |
| --- | --- | --- |
| Text, headings, UI | Geist, variable 100 to 900 | Open replacement for spacexsi's `xVf` and cursor's `CursorGothic`, both proprietary neo-grotesks we cannot ship. Geist is by Vercel under the SIL Open Font License 1.1. |
| Data: dates, times, counts | Geist Mono, variable 100 to 900 | Used as is by spacexsi (`geistMono`). SIL Open Font License 1.1. |

Not used: Domaine Display and ABC Favorit (resend) and Berkeley Mono (cursor) are commercial. Inter and Commit Mono (resend) and EB Garamond (cursor) are open, but Geist and Geist Mono cover the same roles in one family.

Both fonts are self-hosted from `public/assets/fonts/` with `font-display: swap`. The OFL text ships next to them as `OFL.txt`.

Stacks (`font.sans`, `font.mono`) fall back to system faces, which is what the email gets, since most mail clients do not load web fonts.

### Colour

All values are solid hex so the email can inline them.

| Token | Value | Source | Use |
| --- | --- | --- | --- |
| `ground` | `#000000` | resend `body` | Page background |
| `surface` | `#141517` | resend `--gray-1` | Panels, the email card |
| `raised` | `#191b1e` | resend `--gray-2` | Hover rows, skeleton bars |
| `line` | `#212629` | resend `--gray-3` (`.border-default`) | 1px rules between rows and sections |
| `line-strong` | `#3b4345` | resend `--gray-6` | Rules on `surface`, the chart baseline |
| `control` | `#6e7679` | resend `--gray-9` | Borders of inputs, checkboxes and option groups |
| `fg` | `#f0f0f0` | resend `--gray-12` | Text, primary button background |
| `fg-hover` | `#d5d9e2` | spacexsi `--color-dove` (background hover) | Primary button hover |
| `fg-muted` | `#a1a4a5` | resend `--gray-11` | Secondary text |
| `fg-subtle` | `#878d8f` | resend `--gray-10` | Labels, captions, axis text |
| `signal` | `#ff1a1a` | spacexsi `--color-signal` | Section ticks, early-alert marks, next-launch marker |
| `success` | `#3ad389` | resend Delivered badge text `rgba(70,254,165,.83)` over black | "Go" status, success message |
| `success-ground` | `#041e12` | resend Delivered badge background `rgba(34,255,153,.118)` over black | Success message background |
| `danger` | `#ff9592` | resend Bounced badge text `rgb(255,149,146)` | Errors, "Hold" status |
| `danger-ground` | `#2d040b` | resend Bounced badge background `rgba(255,23,63,.176)` over black | Error message background |

Contrast (WCAG 2.2, computed with the relative luminance formula):

| Text | on `ground` | on `surface` | on `raised` |
| --- | --- | --- | --- |
| `fg` | 18.43 | 16.03 | 15.14 |
| `fg-muted` | 8.37 | 7.28 | 6.88 |
| `fg-subtle` | 6.24 | 5.43 | 5.13 |
| `signal` | 5.41 | 4.71 | 4.45, so no signal text on `raised` |
| `success` | 10.86 | 9.45 | 8.92 |
| `danger` | 9.97 | 8.67 | 8.19 |
| `control` (non-text, needs 3) | 4.53 | 3.94 | 3.72 |

`ground` on `fg` (primary button) is 18.43, on `fg-hover` 14.85. `success` on `success-ground` is 9.05, `danger` on `danger-ground` 8.79. `line` and `line-strong` are decorative and do not carry meaning on their own.

### Type scale

Sizes are px at the phone (390) and desktop (1440) reference widths. Between them the size scales linearly with the viewport (`clamp()`), so both reference widths get the exact value.

| Token | Phone | Desktop | Line height | Tracking | Weight | Source |
| --- | --- | --- | --- | --- | --- | --- |
| `display` | 64 | 96 | 1 | -0.03em | 500 | Sizes and line height: resend `h1` (96/96, 64/64). Tracking: cursor `type-2xl` (-2.16px at 72px). Weight: spacexsi `h1` 500. |
| `title` | 48 | 56 | 1.1 | -0.03em | 500 | Sizes: resend `h2` (56 and 48). Line height: cursor `type-xl` (79.2/72). |
| `heading` | 24 | 32 | 1.25 | -0.02em | 500 | spacexsi `h2` (32/40, 24/32). Tracking: cursor `type-lg` (-0.72px at 36px). |
| `subhead` | 20 | 22 | 1.3 | -0.005em | 500 | cursor `type-md` (22/28.6 at 1440, 20.6/26.8 at 390), resend `h2.text-xl` (20/26). |
| `lead` | 18 | 20 | 1.6 | 0 | 400 | spacexsi hero lead (20/32, 18 at 390). |
| `body` | 16 | 16 | 1.5 | 0 | 400 | All three sites (16/24). |
| `ui` | 14 | 14 | 1.4286 | 0 | 500 | spacexsi nav and buttons (14/20, 500). |
| `small` | 12 | 12 | 1.3333 | 0.01em | 400 | resend small labels (12/16). Tracking: cursor `type-xs`. |

Mono text uses the same steps with `font-mono` and `tabular-nums`. Measure for running text is `max-w-measure` (65ch, cursor `max-w-prose`).

### Space

4px base (spacexsi `--spacing: .25rem`). Steps are named by their multiple of 4, as in Tailwind.

| Token | px | Source |
| --- | --- | --- |
| `0` | 0 | |
| `1` | 4 | resend (131 uses) |
| `2` | 8 | spacexsi (61), resend (148) |
| `3` | 12 | resend (71) |
| `4` | 16 | spacexsi (37), resend (156) |
| `6` | 24 | spacexsi (47), resend (88) |
| `8` | 32 | resend (67) |
| `12` | 48 | resend (38), section padding at 390 |
| `16` | 64 | spacexsi two-column gap |
| `24` | 96 | resend section padding at 1440 |

### Layout

| Token | Phone | Desktop | Source |
| --- | --- | --- | --- |
| `container` | 1280px max | | spacexsi and resend, both 1280px |
| `gutter` (container side padding) | 16px | 24px | spacexsi (16 at 390, 24 at 1440) |
| `columns` | 12 | 12 | Every second track of cursor's 24-column grid |
| `gap` (column gap) | 16px | 24px | spacexsi grid gaps (16px, 24px) |
| `header` | 64px | 64px | spacexsi `header` |
| `section` (vertical padding) | 48px | 96px | resend `section.py-12.sm:py-24` |
| Breakpoints | `md` 768px, `lg` 1024px | | `(min-width: 48rem)` and `(min-width: 64rem)` in all three stylesheets |

### Borders, radius, focus

| Token | Value | Source |
| --- | --- | --- |
| `radius` | 0 everywhere | spacexsi, every `--radius-*` is 0px |
| `hairline` | 1px | all three |
| `tick` | 8 × 1px in `signal`, at the left end of a section rule | spacexsi `span.bg-signal` |
| `focus` | 2px solid `fg`, offset 2px | cursor `:focus-visible` (2px solid foreground), resend `outline-offset: 2px` |

No shadows and no blur. spacexsi uses none; resend's glass buttons are not adopted.

### Motion

| Token | Value | Source | Use |
| --- | --- | --- | --- |
| `duration.fast` | 150ms | spacexsi and resend default transition duration | Colour, background and border changes |
| `duration.base` | 250ms | cursor `--duration-slow` | Status messages appearing |
| `duration.enter` | 400ms | spacexsi `opacity .4s, transform .4s` | Entrance of the hero and the chart marks |
| `duration.stagger` | 40ms | Our value. spacexsi staggers with `calc(var(--i) * var(--step))`, but we did not capture a value for `--step`. | Delay between chart marks |
| `duration.pulse` | 2000ms | resend and spacexsi `--animate-pulse` | Loading skeleton |
| `ease.standard` | `cubic-bezier(0.4, 0, 0.2, 1)` | all three | Hover and state changes |
| `ease.settle` | `cubic-bezier(0.22, 1, 0.36, 1)` | spacexsi `--ease-settle` | Entrances |
| `ease.pulse` | `cubic-bezier(0.4, 0, 0.6, 1)` | resend and spacexsi `--animate-pulse` | Loading skeleton |
| `enterDistance` | 16px | resend `hero-text-slide-up-fade` `translateY(16px)` | Entrance offset |

With `prefers-reduced-motion: reduce`, entrances, the chart draw-in and the skeleton pulse are off and transitions last 0.01ms, as all three sites do with their reduced-motion blocks.

## Components

All live in `site/styles.css` under `@layer components`.

| Class | What it is |
| --- | --- |
| `page` | Width-limited container: `container` max width, `gutter` padding. |
| `skip-link` | "Skip to content", hidden until it has keyboard focus. |
| `site-header`, `wordmark`, `nav` | 64px sticky bar with a `line` bottom rule. The wordmark is the name after an 8px `signal` square. The current page link has `aria-current="page"`. |
| `rule` | Section start: a 1px `line` rule with the 8px `signal` tick at its left end. |
| `label` | Mono, uppercase, `small`, `fg-subtle`. For data captions such as "Next launch", never above a heading as a pill. |
| `link`, `kbd` | Underlined inline link with a `control` underline, `fg` on hover. `kbd` is a 1px `control` box for a shortcut key. |
| `btn`, `btn-sm`, `btn-primary`, `btn-secondary` | 48px tall (32px for `btn-sm`), square. Primary is `ground` on `fg`, hover `fg-hover`. Secondary is a 1px `control` border, hover `raised`. Disabled lowers opacity to 0.5. |
| `field-label`, `field-hint`, `field-input`, `field-error` | Label, hint, 48px input with a `control` border that turns `danger` with `aria-invalid="true"`, and an error line in `danger` referenced by `aria-describedby`. An empty error takes no space; add `field-error-reserved` to errors that appear on blur, so the layout below cannot move between mousedown and click. |
| `choices`, `choice` | Rows of native radios or checkboxes split by `line` rules. The input is drawn as a 16px square; a checked row gets `surface` and a 2px `fg` left bar. The focus outline is drawn on the row. |
| `segments`, `segment` | A native radio group drawn as joined square segments, 3 per row on phone and one row from `md`. The checked segment is inverted. Arrow keys move the choice. |
| `notice`, `notice-success`, `notice-danger` | Message block with a 2px left bar in the state colour, on the state ground. Used for form results and launch data errors. |
| `cadence`, `cadence-row`, `cadence-tick`, `cadence-span`, `cadence-launch` | The home page chart: one row per frequency over 15 day columns, a tick per day a digest can go out, a bar for the lookahead, and the early-alert example in `signal`. The marks are `aria-hidden`; the caption states the rules in text. |
| `spec` | Label and description rows split by `line`, 4 and 8 columns from `md`. Used for "How the emails work". |
| `manifest-head`, `manifest-row` | The launch list: liftoff, mission, pad and status columns from `lg`, stacked on phone. `manifest-status[data-tone]` draws an 8px square in `success` (go), `danger` (hold) or `fg-subtle` (pending). |
| `skeleton` | Placeholder bars in `raised` that pulse while launch data loads. |
| `enter` | Entrance animation (`enter`, 400ms `settle`), staggered by `--i`. |

### Email

`daily-worker/src/email.ts` imports `design/tokens.json` and inlines the values: a `surface` card with a 1px `line` border on a `ground` page, the wordmark, a `line-strong` rule with the 8px `signal` tick, a `heading` title (the phone size, 24px), launch rows split by `line` with the liftoff in the mono stack, the name in `fg` and details in `fg-muted`, an `IMPORTANT` label in `signal` mono (4.71:1 on `surface`), a square `fg` button and a `small` `fg-subtle` footer. Layout is tables only: no SVG, no flexbox, no CSS variables. Font stacks use single quotes so they stay valid inside `style=""`, and fall back to system faces because most mail clients do not load web fonts.

### Unsubscribe page

`functions/_lib/unsubscribe-page.ts` links `/assets/site.css` and uses the same header, `rule`, `text-title`, `text-lead` and buttons as the site. Pages Functions responses ignore `public/_headers`, so the page needs nothing beyond the static stylesheet. The confirm state is a plain `<form method="post">` with no script.

## Rules

Banned, because they read as generated rather than designed:

- Gradient text fills, including the resend hero treatment above.
- Pill-shaped labels above headings ("eyebrows" in a capsule).
- Rows of identical rounded cards. Use rules, lists and tables instead.
- Twinkling stars, starfields and glowing planets.
- Claims the code does not back, such as user counts or "trusted by".

Copy:

- Every sentence must be true of the code at the commit that ships it. When the alert rules change, change the copy in the same PR.
- Sentence case for headings and buttons. No em dashes. Plain words.
- Name things the same way everywhere: "digest", "early alert", "launch types", "how often".
- Timing and launch type copy on the home page follows the send rules in `daily-worker/src/decide.ts` and `daily-worker/src/classify.ts`. Each launch type description is one `.choice-detail` span in `public/index.html` (the crewed one has `id="type-crewed-detail"`), so a rule change is a one-line copy change.
- The launches page runs the Worker's `classifyLaunch` on Launch Library 2 `mode=detailed` data, the mode the cron asks for, so its type filter and the emails agree. `test/launch-data.test.ts` checks the two against each other.

Accessibility:

- WCAG 2.2 AA contrast, using the table above. `signal` is never text on `raised`.
- Every control works with the keyboard and shows the `focus` outline.
- Status changes use `role="status"` or `role="alert"` regions.
- Respect `prefers-reduced-motion`.
