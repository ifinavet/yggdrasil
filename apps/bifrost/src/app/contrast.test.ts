import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { blend, type Color, differenceEuclidean, interpolate, parse, wcagContrast } from "culori";
import { describe, expect, it } from "vitest";
import { parseAst } from "vitest/node";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	INSIGHT_NEUTRAL_COLOR,
	PRIMARY_SERIES_COLOR,
	PRODUCT_COLORS,
	RATING_SHADES,
} from "@/components/common/chart-colors";

const MIN_TEXT = 4.5;
const MIN_GRAPHIC = 3;
const MIN_SERIES_DISTANCE = 0.15;
const RUNTIME_COLOR = "(--color-bg)";
const PALETTE_CLASS =
	/(?:bg|text|border|ring|fill|stroke|outline|decoration|divide|shadow|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}/g;
const ARBITRARY_SIZE = /text-\[(?:length:)?[\d.]+(?:px|r?em)\]/g;
const NON_COLOR_VALUE = /^(?:[\d.]|repeating-linear-gradient)/;
const UTILITY =
	/^((?:\S+:)*)(!?)(bg|text)-([a-z][\w-]*|\[[^\]]+\]|\(--[\w-]+\))(?:\/([\d.]+|\[[\d.]+%?\]))?(!?)$/;
const INTERACTION = /^(?:hover|focus|focus-visible|focus-within|active):$/;
const MODES = ["light", "dark"] as const;
const PAGE_SURFACES = ["background", "card", "popover"] as const;

type Mode = (typeof MODES)[number];
type Node = { type: string; [key: string]: unknown };
type Utility = "bg" | "text";
type Surface = Partial<Record<Utility, Color>>;
type ClassList = { classes: string; holdsText: boolean };

const root = join(import.meta.dirname, "../../../..");
const stylesheets = [
	createRequire(join(root, "packages/ui/package.json")).resolve("tailwindcss/theme.css"),
	join(root, "packages/ui/src/styles/globals.css"),
	join(root, "apps/bifrost/src/app/globals.css"),
].map((path) => readFileSync(path, "utf8"));

function readVariables(mode: Mode) {
	const css = mode === "dark" ? stylesheets : stylesheets.map(removeDarkRules);
	const declarations = css.join("\n").matchAll(/(--[\w-]+):\s*([^;]+);/g);
	return new Map(Array.from(declarations, ([, name = "", value = ""]) => [name, value]));
}

function removeDarkRules(css: string) {
	return css.replaceAll(/\.dark \{[^}]*\}/g, "");
}

const variables = { light: readVariables("light"), dark: readVariables("dark") };

function resolveColor(value: string | undefined, mode: Mode): Color | undefined {
	const mix = value?.match(/^color-mix\(in (oklab|oklch), ?(.+) (\d+)%, ?(.+)\)$/);
	if (mix) {
		const [, space, name, percent, base] = mix;
		const color = resolveColor(name, mode) as Color;
		const share = Number(percent) / 100;
		if (base === "transparent") return { ...color, alpha: (color.alpha ?? 1) * share };
		return interpolate([resolveColor(base, mode) as Color, color], space as "oklab")(share);
	}
	const reference = value?.match(/^var\((--[\w-]+)\)$/)?.[1];
	if (!reference) return parse(value ?? "");
	const target = variables[mode].get(reference);
	if (!target) throw new Error(`Unknown color variable ${reference}`);
	return resolveColor(target, mode);
}

function resolveUtilityColor(utility: Utility, name: string, mode: Mode) {
	if (name === RUNTIME_COLOR) return;
	const arbitrary = name.match(/^[[(](?:color:)?(.+)[\])]$/)?.[1]?.replaceAll("_", " ");
	if (arbitrary) {
		const color = resolveColor(arbitrary.replace(/^--[\w-]+$/, "var($&)"), mode);
		if (!color && !NON_COLOR_VALUE.test(arbitrary)) throw new Error(`Unknown color ${arbitrary}`);
		return color;
	}
	const theme = variables[mode];
	const themed = utility === "text" ? theme.get(`--text-color-${name}`) : undefined;
	return resolveColor(themed ?? theme.get(`--color-${name}`), mode);
}

function calculateOpacityShare(opacity: string) {
	const isFraction = /^\[[\d.]+\]$/.test(opacity);
	return Number(opacity.replaceAll(/[[\]%]/g, "")) / (isFraction ? 1 : 100);
}

function resolveTokenColor(name: string, mode: Mode) {
	const color = resolveColor(`var(--${name})`, mode);
	if (!color) throw new Error(`Unknown color token --${name}`);
	return color;
}

function readUtilities(classes: string, mode: Mode): Surface[] {
	const declarations = classes.split(/\s+/).flatMap((entry) => {
		const match = entry.match(UTILITY);
		if (!match) return [];
		const [, variants = "", before, utility, name = "", opacity = "100", after] = match;
		const isDark = variants.includes("dark:");
		if (isDark && mode === "light") return [];
		const color = resolveUtilityColor(utility as Utility, name, mode);
		if (!color) return [];
		const state = variants.replace("dark:", "");
		const alpha = (color.alpha ?? 1) * calculateOpacityShare(opacity);
		const priority =
			Number(Boolean(before || after)) * 4 + Number(isDark) * 2 + Number(state !== "");
		return [{ state, priority, surface: { [utility as Utility]: { ...color, alpha } } }];
	});
	const ordered = [...declarations].sort((a, b) => a.priority - b.priority);
	const states = [...new Set(["", ...declarations.map(({ state }) => state)])];
	const interactions = states.filter((state) => INTERACTION.test(state));
	const pairs = interactions.flatMap((state, index) =>
		interactions.slice(index + 1).map((other) => [state, other]),
	);
	return [...states.map((state) => [state]), ...pairs].map((active) =>
		Object.assign(
			{},
			...ordered
				.filter(({ state }) => state === "" || active.includes(state))
				.map(({ surface }) => surface),
		),
	);
}

