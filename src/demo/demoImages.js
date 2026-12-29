// Made-up pictures for demo mode only (drawn here as SVG; real uploads are PNG/JPEG/WebP and live in private storage).
const svg = (w, h, body) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Arial, sans-serif">`
  + `<rect width="${w}" height="${h}" fill="#ffffff"/>${body}</svg>`)}`;

function arrayPicture() {
  const vals = [4, 8, 15, 16, 23, 42]; const x0 = 40; const cw = 80;
  const cells = vals.map((v, i) => `<rect x="${x0 + i * cw}" y="60" width="${cw}" height="70" fill="#f3f0ff" stroke="#5b4bb7" stroke-width="2"/>`
    + `<text x="${x0 + i * cw + cw / 2}" y="105" font-size="28" text-anchor="middle" fill="#1f1b3a">${v}</text>`
    + `<text x="${x0 + i * cw + cw / 2}" y="160" font-size="18" text-anchor="middle" fill="#6b6785">${i}</text>`).join('');
  return svg(560, 190, `<text x="40" y="40" font-size="20" fill="#1f1b3a">int[] a</text>${cells}`);
}

function graphPicture() {
  const W = 420; const H = 320; const ox = 90; const oy = 200; const s = 40; // y = x² − 4x, vertex (2, −4)
  const pts = []; for (let x = -0.6; x <= 4.6; x += 0.1) pts.push(`${(ox + x * s).toFixed(1)},${(oy - (x * x - 4 * x) * s / 2).toFixed(1)}`);
  return svg(W, H, `<line x1="30" y1="${oy}" x2="${W - 20}" y2="${oy}" stroke="#6b6785" stroke-width="2"/>`
    + `<line x1="${ox}" y1="20" x2="${ox}" y2="${H - 20}" stroke="#6b6785" stroke-width="2"/>`
    + `<polyline points="${pts.join(' ')}" fill="none" stroke="#2f8f6a" stroke-width="3"/>`
    + `<circle cx="${ox + 2 * s}" cy="${oy + 2 * s}" r="5" fill="#d0476b"/>`
    + `<text x="${ox + 2 * s + 10}" y="${oy + 2 * s + 6}" font-size="16" fill="#1f1b3a">(2, −4)</text>`
    + `<text x="${W - 30}" y="${oy - 8}" font-size="16" fill="#6b6785">x</text><text x="${ox + 8}" y="34" font-size="16" fill="#6b6785">y</text>`);
}

function cubicPicture() {
  const W = 420; const H = 300; const ox = 130; const oy = 110; const s = 45; // y = x³ − 3x², max (0, 0), min (2, −4)
  const pts = []; for (let x = -1.1; x <= 3.2; x += 0.05) pts.push(`${(ox + x * s).toFixed(1)},${(oy - (x ** 3 - 3 * x * x) * s / 2.5).toFixed(1)}`);
  const dot = (x, y, label, dx) => `<circle cx="${ox + x * s}" cy="${oy - y * s / 2.5}" r="5" fill="#d0476b"/>`
    + `<text x="${ox + x * s + dx}" y="${oy - y * s / 2.5 + 22}" font-size="16" fill="#1f1b3a">${label}</text>`;
  return svg(W, H, `<line x1="20" y1="${oy}" x2="${W - 20}" y2="${oy}" stroke="#6b6785" stroke-width="2"/>`
    + `<line x1="${ox}" y1="15" x2="${ox}" y2="${H - 15}" stroke="#6b6785" stroke-width="2"/>`
    + `<polyline points="${pts.join(' ')}" fill="none" stroke="#5b4bb7" stroke-width="3"/>`
    + dot(0, 0, '(0, 0)', 8) + dot(2, -4, '(2, −4)', 8)
    + `<text x="${W - 30}" y="${oy - 8}" font-size="16" fill="#6b6785">x</text><text x="${ox + 8}" y="30" font-size="16" fill="#6b6785">y</text>`);
}

export const DEMO_IMAGE_FILES = {
  'demo/a6q3p2/cubic.png': cubicPicture(),
  'demo/a7q1/array.png': arrayPicture(),
  'demo/a6q2/graph.png': graphPicture(),
};
export const DEMO_AQ_IMAGES = [
  { assignment_question_id: 'a6q3p2', position: 0, path: 'demo/a6q3p2/cubic.png', alt_text: 'גרף הפונקציה f(x) = x³ − 3x² עם מקסימום ב-(0, 0) ומינימום ב-(2, −4)', width: 420, height: 300 },
  { assignment_question_id: 'a7q1', position: 0, path: 'demo/a7q1/array.png', alt_text: 'מערך a באורך 6: 4, 8, 15, 16, 23, 42, עם האינדקסים 0 עד 5 מתחת לכל תא', width: 560, height: 190 },
  { assignment_question_id: 'a6q2', position: 0, path: 'demo/a6q2/graph.png', alt_text: 'גרף הפרבולה y = x² − 4x עם נקודת המינימום (2, −4)', width: 420, height: 320 },
];
// the same picture on part ב of the made-up question in the bank (dq11)
export const DEMO_PART_IMAGE = { id: 'dpimg1', path: 'demo/a6q3p2/cubic.png', alt_text: 'גרף הפונקציה f(x) = x³ − 3x² עם מקסימום ב-(0, 0) ומינימום ב-(2, −4)', width: 420, height: 300, position: 0, mime_type: 'image/png' };

// images inside solutions (M19): the sketch part ג of the made-up bagrut question, and the parabola question
export const DEMO_AQ_SOLUTION_IMAGES = [
  { assignment_question_id: 'a6q3p3', position: 0, path: 'demo/a6q3p2/cubic.png', alt_text: 'סקיצה של f(x) = x³ − 3x²: עולה עד (0, 0), יורדת עד (2, −4), ואז עולה', width: 420, height: 300 },
  { assignment_question_id: 'a6q2', position: 0, path: 'demo/a6q2/graph.png', alt_text: 'גרף הפרבולה y = x² − 4x עם נקודת המינימום (2, −4)', width: 420, height: 320 },
];
export const DEMO_PART_SOLUTION_IMAGE = { id: 'dpsimg1', path: 'demo/a6q3p2/cubic.png', alt_text: 'סקיצה של f(x) = x³ − 3x² עם הקיצון (0, 0) ו-(2, −4)', width: 420, height: 300, position: 0, mime_type: 'image/png' };
