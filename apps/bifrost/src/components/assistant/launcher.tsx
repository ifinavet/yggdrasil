"use client";

import { ASSISTANT_NAME, ASSISTANT_TITLE } from "@workspace/shared/constants";
import { Button } from "@workspace/ui/components/button";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from "@workspace/ui/components/context-menu";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { FeatureGate } from "@workspace/ui/components/feature-gate";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@workspace/ui/components/sheet";
import { useHydrated } from "@workspace/ui/hooks/use-hydrated";
import { useIsMobile } from "@workspace/ui/hooks/use-mobile";
import { focusPanel } from "@workspace/ui/lib/focus-panel";
import { cn } from "@workspace/ui/lib/utils";
import { BotIcon, EyeOffIcon, Maximize2Icon, MoveIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type CSSProperties, memo, type RefObject, useEffect, useRef, useState } from "react";
import { Assistant, ConversationButtons, HeaderButton } from "./assistant";
import { useAssistant } from "./assistant-provider";
import { CORNERS, type Corner, useCorner } from "./corner";
import { ProgressOrb } from "./progress";
import { buildSizeStyle, DEFAULT_SIZE, measureArea, resizeSize, type Size, useSize } from "./size";
import { useDragToCorner } from "./use-drag-to-corner";
import { type Edge, useResize } from "./use-resize";
import { usePreloadSuggestions } from "./use-suggestions";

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
const BOTTOM = "top-[calc(100%-var(--panel-height)-1rem)]";
const LEFT = "left-4";
const RIGHT = "left-[calc(100%-var(--panel-width)-1rem)]";
const PANEL_SIZE = "absolute h-[var(--panel-height)] w-[var(--panel-width)] rounded-2xl";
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

const SIZE_STEP = 4;
const SIZE_CHANGES: Record<string, Size> = {
	Bredere: { width: SIZE_STEP, height: 0 },
	Smalere: { width: -SIZE_STEP, height: 0 },
	Høyere: { width: 0, height: SIZE_STEP },
	Lavere: { width: 0, height: -SIZE_STEP },
};

function PanelMenu({
	corner,
	onMove,
	onChange,
	onReset,
}: Movable & Readonly<{ onChange: (change: Size) => void; onReset: () => void }>) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" size="icon-sm" aria-label="Flytt eller endre størrelse">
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
				<DropdownMenuSeparator />
				<DropdownMenuLabel>Størrelse</DropdownMenuLabel>
				{Object.entries(SIZE_CHANGES).map(([label, change]) => (
					<DropdownMenuItem
						key={label}
						onSelect={(event) => {
							event.preventDefault();
							onChange(change);
						}}
					>
						{label}
					</DropdownMenuItem>
				))}
				<DropdownMenuItem onSelect={onReset}>Standard størrelse</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

const SNAP_TRANSITION =
	"transition-[left,top,width,height,translate,transform] duration-200 motion-reduce:transition-none";

function DropTarget({ className, style }: Readonly<{ className: string; style?: CSSProperties }>) {
	return (
		<div
			className={cn(className, "border-2 border-dashed border-primary/60 bg-primary/5")}
			style={style}
		/>
	);
}

function ResizeHandles({
	corner,
	buildHandlers,
}: Readonly<{ corner: Corner; buildHandlers: ReturnType<typeof useResize>["buildHandlers"] }>) {
	const isLeft = corner.endsWith("left");
	const isTop = corner.startsWith("top");
	const handles: Record<Edge, string> = {
		width: cn("inset-y-3 w-2 cursor-ew-resize", isLeft ? "-right-1" : "-left-1"),
		height: cn("inset-x-3 h-2 cursor-ns-resize", isTop ? "-bottom-1" : "-top-1"),
		corner: cn(
			"size-6",
			isLeft === isTop ? "cursor-nwse-resize" : "cursor-nesw-resize",
			isLeft ? "-right-3" : "-left-3",
			isTop ? "-bottom-3" : "-top-3",
		),
	};
	return Object.entries(handles).map(([edge, className]) => (
		<div
			key={edge}
			aria-hidden
			data-resize={edge}
			className={cn("absolute touch-none rounded-full hover:bg-primary/30", className)}
			{...buildHandlers(edge as Edge)}
		/>
	));
}

const Conversation = memo(Assistant);

