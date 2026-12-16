// Fonts inside the lesson sandbox.
// A lesson runs in an opaque-origin iframe whose CSP allows fonts from data: only, so the app's own fonts never reach
// it. The app's self-hosted Rubik (variable, weights 300-900, Hebrew + Latin; files and OFL licence in
// src/assets/fonts/rubik) is therefore embedded as data: URIs and injected into EVERY lesson by buildSrcdoc: existing
// and future lessons get it without packing the font themselves, and the CSP is unchanged.
// Defaults use :where() (zero specificity) and come before the lesson's own styles, so a lesson can still style itself.
import rubikHebrew from '../../assets/fonts/rubik/rubik-hebrew-wght-normal.woff2?inline';
import rubikLatin from '../../assets/fonts/rubik/rubik-latin-wght-normal.woff2?inline';

// Same stacks as the app (src/styles/tokens.css: --font-ui, --font-code).
export const LESSON_FONT_UI = '"Rubik", "Segoe UI", "Arial Hebrew", Arial, sans-serif';
export const LESSON_FONT_CODE = '"Cascadia Code", Consolas, "SFMono-Regular", Menlo, "Courier New", monospace';

const HEBREW_RANGE = 'U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F';
const LATIN_RANGE = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';

const face = (uri, range) =>
  `@font-face{font-family:"Rubik";font-style:normal;font-weight:300 900;font-display:swap;src:url("${uri}") format("woff2");unicode-range:${range}}`;

export const FONT_CSS = [
  face(rubikHebrew, HEBREW_RANGE),
  face(rubikLatin, LATIN_RANGE),
  `:root{--hv-font:${LESSON_FONT_UI};--hv-font-code:${LESSON_FONT_CODE}}`,
  ':where(html){font-family:var(--hv-font)}',
  // form controls do not inherit the page font by default (the browser gives them the system font)
  ':where(button,input,select,textarea,optgroup){font-family:inherit}',
  ':where(code,pre,kbd,samp){font-family:var(--hv-font-code)}',
].join('');
