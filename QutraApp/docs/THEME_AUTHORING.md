# Authoring appearance (pack × mode)

Runtime: `src/lib/appearance.ts`, `src/lib/theme.ts`, `src/styles/tokens.css`,
`src/styles/themes.css`, `public/theme-init.js` (first paint, before React).
Contrast gate: WCAG AA 4.5:1 for normal text and primary labels
(`src/lib/theme.contrast.test.ts`).

## Axes

1. **Pack** (`packId`): the colour set. `hud` (default), `contextos` (the
   earlier Qutra Labs palette; the id is kept so stored preferences still
   parse), `catppuccin`, `highContrast`.
2. **Mode** (`themeMode`): `light`, `dark`, `system` or `schedule` (light and
   dark at set times).

The window is always flat and opaque. Earlier versions offered Mica, Acrylic and
a "Liquid Glass" treatment; a stored `material` value is still read and ignored,
and is never rewritten.

High contrast wins over the chosen pack, whether it comes from the preference or
from Windows (`forced-colors: active`). The HUD pack has no light variant yet;
in light mode it uses the base light tokens.

## Import format

Theme Studio exports and imports appearance as `app: "contextos-appearance"`
(`src/features/settings/ThemeStudio.tsx`). The marker keeps its old name so
files exported by earlier versions still import.

## Adding a colour pack

1. Add the id to `PackId` and `PACKS` in `appearance.ts`, to the `packId` enum
   in `src/domain/types.ts` and to `migrateAppearanceIntent`.
2. Add `theme.<id>` and `theme.<id>.desc` in all six locales.
3. Add `[data-theme="<id>"][data-mode="light"]` and `[data-mode="dark"]` token
   blocks to `themes.css`. Components use tokens only, never a hex value.
4. Add the id to the contrast test's theme list.
5. Record the upstream palette's licence and version before importing it.

Never remove an id from the `packId` enum: zod would then reject stored and
imported preferences that use it.
