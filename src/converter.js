'use strict';

// JSON converters. inferShape, jsonToTypeScript and jsonToZod match devarmory.org's app.js (v3.6).
// The Go, Pydantic and SQL ones add safe names for unusual keys.

// Describes every sample seen at one position in the JSON, so all generators agree on
// which keys are optional (absent from some objects), nullable, or of mixed type.
function inferShape(samples) {
  const shape = { nullable: false, kinds: [], strings: [], isInt: true, items: null, fields: null };
  const objects = [];
  const elements = [];
  for (const val of samples) {
    if (val === null) {
      shape.nullable = true;
      continue;
    }
    const kind = Array.isArray(val) ? 'array' : typeof val;
    if (!shape.kinds.includes(kind)) shape.kinds.push(kind);
    if (kind === 'string') shape.strings.push(val);
    else if (kind === 'number') shape.isInt = shape.isInt && Number.isInteger(val);
    else if (kind === 'array') for (const x of val) elements.push(x);
    else if (kind === 'object') objects.push(val);
  }
  if (shape.kinds.includes('array')) shape.items = inferShape(elements);
  if (shape.kinds.includes('object')) {
    const byKey = new Map();
    for (const obj of objects) {
      for (const [k, v] of Object.entries(obj)) {
        if (!byKey.has(k)) byKey.set(k, []);
        byKey.get(k).push(v);
      }
    }
    shape.fields = Array.from(byKey, ([key, vals]) => ({
      key,
      optional: vals.length < objects.length,
      shape: inferShape(vals)
    }));
  }
  return shape;
}

const isObjectShape = (shape) => shape.kinds.length === 1 && shape.kinds[0] === 'object';

// Claims a type name, adding a number when different objects would share it.
function claimTypeName(used, baseName) {
  let name = baseName;
  for (let i = 2; used.has(name); i++) name = `${baseName}${i}`;
  used.add(name);
  return name;
}

function jsonToTypeScript(jsonStr, rootName = 'RootObject', mode = 'interface') {
  let parsed;
  try {
    parsed = JSON.parse(jsonStr);
  } catch (err) {
    throw new Error('Invalid JSON: ' + err.message);
  }

  const interfaces = [];
  const generatedByBody = new Map();
  const usedNames = new Set();
  const isType = mode === 'type';

  function toPascalCase(str) {
    if (!str) return 'Item';
    let res = str
      .replace(/[^a-zA-Z0-9]/g, ' ')
      .split(' ')
      .filter(Boolean)
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join('') || 'Type';
    if (/^[0-9]/.test(res)) res = 'T' + res;
    return res;
  }

  function getType(shape, keyName) {
    if (!shape.kinds.length) return 'any';
    const types = shape.kinds.map(kind => {
      if (kind === 'array') {
        const inner = getType(shape.items, keyName ? keyName.replace(/s$/, '') : 'Item');
        return inner.includes(' | ') ? `(${inner})[]` : `${inner}[]`;
      }
      if (kind === 'object') return parseObject(shape.fields, toPascalCase(keyName || 'Nested'));
      return kind;
    });
    if (shape.nullable) types.push('null');
    return types.join(' | ');
  }

  function parseObject(fields, desiredName, isRoot = false) {
    const lines = fields.map(({ key, optional, shape }) => {
      const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
      return `  ${safeKey}${optional ? '?' : ''}: ${getType(shape, key)};`;
    });
    const bodySignature = lines.join('\n');
    if (generatedByBody.has(bodySignature)) {
      return generatedByBody.get(bodySignature);
    }
    const finalName = isRoot ? desiredName : claimTypeName(usedNames, desiredName);
    generatedByBody.set(bodySignature, finalName);

    if (isType) {
      interfaces.unshift(`export type ${finalName} = {\n${bodySignature}\n};`);
    } else {
      interfaces.unshift(`export interface ${finalName} {\n${bodySignature}\n}`);
    }
    return finalName;
  }

  const root = inferShape([parsed]);
  const rootType = toPascalCase(rootName);
  usedNames.add(rootType); // the whole document keeps this name, so nothing nested can take it
  if (isObjectShape(root)) {
    parseObject(root.fields, rootType, true);
  } else {
    // "Users" holds User items (getType drops the "s"); "UserProfile" holds UserProfileItem.
    const itemKey = /s$/.test(rootType) ? rootType : `${rootType}Item`;
    interfaces.unshift(`export type ${rootType} = ${getType(root, itemKey)};`);
  }

  return interfaces.join('\n\n');
}

