import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

const root = join(import.meta.dirname, "..");
const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
const workspace = mkdtempSync(join(tmpdir(), "lint-rules-"));
after(() => rmSync(workspace, { recursive: true }));

for (const path of ["biome.json", "lint", "packages/ui/src/styles/globals.css"]) {
	cpSync(join(root, path), join(workspace, path), { recursive: true });
}

function lint(path, code) {
	const file = join(workspace, path);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, code);
	const { stdout } = spawnSync(
		process.execPath,
		[biome, "lint", "--vcs-enabled=false", "--reporter=github", path],
		{ cwd: workspace, encoding: "utf8" },
	);
	return stdout;
}

const app = "apps/bifrost/src/example.tsx";
const backend = "packages/backend/convex/events/example.ts";

const rejected = [
	[app, 'export const label = "Ja — nei";', "No em-dash"],
	[app, "export const label = `Ja — nei`;", "No em-dash"],
	[app, "export const Label = () => <p>Ja — nei</p>;", "No em-dash"],
	[app, 'export const Label = () => <p title="Ja — nei" />;', "No em-dash"],
	[app, "export const DAY_MS = 86_400_000;", "@workspace/shared/time"],
	[app, 'export { z } from "zod/v4";', 'Import from "zod"'],
	[app, 'export { Button } from "@workspace/ui/components//button";', "extra slash"],
	[app, 'console.log("here");', "console"],
	[app, 'export const Label = () => <p className="p-4 flex" />;', "should be sorted"],
	[app, 'export const label = cn("text-primary flex");', "should be sorted"],
	[app, 'export const Label = () => <p className="bg-zinc-100" />;', "do not follow dark mode"],
	[app, 'export const Label = () => <p className="from-sky-200" />;', "do not follow dark mode"],
	[app, 'export const Label = () => <p className="via-sky-400" />;', "do not follow dark mode"],
	[app, 'export const Label = () => <p className="to-blue-800" />;', "do not follow dark mode"],
	[app, 'export const tone = "text-red-800 dark:text-red-100";', "do not follow dark mode"],
	[app, "export const tone = `border-t-amber-50 ${size}`;", "do not follow dark mode"],
	["apps/bifrost/src/orgNumber.ts", "export default 1;", "kebab-case"],
	[backend, 'export { z } from "zod/v4";', 'Import from "zod"'],
	[backend, 'import { BIFROST_URL } from "@workspace/shared/constants";', "bifrostOrigin()"],
	[backend, 'import { MIDGARD_URL } from "@workspace/shared/constants";', "midgardOrigin()"],
	[backend, 'import { HUGIN_LOCAL_URL } from "@workspace/shared/constants/urls";', "huginOrigin()"],
	[
		backend,
		"export const client = new Resend(components.resend, { testMode: false });",
		"transactionalEmail",
	],
];

const accepted = [
	[app, 'export const label = "2024–2025, e-post";'],
	[app, 'console.error("failed");'],
	[app, 'export const Label = () => <p className="bg-primary-light text-primary" />;'],
	["apps/midgard/src/example.tsx", 'export const tone = "bg-zinc-100";'],
	[
		"packages/backend/convex/lib/origins.ts",
		'import { MIDGARD_URL } from "@workspace/shared/constants";\nexport default MIDGARD_URL;',
	],
	[
		"packages/backend/convex/lib/trackedEmail.ts",
		"export const client = new Resend(components.resend);",
	],
];

for (const [path, code, message] of rejected) {
	test(`rejects ${code}`, () => assert.ok(lint(path, code).includes(message)));
}

for (const [path, code] of accepted) {
	test(`accepts ${code}`, () => assert.equal(lint(path, code), ""));
}
