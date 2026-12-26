import { formatOrgNumber } from "@workspace/shared/semester/org-number";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import { cn } from "@workspace/ui/lib/utils";
import { Lock } from "lucide-react";
import { ProductName } from "@/components/products/product-name";
import type { PlanDay } from "./plan-days";
import {
	CompanyName,
	DateTile,
	EventKind,
	EventTitle,
	PlanStatus,
	PlanTeam,
	RemovePlanEventButton,
} from "./plan-parts";

/** The plan on small screens: one stacked entry per semester date instead of a wide table. */
export function PlanCards({
	days,
	showContactDetails,
	canEdit = false,
}: Readonly<{ days: readonly PlanDay[]; showContactDetails: boolean; canEdit?: boolean }>) {
	return (
		<ul className="divide-y text-sm">
			{days.map((day) => {
				if (day.kind === "event") {
					const { event } = day;
					return (
						<li key={event._id} className="relative flex gap-3 px-4 py-3">
							<DateTile date={day.date} />
							<div className="min-w-0 flex-1">
								<div className="flex items-center gap-2">
									<CompanyLogo name={event.companyName} url={event.logoUrl ?? null} />
									<EventTitle event={event} />
								</div>
								<div className="text-muted-foreground mt-0.5 text-[12.5px]">
									{event.companyName}
								</div>
								<div className="mt-1.5">
									<EventKind extraDay={day.extraDay} />
								</div>
								<PlanTeam team={event} />
							</div>
							{canEdit && <RemovePlanEventButton event={event} />}
						</li>
					);
				}

				if (day.kind !== "assigned") {
					return (
						<li key={day.date} className="text-muted-foreground flex items-center gap-3 px-4 py-2">
							<DateTile date={day.date} muted />
							{day.kind === "closed" ? (
								<span className="inline-flex items-center gap-1.5">
									<Lock className="size-3.5 shrink-0" aria-hidden />
									{day.label}
								</span>
							) : (
								"Ledig"
							)}
						</li>
					);
				}

				const { row, details } = day;
				return (
					<li
						key={day.date}
						className={cn(
							"relative flex gap-3 px-4 py-3",
							showContactDetails && "hover:bg-muted/50",
						)}
					>
						<DateTile date={day.date} />
						<div className="min-w-0 flex-1">
							<div className="flex items-center gap-2">
								<CompanyLogo name={row.companyName} url={row.logoUrl ?? null} />
								<CompanyName row={row} linkApplication={showContactDetails} stretched />
							</div>
							<div className="text-muted-foreground mt-0.5 text-[12.5px]">
								<ProductName row={row} />
								{details && ` · ${formatOrgNumber(details.orgNumber)}`}
							</div>
							<div className="mt-1.5">
								<PlanStatus status={row.status} />
							</div>
							{details && (
								<div className="mt-2 truncate text-[13px]">
									{details.contact.name}
									<span className="text-muted-foreground"> · {details.contact.email}</span>
								</div>
							)}
							<PlanTeam team={row} />
						</div>
					</li>
				);
			})}
		</ul>
	);
}
