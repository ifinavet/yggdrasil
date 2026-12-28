"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { Id } from "@workspace/backend/convex/dataModel";
import { ATTENDANCE_STATUS_LABELS, type RegistrationStatus } from "@workspace/shared/constants";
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
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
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
	onDelete: (registrationId: Id<"registrations">) => void,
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
				<Select
					defaultValue={row.original.attendanceStatus ?? ""}
					onValueChange={(value) => onRegister(row.original.registrationId, value)}
				>
					<SelectTrigger className="w-[180px]">
						<SelectValue placeholder="Registrer påmeldte" />
					</SelectTrigger>
					<SelectContent>
						{Object.entries(ATTENDANCE_STATUS_LABELS).map(([value, label]) => (
							<SelectItem key={value} value={value}>
								{label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			);
		},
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
							Du vil slette denne påmeldingen? Dette er en irreversibel handling, og vil bli
							loggført.
						</AlertDialogDescription>
						<AlertDialogFooter>
							<AlertDialogCancel>Avbryt</AlertDialogCancel>
							<AlertDialogAction onClick={() => onDelete(row.original.registrationId)}>
								Slett
							</AlertDialogAction>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialog>
			);
		},
	},
];
