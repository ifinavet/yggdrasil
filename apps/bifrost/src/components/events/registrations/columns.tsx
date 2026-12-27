"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { Id } from "@workspace/backend/convex/dataModel";
import { REGISTRATION_STATUS_LABELS, type RegistrationStatus } from "@workspace/shared/constants";
import { humanReadableFullDateTime } from "@workspace/shared/time";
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
import { Badge } from "@workspace/ui/components/badge";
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
		cell: ({ row }) => {
			if (row.original.status === "pending") {
				return (
					<Badge variant="secondary" className="bg-status-offer text-status-offer-foreground">
						{REGISTRATION_STATUS_LABELS.pending}
					</Badge>
				);
			}
			if (row.original.status === "waitlist") {
				return (
					<Badge variant="default" className="bg-status-waitlist text-status-waitlist-foreground">
						{REGISTRATION_STATUS_LABELS[row.original.status]}
					</Badge>
				);
			}

			return <Badge variant="default">{REGISTRATION_STATUS_LABELS[row.original.status]}</Badge>;
		},
	},
	{
		accessorKey: "note",
		header: "Bemærkninger",
	},
	{
		accessorKey: "registrationTime",
		header: "Påmeldings tidspunkt",
		cell: ({ row }) => {
			return <>{humanReadableFullDateTime(row.original.registrationTime)}</>;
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
						<SelectItem value="confirmed">Oppmøtt</SelectItem>
						<SelectItem value="late">Møtt sent</SelectItem>
						<SelectItem value="no_show">Ikke møtt</SelectItem>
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
