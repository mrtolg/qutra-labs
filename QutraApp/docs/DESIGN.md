# Product and design

## What the product is

Qutra Labs is a Windows desktop app for one person doing an authorised security
review. The investigation is the main object: its scope, targets and files, the
tool runs, the observations and evidence they produce, the findings and the
report. Tools come to the target, and the assistant ("Qutra") helps inside the
same window, acting only with the user's approval.

Navigation is one top bar with five areas: Home, Investigations, Tools, Qutra
and Terminal. Choosing an area slides its sections into a second row under the
bar. There is no side rail. `Ctrl+K` opens a command palette for routes,
sections and actions, and `Ctrl+1`–`4` open the areas after Home.

Principles:

- Every control does something real or says why it cannot. The browser build
  labels native features as unavailable instead of pretending.
- No invented numbers: a counter or chart shows stored data or nothing.
- Scope, consent and tool identity are visible where they matter, not buried
  in Settings.
- What leaves the machine is stated before it leaves.

## Visual language

A dark, calm operator's console meant to be used for hours. The default theme
pack is `hud`; packs and modes are described in
[THEME_AUTHORING.md](THEME_AUTHORING.md).

**Colour.** Layered dark grounds separated by cyan-tinted hairlines, one cyan
accent for the current selection and live state, amber for things that wait on
the user, red for danger only, green for success. The accent is never the
danger colour. Glow marks something running right now and nothing else. State
is never carried by colour alone: chips have an icon and a word. Components use
tokens from `src/styles/tokens.css` and `themes.css`, never a hex value. The one
exception is GitHub's language colours, kept in a single constant.

**Type.** Segoe UI Variable for the interface; Cascadia Mono for readouts
(commands, paths, hashes, ids, timers, counts). Section labels are small
uppercase with wide tracking. Counters that read as instruments show at least
two digits.

**Shape.** A 4/8 px spacing rhythm. Radii: small marks 4 px, controls 8 px,
panels 13 px, chips pill. Borders structure the screen; shadows are only for
floating layers.

**Motion.** Movement uses `transform` and `opacity`; hover and state changes
may fade colours. Every transition names its properties. Buttons press to `scale(0.97)` in 160 ms. Transitions stay at or
under 300 ms; the one longer animation is the brand mark lighting up once at
launch. Changing area slides the section row in and glides the highlight to the
chosen item, so the switch is felt. Only what waits on the user loops, such as a
pending approval's dot. Reduced motion, from the OS or the in-app setting, keeps
fades and drops movement and loops.

**Accessibility.** WCAG 2.2 AA: full keyboard operation, a visible focus ring,
text at 4.5:1 or better on its surface (checked by a test for every pack and
mode), labelled icon buttons, real buttons and links, `aria-live` for async results.

**Brand mark.** The Q monogram (`assets/brand/`). It follows the theme: cyan
in the dark HUD pack, red elsewhere. The Rust command `set_brand_window_icon`
switches the window and taskbar icon between the two variants compiled into the
binary; the renderer never supplies an image.
