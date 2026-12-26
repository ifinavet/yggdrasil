import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const files = readFileSync(0, "utf8").split("\0").filter(Boolean);
assert(files.length > 0, "Expected the output of git ls-files -z on stdin");

const nested = files.filter((file) => /\/.*\.mdx?$/i.test(file));
assert(
	nested.length === 0,
	`Markdown belongs in the repository root. Move what readers need into README.md, CONTRIBUTING.md or AGENTS.md, and delete:\n${nested.join("\n")}`,
);
