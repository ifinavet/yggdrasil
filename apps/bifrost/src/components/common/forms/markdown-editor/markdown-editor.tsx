import { type Editor, EditorContent } from "@tiptap/react";
import { Button } from "@workspace/ui/components/button";
import { Separator } from "@workspace/ui/components/separator";
import { cn } from "@workspace/ui/lib/utils";
import {
	Bold,
	CodeXml,
	Heading1,
	Heading2,
	Heading3,
	Italic,
	List,
	Strikethrough,
	Underline,
} from "lucide-react";
import type React from "react";
import { memo, useCallback } from "react";
import { LinkPopover } from "./link-popover";

const ToolButton = memo(function ToolButton({
	children,
	editor,
	onButtonClick,
	isActive,
	...buttonProps
}: Readonly<
	React.ButtonHTMLAttributes<HTMLButtonElement> & {
		children: React.ReactNode;
		editor: Editor;
		isActive?: boolean;
		onButtonClick: () => void;
	}
>) {
	const handleClick = useCallback(
		(e: React.MouseEvent<HTMLButtonElement>) => {
			e.preventDefault();
			onButtonClick();
		},
		[onButtonClick],
	);

	return (
		<Button
			{...buttonProps}
			variant="ghost"
			size="icon-sm"
			onClick={handleClick}
			className={cn(isActive && "bg-accent", buttonProps.className)}
		>
			{children}
		</Button>
	);
});

export const EditorMenu = memo(function EditorMenu({
	editor,
}: Readonly<{
	editor: Editor | null;
}>) {
	const toggleHeading1 = useCallback(() => {
		editor?.chain().focus().toggleHeading({ level: 1 }).run();
	}, [editor]);

	const toggleHeading2 = useCallback(() => {
		editor?.chain().focus().toggleHeading({ level: 2 }).run();
	}, [editor]);

	const toggleHeading3 = useCallback(() => {
		editor?.chain().focus().toggleHeading({ level: 3 }).run();
	}, [editor]);

	const toggleBold = useCallback(() => {
		editor?.chain().focus().toggleBold().run();
	}, [editor]);

	const toggleItalic = useCallback(() => {
		editor?.chain().focus().toggleItalic().run();
	}, [editor]);

	const toggleStrike = useCallback(() => {
		editor?.chain().focus().toggleStrike().run();
	}, [editor]);

	const toggleCodeBlock = useCallback(() => {
		editor?.chain().focus().toggleCodeBlock().run();
	}, [editor]);

	const toggleUnderline = useCallback(() => {
		editor?.chain().focus().toggleUnderline().run();
	}, [editor]);

	const toggleBulletList = useCallback(() => {
		editor?.chain().focus().toggleBulletList().run();
	}, [editor]);

	if (!editor) {
		return null;
	}

	return (
		<div className="flex flex-wrap gap-4 bg-card p-2">
			<div className="flex flex-wrap gap-2">
				<ToolButton
					editor={editor}
					onButtonClick={toggleHeading1}
					isActive={editor.isActive("heading", { level: 1 })}
				>
					<Heading1 size={18} />
				</ToolButton>
				<ToolButton
					editor={editor}
					onButtonClick={toggleHeading2}
					isActive={editor.isActive("heading", { level: 2 })}
				>
					<Heading2 size={18} />
				</ToolButton>
				<ToolButton
					editor={editor}
					onButtonClick={toggleHeading3}
					isActive={editor.isActive("heading", { level: 3 })}
				>
					<Heading3 size={18} />
				</ToolButton>
			</div>
			<Separator orientation="vertical" className="data-[orientation=vertical]:h-8" />
			<div className="flex flex-wrap gap-2">
				<ToolButton editor={editor} onButtonClick={toggleBold} isActive={editor.isActive("bold")}>
					<Bold size={18} />
				</ToolButton>
				<ToolButton
					editor={editor}
					onButtonClick={toggleItalic}
					isActive={editor.isActive("italic")}
				>
					<Italic size={18} />
				</ToolButton>
				<ToolButton
					editor={editor}
					onButtonClick={toggleStrike}
					isActive={editor.isActive("strike")}
				>
					<Strikethrough size={18} />
				</ToolButton>

				<LinkPopover editor={editor} />

				<ToolButton
					editor={editor}
					onButtonClick={toggleCodeBlock}
					isActive={editor.isActive("codeBlock")}
				>
					<CodeXml size={18} />
				</ToolButton>
				{editor.extensionManager.extensions.some(({ name }) => name === "underline") && (
					<ToolButton
						editor={editor}
						onButtonClick={toggleUnderline}
						isActive={editor.isActive("underline")}
					>
						<Underline size={18} />
					</ToolButton>
				)}
			</div>
			<Separator orientation="vertical" className="data-[orientation=vertical]:h-8" />
			<div className="flex flex-wrap gap-2">
				<ToolButton
					editor={editor}
					onButtonClick={toggleBulletList}
					isActive={editor.isActive("bulletList")}
				>
					<List size={18} />
				</ToolButton>
			</div>
		</div>
	);
});

const ContentEditor = memo(function ContentEditor({
	editor,
}: Readonly<{
	editor: Editor | null;
}>) {
	if (!editor) {
		return null;
	}

	return (
		<div className="border-gray flex max-w-full flex-col-reverse overflow-hidden rounded-lg border">
			<div className="horizontal no-scrollbar mb-2 h-96 w-full overflow-scroll overflow-x-hidden scroll-auto wrap-break-word">
				<EditorContent
					editor={editor}
					className="max-h-24 max-w-[80ch] scroll-auto text-foreground sm:p-2"
				/>
			</div>
			<Separator />
			<EditorMenu editor={editor} />
		</div>
	);
});

export default ContentEditor;
