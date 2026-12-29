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
import { ThinkingIcon } from "@workspace/ui/components/working";
import { useIsMobile } from "@workspace/ui/hooks/use-mobile";
import { cn } from "@workspace/ui/lib/utils";
import { Maximize2Icon, MessageCircleQuestionIcon, MoveIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Assistant, ConversationButtons, HeaderButton } from "./assistant";
import { useAssistant } from "./assistant-provider";
import { CORNERS, type Corner, useCorner } from "./corner";
import { useDragToCorner } from "./use-drag-to-corner";

const ASSISTANT_PATH = "/assistant";

const BUTTON_PLACE: Record<Corner, string> = {
	"top-left": "md:top-4 md:right-auto md:bottom-auto md:left-4",
	"top-right": "md:top-4 md:bottom-auto",
	"bottom-left": "md:right-auto md:left-4",
	"bottom-right": "",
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

function MoveMenu({
	corner,
	onMove,
}: Readonly<{ corner: Corner; onMove: (corner: Corner) => void }>) {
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

function FloatingPanel({
	corner,
	onMove,
}: Readonly<{ corner: Corner; onMove: (corner: Corner) => void }>) {
	const { setOpen } = useAssistant();
	const panel = useRef<HTMLDivElement>(null);
	const { drag, handlers } = useDragToCorner(panel, corner, onMove);
	useEffect(() => panel.current?.querySelector("textarea")?.focus(), []);

	return (
		<>
			{drag && (
				<div
					className={cn(
						PANEL_SIZE,
						PANEL_PLACE[drag.target],
						"border-2 border-dashed border-primary/60 bg-primary/5",
					)}
				/>
			)}
			<div
				ref={panel}
				role="dialog"
				aria-label="Spør Navet"
				className={cn(
					PANEL_SIZE,
					PANEL_PLACE[corner],
					"ph-no-capture pointer-events-auto flex flex-col border bg-background text-foreground shadow-xl",
					!drag && "transition-[left,top,translate] duration-200 motion-reduce:transition-none",
				)}
				style={{ translate: drag ? `${drag.x}px ${drag.y}px` : "0px" }}
				onKeyDown={(event) => {
					const isInside = event.currentTarget.contains(event.target as Node);
					if (event.key === "Escape" && isInside && !event.defaultPrevented) setOpen(false);
				}}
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
				<div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
					<Assistant />
				</div>
			</div>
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
				<div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
					<Assistant />
				</div>
			</SheetContent>
		</Sheet>
	);
}

function Launcher() {
	const { conversation, open, setOpen, status } = useAssistant();
	const isMobile = useIsMobile();
	const [corner, moveTo] = useCorner();
	const button = useRef<HTMLButtonElement>(null);
	const wasOpen = useRef(open);

	useEffect(() => {
		if (wasOpen.current && !open) button.current?.focus();
		wasOpen.current = open;
	}, [open]);

	return (
		<div className="pointer-events-none sticky top-2 z-30 h-0">
			<div className="absolute inset-x-0 top-12 h-[calc(100svh-4rem)] group-has-[[data-bottom-bar]]/sidebar-wrapper:h-[calc(100svh-8.5rem)]">
				{open && !isMobile ? (
					<FloatingPanel corner={corner} onMove={moveTo} />
				) : (
					<Button
						ref={button}
						data-assistant-button
						className={cn(
							"pointer-events-auto absolute right-4 bottom-4 h-13 min-w-13 rounded-full shadow-lg",
							BUTTON_PLACE[corner],
						)}
						onClick={() => setOpen(true)}
					>
						{conversation.pending ? (
							<ThinkingIcon onDark />
						) : (
							<MessageCircleQuestionIcon className="size-6" />
						)}
						<span className="sr-only">Spør Navet</span>
						<span role="status" className="empty:hidden">
							{status}
						</span>
					</Button>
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
