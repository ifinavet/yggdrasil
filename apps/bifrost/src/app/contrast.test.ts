import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { blend, type Color, parse, wcagContrast } from "culori";
import { describe, expect, it } from "vitest";
import { parseAst } from "vitest/node";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	INSIGHT_NEUTRAL_COLOR,
	PRIMARY_SERIES_COLOR,
	PRODUCT_COLORS,
} from "@/components/common/chart-colors";

const MIN_TEXT = 4.5;
const MIN_GRAPHIC = 3;
const MODES = ["light", "dark"] as const;
const PAGE_SURFACES = ["background", "card", "popover"] as const;

type Mode = (typeof MODES)[number];
type Node = { type: string; [key: string]: unknown };
type Surface = { bg?: Color; text?: Color };
type ClassList = { classes: string; holdsText: boolean };

const root = join(import.meta.dirname, "../../../..");
const stylesheets = [
	createRequire(join(root, "packages/ui/package.json")).resolve("tailwindcss/theme.css"),
	join(root, "packages/ui/src/styles/globals.css"),
	join(root, "apps/bifrost/src/app/globals.css"),
].map((path) => readFileSync(path, "utf8"));

function readVariables(mode: Mode) {
	const css = mode === "dark" ? stylesheets : stylesheets.map(withoutDarkRules);
	const declarations = css.join("\n").matchAll(/(--[\w-]+):\s*([^;]+);/g);
	return new Map(Array.from(declarations, ([, name = "", value = ""]) => [name, value]));
}

function withoutDarkRules(css: string) {
	return css.replaceAll(/\.dark \{[^}]*\}/g, "");
}

const variables = { light: readVariables("light"), dark: readVariables("dark") };

function resolveColor(value: string | undefined, mode: Mode): Color | undefined {
	const reference = value?.match(/^var\((--[\w-]+)\)$/)?.[1];
	if (!reference) return parse(value ?? "");
	const target = variables[mode].get(reference);
	if (!target) throw new Error(`Unknown color variable ${reference}`);
	return resolveColor(target, mode);
}

function utilityColor(utility: "bg" | "text", name: string, mode: Mode) {
	const theme = variables[mode];
	const themed = utility === "text" ? theme.get(`--text-color-${name}`) : undefined;
	return resolveColor(themed ?? theme.get(`--color-${name}`), mode);
}

function tokenColor(name: string, mode: Mode) {
	const color = resolveColor(`var(--${name})`, mode);
	if (!color) throw new Error(`Unknown color token --${name}`);
	return color;
}

function readUtilities(classes: string, mode: Mode) {
	const plain = new Map<string, Surface>([["", {}]]);
	const dark = new Map<string, Surface>([["", {}]]);
	for (const entry of classes.split(/\s+/)) {
		const match = entry.match(/^((?:\S+:)*)(bg|text)-([a-z][\w-]*)(?:\/(\d+))?$/);
		if (!match) continue;
		const [, variants = "", utility, name = "", opacity = "100"] = match;
		const color = utilityColor(utility as keyof Surface, name, mode);
		if (!color) continue;
		const states = variants.includes("dark:") ? dark : plain;
		const state = variants.replace("dark:", "");
		const alpha = (color.alpha ?? 1) * (Number(opacity) / 100);
		states.set(state, { ...states.get(state), [utility as keyof Surface]: { ...color, alpha } });
	}
	const overrides = mode === "dark" ? dark : new Map<string, Surface>();
	return [...new Set([...plain.keys(), ...overrides.keys()])].map((state) => ({
		...plain.get(""),
		...plain.get(state),
		...overrides.get(""),
		...overrides.get(state),
	}));
}

function lowestContrast({ classes, holdsText }: ClassList, mode: Mode) {
	const ratios = readUtilities(classes, mode).flatMap(({ bg, text }) => {
		if (!text && !(bg && holdsText)) return [];
		return PAGE_SURFACES.map((name) => {
			const page = tokenColor(name, mode);
			const surface = bg ? blend([page, bg]) : page;
			return wcagContrast(blend([surface, text ?? tokenColor("foreground", mode)]), surface);
		});
	});
	return Math.min(...ratios, Number.POSITIVE_INFINITY);
}

function collectClassLists(node: unknown, found: ClassList[] = [], holdsText = false): ClassList[] {
	if (Array.isArray(node)) {
		for (const child of node) collectClassLists(child, found, holdsText);
		return found;
	}
	if (typeof node !== "object" || node === null) return found;
	const { type, value, children } = node as Node;
	if (type === "ImportDeclaration") return found;
	if (type === "Literal" && typeof value === "string") found.push({ classes: value, holdsText });
	if (type === "TemplateElement") {
		found.push({ classes: (value as { cooked: string }).cooked, holdsText });
	}
	const filled = type === "JSXElement" && (children as unknown[]).length > 0;
	for (const [key, child] of Object.entries(node)) {
		const inOpeningTag = filled && key === "openingElement";
		collectClassLists(child, found, inOpeningTag || (holdsText && key !== "children"));
	}
	return found;
}

function unreadableClassLists(path: string) {
	const lang = path.endsWith(".tsx") ? "tsx" : "ts";
	return collectClassLists(parseAst(readFileSync(path, "utf8"), { lang })).flatMap((list) =>
		MODES.map((mode) => ({ mode, ratio: lowestContrast(list, mode) }))
			.filter(({ ratio }) => ratio < MIN_TEXT)
			.map(
				({ mode, ratio }) => `${mode} ${ratio.toFixed(2)} ${relative(root, path)} ${list.classes}`,
			),
	);
}

const sources = globSync(["apps/bifrost/src/**/*.{ts,tsx}", "packages/ui/src/**/*.{ts,tsx}"], {
	cwd: root,
	exclude: ["**/*.test.*", "packages/ui/src/components/{header,footer}.tsx"],
}).map((path) => join(root, path));

describe("class lists", () => {
	it("keep text readable in light and dark mode", () => {
		expect(sources.length).toBeGreaterThan(300);
		expect(sources.flatMap(unreadableClassLists)).toEqual([]);
	});

	it.each([
		["bg-primary-light", true],
		["bg-warning-surface text-warning-surface-foreground", true],
		["bg-white", false],
		["bg-white text-black", true],
		["text-primary-foreground", false],
		["bg-primary text-primary", false],
		["bg-card dark:bg-white", false],
		["bg-card hover:bg-primary", false],
		["bg-primary text-white hover:bg-white dark:bg-black", false],
		["text-primary/20", false],
	])("%s", (classes, readable) => {
		const ratios = MODES.map((mode) => lowestContrast({ classes, holdsText: true }, mode));
		expect(Math.min(...ratios) >= MIN_TEXT).toBe(readable);
	});
});

describe("chart colors", () => {
	const colors = [
		PRIMARY_SERIES_COLOR,
		INSIGHT_ACCENT_COLOR,
		INSIGHT_LIGHT_COLOR,
		INSIGHT_NEUTRAL_COLOR,
		...PRODUCT_COLORS,
		...[1, 2, 3, 4, 5].map((index) => `var(--chart-${index})`),
		"var(--series-jobs)",
	];
	it.each([...new Set(colors)])("%s stands out from a dark card", (value) => {
		const color = resolveColor(value, "dark");
		expect(color && wcagContrast(color, tokenColor("card", "dark"))).toBeGreaterThan(MIN_GRAPHIC);
	});
});
