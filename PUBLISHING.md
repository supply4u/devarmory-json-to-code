# Publishing to the VS Code Marketplace

File to upload: `devarmory-json-to-code-1.0.0.vsix` (in this folder).

1. Go to https://marketplace.visualstudio.com/manage and sign in with a Microsoft account.
2. Create a publisher. ID: `supply4u` (permanent, and it must match `publisher` in package.json). Name: Supply4u.
3. Choose New extension > Visual Studio Code, and upload the .vsix file.

If the ID `supply4u` is taken, change `publisher` in package.json and package again.

To update: raise `version` in package.json, add to CHANGELOG.md, run `npm test`, then
`npx @vscode/vsce package --allow-missing-repository --no-dependencies`.
