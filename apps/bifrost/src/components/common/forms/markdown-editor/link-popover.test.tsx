import Link from "@tiptap/extension-link";
import { Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LinkPopover } from "./link-popover";

const plainText: JSONContent = {
	type: "paragraph",
	content: [{ type: "text", text: "Navet" }],
};
const linkedText: JSONContent = {
	type: "paragraph",
	content: [
		{
			type: "text",
			text: "Navet",
			marks: [{ type: "link", attrs: { href: "https://example.com" } }],
		},
	],
};
const codeBlock: JSONContent = {
	type: "codeBlock",
	content: [{ type: "text", text: "navet" }],
};

function renderPopover({
	block = plainText,
	editable = true,
	hasLinkMark = true,
}: {
	block?: JSONContent;
	editable?: boolean;
	hasLinkMark?: boolean;
} = {}) {
	const editor = new Editor({
		element: null,
		extensions: [StarterKit.configure({ link: false }), ...(hasLinkMark ? [Link] : [])],
		content: { type: "doc", content: [block] },
		editable,
	});
	return renderToStaticMarkup(<LinkPopover editor={editor} />);
}

describe("LinkPopover", () => {
	it.each([
		["enabled and inactive in plain text", plainText, "off", "false"],
		["active inside a link", linkedText, "on", "false"],
		["disabled inside a code block", codeBlock, "off", "true"],
	])("is %s", (_, block, activeState, disabled) => {
		const markup = renderPopover({ block });
		expect(markup).toContain('aria-label="Lenke"');
		expect(markup).toContain(`data-active-state="${activeState}"`);
		expect(markup).toContain(`data-disabled="${disabled}"`);
	});

	it.each([
		["the editor is read-only", { editable: false }],
		["the editor has no link mark", { hasLinkMark: false }],
	])("renders nothing when %s", (_, options) => {
		expect(renderPopover(options)).toBe("");
	});
});
