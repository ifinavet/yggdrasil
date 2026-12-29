"use client";

import { Button } from "@workspace/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { FeatureGate } from "@workspace/ui/components/feature-gate";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@workspace/ui/components/sheet";
import { Orb } from "@workspace/ui/components/working";
import { useIsMobile } from "@workspace/ui/hooks/use-mobile";
import { cn } from "@workspace/ui/lib/utils";
import { Maximize2Icon, MessageCircleQuestionIcon, MoveIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type RefObject, useEffect, useRef } from "react";
import { Assistant, ConversationButtons, HeaderButton } from "./assistant";
import { useAssistant } from "./assistant-provider";
import { CORNERS, type Corner, useCorner } from "./corner";
import { ProgressOrb } from "./progress";
import { useDragToCorner } from "./use-drag-to-corner";

const ASSISTANT_PATH = "/assistant";

const BUTTON_TOP = "top-4";
const BUTTON_BOTTOM = "top-[calc(100%-4.25rem)]";
const BUTTON_LEFT = "left-4";
const BUTTON_RIGHT = "left-[calc(100%-1rem)] [transform:translateX(-100%)]";
const BUTTON_SIZE = "absolute h-13 min-w-13 rounded-full max-sm:min-w-13";
const BUTTON_PLACE: Record<Corner, string> = {
	"top-left": cn(BUTTON_TOP, BUTTON_LEFT),
	"top-right": cn(BUTTON_TOP, BUTTON_RIGHT),
	"bottom-left": cn(BUTTON_BOTTOM, BUTTON_LEFT),
	"bottom-right": cn(BUTTON_BOTTOM, BUTTON_RIGHT),
};

const TOP = "top-4";
const BOTTOM = "top-[calc(100%-min(36.25rem,100%-2rem)-1rem)]";
const LEFT = "left-4";
const RIGHT = "left-[calc(100%-26rem)]";
const PANEL_SIZE = "absolute h-[min(36.25rem,calc(100%-2rem))] w-100 rounded-2xl";
const PANEL_PLACE: Record<Corner, string> = {
	"top-left": cn(TOP, LEFT),
	"top-right": cn(TOP, RIGHT),
	"bottom-left": cn(BOTTOM, LEFT),
	"bottom-right": cn(BOTTOM, RIGHT),
};

type Movable = Readonly<{ corner: Corner; onMove: (corner: Corner) => void }>;

function PageAndCloseButtons() {
	const { setOpen } = useAssistant();
	return (
		<>
			<HeaderButton label="Åpne som egen side" asChild>
				<Link href={ASSISTANT_PATH} onClick={() => setOpen(false)}>
					<Maximize2Icon />
				</Link>
			</HeaderButton>
			<HeaderButton label="Lukk" onClick={() => setOpen(false)}>
				<XIcon />
			</HeaderButton>
		</>
	);
}

