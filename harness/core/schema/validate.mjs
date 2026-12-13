// Validator JSON Schema (tập con draft 2020-12 mà Open Harness Protocol dùng) — không phụ thuộc ngoài, tất định.
// Hỗ trợ: $ref (nội bộ #/$defs/... và chéo file `<tên>.schema.json#/...`), type, enum, const, properties, required,
// additionalProperties, patternProperties, propertyNames, minProperties, items, prefixItems, minItems, maxItems,
// uniqueItems, contains, minimum, maximum, exclusiveMinimum, minLength, maxLength, pattern, format (date-time,
// semver), allOf, anyOf, oneOf, not, if/then/else.

const TYPES = {
  null: (v) => v === null,
  boolean: (v) => typeof v === 'boolean',
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  integer: (v) => Number.isInteger(v),
  string: (v) => typeof v === 'string',
  array: (v) => Array.isArray(v),
  object: (v) => v !== null && typeof v === 'object' && !Array.isArray(v),
};
const FORMATS = {
  'date-time': (v) => !Number.isNaN(Date.parse(v)) && /^\d{4}-\d{2}-\d{2}T/.test(v),
  semver: (v) => /^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(v),
};
const deepEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const esc = (k) => k.replace(/~/g, '~0').replace(/\//g, '~1');

function pointer(doc, frag) {
  if (!frag || frag === '/') return doc;
  return frag
    .replace(/^\//, '')
    .split('/')
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce((o, k) => (o === undefined ? undefined : o[k]), doc);
}

/**
 * @param {Record<string, object>} registry  tên file schema → schema (để giải $ref chéo file)
 */
export function createValidator(registry = {}) {
  function resolve(ref, root) {
    const [file, frag = ''] = ref.split('#');
    const doc = file ? registry[file.split('/').pop()] : root;
    if (!doc) throw new Error(`$ref không giải được: ${ref}`);
    const target = pointer(doc, frag);
    if (target === undefined) throw new Error(`$ref không giải được: ${ref}`);
    return { schema: target, root: doc };
  }

  function check(value, schema, root, at, errors) {
    if (schema === true) return;
    if (schema === false) {
      errors.push({ path: at, message: 'không được phép' });
      return;
    }
    const err = (message) => errors.push({ path: at || '/', message });
    if (schema.$ref) {
      const r = resolve(schema.$ref, root);
      check(value, r.schema, r.root, at, errors);
    }
    if (schema.type) {
      const types = [].concat(schema.type);
      if (!types.some((t) => TYPES[t](value))) return err(`kiểu phải là ${types.join('|')}`);
    }
    if (schema.enum && !schema.enum.some((e) => deepEqual(e, value))) err(`phải thuộc ${JSON.stringify(schema.enum)}`);
    if ('const' in schema && !deepEqual(schema.const, value)) err(`phải bằng ${JSON.stringify(schema.const)}`);
    if (TYPES.string(value)) checkString(value, schema, err);
    if (TYPES.number(value)) checkNumber(value, schema, err);
    if (TYPES.array(value)) checkArray(value, schema, root, at, errors, err);
    if (TYPES.object(value)) checkObject(value, schema, root, at, errors, err);
    checkCombinators(value, schema, root, at, errors, err);
  }

  function checkString(v, s, err) {
    if (s.minLength !== undefined && v.length < s.minLength) err(`độ dài < ${s.minLength}`);
    if (s.maxLength !== undefined && v.length > s.maxLength) err(`độ dài > ${s.maxLength}`);
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) err(`không khớp mẫu ${s.pattern}`);
    if (s.format && FORMATS[s.format] && !FORMATS[s.format](v)) err(`không đúng định dạng ${s.format}`);
  }

  function checkNumber(v, s, err) {
    if (s.minimum !== undefined && v < s.minimum) err(`< ${s.minimum}`);
    if (s.maximum !== undefined && v > s.maximum) err(`> ${s.maximum}`);
    if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) err(`≤ ${s.exclusiveMinimum}`);
  }

  function checkArray(v, s, root, at, errors, err) {
    if (s.minItems !== undefined && v.length < s.minItems) err(`ít hơn ${s.minItems} phần tử`);
    if (s.maxItems !== undefined && v.length > s.maxItems) err(`nhiều hơn ${s.maxItems} phần tử`);
    if (s.uniqueItems && new Set(v.map((x) => JSON.stringify(x))).size !== v.length) err('phần tử trùng lặp');
    const prefix = s.prefixItems ?? [];
    prefix.forEach((ps, i) => i < v.length && check(v[i], ps, root, `${at}/${i}`, errors));
    if (s.items !== undefined)
      v.slice(prefix.length).forEach((x, i) => check(x, s.items, root, `${at}/${i + prefix.length}`, errors));
    if (s.contains && !v.some((x) => valid(x, s.contains, root))) err('không có phần tử thoả contains');
  }

  function checkObject(v, s, root, at, errors, err) {
    const keys = Object.keys(v);
    for (const k of s.required ?? []) if (!(k in v)) err(`thiếu khoá bắt buộc "${k}"`);
    if (s.minProperties !== undefined && keys.length < s.minProperties) err(`ít hơn ${s.minProperties} khoá`);
    for (const k of keys) {
      const sub = `${at}/${esc(k)}`;
      if (s.propertyNames && !valid(k, s.propertyNames, root))
        errors.push({ path: sub, message: `tên khoá "${k}" không hợp lệ` });
      let matched = false;
      if (s.properties && k in s.properties) {
        matched = true;
        check(v[k], s.properties[k], root, sub, errors);
      }
      for (const [re, ps] of Object.entries(s.patternProperties ?? {})) {
        if (new RegExp(re, 'u').test(k)) {
          matched = true;
          check(v[k], ps, root, sub, errors);
        }
      }
      if (!matched && s.additionalProperties !== undefined) {
        if (s.additionalProperties === false) errors.push({ path: sub, message: `khoá "${k}" không có trong schema` });
        else check(v[k], s.additionalProperties, root, sub, errors);
      }
    }
  }

  function checkCombinators(v, s, root, at, errors, err) {
    for (const sub of s.allOf ?? []) check(v, sub, root, at, errors);
    if (s.anyOf && !s.anyOf.some((sub) => valid(v, sub, root))) err('không thoả nhánh nào của anyOf');
    if (s.oneOf) {
      const n = s.oneOf.filter((sub) => valid(v, sub, root)).length;
      if (n !== 1) err(`phải thoả đúng 1 nhánh oneOf (thoả ${n})`);
    }
    if (s.not && valid(v, s.not, root)) err('thoả schema bị cấm (not)');
    if (s.if) {
      const branch = valid(v, s.if, root) ? s.then : s.else;
      if (branch) check(v, branch, root, at, errors);
    }
  }

  function valid(value, schema, root) {
    const errors = [];
    check(value, schema, root, '', errors);
    return errors.length === 0;
  }

  /** @returns {{valid:boolean, errors:{path:string, message:string}[]}} */
  return function validate(value, schemaOrName) {
    const schema = typeof schemaOrName === 'string' ? registry[schemaOrName] : schemaOrName;
    if (!schema) throw new Error(`Không có schema ${schemaOrName}`);
    const errors = [];
    check(value, schema, schema, '', errors);
    return { valid: errors.length === 0, errors };
  };
}
