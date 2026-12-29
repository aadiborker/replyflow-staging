/**
 * Single source of truth for the color-theme catalog.
 *
 * The CSS variables themselves live in `src/app/globals.css` under the
 * `html[data-theme="brand"]` block — that file is the one we paste
 * theme tokens into. This module only carries the metadata the UI
 * (settings picker, no-flash boot script) needs.
 *
 * ReplyFlow ships one theme: the brand palette (#09BA61 green +
 * #142C41 navy). The catalog shape is kept so the appearance picker
 * and the boot script keep working unchanged — if a second accent is
 * ever wanted, append an `html[data-theme="<id>"]` block in
 * globals.css and add an entry below.
 */

export const THEME_IDS = ["brand"] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME: ThemeId = "brand";

export const STORAGE_KEY = "wacrm.theme";

/**
 * MODE — the light/dark dimension.
 *
 * ReplyFlow is light-only: the array carries a single value so the
 * appearance control and the persisted setting keep a valid shape
 * while there is nothing to switch to.
 */
export const MODES = ["light"] as const;

export type Mode = (typeof MODES)[number];

export const DEFAULT_MODE: Mode = "light";

export const MODE_STORAGE_KEY = "wacrm.mode";

export function isMode(value: unknown): value is Mode {
  return (
    typeof value === "string" && (MODES as ReadonlyArray<string>).includes(value)
  );
}

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  /**
   * Static swatch color for the picker chip. Hard-coded so the boot
   * script / picker cards don't need a getComputedStyle round trip
   * before the page settles. Must mirror `--primary` of the same
   * theme in globals.css.
   */
  swatch: string;
}

export const THEMES: ReadonlyArray<ThemeMeta> = [
  {
    id: "brand",
    name: "ReplyFlow",
    tagline: "Signal green on navy — the ReplyFlow brand palette.",
    swatch: "#09ba61",
  },
];

export function isThemeId(value: unknown): value is ThemeId {
  return (
    typeof value === "string" &&
    (THEME_IDS as ReadonlyArray<string>).includes(value)
  );
}