function jsonToZod(rawJson, rootName = 'RootObject') {
  const parsed = JSON.parse(rawJson);
  const toPascal = (str) => {
    const cleaned = str.replace(/[^a-zA-Z0-9_]/g, ' ').replace(/(^\w|[A-Z]|\b\w)/g, l => l.toUpperCase()).replace(/\s+/g, '');
    return cleaned || 'Item';
  };
  const formats = [
    [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, '.email()'],
    [/^https?:\/\//, '.url()'],
    [/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, '.uuid()']
  ];
  function inferKind(kind, shape, indent) {
    const pad = '  '.repeat(indent);
    if (kind === 'string') {
      const format = formats.find(([re]) => shape.strings.every(str => re.test(str)));
      return `z.string()${format ? format[1] : ''}`;
    }
    if (kind === 'number') return shape.isInt ? 'z.number().int()' : 'z.number()';
    if (kind === 'boolean') return 'z.boolean()';
    if (kind === 'array') {
      return `z.array(${shape.items.kinds.length ? inferZod(shape.items, indent) : 'z.unknown()'})`;
    }
    if (!shape.fields.length) return 'z.object({})';
    const inner = shape.fields.map(({ key, optional, shape: field }) => {
      const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
      return `${pad}  ${safeKey}: ${inferZod(field, indent + 1)}${optional ? '.optional()' : ''},`;
    }).join('\n');
    return `z.object({\n${inner}\n${pad}})`;
  }
  function inferZod(shape, indent) {
    if (!shape.kinds.length) return 'z.null()';
    const types = shape.kinds.map(kind => inferKind(kind, shape, indent));
    const type = types.length > 1 ? `z.union([${types.join(', ')}])` : types[0];
    return shape.nullable ? `${type}.nullable()` : type;
  }
  const cleanRoot = toPascal(rootName);
  return `import { z } from "zod";\n\nexport const ${cleanRoot}Schema = ${inferZod(inferShape([parsed]), 0)};\n\nexport type ${cleanRoot} = z.infer<typeof ${cleanRoot}Schema>;`;
}

// --- Safe names -------------------------------------------------------------
// JSON keys can be anything ("_id", "class", "2fa"). These helpers turn them into names the
// target language accepts, without giving two keys in one object the same name.
const PYTHON_RESERVED = new Set(('False None True and as assert async await break class continue def del elif else ' +
  'except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield ' +
  // Built-in types used in the generated annotations: a field with the same name would hide them.
  'str int float bool list ' +
  // Names Pydantic's BaseModel already uses.
  'model_config model_fields model_computed_fields model_extra model_fields_set model_construct model_copy ' +
  'model_dump model_dump_json model_json_schema model_parametrized_name model_post_init model_rebuild ' +
  'model_validate model_validate_json model_validate_strings ' +
  'copy json dict schema schema_json construct validate parse_obj parse_raw parse_file from_orm update_forward_refs').split(' '));

const SQL_RESERVED = new Set(('all analyse analyze and any array as asc asymmetric authorization between binary both case ' +
  'cast check collate column concurrently constraint create cross current_date current_role current_time ' +
  'current_timestamp current_user default deferrable desc distinct do else end except false fetch for foreign freeze ' +
  'from full grant group having ilike in initially inner intersect into is isnull join key lateral leading left like ' +
  'limit localtime localtimestamp natural not notnull null offset on only or order outer overlaps placing primary ' +
  'references returning right select session_user similar some symmetric table then to trailing true union unique ' +
  'user using variadic verbose when where window with').split(' '));

const toSnake = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();

const toPascal = (s, fallback = 'Item') => {
  const words = s.replace(/[^a-zA-Z0-9]+/g, ' ').trim();
  if (!words) return fallback;
  const name = words.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
  return /^[0-9]/.test(name) ? fallback + name : name;
};

const pythonName = (key) => {
  const name = toSnake(key).replace(/^_+/, '') || 'field';
  if (/^[0-9]/.test(name)) return `field_${name}`;
  return PYTHON_RESERVED.has(name) ? `${name}_` : name;
};

// Gives every key its own name. A key that already is a good name keeps it.
function assignNames(keys, toName, separator) {
  const names = new Map();
  const used = new Set();
  const ordered = [...keys.filter((k) => toName(k) === k), ...keys.filter((k) => toName(k) !== k)];
  for (const key of ordered) {
    const base = toName(key);
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}${separator}${i}`;
    used.add(name);
    names.set(key, name);
  }
  return names;
}

// Characters Go's encoding/json accepts in a struct tag name.
const goTagName = (key) => /^[\p{L}\p{N}!#$%&()*+\-./:;<=>?@[\]^_{|}~ ]+$/u.test(key);

function jsonToGoStruct(rawJson, rootName = 'RootObject') {
  const parsed = JSON.parse(rawJson);
  const structs = [];
  const usedNames = new Set();
  const generated = new Map();
  function inferGo(shape, name, isRoot = false) {
    if (shape.kinds.length !== 1) return 'any';
    const kind = shape.kinds[0];
    if (kind === 'string') return 'string';
    if (kind === 'boolean') return 'bool';
    if (kind === 'number') return shape.isInt ? 'int64' : 'float64';
    if (kind === 'array') return '[]' + inferGoRef(shape.items, name.replace(/s$/, '') || 'Item');
    const names = assignNames(shape.fields.map((f) => f.key), (key) => toPascal(key, 'Field'), '');
    const fields = shape.fields.map(({ key, optional, shape: field }) => {
      if (!goTagName(key)) return `\t// Skipped ${JSON.stringify(key)}: Go cannot match this key with a struct tag.`;
      const fName = names.get(key);
      const fType = inferGoRef(field, fName, optional);
      const tag = `${key}${optional ? ',omitempty' : key === '-' ? ',' : ''}`;
      return `\t${fName} ${fType} \`json:"${tag}"\``;
    }).join('\n');
    const baseName = toPascal(name);
    const signature = `${baseName}\n${fields}`;
    if (!isRoot && generated.has(signature)) return generated.get(signature);
    const sName = isRoot ? baseName : claimTypeName(usedNames, baseName);
    generated.set(signature, sName);
    structs.unshift(fields ? `type ${sName} struct {\n${fields}\n}` : `type ${sName} struct{}`);
    return sName;
  }
  // Values that can be absent or null need a pointer; slices and any already have nil.
  function inferGoRef(shape, name, optional = false, isRoot = false) {
    const type = inferGo(shape, name, isRoot);
    const needsPointer = (optional || shape.nullable) && type !== 'any' && !type.startsWith('[]');
    return needsPointer ? `*${type}` : type;
  }
  const root = inferShape([parsed]);
  const isRootList = !!root.items;
  const top = isRootList ? root.items : root;
  const topIsObject = isObjectShape(top);
  if (topIsObject) usedNames.add(toPascal(rootName));
  const rootType = (isRootList ? '[]' : '') + inferGoRef(top, rootName, false, topIsObject);
  const body = structs.length ? structs.join('\n\n') : `type ${toPascal(rootName)} ${rootType}`;
  return `package main\n\n${body}`;
}

