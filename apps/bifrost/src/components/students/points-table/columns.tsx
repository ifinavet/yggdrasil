"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { Id } from "@workspace/backend/convex/dataModel";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@workspace/ui/components/alert-dialog";
import { Button } from "@workspace/ui/components/button";
import { Trash } from "lucide-react";
import Link from "next/link";
import type { DataTableFeatures } from "@/components/common/tables/data-table";

export type Point = {
	pointId: Id<"points">;
	severity: number;
	reason: string;
	eventId?: Id<"events">;
	awardedTime: Date;
};

export const createColumns = (
	onDelete: (pointId: Id<"points">) => void,
): ColumnDef<DataTableFeatures, Point>[] => [
	{
		id: "index",
		header: "#",
		cell: ({ row }) => {
			return <span>{row.index + 1}</span>;
		},
	},
	{
		accessorKey: "awardedTime",
		header: "Tildelt tidspunkt",
		cell: ({ row }) => {
			return <>{formatOsloDate(row.original.awardedTime.getTime(), DATE_PATTERNS.fullDateTime)}</>;
		},
	},
	{
		accessorKey: "reason",
		header: "Årsak",
		cell: ({ row: { original } }) =>
			original.eventId ? (
				<Link className="text-primary hover:underline" href={`/events/${original.eventId}`}>
					{original.reason}
				</Link>
			) : (
				original.reason
			),
	},
	{
		accessorKey: "severity",
		header: "Alvorlighet",
	},
	{
		id: "actions",
		cell: ({ row }) => {
			return (
				<AlertDialog>
					<AlertDialogTrigger asChild>
						<Button variant="destructive" size="icon">
							<Trash className="size-4" />
						</Button>
					</AlertDialogTrigger>
					<AlertDialogContent>
						<AlertDialogTitle>Er du sikker?</AlertDialogTitle>
						<AlertDialogDescription>
							Du vil slette denne prikken? Dette er en irreversibel handling, og vil bli loggført.
						</AlertDialogDescription>
						<AlertDialogFooter>
							<AlertDialogCancel>Avbryt</AlertDialogCancel>
							<AlertDialogAction onClick={() => onDelete(row.original.pointId)}>
								Slett
							</AlertDialogAction>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialog>
			);
		},
	},
];
