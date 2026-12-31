"use client";

import { formatClosedLabel, isActiveStatus } from "@workspace/shared/semester/labels";
import { Button } from "@workspace/ui/components/button";
import { Panel, PanelBody, PanelNote } from "@workspace/ui/components/panel";
import { cn } from "@workspace/ui/lib/utils";
import { Check, MessageCircle } from "lucide-react";
import { formatShortDayTitle } from "../format";
import { STATUS_CHIP_CLASSES } from "../status";
import { useAssignDate } from "./assign-date";
import {
	type ApplicationDetails,
	canAssignDate,
	findLatestOffer,
	getRequestedDates,
	type SemesterContext,
} from "./model";

const CHIP =
	"inline-flex h-6 items-center gap-1 rounded-full border px-2.5 font-medium text-xs tabular-nums";
const UNAVAILABLE = "border-transparent bg-muted/60 text-muted-foreground line-through";

export function DatesCard({
	details,
	context,
	companyName,
}: Readonly<{ details: ApplicationDetails; context: SemesterContext; companyName: string }>) {
	const { application, offers } = details;
	const { assign, pending } = useAssignDate(application, companyName);

	const requested = new Set(getRequestedDates(application, findLatestOffer(offers)));
	const closedLabels = new Map(
		context.dates.flatMap((day) =>
			day.closedLabel === undefined
				? []
				: [[day.date, formatClosedLabel(day.closedLabel)] as const],
		),
	);
	const openCount = context.dates.length - closedLabels.size;
	const shown = [...new Set([...application.availableDates, ...requested])].sort((a, b) =>
		a.localeCompare(b),
	);
	const isActive = isActiveStatus(application.status);
	const isClickable = canAssignDate(application, context.semester);

	return (
		<Panel
			title="Datoer de kan"
			aside={
				<PanelNote>
					<span className="tabular-nums">
						{application.availableDates.length} av {openCount}
					</span>
				</PanelNote>
			}
		>
			<PanelBody>
				<div className="flex flex-wrap gap-1.5">
					{shown.map((date) => {
						const label = formatShortDayTitle(date);
						if (date === application.assignedDate && isActive) {
							return (
								<span
									key={date}
									className={cn(
										CHIP,
										"border-transparent",
										STATUS_CHIP_CLASSES[application.status],
									)}
								>
									<Check className="size-3" strokeWidth={3} />
									{label}
								</span>
							);
						}

						const closedLabel = closedLabels.get(date);
						const holder = context.companyByDate.get(date);
						if (closedLabel || holder) {
							return (
								<span
									key={date}
									className={cn(CHIP, UNAVAILABLE)}
									title={closedLabel ? `Stengt: ${closedLabel}` : `Tatt av ${holder}`}
								>
									{label}
								</span>
							);
						}

						const isRequested = requested.has(date);
						const classes = cn(
							CHIP,
							"bg-background text-foreground",
							isRequested && "border-dashed border-foreground/40",
						);
						return isClickable ? (
							<Button
								key={date}
								variant={null}
								size="inline"
								type="button"
								disabled={pending}
								onClick={() => void assign(date)}
								className={cn(classes, "hover:border-foreground/40 hover:bg-muted")}
							>
								{label}
							</Button>
						) : (
							<span key={date} className={classes}>
								{label}
							</span>
						);
					})}
				</div>

				{application.datePreferences && (
					<p className="mt-3 flex items-start gap-1.5 text-caption text-attention">
						<MessageCircle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
						<span className="break-words">{application.datePreferences}</span>
					</p>
				)}
			</PanelBody>
		</Panel>
	);
}