function jsonToPydantic(rawJson, rootName = 'RootObject') {
  const parsed = JSON.parse(rawJson);
  const models = [];
  const usedNames = new Set(['Any', 'Optional', 'Union', 'BaseModel', 'Field', 'None', 'True', 'False']);
  const generated = new Map();
  function inferPyKind(kind, shape, name, isRoot) {
    if (kind === 'string') return 'str';
    if (kind === 'boolean') return 'bool';
    if (kind === 'number') return shape.isInt ? 'int' : 'float';
    if (kind === 'array') {
      return `list[${shape.items.kinds.length ? inferPy(shape.items, name.replace(/s$/, '') || 'Item') : 'Any'}]`;
    }
    const names = assignNames(shape.fields.map((f) => f.key), pythonName, '_');
    const fields = shape.fields.map(({ key, optional, shape: field }) => {
      const pyKey = names.get(key);
      const pyType = inferPy(field, key, optional);
      const hasDefault = optional || !field.kinds.length;
      if (pyKey !== key) return `    ${pyKey}: ${pyType} = Field(${hasDefault ? 'default=None, ' : ''}alias=${JSON.stringify(key)})`;
      return `    ${pyKey}: ${pyType}${hasDefault ? ' = None' : ''}`;
    }).join('\n') || '    pass';
    const baseName = toPascal(name);
    const signature = `${baseName}\n${fields}`;
    if (!isRoot && generated.has(signature)) return generated.get(signature);
    const cName = isRoot ? baseName : claimTypeName(usedNames, baseName);
    generated.set(signature, cName);
    models.push(`class ${cName}(BaseModel):\n${fields}`);
    return cName;
  }
  function inferPy(shape, name, optional = false, isRoot = false) {
    if (!shape.kinds.length) return 'Optional[Any]';
    const types = shape.kinds.map((kind) => inferPyKind(kind, shape, name, isRoot));
    const type = types.length > 1 ? `Union[${types.join(', ')}]` : types[0];
    return optional || shape.nullable ? `Optional[${type}]` : type;
  }
  const root = inferShape([parsed]);
  // An array of objects at the root is named after the root itself, not its singular.
  const isRootList = !!(root.items && root.items.kinds.length);
  const top = isRootList ? root.items : root;
  if (top.fields) usedNames.add(toPascal(rootName));
  inferPy(top, rootName, false, !!top.fields);
  if (!models.length) throw new Error('Pydantic models need a JSON object, or a list of objects.');
  const body = models.join('\n\n\n');
  const typing = ['Any', 'Optional', 'Union'].filter((t) => new RegExp(`\\b${t}\\b`).test(body.replace(/"(?:[^"\\]|\\.)*"/g, '')));
  const pydantic = body.includes(' = Field(') ? 'BaseModel, Field' : 'BaseModel';
  return `${typing.length ? `from typing import ${typing.join(', ')}\n\n` : ''}from pydantic import ${pydantic}\n\n\n${body}`;
}

function jsonToSqlTable(rawJson, rootName = 'RootObject') {
  const parsed = JSON.parse(rawJson);
  const quote = (name) => (/^[a-z_][a-z0-9_]*$/.test(name) && !SQL_RESERVED.has(name) ? name : `"${name}"`);
  const root = inferShape(Array.isArray(parsed) ? parsed : [parsed]);
  if (!root.fields || !root.fields.length || root.kinds.length > 1) {
    throw new Error('SQL tables need a JSON object, or a list of objects.');
  }
  const names = assignNames(root.fields.map((f) => f.key), (key) => toSnake(key) || 'field', '_');
  const cols = root.fields.map(({ key, optional, shape }) => {
    const col = names.get(key);
    const required = !optional && !shape.nullable;
    let sqlType = 'TEXT';
    let notNull = required;
    if (shape.items || shape.fields) {
      sqlType = 'JSONB';
      notNull = false;
    } else if (shape.kinds.length === 1) {
      const kind = shape.kinds[0];
      if (kind === 'boolean') sqlType = 'BOOLEAN';
      else if (kind === 'number') sqlType = shape.isInt ? 'INTEGER' : 'DOUBLE PRECISION';
      else if (shape.strings.every((str) => str.length <= 255)) sqlType = 'VARCHAR(255)';
    }
    if (notNull) sqlType += ' NOT NULL';
    if (col === 'id' && required) sqlType += ' PRIMARY KEY';
    return `  ${quote(col)} ${sqlType}`;
  });
  return `CREATE TABLE ${quote(toSnake(rootName) || 'items')} (\n${cols.join(',\n')}\n);`;
}

module.exports = { jsonToTypeScript, jsonToZod, jsonToGoStruct, jsonToPydantic, jsonToSqlTable, toPascal };
