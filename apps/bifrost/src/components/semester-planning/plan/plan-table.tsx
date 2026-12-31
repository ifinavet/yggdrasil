import { formatOrgNumber } from "@workspace/shared/semester/org-number";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { cn } from "@workspace/ui/lib/utils";
import { Lock } from "lucide-react";
import { Fragment } from "react";
import { LIST_HEAD } from "@/components/common/table-classes";
import { ProductName } from "@/components/products/product-name";
import { formatMonthLabel } from "../format";
import type { PlanDay } from "./plan-days";
import {
	CompanyName,
	DateTile,
	EventKind,
	EventTitle,
	Person,
	PlanStatus,
	RemovePlanEventButton,
	useOpenApplication,
} from "./plan-parts";

const CELL = "px-3 py-3 whitespace-normal";

export function PlanTable({
	days,
	showContactDetails,
	canEdit = false,
}: Readonly<{ days: readonly PlanDay[]; showContactDetails: boolean; canEdit?: boolean }>) {
	const openApplication = useOpenApplication(showContactDetails);
	const columns = showContactDetails ? 7 : 6;

	return (
		<Table>
			<TableHeader>
				<TableRow className="hover:bg-transparent">
					<TableHead className={cn(LIST_HEAD, "w-[76px] pl-4")}>Dato</TableHead>
					<TableHead className={LIST_HEAD}>Bedrift</TableHead>
					<TableHead className={LIST_HEAD}>Status</TableHead>
					{showContactDetails && <TableHead className={LIST_HEAD}>Kontakt i bedriften</TableHead>}
					<TableHead className={cn(LIST_HEAD, "border-l")}>Kontaktperson fra Navet</TableHead>
					<TableHead className={LIST_HEAD}>Medhjelpere</TableHead>
					<TableHead className={cn(LIST_HEAD, "pr-4")}>Org-ansvarlig</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{days.map((day, index) => {
					const month = formatMonthLabel(day.date);
					const isNewMonth =
						index === 0 || formatMonthLabel(days[index - 1]?.date ?? day.date) !== month;
					const monthRow = isNewMonth && (
						<TableRow className="hover:bg-transparent">
							<TableHead
								colSpan={columns}
								scope="colgroup"
								className="h-auto bg-muted/50 px-4 py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
							>
								{month}
							</TableHead>
						</TableRow>
					);

					if (day.kind === "event") {
						const { event } = day;
						return (
							<Fragment key={event.eventId}>
								{monthRow}
								<TableRow className="hover:bg-transparent">
									<TableCell className={cn(CELL, "pl-4")}>
										<DateTile date={day.date} />
									</TableCell>
									<TableCell className={CELL}>
										<div className="flex items-center gap-3">
											<CompanyLogo name={event.companyName} url={event.logoUrl ?? null} />
											<div className="min-w-0">
												<EventTitle event={event} />
												<div className="mt-0.5 text-caption text-muted-foreground">
													{event.companyName}
												</div>
											</div>
										</div>
									</TableCell>
									<TableCell className={CELL}>
										<EventKind isExtraDay={day.isExtraDay} />
									</TableCell>
									{showContactDetails && <TableCell className={CELL} />}
									<TableCell className={cn(CELL, "border-l")}>
										{event.responsibleName && <Person name={event.responsibleName} />}
									</TableCell>
									<TableCell className={CELL}>
										<div className="flex flex-col gap-1.5">
											{event.helpers.map((helper) => (
												<Person key={helper.userId} name={helper.name} small />
											))}
										</div>
									</TableCell>
									<TableCell className={cn(CELL, "pr-4")}>
										<div className="flex items-start justify-between gap-2">
											{event.orgResponsibleName ? (
												<Person name={event.orgResponsibleName} />
											) : (
												<span />
											)}
											{canEdit && event.planEventId && (
												<RemovePlanEventButton
													planEventId={event.planEventId}
													title={event.title}
												/>
											)}
										</div>
									</TableCell>
								</TableRow>
							</Fragment>
						);
					}

					if (day.kind !== "assigned") {
						const closed = day.kind === "closed";
						return (
							<Fragment key={day.date}>
								{monthRow}
								<TableRow className="text-muted-foreground hover:bg-transparent">
									<TableCell className="py-1.5 pl-4">
										<DateTile date={day.date} isMuted />
									</TableCell>
									<TableCell colSpan={columns - 1} className="px-3 py-1.5">
										{closed ? (
											<span className="inline-flex items-center gap-1.5">
												<Lock className="size-3.5" aria-hidden />
												{day.label}
											</span>
										) : (
											"Ledig"
										)}
									</TableCell>
								</TableRow>
							</Fragment>
						);
					}

					const { row, details } = day;
					const open = openApplication(row);
					return (
						<Fragment key={day.date}>
							{monthRow}
							<TableRow onClick={open} className={open ? "cursor-pointer" : "hover:bg-transparent"}>
								<TableCell className={cn(CELL, "pl-4")}>
									<DateTile date={day.date} />
								</TableCell>
								<TableCell className={CELL}>
									<div className="flex items-center gap-3">
										<CompanyLogo name={row.companyName} url={row.logoUrl ?? null} />
										<div className="min-w-0">
											<CompanyName row={row} linkApplication={showContactDetails} />
											<div className="mt-0.5 text-caption text-muted-foreground">
												<ProductName row={row} />
												{details && ` · ${formatOrgNumber(details.orgNumber)}`}
											</div>
										</div>
									</div>
								</TableCell>
								<TableCell className={CELL}>
									<PlanStatus status={row.status} />
								</TableCell>
								{showContactDetails && (
									<TableCell className={CELL}>
										{details && (
											<>
												{details.contact.name}
												<div className="text-caption text-muted-foreground">
													{details.contact.email}
												</div>
											</>
										)}
									</TableCell>
								)}
								<TableCell className={cn(CELL, "border-l")}>
									{row.responsibleName && <Person name={row.responsibleName} />}
								</TableCell>
								<TableCell className={CELL}>
									<div className="flex flex-col gap-1.5">
										{row.helpers.map((helper) => (
											<Person key={helper.userId} name={helper.name} small />
										))}
									</div>
								</TableCell>
								<TableCell className={cn(CELL, "pr-4")}>
									{row.orgResponsibleName && <Person name={row.orgResponsibleName} />}
								</TableCell>
							</TableRow>
						</Fragment>
					);
				})}
			</TableBody>
		</Table>
	);
}
