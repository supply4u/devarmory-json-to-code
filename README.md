# DevArmory VS Code Extension — JSON to Zod, TypeScript, Pydantic & Go

A lightweight **Visual Studio Code extension** that converts copied or open JSON into typed **Zod schemas** (`z.infer`), **TypeScript interfaces**, **Pydantic models**, **Go structs**, or **PostgreSQL tables**.

- **Install from VS Code Marketplace:** [DevArmory: JSON to Zod, TypeScript, Pydantic & Go](https://marketplace.visualstudio.com/items?itemName=supply4u.devarmory-json-to-code)

## How to use it

**Paste JSON as code**

1. Copy your JSON.
2. Open the Command Palette (`Cmd+Shift+P` on Mac, `Ctrl+Shift+P` on Windows and Linux).
3. Run one of these:
   - `DevArmory: Paste JSON as Zod Schema`
   - `DevArmory: Paste JSON as TypeScript Interface`
   - `DevArmory: Paste JSON as Pydantic Model`
   - `DevArmory: Paste JSON as Go Struct`
   - `DevArmory: Paste JSON as SQL Table`

**Convert an open JSON file**

Right-click in the file and choose **Convert JSON to Code…**. The code opens in a new tab beside it, and your JSON is not changed. Select part of the file first to convert only that part.

## Example

This list has a `qty` that is missing once and a `note` that is null once:

```json
[
  { "id": 1, "email": "ana@example.com", "qty": 2, "note": null },
  { "id": 2, "email": "ben@example.com", "note": "Gift" }
]
```

Paste it as a Zod schema named `Order`:

```ts
import { z } from "zod";

export const OrderSchema = z.array(z.object({
  id: z.number().int(),
  email: z.string().email(),
  qty: z.number().int().optional(),
  note: z.string().nullable(),
}));

export type Order = z.infer<typeof OrderSchema>;
```

## What it handles

- **Optional fields:** a key missing from some objects in a list becomes optional.
- **Null and mixed values:** they become nullable or union types where the language has them, and `any` in Go for mixed types.
- **Awkward keys:** names like `_id`, `class` and `2fa` become valid Python and Go names, and the original key is kept as an alias or tag. Go tags cannot hold a few characters, such as quotes, so those keys are left out with a comment.
- **Imports:** Zod, `typing` and Pydantic imports are not repeated if the same line is already in your file.

The result is based only on the sample you give it, so check it against your real data. SQL output is written for PostgreSQL. Files with comments (JSONC) are not supported.

## Setting

`devarmory.askForName` (on by default): ask for a type name before generating code.

## Privacy

Conversion happens on your computer. The extension has no telemetry and makes no network requests. The clipboard is read only when you run a paste command.

## More tools

The same converter and other free developer tools are on [devarmory.org](https://devarmory.org/?utm_source=vscode&utm_medium=marketplace). Questions or bugs: [contact page](https://devarmory.org/contact/).
