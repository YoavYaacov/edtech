// A distinct hue per top-level topic (unit), in the order the units are shown. Sub-topics take their unit's hue in a
// lighter shade, so the eye sees which sub-topic belongs to which unit. The hues are spread so neighbours differ;
// the CSS turns a hue into background / border / text with fixed lightness, which keeps the text contrast readable.
export const UNIT_HUES = [262, 205, 150, 24, 45, 335, 185, 290, 100, 0];

export const unitHue = (index) => UNIT_HUES[((index % UNIT_HUES.length) + UNIT_HUES.length) % UNIT_HUES.length];

// topicId → the id of its top-level ancestor (itself when it is a unit). Unknown ids map to null.
export function unitOf(topicId, topicsById) {
  let cur = topicsById.get(topicId); let guard = 0;
  while (cur?.parent_id && guard++ < 10) cur = topicsById.get(cur.parent_id) ?? null;
  return cur?.id ?? null;
}

// Stars for a difficulty level: 1 (basic) … 4 (bagrut). Shown next to the label, never instead of it.
export const DIFFICULTY_STARS = { basic: 1, intermediate: 2, advanced: 3, bagrut: 4 };
