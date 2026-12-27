const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core');

const out = (format, value, name = 'User') => core.convert(format, JSON.stringify(value), name);
const has = (code, line) => assert.ok(code.split('\n').some((l) => l.trim() === line), `missing "${line}" in:\n${code}`);

test('marks keys missing from some rows as optional in every format', () => {
  const rows = [{ id: 1, note: 'a' }, { id: 2 }];
  has(out('zod', rows), 'note: z.string().optional(),');
  has(out('typescript', rows), 'note?: string;');
  has(out('go', rows), 'Note *string `json:"note,omitempty"`');
  has(out('pydantic', rows), 'note: Optional[str] = None');
  has(out('sql', rows), 'note VARCHAR(255)');
});

test('Pydantic names are valid Python and keep the JSON key as an alias', () => {
  const code = out('pydantic', { _id: 'a', class: 'b', '2fa': true, model_config: 1, 'q"t': 1, '': 1, list: [1] });
  has(code, 'id: str = Field(alias="_id")');
  has(code, 'class_: str = Field(alias="class")');
  has(code, 'field_2fa: bool = Field(alias="2fa")');
  has(code, 'model_config_: int = Field(alias="model_config")');
  has(code, 'q_t: int = Field(alias="q\\"t")');
  has(code, 'field: int = Field(alias="")');
  has(code, 'list_: list[int] = Field(alias="list")');
});

test('two keys that clean up to the same name stay separate', () => {
  const v = { 'first-name': 'a', first_name: 'b' };
  has(out('pydantic', v), 'first_name: str');
  has(out('pydantic', v), 'first_name_2: str = Field(alias="first-name")');
  has(out('go', v), 'FirstName string `json:"first-name"`');
  has(out('go', v), 'FirstName2 string `json:"first_name"`');
  has(out('sql', v), 'first_name VARCHAR(255) NOT NULL');
  has(out('sql', v), 'first_name_2 VARCHAR(255) NOT NULL,');
});

test('Go fields are exported, valid names with idiomatic casing', () => {
  const code = out('go', { _id: 'a', '2fa': true, user_name: 'x', '-': 1 });
  has(code, 'Id string `json:"_id"`');
  has(code, 'Field2fa bool `json:"2fa"`');
  has(code, 'UserName string `json:"user_name"`');
  has(code, 'Field int64 `json:"-,"`');
  assert.match(out('go', { 'a"b': 1, ok: 1 }), /\/\/ Skipped "a\\"b"/);
});

test('SQL quotes reserved words and unusual names', () => {
  const code = out('sql', { order: 1, '2fa': true, id: 1 }, 'user');
  has(code, 'CREATE TABLE "user" (');
  has(code, '"order" INTEGER NOT NULL,');
  has(code, '"2fa" BOOLEAN NOT NULL,');
  has(code, 'id INTEGER NOT NULL PRIMARY KEY');
});

test('bad input gives a plain error', () => {
  assert.throws(() => core.convert('zod', '{a:1}', 'User'), /not valid JSON/);
  assert.throws(() => core.convert('zod', '  ', 'User'), /no JSON/i);
  assert.throws(() => core.convert('sql', '[1,2]', 'User'), /object/);
  assert.throws(() => core.convert('nope', '{}', 'User'), /Unknown format/);
  assert.doesNotThrow(() => core.convert('zod', '\uFEFF{"a":1}', 'User'));
});

test('lists keep the list type at the top level', () => {
  assert.match(out('zod', [{ a: 1 }]), /UserSchema = z\.array\(z\.object/);
  assert.match(out('typescript', [{ a: 1 }], 'Users'), /export type Users = User\[\];/);
  assert.match(out('pydantic', [{ a: 1 }]), /class User\(BaseModel\)/);
});

test('pasting into a file does not repeat imports or the package line', () => {
  const zod = out('zod', { a: 1 });
  assert.match(core.prepareForInsert(zod, 'zod', ''), /^import/);
  assert.match(core.prepareForInsert(zod, 'zod', "import { z } from 'zod';\n"), /^export const/);
  assert.match(core.prepareForInsert(zod, 'zod', "import * as z from 'zod'\n"), /^export const/);
  assert.match(core.prepareForInsert(out('go', { a: 1 }), 'go', 'package api\n'), /^type User/);
  assert.match(core.prepareForInsert(out('go', { a: 1 }), 'go', ''), /^package main/);
  const py = out('pydantic', { a: 1 });
  assert.match(core.prepareForInsert(py, 'pydantic', py), /^class User/);
});

test('names come from the file and are checked', () => {
  assert.equal(core.nameFromFile('/x/user-profile.json'), 'UserProfile');
  assert.equal(core.nameFromFile('C:\\data\\2024_orders.json'), 'T2024Orders');
  assert.equal(core.nameFromFile('Untitled-1'), 'RootObject');
  assert.equal(core.checkName('User'), undefined);
  assert.ok(core.checkName('2x'));
  assert.ok(core.checkName('my type'));
  assert.ok(core.checkName(''));
});
