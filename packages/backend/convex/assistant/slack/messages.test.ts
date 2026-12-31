import { describe, expect, it } from "vitest";
import { buildAnswerMessages, buildChartMessage, buildProposalMessage } from "./messages";

const sources = [{ title: "A & <B>", url: "https://example.com/?a=1&b=x|y", detail: "" }];

describe("buildAnswerMessages", () => {
	it.each([
		["citation", "Ja [1].", "Ja [¹](https://example.com/?a=1&b=x|y)."],
		["unknown citation", "Ja [2].", "Ja [2]."],
		["link with a number", "[1](https://ifinavet.no)", "[1](https://ifinavet.no)"],
		["citation in code", "```\nEmne: [1]\n```", "```\nEmne: [1]\n```"],
	])("handles a %s", (_name, text, expected) => {
		expect(buildAnswerMessages({ text, sources })[0]?.blocks?.[0]).toEqual({
			type: "markdown",
			text: expected,
		});
	});

	it("escapes the source links", () => {
		expect(JSON.stringify(buildAnswerMessages({ text: "Ja.", sources })[0]?.blocks?.[1])).toContain(
			"1. <https://example.com/?a=1&amp;b=x%7Cy|A &amp; &lt;B&gt;>",
		);
	});

	it.each([
		["empty text", "", 0],
		["a long code block", `\`\`\`\n${"Hei på deg\n".repeat(2500)}\`\`\``, 3],
		["long text with lines", "ord ord ord\n".repeat(2500), 3],
		["long text in one line", "o".repeat(25_000), 3],
	])("splits %s", (_name, text, count) => {
		const messages = buildAnswerMessages({ text, sources: [] });
		expect(messages).toHaveLength(count);
		for (const { blocks } of messages) {
			const [{ text: markdown }] = blocks as [{ text: string }];
			expect(markdown.length).toBeLessThanOrEqual(12_000);
			expect(markdown.split("```").length % 2).toBe(1);
		}
	});
});

describe("buildAnswerMessages with many sources", () => {
	it("lists every source within the limits of Slack", () => {
		const manySources = Array.from({ length: 60 }, (_, index) => ({
			title: `Kilde ${index}`,
			url: `https://docs.google.com/document/d/${"x".repeat(80)}/edit`,
			detail: "",
		}));
		const [message] = buildAnswerMessages({ text: "Ja.", sources: manySources });
		const [, ...contexts] = (message?.blocks ?? []) as { elements: [{ text: string }] }[];
		const texts = contexts.map(({ elements: [{ text }] }) => text);
		for (const text of texts) expect(text.length).toBeLessThanOrEqual(3000);
		expect(texts.join("\n").split("\n")).toHaveLength(60);
	});

	it("escapes the notification text", () => {
		expect(buildAnswerMessages({ text: "<!channel> hei", sources: [] })[0]?.text).toBe(
			"&lt;!channel&gt; hei",
		);
	});
});

describe("buildProposalMessage", () => {
	it("shows the whole change within the limits of Slack", () => {
		const words = Array.from({ length: 1800 }, (_, index) => `ord${index}`);
		const { blocks } = buildProposalMessage(
			{
				card: { title: "<Tittel>", changes: [{ label: "Tekst", to: words.join(" ") }], path: "/" },
				status: "open",
				isStraffepils: true,
			},
			"id",
		);
		const texts = (blocks as { type: string; text: { text: string } }[])
			.filter(({ type }) => type === "section")
			.map(({ text }) => text.text);
		for (const text of texts) expect(text.length).toBeLessThanOrEqual(3000);
		expect(texts.join(" ").split(/\s/)).toEqual(["*&lt;Tittel&gt;*", "*Tekst:*", ...words]);
	});

	const listButtons = (state: Partial<Parameters<typeof buildProposalMessage>[0]>) => {
		const card = { title: "Slett bedrift", changes: [], path: "/" };
		const { blocks } = buildProposalMessage(
			{ card, status: "open", isStraffepils: false, ...state },
			"id",
		);
		return (
			blocks as { type: string; elements: { text: { text: string }; style?: string }[] }[]
		).flatMap(({ type, elements }) =>
			type === "actions" ? elements.map(({ text, style }) => [text.text, style]) : [],
		);
	};

	it.each([
		["a change", {}, [["Bekreft", "primary"], ["Avbryt"]]],
		["a deletion", { destructiveLabel: "Slett" }, [["Slett", "danger"], ["Avbryt"]]],
		[
			"a finished deletion",
			{ destructiveLabel: "Slett", status: "done", undoDeadline: Number.POSITIVE_INFINITY },
			[["↩️ Angre"]],
		],
	] as const)("has the right buttons on %s", (_name, state, buttons) => {
		expect(listButtons(state)).toEqual(buttons.map(([label, style]) => [label, style]));
	});
});

describe("buildChartMessage", () => {
	const chart = {
		kind: "bar" as const,
		title: "Salg & plasser",
		unit: "kr",
		series: ["Vår", "Høst"],
		points: [
			{ label: "<Kurs>", values: [30_000, 45_000.5] },
			{ label: "Annonse", values: [0, -10] },
		],
	};

	it("draws every figure and lists them in the text", () => {
		const { text, blocks } = buildChartMessage(chart);
		expect(blocks).toEqual([
			{
				type: "data_visualization",
				title: "Salg & plasser",
				chart: {
					type: "bar",
					series: [
						{
							name: "Vår",
							data: [
								{ label: "<Kurs>", value: 30_000 },
								{ label: "Annonse", value: 0 },
							],
						},
						{
							name: "Høst",
							data: [
								{ label: "<Kurs>", value: 45_000.5 },
								{ label: "Annonse", value: -10 },
							],
						},
					],
					axis_config: { categories: ["<Kurs>", "Annonse"], y_label: "kr" },
				},
			},
		]);
		expect(text.replaceAll(/\s/g, " ")).toBe(
			"Salg &amp; plasser &lt;Kurs&gt;: Vår 30 000 kr, Høst 45 000,5 kr Annonse: Vår 0 kr, Høst −10 kr",
		);
	});

	it.each([
		[
			"a missing figure",
			{ points: [{ label: "Bedpres", values: [null, 5] }] },
			"Bedpres: Vår Mangler tall, Høst 5",
		],
		["a grid", { kind: "grid" as const }, "Annonse: Vår 0"],
		[
			"a grid with one column",
			{ kind: "grid" as const, series: ["Tir"], points: [{ label: "Bedpres", values: [5] }] },
			"Bedpres: Tir 5",
		],
	])("lists the figures for %s", (_name, changes, line) => {
		const { text, blocks } = buildChartMessage({ ...chart, ...changes });
		expect(blocks).toBeUndefined();
		expect(text).toContain(line);
	});
});
