'use strict';

const vscode = require('vscode');
const core = require('./core');

const WEBSITE = 'https://devarmory.org/?utm_source=vscode&utm_medium=extension';

// Asks what to call the type. Returns undefined when the user presses Escape.
async function askName(suggested) {
  if (!vscode.workspace.getConfiguration('devarmory').get('askForName', true)) return suggested;
  return vscode.window.showInputBox({
    title: 'DevArmory',
    prompt: 'Name for the generated type',
    value: suggested,
    validateInput: core.checkName
  });
}

// Pastes the JSON on the clipboard into the current file as code.
async function pasteAs(format) {
  const json = await vscode.env.clipboard.readText();
  core.convert(format, json, 'RootObject'); // stop early on bad JSON, before asking for a name
  const name = await askName('RootObject');
  if (name === undefined) return;
  const code = core.convert(format, json, name);

  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await openBeside(code, format);
    return;
  }
  const selection = editor.selection;
  const text = core.prepareForInsert(code, format, editor.document.getText());
  const done = await editor.edit((edit) => edit.replace(selection, text));
  if (!done) throw new Error('This file cannot be edited.');
}

// Turns the selected JSON, or the whole file, into code in a new tab. The JSON is not changed.
async function convertDocument() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) throw new Error('Open a JSON file first.');
  const { document, selection } = editor;
  const json = document.getText(selection.isEmpty ? undefined : selection);
  core.convert('typescript', json, 'RootObject'); // stop early on bad JSON

  const picked = await vscode.window.showQuickPick(
    Object.entries(core.FORMATS).map(([format, { label }]) => ({ label, format })),
    { title: 'DevArmory', placeHolder: 'Convert JSON to…' }
  );
  if (!picked) return;
  const name = await askName(core.nameFromFile(document.fileName));
  if (name === undefined) return;
  await openBeside(core.convert(picked.format, json, name), picked.format);
}

async function openBeside(content, format) {
  const document = await vscode.workspace.openTextDocument({ content, language: core.FORMATS[format].language });
  await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside });
}

function activate(context) {
  const register = (id, run) => context.subscriptions.push(
    vscode.commands.registerCommand(id, async () => {
      try {
        await run();
      } catch (err) {
        vscode.window.showErrorMessage(`DevArmory: ${err.message}`);
      }
    })
  );
  register('devarmory.pasteAsZod', () => pasteAs('zod'));
  register('devarmory.pasteAsTypeScript', () => pasteAs('typescript'));
  register('devarmory.pasteAsPydantic', () => pasteAs('pydantic'));
  register('devarmory.pasteAsGo', () => pasteAs('go'));
  register('devarmory.pasteAsSql', () => pasteAs('sql'));
  register('devarmory.convertJson', convertDocument);
  register('devarmory.openWebsite', () => vscode.env.openExternal(vscode.Uri.parse(WEBSITE)));
}

module.exports = { activate, deactivate() {} };
