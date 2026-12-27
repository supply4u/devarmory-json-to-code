'use strict';

// Everything that does not need VS Code, so it can be tested on its own.
const converter = require('./converter');

const FORMATS = {
  zod: { label: 'Zod Schema', language: 'typescript', run: converter.jsonToZod },
  typescript: { label: 'TypeScript Interface', language: 'typescript', run: converter.jsonToTypeScript },
  pydantic: { label: 'Pydantic Model', language: 'python', run: converter.jsonToPydantic },
  go: { label: 'Go Struct', language: 'go', run: converter.jsonToGoStruct },
  sql: { label: 'SQL Table', language: 'sql', run: converter.jsonToSqlTable }
};

function convert(format, text, name) {
  const target = Object.hasOwn(FORMATS, format) && FORMATS[format];
  if (!target) throw new Error(`Unknown format: ${format}`);
  const json = String(text).replace(/^\uFEFF/, '').trim();
  if (!json) throw new Error('There is no JSON to convert.');
  try {
    JSON.parse(json);
  } catch (err) {
    throw new Error(`This is not valid JSON: ${err.message}`);
  }
  return target.run(json, name) + '\n';
}

// Drops the import or package lines that the file already has.
function prepareForInsert(code, format, documentText) {
  if (format === 'zod' && /import\s+(?:\*\s+as\s+z|z|\{[^}]*\bz\b[^}]*\})\s+from\s+['"]zod(?:\/[^'"]*)?['"]/.test(documentText)) {
    return code.replace(/^import .*\n+/, '');
  }
  if (format === 'go' && documentText.trim()) return code.replace(/^package main\n+/, '');
  if (format === 'pydantic') {
    const existing = new Set(documentText.split(/\r?\n/).map((line) => line.trim()));
    const lines = code.split('\n');
    const kept = lines.filter((line) => !(/^from (typing|pydantic) import /.test(line) && existing.has(line)));
    return kept.length === lines.length ? code : kept.join('\n').replace(/^\n+/, '');
  }
  return code;
}

function nameFromFile(filePath) {
  const base = String(filePath).split(/[\\/]/).pop().replace(/\.[^.]*$/, '');
  return !base || /^untitled/i.test(base) ? 'RootObject' : converter.toPascal(base, 'T').replace(/^T$/, 'RootObject');
}

// Returns a message when the name cannot be used, or undefined when it is fine.
function checkName(name) {
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(name)
    ? undefined
    : 'Use letters, numbers and underscores, starting with a letter.';
}

module.exports = { FORMATS, convert, prepareForInsert, nameFromFile, checkName };
