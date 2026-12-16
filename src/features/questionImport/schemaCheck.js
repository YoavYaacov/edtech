// A small JSON Schema checker for the official hevanti-questions v1 schema (hevanti-questions-v1.schema.json, a copy of
// the file the ChatGPT and Gemini helpers use). It understands exactly the keywords that schema uses: type, const,
// enum, required, properties, additionalProperties:false, items, $ref, minLength, maxLength, pattern, minItems,
// maxItems, minimum, maximum and format:uuid. A test fails if the schema ever uses a keyword this checker ignores.
import SCHEMA from './hevanti-questions-v1.schema.json';

export const SUPPORTED_KEYWORDS = new Set(['$schema', '$id', 'title', 'description', 'type', 'const', 'enum', 'required',
  'properties', 'additionalProperties', 'items', '$ref', '$defs', 'minLength', 'maxLength', 'pattern', 'minItems',
  'maxItems', 'minimum', 'maximum', 'format', 'default']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v; // string | boolean | object
}
const typeOk = (want, v) => {
  const got = typeOf(v);
  return got === want || (want === 'number' && got === 'integer');
};
const show = (v) => (v === null ? 'null' : JSON.stringify(v));
// JSON Schema counts characters by code point
const len = (s) => [...s].length;

function resolveRef(ref) {
  const name = ref.replace(/^#\/\$defs\//, '');
  return SCHEMA.$defs[name];
}

// Merges a node with what its $ref points to (the node's own keywords win, as in the schema's style).
function expand(node) {
  if (!node?.$ref) return node;
  const { $ref, ...rest } = node;
  return { ...expand(resolveRef($ref)), ...rest };
}

// → [{ path: ['questions', 3, 'title'], msg }]
export function checkAgainstSchema(value, node = SCHEMA, path = [], out = []) {
  const s = expand(node);
  if (!s) return out;
  if ('const' in s && value !== s.const) { out.push({ path, msg: `חייב להיות ${show(s.const)}` }); return out; }
  if (s.enum && !s.enum.some((x) => x === value)) {
    out.push({ path, msg: `אחד מ: ${s.enum.map(show).join(', ')}` }); return out;
  }
  if (s.type) {
    const types = Array.isArray(s.type) ? s.type : [s.type];
    if (!types.some((t) => typeOk(t, value))) {
      out.push({ path, msg: `סוג לא נכון (צריך ${types.join(' או ')})` }); return out;
    }
  }
  const t = typeOf(value);
  if (t === 'string') {
    if (s.minLength != null && len(value) < s.minLength) out.push({ path, msg: s.minLength === 1 ? 'ריק' : `קצר מ־${s.minLength} תווים` });
    if (s.maxLength != null && len(value) > s.maxLength) out.push({ path, msg: `ארוך מדי (${len(value)} > ${s.maxLength})` });
    if (s.pattern && !new RegExp(s.pattern, 'u').test(value)) out.push({ path, msg: 'לא בפורמט הנדרש' });
    if (s.format === 'uuid' && !UUID.test(value)) out.push({ path, msg: 'מזהה (uuid) לא תקין' });
  }
  if (t === 'number' || t === 'integer') {
    if (s.minimum != null && value < s.minimum) out.push({ path, msg: `קטן מ־${s.minimum}` });
    if (s.maximum != null && value > s.maximum) out.push({ path, msg: `גדול מ־${s.maximum}` });
  }
  if (t === 'array') {
    if (s.minItems != null && value.length < s.minItems) out.push({ path, msg: s.minItems === 1 ? 'רשימה ריקה' : `לפחות ${s.minItems} פריטים` });
    if (s.maxItems != null && value.length > s.maxItems) out.push({ path, msg: `עד ${s.maxItems} פריטים (יש ${value.length})` });
    if (s.items) value.forEach((v, i) => checkAgainstSchema(v, s.items, [...path, i], out));
  }
  if (t === 'object') {
    for (const k of s.required ?? []) if (!(k in value)) out.push({ path: [...path, k], msg: 'שדה חובה חסר' });
    const props = s.properties ?? {};
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) checkAgainstSchema(v, props[k], [...path, k], out);
      else if (s.additionalProperties === false) out.push({ path: [...path, k], msg: 'שדה לא מוכר' });
    }
  }
  return out;
}

// Every keyword the schema file uses (for the test that keeps this checker honest).
export function keywordsUsed(node = SCHEMA, acc = new Set()) {
  if (Array.isArray(node)) { node.forEach((x) => keywordsUsed(x, acc)); return acc; }
  if (!node || typeof node !== 'object') return acc;
  for (const [k, v] of Object.entries(node)) {
    acc.add(k);
    if (k === 'properties' || k === '$defs') Object.values(v).forEach((x) => keywordsUsed(x, acc));
    else if (k === 'items') keywordsUsed(v, acc);
  }
  return acc;
}

export { SCHEMA };
