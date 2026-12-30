"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { Id } from "@workspace/backend/convex/dataModel";
import { ATTENDANCE_STATUS_LABELS, type RegistrationStatus } from "@workspace/shared/constants";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { Trash } from "lucide-react";
import Link from "next/link";
import type { DataTableFeatures } from "@/components/common/tables/data-table";
import { RegistrationStatusBadge } from "./registration-status-badge";

export type Registration = {
	registrationId: Id<"registrations">;
	userName: string;
	studentId?: Id<"students">;
	note: string;
	status: RegistrationStatus;
	registrationTime: Date;
	attendanceStatus: string;
};

export const createColumns = (
	onDelete: (registration: Registration) => void,
	onRegister: (registrationId: Id<"registrations">, newStatus: string) => void,
): ColumnDef<DataTableFeatures, Registration>[] => [
	{
		id: "index",
		header: "#",
		cell: ({ row }) => {
			return <span>{row.index + 1}</span>;
		},
	},
	{
		accessorKey: "userName",
		header: "Navn",
		cell: ({ row: { original } }) =>
			original.studentId ? (
				<Link className="text-primary hover:underline" href={`/students/${original.studentId}`}>
					{original.userName}
				</Link>
			) : (
				original.userName
			),
	},
	{
		accessorKey: "status",
		header: "Status",
		cell: ({ row }) => <RegistrationStatusBadge status={row.original.status} />,
	},
	{
		accessorKey: "note",
		header: "Bemærkninger",
	},
	{
		accessorKey: "registrationTime",
		header: "Påmeldings tidspunkt",
		cell: ({ row }) => {
			return (
				<>{formatOsloDate(row.original.registrationTime.getTime(), DATE_PATTERNS.fullDateTime)}</>
			);
		},
	},
	{
		accessorKey: "attendanceStatus",
		header: "Status",
		cell: ({ row }) => {
			return (
				<OptionSelect
					value={row.original.attendanceStatus as keyof typeof ATTENDANCE_STATUS_LABELS}
					onChange={(value) => onRegister(row.original.registrationId, value)}
					options={
						Object.keys(ATTENDANCE_STATUS_LABELS) as (keyof typeof ATTENDANCE_STATUS_LABELS)[]
					}
					optionLabel={(status) => ATTENDANCE_STATUS_LABELS[status]}
					placeholder="Registrer påmeldte"
					className="w-[180px]"
				/>
			);
		},
	},
	{
		id: "actions",
		cell: ({ row }) => {
			return (
				<ConfirmButton
					trigger={
						<Button
							variant="destructive"
							size="icon"
							aria-label={`Slett påmeldingen til ${row.original.userName}`}
						>
							<Trash className="size-4" />
						</Button>
					}
					title={`Slette påmeldingen til ${row.original.userName}?`}
					description="Studenten mister plassen. Slettingen loggføres."
					confirmLabel="Slett"
					destructive
					onConfirm={() => onDelete(row.original)}
				/>
			);
		},
	},
];
