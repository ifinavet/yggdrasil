"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { ATTENDANCE_STATUS_LABELS } from "@workspace/shared/constants";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import BaseDataTable, { type DataTableFeatures } from "@/components/common/tables/data-table";
import { RegistrationStatusBadge } from "@/components/events/registrations/registration-status-badge";

type StudentEvent = NonNullable<
	FunctionReturnType<typeof api.events.registrations.queries.getByStudentId>
>[number];

const columns: ColumnDef<DataTableFeatures, StudentEvent>[] = [
	{
		accessorKey: "title",
		header: "Arrangement",
		cell: ({ row: { original } }) => (
			<Link
				className="block min-w-36 whitespace-normal text-primary hover:underline"
				href={`/events/${original.eventId}`}
			>
				{original.title}
			</Link>
		),
	},
	{
		accessorKey: "eventStart",
		header: "Dato",
		cell: ({ row }) => formatOsloDate(row.original.eventStart, DATE_PATTERNS.fullDateTime),
	},
	{
		accessorKey: "status",
		header: "Status",
		cell: ({ row }) => <RegistrationStatusBadge status={row.original.status} />,
	},
	{
		accessorKey: "attendanceStatus",
		header: "Oppmøte",
		cell: ({ row: { original } }) =>
			original.attendanceStatus && ATTENDANCE_STATUS_LABELS[original.attendanceStatus],
	},
];

export function StudentEvents({ studentId }: Readonly<{ studentId: Id<"students"> }>) {
	const events = useQuery(api.events.registrations.queries.getByStudentId, { studentId });
	if (!events?.length) return null;

	return (
		<>
			<h3 className="scroll-m-20 text-2xl font-semibold tracking-tight">Arrangementer</h3>
			<BaseDataTable
				columns={columns}
				data={events}
				emptyMessage={null}
				styles={{ container: "overflow-clip rounded-md border" }}
			/>
		</>
	);
}