function MoveMenu({ corner, onMove }: Movable) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" size="icon-sm" aria-label="Flytt panelet">
					<MoveIcon />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuRadioGroup value={corner} onValueChange={(next) => onMove(next as Corner)}>
					{Object.entries(CORNERS).map(([value, label]) => (
						<DropdownMenuRadioItem key={value} value={value}>
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

const SNAP = "transition-[left,top,translate,transform] duration-200 motion-reduce:transition-none";

function DropTarget({ className }: Readonly<{ className: string }>) {
	return <div className={cn(className, "border-2 border-dashed border-primary/60 bg-primary/5")} />;
}

function FloatingPanel({ corner, onMove }: Movable) {
	const { setOpen } = useAssistant();
	const panel = useRef<HTMLDialogElement>(null);
	const { drag, handlers } = useDragToCorner(panel, onMove);
	useEffect(() => {
		const shown = panel.current;
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape" && !event.defaultPrevented) setOpen(false);
		};
		shown?.querySelector("textarea")?.focus();
		shown?.addEventListener("keydown", closeOnEscape);
		return () => shown?.removeEventListener("keydown", closeOnEscape);
	}, [setOpen]);

	return (
		<>
			{drag && <DropTarget className={cn(PANEL_SIZE, PANEL_PLACE[drag.target])} />}
			<dialog
				open
				ref={panel}
				aria-label="Spør Navet"
				className={cn(
					PANEL_SIZE,
					PANEL_PLACE[corner],
					"ph-no-capture pointer-events-auto flex flex-col border bg-background text-foreground shadow-xl",
					!drag && SNAP,
				)}
				style={{ translate: drag ? `${drag.x}px ${drag.y}px` : "0px" }}
			>
				<header
					className="flex cursor-grab touch-none items-center gap-1 border-b px-4 py-2 select-none active:cursor-grabbing"
					{...handlers}
				>
					<h2 className="mr-auto text-sm font-semibold">Spør Navet</h2>
					<ConversationButtons />
					<MoveMenu corner={corner} onMove={onMove} />
					<PageAndCloseButtons />
				</header>
				<div className="flex min-h-0 flex-1 flex-col gap-3 py-4 [--gutter:1rem]">
					<Assistant />
				</div>
			</dialog>
		</>
	);
}

function MobilePanel() {
	const { open, setOpen } = useAssistant();
	return (
		<Sheet open={open} onOpenChange={setOpen}>
			<SheetContent
				side="bottom"
				className="ph-no-capture h-[calc(100svh-3.5rem)] gap-0 rounded-t-2xl outline-none [&>button:last-child]:hidden"
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					(event.currentTarget as HTMLElement).focus();
				}}
			>
				<header className="flex items-center gap-1 border-b px-4 py-1">
					<SheetTitle className="mr-auto text-sm">Spør Navet</SheetTitle>
					<SheetDescription className="sr-only">
						Still spørsmål om Navet og få svar med kilder
					</SheetDescription>
					<ConversationButtons />
					<PageAndCloseButtons />
				</header>
				<div className="flex min-h-0 flex-1 flex-col gap-3 py-4 [--gutter:1rem]">
					<Assistant />
				</div>
			</SheetContent>
		</Sheet>
	);
}

function OpenButton({
	button,
	corner,
	onMove,
}: Movable & Readonly<{ button: RefObject<HTMLButtonElement | null> }>) {
	const {
		conversation: { turns, pending },
		setOpen,
		status,
	} = useAssistant();
	const { drag, handlers } = useDragToCorner(button, onMove);
	const pendingId = pending && turns.at(-1)?.questionId;
	const orbSize = status ? "-ml-2 size-10" : "absolute inset-0";

	return (
		<>
			{drag && <DropTarget className={cn(BUTTON_SIZE, BUTTON_PLACE[drag.target])} />}
			<Button
				ref={button}
				data-assistant-button
				className={cn(
					BUTTON_SIZE,
					BUTTON_PLACE[corner],
					"pointer-events-auto touch-none shadow-lg select-none",
					drag ? "cursor-grabbing transition-none" : SNAP,
				)}
				style={{ translate: drag ? `${drag.x}px ${drag.y}px` : "0px" }}
				{...handlers}
				onClick={() => setOpen(true)}
			>
				{pendingId ? (
					<ProgressOrb questionId={pendingId} className={orbSize} />
				) : (
					<Orb className={orbSize}>
						<MessageCircleQuestionIcon className="size-6" />
					</Orb>
				)}
				<span className="sr-only">Spør Navet</span>
				<output className="empty:hidden">{status}</output>
			</Button>
		</>
	);
}

function Launcher() {
	const { open } = useAssistant();
	const isMobile = useIsMobile();
	const [corner, moveTo] = useCorner();
	const button = useRef<HTMLButtonElement>(null);
	const hasBeenOpen = useRef(open);

	useEffect(() => {
		if (hasBeenOpen.current && !open) button.current?.focus();
		hasBeenOpen.current = open;
	}, [open]);

	return (
		<div className="pointer-events-none sticky top-2 z-30 h-0">
			<div className="absolute inset-x-0 top-12 h-[calc(100svh-4rem)] group-has-[[data-bottom-bar]]/sidebar-wrapper:h-[calc(100svh-8.5rem)]">
				{open && !isMobile ? (
					<FloatingPanel corner={corner} onMove={moveTo} />
				) : (
					<OpenButton button={button} corner={corner} onMove={moveTo} />
				)}
				{isMobile && <MobilePanel />}
			</div>
		</div>
	);
}

export function AssistantLauncher() {
	const isOnPage = usePathname() === ASSISTANT_PATH;
	return <FeatureGate feature="assistant">{!isOnPage && <Launcher />}</FeatureGate>;
}
