/** Every text the interface shows is written with `t`, and has its Arabic in src/lib/ar.ts. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { AR, AR_COUNTED } from "../src/lib/ar.ts";

const root = new URL("../", import.meta.url);
const files = readdirSync(new URL("src", root), { recursive: true })
  .map((file) => "src/" + String(file).replaceAll("\\", "/"))
  // The phone's keyboard has words of its own.
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.|\.d\.ts$|^src\/(test|components\/keyboard)\//.test(file));

const SHOWN = new Set(["aria-label", "title", "placeholder", "alt", "label", "description", "note", "heading", "question", "action"]);
/** Names, and samples to copy, are the same in every language. */
const NAMES = /^(Kurogane|KUROGANE|YouTube|Audius|AnimeThemes|XXXXX.*)$/;
const names = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
const problems = [];

for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(new URL(file, root), "utf8"), ts.ScriptTarget.Latest, true);
  const report = (node, problem) => problems.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${problem}`);
  const literals = (node) => {
    if (ts.isStringLiteralLike(node)) return [node];
    if (ts.isConditionalExpression(node)) return [...literals(node.whenTrue), ...literals(node.whenFalse)];
    return [];
  };
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const called = node.expression.text;
      if (called === "t" || called === "words") {
        for (const text of literals(node.arguments[0])) if (!AR[text.text]) report(text, `has no Arabic: ${text.text}`);
      }
      if (called === "countOf" && node.arguments[1] && ts.isStringLiteralLike(node.arguments[1]) && !AR_COUNTED[node.arguments[1].text]) {
        report(node, `has no Arabic count: ${node.arguments[1].text}`);
      }
    }
    if (ts.isJsxText(node) && /[A-Za-z]{2}/.test(node.text) && !NAMES.test(node.text.trim())) report(node, `is not translated: ${node.text.trim()}`);
    if (ts.isJsxAttribute(node) && SHOWN.has(node.name.getText()) && node.initializer) {
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      for (const text of value ? literals(value) : []) {
        if (/[A-Za-z]{2}/.test(text.text) && !NAMES.test(text.text)) report(text, `is not translated: ${text.text}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
for (const [english, arabic] of Object.entries(AR)) {
  if (String(names(english)) !== String(names(arabic))) problems.push(`ar.ts: the names in braces differ: ${english}`);
}

assert.deepEqual(problems, []);
console.log("translations: ok");