function calculateLowestContrast({ classes, holdsText }: ClassList, mode: Mode) {
	const ratios = readUtilities(classes, mode).flatMap(({ bg, text }) => {
		if (!text && !(bg && holdsText)) return [];
		return PAGE_SURFACES.map((name) => {
			const page = resolveTokenColor(name, mode);
			const surface = bg ? blend([page, bg]) : page;
			return wcagContrast(blend([surface, text ?? resolveTokenColor("foreground", mode)]), surface);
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
		const isOpeningTag = filled && key === "openingElement";
		collectClassLists(child, found, isOpeningTag || (holdsText && key !== "children"));
	}
	return found;
}

function findUnreadableClassLists(path: string) {
	const lang = path.endsWith(".tsx") ? "tsx" : "ts";
	return collectClassLists(parseAst(readFileSync(path, "utf8"), { lang })).flatMap((list) =>
		MODES.map((mode) => ({ mode, ratio: calculateLowestContrast(list, mode) }))
			.filter(({ ratio }) => ratio < MIN_TEXT)
			.map(
				({ mode, ratio }) => `${mode} ${ratio.toFixed(2)} ${relative(root, path)} ${list.classes}`,
			),
	);
}

const sources = globSync(["apps/bifrost/src/**/*.{ts,tsx}", "packages/ui/src/**/*.{ts,tsx}"], {
	cwd: root,
	exclude: ["**/*.test.*"],
}).map((path) => join(root, path));

describe("class lists", () => {
	it("keep text readable in light and dark mode", () => {
		expect(sources.length).toBeGreaterThan(300);
		expect(sources.flatMap(findUnreadableClassLists)).toEqual([]);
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
		["bg-background text-foreground/[0.2]", false],
		["bg-background text-foreground/[20%]", false],
		["bg-background text-foreground/[1]", true],
		["bg-white text-black hover:bg-[#777777]", true],
		["bg-white text-black focus:text-[#767676]", true],
		["bg-white text-black hover:bg-[#777777] focus:text-[#767676]", false],
		["bg-background text-background", false],
		["bg-background text-background!", false],
		["bg-background !text-background", false],
		["bg-background text-background! dark:text-foreground", false],
		["bg-background text-foreground! text-background", true],
		["bg-background text-[color:var(--background)]", false],
		["bg-background text-[var(--background)]", false],
		["bg-background text-(--background)", false],
		["bg-background text-[color:var(--foreground)]", true],
		["bg-[oklch(1_0_0)] text-white", false],
		["bg-background text-[11.5px]", true],
		["text-[color-mix(in_oklab,var(--foreground)_80%,var(--background))]", true],
		["text-[color-mix(in_oklab,var(--foreground)_20%,var(--background))]", false],
		["text-[color-mix(in_oklch,var(--foreground)_20%,transparent)]", false],
		[
			"text-[color-mix(in_oklab,color-mix(in_oklab,var(--foreground)_10%,transparent)_100%,transparent)]",
			false,
		],
	])("%s", (classes, readable) => {
		const ratios = MODES.map((mode) => calculateLowestContrast({ classes, holdsText: true }, mode));
		expect(Math.min(...ratios) >= MIN_TEXT).toBe(readable);
	});
});

describe("fixed classes", () => {
	it("stay out of apps and packages", () => {
		const files = globSync(
			["apps/*/src/**/*.{ts,tsx}", "packages/{ui,shared,emails}/**/*.{ts,tsx}"],
			{
				cwd: root,
				exclude: ["**/*.test.*", "**/node_modules/**"],
			},
		);
		expect(files.length).toBeGreaterThan(500);
		const violations = files.flatMap((file) => {
			const source = readFileSync(join(root, file), "utf8");
			return [PALETTE_CLASS, ARBITRARY_SIZE].flatMap((pattern) =>
				Array.from(source.matchAll(pattern), ([name]) => `${file} ${name}`),
			);
		});
		expect(violations).toEqual([]);
	});
});

describe("chart colors", () => {
	const colors = [
		PRIMARY_SERIES_COLOR,
		INSIGHT_ACCENT_COLOR,
		INSIGHT_LIGHT_COLOR,
		INSIGHT_NEUTRAL_COLOR,
		...PRODUCT_COLORS,
		...RATING_SHADES,
		...[1, 2, 3, 4, 5].map((index) => `var(--chart-${index})`),
		"var(--series-jobs)",
	];
	it.each([...new Set(colors)])("%s stands out from a dark card", (value) => {
		const color = resolveColor(value, "dark");
		expect(color && wcagContrast(color, resolveTokenColor("card", "dark"))).toBeGreaterThan(
			MIN_GRAPHIC,
		);
	});

	it.each(MODES)("product series differ in %s mode", (mode) => {
		const distance = differenceEuclidean("oklab");
		const series = PRODUCT_COLORS.map((value) => resolveColor(value, mode) as Color);
		const distances = series.flatMap((color, index) =>
			series.slice(index + 1).map((other) => distance(color, other)),
		);
		expect(Math.min(...distances)).toBeGreaterThan(MIN_SERIES_DISTANCE);
	});
});
