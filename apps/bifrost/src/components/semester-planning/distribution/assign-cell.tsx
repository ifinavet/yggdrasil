"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { matchRowProduct } from "@workspace/shared/products";
import { formatStudentRange, STATUS_LABELS } from "@workspace/shared/semester/labels";
import { formatDay } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { UndoLabel } from "@workspace/ui/components/undo-label";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import { TriangleAlert } from "lucide-react";
import type { DragEvent } from "react";
import { toast } from "sonner";
import { useEventProducts } from "@/components/products/product-name";
import { useAssignDate } from "../application/assign-date";
import { describeClearConsequence, describeMoveConsequence } from "../application/model";
import { formatShortDay, getDayOfMonth } from "../format";
import { STATUS_CHIP_CLASSES } from "../status";
import type { CellKind } from "./cell-kind";
import { CELL_KIND_CLASSES, CHIP_BASE, DROP_TARGET } from "./cell-styles";

export type DragState = { applicationId: string; fromDate: string } | null;

function CellMark({
	kind,
	status,
	date,
	isHighlighted = false,
	isDropTarget = false,
}: Readonly<{
	kind: CellKind | null;
	status: Doc<"companyApplications">["status"];
	date: string;
	isHighlighted?: boolean;
	isDropTarget?: boolean;
}>) {
	if (kind === "got") {
		return (
			<span className={cn(CHIP_BASE, STATUS_CHIP_CLASSES[status])}>{getDayOfMonth(date)}</span>
		);
	}
	if (!kind) {
		return <span className={cn(CHIP_BASE, "group-hover:bg-muted/70")} />;
	}
	return (
		<span
			className={cn(
				CHIP_BASE,
				CELL_KIND_CLASSES[kind],
				(isHighlighted || isDropTarget) && DROP_TARGET,
			)}
		>
			{getDayOfMonth(date)}
		</span>
	);
}

export function StaticCell({
	kind,
	status,
	date,
	title,
}: Readonly<{
	kind: CellKind | null;
	status: Doc<"companyApplications">["status"];
	date: string;
	title?: string;
}>) {
	if (!kind) return null;
	return (
		<span className="block" title={title}>
			<CellMark kind={kind} status={status} date={date} />
		</span>
	);
}

export function AssignCell({
	application,
	date,
	kind,
	open,
	onOpenChange,
	drag,
	onDragChange,
}: Readonly<{
	application: Doc<"companyApplications">;
	date: string;
	kind: CellKind | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	drag: DragState;
	onDragChange: (drag: DragState) => void;
}>) {
	const assignDate = useMutation(api.semesterPlanning.applications.mutations.assignDate);
	const products = useEventProducts();
	const name = application.registry.name;
	const { assign, pending } = useAssignDate(
		application,
		name,
		"Kunne ikke endre datoen. Prøv igjen.",
	);

	const isAssigned = kind === "got";
	const fullDay = formatDay(date, "long");
	const day = formatDay(date, "longNoYear");
	const isAvailable = application.availableDates.includes(date);
	const consequence = describeMoveConsequence(application);

	const isDraggable = isAssigned;
	const isDropTarget =
		drag?.applicationId === application._id && (kind === "can" || kind === "req");

	const moveApplication = async (fromDate: string) => {
		try {
			await assignDate({ applicationId: application._id, date });
			toast.success(`${name} er flyttet til ${formatShortDay(date)}.`, {
				action: {
					label: <UndoLabel />,
					onClick: () => {
						assignDate({ applicationId: application._id, date: fromDate }).catch((error) =>
							toast.error(getConvexErrorMessage(error, "Kunne ikke angre. Prøv igjen.")),
						);
					},
				},
			});
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke flytte datoen. Prøv igjen."));
		}
	};

	const drop = (event: DragEvent<HTMLButtonElement>) => {
		event.preventDefault();
		const fromDate = drag?.fromDate;
		onDragChange(null);
		if (!isDropTarget || !fromDate) return;
		if (consequence) onOpenChange(true);
		else void moveApplication(fromDate);
	};

	const submit = async () => {
		if (await assign(isAssigned ? null : date)) onOpenChange(false);
	};

	let note: string;
	let hasWarning = false;
	if (isAssigned) {
		note = describeClearConsequence(application);
	} else if (kind === "req") {
		note = "Datoen er ledig, og bedriften har bedt om den.";
	} else if (isAvailable) {
		note = "Datoen er ledig, og de har krysset den av.";
	} else {
		note = "Bedriften har ikke krysset av denne datoen.";
		hasWarning = true;
	}
	const moveNote =
		!isAssigned && application.assignedDate
			? [` Flyttes fra ${formatShortDay(application.assignedDate)}.`, consequence]
					.join(" ")
					.trimEnd()
			: "";

	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={isAssigned ? `Fjern ${fullDay} fra ${name}` : `Velg ${fullDay} for ${name}`}
					title={isAssigned ? `${STATUS_LABELS[application.status]}. Dra for å flytte.` : undefined}
					draggable={isDraggable}
					onDragStart={(event) => {
						event.dataTransfer.effectAllowed = "move";
						event.dataTransfer.setData("text/plain", application._id);
						onDragChange({ applicationId: application._id, fromDate: date });
					}}
					onDragEnd={() => onDragChange(null)}
					onDragOver={(event) => {
						if (isDropTarget) {
							event.preventDefault();
							event.dataTransfer.dropEffect = "move";
						}
					}}
					onDrop={drop}
					className={cn(
						"group block w-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring",
						isDraggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
					)}
				>
					<CellMark
						kind={kind}
						status={application.status}
						date={date}
						isHighlighted={open && !isAssigned}
						isDropTarget={isDropTarget}
					/>
				</button>
			</PopoverTrigger>
			<PopoverContent className="w-[268px] rounded-[10px] px-3.5 py-3" align="center">
				<p className="text-sm font-semibold">{isAssigned ? `Fjerne ${day}?` : `Velge ${day}?`}</p>
				<p className="mt-1 text-caption text-muted-foreground">
					{name} · {matchRowProduct(products, application)?.name.toLowerCase()},{" "}
					{formatStudentRange(application.minStudents, application.maxStudents)}.{" "}
					{!hasWarning && note}
					{moveNote}
				</p>
				{hasWarning && (
					<p className="mt-1.5 flex gap-1.5 text-caption font-medium text-foreground">
						<TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-attention" aria-hidden />
						{note}
					</p>
				)}
				<div className="mt-2.5 flex gap-2">
					<Button
						size="sm"
						className="text-caption"
						disabled={pending}
						onClick={() => void submit()}
					>
						{isAssigned ? "Fjern" : "Velg"}
					</Button>
					<Button
						size="sm"
						variant="outline"
						className="text-caption"
						disabled={pending}
						onClick={() => onOpenChange(false)}
					>
						Avbryt
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	);
}
