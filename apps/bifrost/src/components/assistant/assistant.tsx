"use client";

import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { FeatureGate } from "@workspace/ui/components/feature-gate";
import {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetTitle,
	SheetTrigger,
} from "@workspace/ui/components/sheet";
import { useIsMobile } from "@workspace/ui/hooks/use-mobile";
import { cn } from "@workspace/ui/lib/utils";
import {
	HistoryIcon,
	Maximize2Icon,
	MessageCircleQuestionIcon,
	Minimize2Icon,
	SquarePenIcon,
	XIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { ConversationView } from "./conversation-view";
import { History } from "./history";
import { useConversation } from "./use-conversation";

export function AssistantButton() {
	return (
		<FeatureGate feature="assistant">
			<SheetTrigger asChild>
				<Button variant="outline" size="sm">
					<MessageCircleQuestionIcon />
					Spør Navet
				</Button>
			</SheetTrigger>
		</FeatureGate>
	);
}

export function Assistant({ children }: Readonly<{ children: ReactNode }>) {
	const isMobile = useIsMobile();
	const conversation = useConversation();
	const [open, setOpen] = useState(false);
	const [wide, setWide] = useState(false);
	const [showsHistory, setShowsHistory] = useState(false);

	return (
		<Sheet open={open} onOpenChange={setOpen} modal={isMobile}>
			{children}
			{open && <div className="hidden w-104 shrink-0 xl:block" />}
			<SheetContent
				className={cn(
					"ph-no-capture w-full max-w-none gap-3 border-l-0 p-4 shadow-none outline-none sm:max-w-none md:w-104 md:border-l [&>button:last-child]:hidden",
					wide && "md:w-180",
				)}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					const panel = event.currentTarget as HTMLElement;
					((!isMobile && panel.querySelector("textarea")) || panel).focus();
				}}
				onInteractOutside={(event) => !isMobile && event.preventDefault()}
				onEscapeKeyDown={(event) =>
					!(event.target as Element).closest("[role=dialog]") && event.preventDefault()
				}
			>
				<header className="flex items-center gap-1">
					<SheetTitle className="mr-auto">Spør Navet</SheetTitle>
					<SheetDescription className="sr-only">
						Still spørsmål om Navet og få svar med kilder
					</SheetDescription>
					<ActionButton
						hint="Tidligere samtaler"
						aria-label="Tidligere samtaler"
						aria-pressed={showsHistory}
						variant={showsHistory ? "secondary" : "ghost"}
						size="icon-sm"
						onClick={() => setShowsHistory(!showsHistory)}
					>
						<HistoryIcon />
					</ActionButton>
					<ActionButton
						hint="Ny samtale"
						aria-label="Ny samtale"
						variant="ghost"
						size="icon-sm"
						onClick={() => {
							conversation.startNew();
							setShowsHistory(false);
						}}
					>
						<SquarePenIcon />
					</ActionButton>
					<ActionButton
						hint={wide ? "Smalt vindu" : "Bredt vindu"}
						aria-label={wide ? "Smalt vindu" : "Bredt vindu"}
						variant="ghost"
						size="icon-sm"
						className="hidden md:inline-flex"
						onClick={() => setWide(!wide)}
					>
						{wide ? <Minimize2Icon /> : <Maximize2Icon />}
					</ActionButton>
					<SheetClose asChild>
						<Button variant="ghost" size="icon-sm" aria-label="Lukk">
							<XIcon />
						</Button>
					</SheetClose>
				</header>
				{showsHistory ? (
					<History conversation={conversation} onOpened={() => setShowsHistory(false)} />
				) : (
					<ConversationView conversation={conversation} />
				)}
			</SheetContent>
		</Sheet>
	);
}
