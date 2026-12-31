"use client";

import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import {
	Bold,
	Heading2,
	Italic,
	Link as LinkIcon,
	List,
	ListOrdered,
	type LucideIcon,
	Underline,
} from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";

type RichTextEditorProps = Readonly<{
	id?: string;
	value: string;
	onChange: (html: string) => void;
	onBlur?: () => void;
	invalid?: boolean;
}>;

const TOOL_LABELS = {
	bold: "Fet",
	italic: "Kursiv",
	underline: "Understreket",
	heading: "Overskrift",
	bulletList: "Punktliste",
	orderedList: "Nummerert liste",
	link: "Lenke",
	linkUrl: "Adresse",
	linkSave: "Lagre lenke",
	linkRemove: "Fjern lenke",
};

const EMPTY_DOCUMENT = "<p></p>";

function normalize(html: string) {
	return html === EMPTY_DOCUMENT ? "" : html;
}

export function RichTextEditor({
	id,
	value,
	onChange,
	onBlur,
	invalid,
}: RichTextEditorProps) {
	const editor = useEditor({
		immediatelyRender: false,
		extensions: [
			StarterKit.configure({
				heading: { levels: [2, 3] },
				code: false,
				codeBlock: false,
				horizontalRule: false,
				strike: false,
				link: {
					openOnClick: false,
					autolink: true,
					defaultProtocol: "https",
					protocols: ["https", "mailto"],
				},
			}),
		],
		content: value,
		editorProps: {
			attributes: {
				...(id ? { id } : {}),
				"aria-invalid": invalid ? "true" : "false",
				class: "prose prose-sm dark:prose-invert min-h-40 max-w-none px-4 py-3 focus:outline-none",
			},
		},
		onUpdate: ({ editor: current }) => onChange(normalize(current.getHTML())),
		onBlur: () => onBlur?.(),
	});

	useEffect(() => {
		if (!editor || editor.isFocused) return;
		if (normalize(editor.getHTML()) !== value) {
			editor.commands.setContent(value, { emitUpdate: false });
		}
	}, [editor, value]);

	return (
		<div
			data-invalid={invalid}
			className="rounded-md border border-input bg-background shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 data-[invalid=true]:border-destructive"
		>
			{editor && <Toolbar editor={editor} />}
			<EditorContent editor={editor} />
		</div>
	);
}

function Toolbar({ editor }: Readonly<{ editor: Editor }>) {
	const active = useEditorState({
		editor,
		selector: ({ editor: current }) => ({
			bold: current.isActive("bold"),
			italic: current.isActive("italic"),
			underline: current.isActive("underline"),
			heading: current.isActive("heading", { level: 2 }),
			bulletList: current.isActive("bulletList"),
			orderedList: current.isActive("orderedList"),
			link: current.isActive("link"),
		}),
	});

	const tools: { key: keyof typeof active; icon: LucideIcon; run: () => void }[] = [
		{ key: "bold", icon: Bold, run: () => editor.chain().focus().toggleBold().run() },
		{ key: "italic", icon: Italic, run: () => editor.chain().focus().toggleItalic().run() },
		{ key: "underline", icon: Underline, run: () => editor.chain().focus().toggleUnderline().run() },
		{
			key: "heading",
			icon: Heading2,
			run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
		},
		{ key: "bulletList", icon: List, run: () => editor.chain().focus().toggleBulletList().run() },
		{
			key: "orderedList",
			icon: ListOrdered,
			run: () => editor.chain().focus().toggleOrderedList().run(),
		},
	];

	return (
		<div className="flex flex-wrap items-center gap-0.5 border-b px-1.5 py-1">
			{tools.map(({ key, icon: Icon, run }) => (
				<ToolButton key={key} label={TOOL_LABELS[key]} pressed={active[key]} onClick={run}>
					<Icon className="size-4" />
				</ToolButton>
			))}
			<LinkTool editor={editor} pressed={active.link} />
		</div>
	);
}

function ToolButton({
	label,
	pressed,
	onClick,
	children,
}: Readonly<{ label: string; pressed: boolean; onClick?: () => void; children: React.ReactNode }>) {
	return (
		<Button
			type="button"
			variant="ghost"
			size="icon"
			aria-label={label}
			title={label}
			aria-pressed={pressed}
			onMouseDown={(event) => event.preventDefault()}
			onClick={onClick}
			className="size-8 aria-pressed:bg-accent aria-pressed:text-accent-foreground"
		>
			{children}
		</Button>
	);
}

function LinkTool({ editor, pressed }: Readonly<{ editor: Editor; pressed: boolean }>) {
	const [open, setOpen] = useState(false);
	const [url, setUrl] = useState("");

	const handleOpenChange = (next: boolean) => {
		if (next) setUrl(editor.getAttributes("link").href ?? "");
		setOpen(next);
	};

	const saveLink = (event: SubmitEvent) => {
		event.preventDefault();
		const chain = editor.chain().focus().extendMarkRange("link");
		if (url.trim()) chain.setLink({ href: url.trim() }).run();
		else chain.unsetLink().run();
		setOpen(false);
	};

	const removeLink = () => {
		editor.chain().focus().extendMarkRange("link").unsetLink().run();
		setOpen(false);
	};

	return (
		<Popover open={open} onOpenChange={handleOpenChange}>
			<PopoverTrigger asChild>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					aria-label={TOOL_LABELS.link}
					title={TOOL_LABELS.link}
					aria-pressed={pressed}
					className="size-8 aria-pressed:bg-accent aria-pressed:text-accent-foreground"
				>
					<LinkIcon className="size-4" />
				</Button>
			</PopoverTrigger>
			<PopoverContent align="start" className="w-80">
				<form onSubmit={saveLink} className="flex flex-col gap-2">
					<Input
						type="url"
						inputMode="url"
						aria-label={TOOL_LABELS.linkUrl}
						placeholder="https://"
						value={url}
						onChange={(event) => setUrl(event.target.value)}
					/>
					<div className="flex justify-end gap-2">
						{pressed && (
							<Button type="button" variant="ghost" size="sm" onClick={removeLink}>
								{TOOL_LABELS.linkRemove}
							</Button>
						)}
						<Button type="submit" size="sm">
							{TOOL_LABELS.linkSave}
						</Button>
					</div>
				</form>
			</PopoverContent>
		</Popover>
	);
}
