import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
execFileSync("python3", ["tools/build.py"], { cwd: "engine", stdio: "pipe" });
mkdirSync(".build", { recursive: true });
writeFileSync(
  ".build/engine.ts",
  `export const engineVersion = ${JSON.stringify(createHash("sha256").update(readFileSync("engine/dist/poster.template.json")).digest("hex").slice(0, 12))};\nexport const template = ${JSON.stringify(readFileSync("engine/dist/poster.template.json", "utf8"))};\nexport const promptTemplate = ${JSON.stringify(readFileSync("engine/panel/codex-prompt.md", "utf8"))};\n`,
);
