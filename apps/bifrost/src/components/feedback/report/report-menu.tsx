"use client";

import type { Id } from "@workspace/backend/convex/dataModel";
import type { RegistrantStatistics } from "@workspace/shared/feedback/report";
import { ActionHint } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@workspace/ui/components/sheet";
import { downloadFile } from "@workspace/ui/lib/download-file";
import { focusPanel } from "@workspace/ui/lib/focus-panel";
import { cn } from "@workspace/ui/lib/utils";
import {
	Building2,
	Download,
	Ellipsis,
	type LucideIcon,
	Mails,
	Settings2,
	UserPlus,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import type { useEventTracking } from "@/components/events/use-event-tracking";
import { EventFeedbackSettings } from "../event-feedback-settings";
import { type FeedbackDelivery, FeedbackDeliveryDetails } from "../feedback-delivery-status";
import { FeedbackManualSend } from "../feedback-manual-send";
import { COMPANY_PREVIEW_TITLE, CompanyReportPreview } from "./company-report-preview";
import type { ReportState } from "./use-event-report";

type Tool = {
	id: "preview" | "single" | "delivery" | "settings";
	icon: LucideIcon;
	label: string;
	isWide?: boolean;
	content: ReactNode;
};

function listTools(eventId: Id<"events">, state: ReportState, delivery: FeedbackDelivery) {
	const tools: Tool[] = [];
	if (state.kind === "closed")
		tools.push({
			id: "preview",
			icon: Building2,
			label: COMPANY_PREVIEW_TITLE,
			isWide: true,
			content: <CompanyReportPreview reportId={state.report._id} />,
		});
	tools.push({
		id: "single",
		icon: UserPlus,
		label: "Send skjema til én",
		content: <FeedbackManualSend eventId={eventId} />,
	});
	if (delivery)
		tools.push({
			id: "delivery",
			icon: Mails,
			label: "Utsending",
			content: <FeedbackDeliveryDetails delivery={delivery} />,
		});
	tools.push({
		id: "settings",
		icon: Settings2,
		label: "Innstillinger",
		content: <EventFeedbackSettings eventId={eventId} />,
	});
	return tools;
}

async function downloadStudies(registrants: RegistrantStatistics) {
	try {
		const { buildStudyCsv } = await import("@workspace/shared/feedback/report-csv");
		downloadFile(buildStudyCsv(registrants), "grades.csv", "text/csv");
	} catch {
		toast.error("Kunne ikke laste ned studiedata. Prøv igjen.");
	}
}

export function ReportMenu({
	eventId,
	state,
	delivery,
	registrants,
	isArchived,
	track,
}: Readonly<{
	eventId: Id<"events">;
	state: ReportState;
	delivery: FeedbackDelivery;
	registrants: RegistrantStatistics;
	isArchived: boolean;
	track: ReturnType<typeof useEventTracking>;
}>) {
	const [openTool, setOpenTool] = useState<Tool["id"] | null>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const tools = listTools(eventId, state, delivery).filter(
		({ id }) => !isArchived || id === "preview",
	);
	const tool = tools.find(({ id }) => id === openTool);
	if (tools.length === 0) return null;
	return (
		<>
			<DropdownMenu>
				<ActionHint hint="Mer">
					<DropdownMenuTrigger asChild>
						<Button
							ref={trigger}
							type="button"
							variant="ghost"
							size="icon"
							aria-label="Mer"
							className="text-muted-foreground"
						>
							<Ellipsis aria-hidden />
						</Button>
					</DropdownMenuTrigger>
				</ActionHint>
				<DropdownMenuContent align="end" className="min-w-56">
					{tools.map(({ id, icon: Icon, label }) => (
						<DropdownMenuItem
							key={id}
							onSelect={() => {
								track("report_tool_opened", { tool: id });
								setOpenTool(id);
							}}
						>
							<Icon aria-hidden />
							{label}
						</DropdownMenuItem>
					))}
					{!isArchived && (
						<DropdownMenuItem onSelect={() => void downloadStudies(registrants)}>
							<Download aria-hidden />
							Studiedata som CSV
						</DropdownMenuItem>
					)}
				</DropdownMenuContent>
			</DropdownMenu>
			<Sheet open={tool !== undefined} onOpenChange={(isOpen) => !isOpen && setOpenTool(null)}>
				{tool && (
					<SheetContent
						aria-describedby={undefined}
						className={cn(
							"w-full gap-0 overflow-y-auto outline-none",
							tool.isWide ? "sm:max-w-4xl" : "sm:max-w-md",
						)}
						onOpenAutoFocus={focusPanel}
						onCloseAutoFocus={(event) => {
							event.preventDefault();
							trigger.current?.focus();
						}}
					>
						<SheetHeader>
							<SheetTitle>{tool.label}</SheetTitle>
						</SheetHeader>
						<div className={cn(!tool.isWide && "p-4")}>{tool.content}</div>
					</SheetContent>
				)}
			</Sheet>
		</>
	);
}
