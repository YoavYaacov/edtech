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

// The mark beside a difficulty level's name, never instead of it (Yoav 1.1.2027: the two bagrut levels get an academic
// cap, not stars). basic … advanced: 1–3 stars. bagrut = "רמת בגרות" (bagrut-level): an outlined cap.
// bagrut_exam = "בגרות" (a real bagrut question): a filled cap. Outline vs filled tells them apart by shape, not colour.
export const DIFFICULTY_STARS = { basic: 1, intermediate: 2, advanced: 3 };
export const DIFFICULTY_CAP = { bagrut: 'outline', bagrut_exam: 'filled' };
