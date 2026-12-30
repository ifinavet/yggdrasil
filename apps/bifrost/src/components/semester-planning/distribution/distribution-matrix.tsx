"use client";

import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import {
	formatClosedLabel,
	formatStudentRange,
	isActiveStatus,
} from "@workspace/shared/semester/labels";
import { formatDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { cn } from "@workspace/ui/lib/utils";
import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { type CSSProperties, memo, useMemo, useState } from "react";
import { ProductName } from "@/components/products/product-name";
import { RemoveApplicationButton } from "../application/remove-application-button";
import { formatMonthLabel, formatShortDayTitle, getDayOfMonth } from "../format";
import { StatusBadge } from "../status-badge";
import { AssignCell, type DragState, StaticCell } from "./assign-cell";
import { getCellKind } from "./cell-kind";
import { CLOSED_COLUMN } from "./cell-styles";

type Application = Doc<"companyApplications">;
type SemesterDate = Doc<"semesterDates">;

type OpenCell = { applicationId: Id<"companyApplications">; date: string } | null;

const NO_DATES: readonly string[] = [];

const STICKY = "sticky left-0 z-10 border-r bg-card";
const STICKY_END = "right-0 z-10 border-l bg-card sm:sticky";

function formatCellTitle(
	closedLabel: string | undefined,
	lockedReason: string | undefined,
	holderName: string | undefined,
): string | undefined {
	if (closedLabel !== undefined) return `Stengt: ${formatClosedLabel(closedLabel)}`;
	if (lockedReason) return lockedReason;
	return holderName && `Tatt av ${holderName}`;
}

const SHORT_MONTH_SPAN = 2;

function groupMonths(dates: readonly SemesterDate[]) {
	const months: { key: string; label: string; shortLabel: string; span: number }[] = [];
	const starts = new Set<string>();
	for (const { date } of dates) {
		const key = date.slice(0, 7);
		const last = months.at(-1);
		if (last?.key === key) last.span++;
		else {
			months.push({
				key,
				label: formatMonthLabel(date),
				shortLabel: capitalize(formatDay(date, "monthShort")),
				span: 1,
			});
			starts.add(date);
		}
	}
	return { months, starts };
}

export function DistributionMatrix({
	applications,
	dates,
	holders,
	requestedDates,
	isSemesterClosed,
}: Readonly<{
	applications: readonly Application[];
	dates: readonly SemesterDate[];
	holders: ReadonlyMap<string, Application>;
	requestedDates: ReadonlyMap<Id<"companyApplications">, readonly string[]>;
	isSemesterClosed: boolean;
}>) {
	const [openCell, setOpenCell] = useState<OpenCell>(null);
	const [drag, setDrag] = useState<DragState>(null);
	const { months, starts } = useMemo(() => groupMonths(dates), [dates]);

	return (
		<div className="relative overflow-x-auto overscroll-x-contain">
			<table
				style={{ "--dates": dates.length } as CSSProperties}
				className="w-[calc(var(--dates)*52px+22rem)] table-fixed border-separate border-spacing-0 text-caption sm:w-[calc(var(--dates)*52px+456px)]"
			>
				<colgroup>
					<col className="w-44 sm:w-60" />
					{dates.map(({ date }) => (
						<col key={date} className="w-[52px]" />
					))}
					<col className="w-44 sm:w-[216px]" />
				</colgroup>
				<thead className="text-muted-foreground">
					<tr>
						<td className={cn(STICKY, "h-[26px]")} />
						{months.map((month) => (
							<th
								key={month.key}
								colSpan={month.span}
								scope="colgroup"
								title={month.label}
								className="h-8 overflow-hidden border-l pl-2 text-left text-caption font-semibold text-ellipsis whitespace-nowrap text-foreground"
							>
								{month.span <= SHORT_MONTH_SPAN ? month.shortLabel : month.label}
							</th>
						))}
						<td className={STICKY_END} />
					</tr>
					<tr>
						<th
							scope="col"
							className={cn(STICKY, "border-b pr-3 pb-2 pl-4 text-left align-bottom font-medium")}
						>
							Søknad
						</th>
						{dates.map(({ date, closedLabel }) => (
							<th
								key={date}
								scope="col"
								title={closedLabel === undefined ? undefined : formatClosedLabel(closedLabel)}
								className={cn(
									"h-12 border-b pb-2 text-center align-bottom text-xs leading-tight font-medium",
									closedLabel !== undefined && CLOSED_COLUMN,
									starts.has(date) && "border-l",
								)}
							>
								{formatDay(date, "weekdayMin")}
								<b
									className={cn(
										"block text-sm font-semibold",
										closedLabel !== undefined
											? "text-muted-foreground line-through"
											: "text-foreground",
									)}
								>
									{getDayOfMonth(date)}
								</b>
								{closedLabel !== undefined && (
									<span className="sr-only">Stengt: {formatClosedLabel(closedLabel)}</span>
								)}
							</th>
						))}
						<th
							scope="col"
							className={cn(STICKY_END, "border-b px-3 pb-2 text-left align-bottom font-medium")}
						>
							Status
						</th>
					</tr>
				</thead>
				<tbody>
					{applications.map((application) => (
						<MatrixRow
							key={application._id}
							application={application}
							dates={dates}
							monthStarts={starts}
							holders={holders}
							requested={requestedDates.get(application._id) ?? NO_DATES}
							openDate={openCell?.applicationId === application._id ? openCell.date : null}
							onOpenCellChange={setOpenCell}
							drag={drag?.applicationId === application._id ? drag : null}
							onDragChange={setDrag}
							isSemesterClosed={isSemesterClosed}
						/>
					))}
				</tbody>
			</table>
		</div>
	);
}

const MatrixRow = memo(function MatrixRow({
	application,
	dates,
	monthStarts,
	holders,
	requested,
	openDate,
	onOpenCellChange,
	drag,
	onDragChange,
	isSemesterClosed,
}: Readonly<{
	application: Application;
	dates: readonly SemesterDate[];
	monthStarts: ReadonlySet<string>;
	holders: ReadonlyMap<string, Application>;
	requested: readonly string[];
	openDate: string | null;
	onOpenCellChange: (cell: OpenCell) => void;
	drag: DragState;
	onDragChange: (drag: DragState) => void;
	isSemesterClosed: boolean;
}>) {
	const active = isActiveStatus(application.status);
	const editable = active && !isSemesterClosed;
	const lockedReason = isSemesterClosed
		? "Semesteret er stengt, så datoene kan ikke endres."
		: undefined;
	const selected = openDate !== null;
	const industry = application.registry.industry?.description;

	return (
		<tr className={cn(selected && "[&>td]:bg-muted")}>
			<th
				scope="row"
				className={cn(
					STICKY,
					"border-b py-2 pr-3 pl-4 text-left align-middle font-normal",
					selected && "bg-muted",
				)}
			>
				<div className="flex items-start gap-1">
					<div className={cn("min-w-0 flex-1", !active && "opacity-55")}>
						<Link
							href={`/semesterplan/soknad/${application._id}`}
							className="block truncate text-caption font-semibold hover:underline"
						>
							{application.registry.name}
						</Link>
						<div className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
							<ProductName row={application} /> ·{" "}
							{formatStudentRange(application.minStudents, application.maxStudents)}
							{industry && ` · ${industry}`}
						</div>
						{application.datePreferences && (
							<div
								className="mt-[3px] inline-flex max-w-full items-center gap-1 text-xs text-attention"
								title={application.datePreferences}
							>
								<MessageCircle className="size-[13px] shrink-0" aria-hidden />
								<span className="truncate">{application.datePreferences}</span>
							</div>
						)}
					</div>
					{application.status === "withdrawn" && (
						<RemoveApplicationButton
							applicationId={application._id}
							companyName={application.registry.name}
							className="-mt-1 -mr-2 shrink-0"
						/>
					)}
				</div>
			</th>
			{dates.map(({ date, closedLabel }) => {
				const kind = getCellKind({ application, date, requested, holders });
				const holder = holders.get(date);
				const holderName =
					holder && holder._id !== application._id ? holder.registry.name : undefined;
				return (
					<td
						key={date}
						className={cn(
							"border-b p-0 text-center",
							closedLabel !== undefined && CLOSED_COLUMN,
							monthStarts.has(date) && "border-l",
						)}
					>
						{editable && closedLabel === undefined && !holderName ? (
							<AssignCell
								application={application}
								date={date}
								kind={kind}
								open={openDate === date}
								onOpenChange={(open) =>
									onOpenCellChange(open ? { applicationId: application._id, date } : null)
								}
								drag={drag}
								onDragChange={onDragChange}
							/>
						) : (
							<StaticCell
								kind={closedLabel === undefined ? kind : null}
								status={application.status}
								date={date}
								title={formatCellTitle(closedLabel, kind ? lockedReason : undefined, holderName)}
							/>
						)}
					</td>
				);
			})}
			<td className={cn(STICKY_END, "border-b px-3 align-middle")}>
				<div className={cn(!active && "opacity-55")}>
					<StatusBadge status={application.status} className="gap-[7px] text-caption" />
					<div className="mt-0.5 text-xs text-muted-foreground tabular-nums">
						{active && application.assignedDate
							? formatShortDayTitle(application.assignedDate)
							: "Ingen dato"}
					</div>
				</div>
			</td>
		</tr>
	);
});
