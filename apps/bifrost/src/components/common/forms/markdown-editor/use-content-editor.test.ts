import { flattenExtensions } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { renderMarkdown } from "@workspace/shared/markdown";
import { describe, expect, it } from "vitest";
import { buildContentExtensions } from "./use-content-editor";

const manager = new MarkdownManager({
	extensions: flattenExtensions(buildContentExtensions({ placeholder: "", isMarkdown: true })),
});

const reserializeMarkdown = (markdown: string) => manager.serialize(manager.parse(markdown));

describe("markdown content editor", () => {
	it("keeps links, emphasis and lists through an edit", () => {
		const markdown =
			"Last ned [oppgavesettet](https://github.com/ifinavet) på forhånd.\n\n- **Husk** lader\n- *Møt* opp 16:00";
		expect(reserializeMarkdown(markdown).trim()).toBe(markdown);
	});

	it("leaves underline out so the output stays plain markdown", () => {
		const names = flattenExtensions(
			buildContentExtensions({ placeholder: "", isMarkdown: true }),
		).map(({ name }) => name);
		expect(names).toContain("markdown");
		expect(names).not.toContain("underline");
		expect(reserializeMarkdown("Ta med ++PC++")).not.toContain("<u>");
	});

	it("produces markdown the reminder renderer turns into links and lists", () => {
		const html = renderMarkdown(reserializeMarkdown("- [Last ned](https://ifinavet.no)\n- **PC**"));
		expect(html).toContain('<a href="https://ifinavet.no" target="_blank"');
		expect(html).toContain("<li><strong>PC</strong></li>");
	});
});