function FloatingPanel({
	corner,
	onMove,
	size: savedSize,
	onResize,
}: Movable & Readonly<{ size: Size; onResize: (size: Size) => void }>) {
	const { setOpen } = useAssistant();
	const panel = useRef<HTMLDialogElement>(null);
	const { drag, handlers } = useDragToCorner(panel, onMove);
	const { size, isResizing, buildHandlers } = useResize(panel, corner, savedSize, onResize);
	const sizeStyle = buildSizeStyle(size);
	const changeSize = (change: Size) => {
		if (panel.current) onResize(resizeSize(savedSize, change, measureArea(panel.current)));
	};
	useEffect(() => {
		const panelElement = panel.current;
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape" && !event.defaultPrevented) setOpen(false);
		};
		panelElement?.querySelector("textarea")?.focus();
		panelElement?.addEventListener("keydown", closeOnEscape);
		return () => panelElement?.removeEventListener("keydown", closeOnEscape);
	}, [setOpen]);

	return (
		<>
			{drag && (
				<DropTarget className={cn(PANEL_SIZE, PANEL_PLACE[drag.target])} style={sizeStyle} />
			)}
			<dialog
				open
				ref={panel}
				aria-label={ASSISTANT_TITLE}
				className={cn(
					PANEL_SIZE,
					PANEL_PLACE[corner],
					"ph-no-capture pointer-events-auto flex flex-col border bg-background text-foreground shadow-xl",
					!drag && !isResizing && SNAP_TRANSITION,
				)}
				style={{ ...sizeStyle, translate: drag ? `${drag.x}px ${drag.y}px` : "0px" }}
			>
				<header
					className="flex cursor-grab touch-none items-center gap-1 border-b py-2 pr-2 pl-4 select-none active:cursor-grabbing"
					{...handlers}
				>
					<h2 className="mr-auto text-sm font-semibold whitespace-nowrap">{ASSISTANT_TITLE}</h2>
					<ConversationButtons />
					<PanelMenu
						corner={corner}
						onMove={onMove}
						onChange={changeSize}
						onReset={() => onResize(DEFAULT_SIZE)}
					/>
					<PageAndCloseButtons />
				</header>
				<div className="flex min-h-0 flex-1 flex-col gap-3 py-4 [--gutter:1rem]">
					<Conversation />
				</div>
				<ResizeHandles corner={corner} buildHandlers={buildHandlers} />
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
				onOpenAutoFocus={focusPanel}
			>
				<header className="flex items-center border-b py-1 pl-4">
					<SheetTitle className="mr-auto text-sm whitespace-nowrap">{ASSISTANT_TITLE}</SheetTitle>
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
	onHide,
}: Movable & Readonly<{ button: RefObject<HTMLButtonElement | null>; onHide: () => void }>) {
	const {
		conversation: { turns, pending },
		setOpen,
		status,
	} = useAssistant();
	const { drag, handlers } = useDragToCorner(button, onMove);
	const preloadSuggestions = usePreloadSuggestions();
	const [isMenuOpen, setMenuOpen] = useState(false);
	const pendingId = pending && turns.at(-1)?.questionId;

	return (
		<>
			{drag && <DropTarget className={cn(BUTTON_SIZE, BUTTON_PLACE[drag.target])} />}
			<ContextMenu
				onOpenChange={(isOpening) => {
					setMenuOpen(isOpening);
					if (isOpening) handlers.onPointerCancel();
				}}
			>
				<ContextMenuTrigger asChild>
					<Button
						ref={button}
						data-assistant-button
						className={cn(
							BUTTON_SIZE,
							BUTTON_PLACE[corner],
							"pointer-events-auto touch-none shadow-lg select-none",
							drag ? "cursor-grabbing transition-none" : SNAP_TRANSITION,
						)}
						style={{ translate: drag ? `${drag.x}px ${drag.y}px` : "0px" }}
						{...handlers}
						onPointerEnter={preloadSuggestions}
						onFocus={preloadSuggestions}
						onClick={() => {
							if (!isMenuOpen) setOpen(true);
						}}
					>
						{pendingId ? <ProgressOrb questionId={pendingId} /> : <BotIcon className="size-6" />}
						<span className="sr-only">{ASSISTANT_TITLE}</span>
						<output className="empty:hidden">{status}</output>
					</Button>
				</ContextMenuTrigger>
				<ContextMenuContent>
					<ContextMenuItem onSelect={onHide}>
						<EyeOffIcon />
						Skjul {ASSISTANT_NAME}
					</ContextMenuItem>
				</ContextMenuContent>
			</ContextMenu>
		</>
	);
}

function Launcher({ onHide }: Readonly<{ onHide: () => void }>) {
	const { open } = useAssistant();
	const isMobile = useIsMobile();
	const [corner, moveCorner] = useCorner();
	const [size, resizePanel] = useSize();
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
					<FloatingPanel corner={corner} onMove={moveCorner} size={size} onResize={resizePanel} />
				) : (
					<OpenButton button={button} corner={corner} onMove={moveCorner} onHide={onHide} />
				)}
				{isMobile && <MobilePanel />}
			</div>
		</div>
	);
}

export function AssistantLauncher() {
	const isOnPage = usePathname() === ASSISTANT_PATH;
	const isHydrated = useHydrated();
	const { isButtonHidden, setButtonHidden } = useAssistant();
	const isButtonShown = isHydrated && !isOnPage && !isButtonHidden;

	useEffect(() => {
		if (isOnPage) setButtonHidden(false);
	}, [isOnPage, setButtonHidden]);

	return (
		<FeatureGate feature="assistant">
			{isButtonShown && <Launcher onHide={() => setButtonHidden(true)} />}
		</FeatureGate>
	);
}
