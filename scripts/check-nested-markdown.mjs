import { execFileSync } from "node:child_process";

const nested = execFileSync(
	"git",
	["ls-files", "--cached", "--others", "--exclude-standard", ":(icase)*/*.md", ":(icase)*/*.mdx"],
	{ encoding: "utf8" },
);

if (nested) {
	console.error(
		`Markdown belongs in the repository root. Move what readers need into README.md, CONTRIBUTING.md or AGENTS.md, and delete:\n${nested}`,
	);
	process.exit(1);
}
