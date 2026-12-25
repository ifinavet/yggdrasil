"use client";

import type { Editor } from "@tiptap/react";
import { Button } from "@workspace/ui/components//button";
import { Input } from "@workspace/ui/components//input";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components//popover";
import { Separator } from "@workspace/ui/components//separator";
import { CornerDownLeft, ExternalLink, Link, Trash } from "lucide-react";
import * as React from "react";

export interface LinkHandlerProps {
	readonly editor: Editor;
	readonly onSetLink?: () => void;
	readonly onLinkActive?: () => void;
}

export interface LinkMainProps {
	readonly url: string;
	readonly setUrl: React.Dispatch<React.SetStateAction<string>>;
	readonly setLink: () => void;
	readonly removeLink: () => void;
	readonly isActive: boolean;
}

export const useLinkHandler = (props: Readonly<LinkHandlerProps>) => {
	const { editor, onSetLink, onLinkActive } = props;
	const [url, setUrl] = React.useState<string>("");

	React.useEffect(() => {
		// Get URL immediately on mount
		const { href } = editor.getAttributes("link");

		if (editor.isActive("link") && !url) {
			setUrl(href || "");
			onLinkActive?.();
		}
	}, [editor, onLinkActive, url]);

	React.useEffect(() => {
		const updateLinkState = () => {
			const { href } = editor.getAttributes("link");
			setUrl(href || "");

			if (editor.isActive("link") && !url) {
				onLinkActive?.();
			}
		};

		editor.on("selectionUpdate", updateLinkState);
		return () => {
			editor.off("selectionUpdate", updateLinkState);
		};
	}, [editor, onLinkActive, url]);

	const setLink = React.useCallback(() => {
		if (!url) return;

		const { from, to } = editor.state.selection;
		const text = editor.state.doc.textBetween(from, to);

		editor
			.chain()
			.focus()
			.extendMarkRange("link")
			.insertContent({
				type: "text",
				text: text || url,
				marks: [{ type: "link", attrs: { href: url } }],
			})
			.run();

		onSetLink?.();
	}, [editor, onSetLink, url]);

	const removeLink = React.useCallback(() => {
		editor
			.chain()
			.focus()
			.unsetMark("link", { extendEmptyMarkRange: true })
			.setMeta("preventAutolink", true)
			.run();
		setUrl("");
	}, [editor]);

	return {
		url,
		setUrl,
		setLink,
		removeLink,
		isActive: editor.isActive("link"),
	};
};

const LinkMain: React.FC<Readonly<LinkMainProps>> = ({
	url,
	setUrl,
	setLink,
	removeLink,
	isActive,
}) => {
	const handleKeyDown = (event: React.KeyboardEvent) => {
		if (event.key === "Enter") {
			event.preventDefault();
			setLink();
		}
	};

	return (
		<div className="flex gap-2">
			<Input
				type="url"
				placeholder="Paste a link..."
				value={url}
				onChange={(e) => setUrl(e.target.value)}
				onKeyDown={handleKeyDown}
				autoComplete="off"
				autoCorrect="off"
				autoCapitalize="off"
				className="min-w-[200px]"
			/>

			<div className="tiptap-button-group" data-orientation="horizontal">
				<Button
					type="button"
					onClick={setLink}
					title="Apply link"
					disabled={!url && !isActive}
					variant="ghost"
				>
					<CornerDownLeft size={18} />
				</Button>
			</div>

			<Separator orientation="vertical" className="data-[orientation=vertical]:h-8" />

			<div className="flex gap-2">
				<Button
					type="button"
					onClick={() => window.open(url, "_blank")}
					title="Open in new window"
					disabled={!url && !isActive}
					variant="ghost"
				>
					<ExternalLink size={18} />
				</Button>

				<Button
					type="button"
					onClick={removeLink}
					title="Remove link"
					disabled={!url && !isActive}
					variant="ghost"
				>
					<Trash size={18} />
				</Button>
			</div>
		</div>
	);
};

export function LinkPopover({ editor }: Readonly<{ editor: Editor }>) {
	const [isOpen, setIsOpen] = React.useState(false);

	const linkHandler = useLinkHandler({
		editor,
		onSetLink: () => setIsOpen(false),
		onLinkActive: () => setIsOpen(true),
	});

	const isDisabled = React.useMemo(() => {
		if (editor.isActive("codeBlock")) return true;
		return !editor.can().setLink?.({ href: "" });
	}, [editor]);

	const isActive = editor.isActive("link");

	if (!editor.schema.marks.link || !editor.isEditable) {
		return null;
	}

	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger asChild>
				<Button
					type="button"
					variant="ghost"
					tabIndex={-1}
					aria-label="Link"
					disabled={isDisabled}
					data-active-state={isActive ? "on" : "off"}
					data-disabled={isDisabled}
					className="p-1"
				>
					<Link size={18} />
				</Button>
			</PopoverTrigger>

			<PopoverContent className="w-fit">
				<LinkMain {...linkHandler} />
			</PopoverContent>
		</Popover>
	);
}
