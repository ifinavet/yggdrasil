"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { studentRange } from "@workspace/shared/semester/labels";
import { Box } from "@workspace/ui/components/box";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import BaseDataTable, { type DataTableFeatures } from "@/components/common/tables/data-table";
import { ProductName } from "@/components/products/product-name";
import { RemoveApplicationButton } from "./application/remove-application-button";
import { shortDayTitle } from "./format";
import { InterestTable, TABLE_STYLES } from "./interest-table";
import { isActiveStatus } from "./status";
import { StatusBadge } from "./status-badge";

type Row = Doc<"companyApplications"> & { responsibleName?: string };

const muted = <span className="text-muted-foreground">–</span>;

const columns: ColumnDef<DataTableFeatures, Row>[] = [
	{
		header: "Bedrift",
		cell: ({ row }) => (
			<Link
				href={`/semesterplan/soknad/${row.original._id}`}
				className="font-medium hover:underline"
				onClick={(event) => event.stopPropagation()}
			>
				{row.original.registry.name}
			</Link>
		),
	},
	{ header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
	{
		header: "Dato",
		cell: ({ row }) => {
			const { assignedDate, status } = row.original;
			return assignedDate && isActiveStatus(status) ? (
				<span className="tabular-nums">{shortDayTitle(assignedDate)}</span>
			) : (
				muted
			);
		},
	},
	{ header: "Type", cell: ({ row }) => <ProductName row={row.original} /> },
	{
		header: "Studenter",
		cell: ({ row }) => {
			const { minStudents, maxStudents } = row.original;
			return <span className="tabular-nums">{studentRange(minStudents, maxStudents)}</span>;
		},
	},
	{ header: "Kontaktperson fra Navet", cell: ({ row }) => row.original.responsibleName ?? muted },
	{
		id: "remove",
		header: () => <span className="sr-only">Fjern</span>,
		cell: ({ row }) =>
			row.original.status === "withdrawn" && (
				<RemoveApplicationButton
					applicationId={row.original._id}
					companyName={row.original.registry.name}
				/>
			),
	},
];

export function ApplicationsTab({ semester }: Readonly<{ semester: Doc<"semesters"> }>) {
	const router = useRouter();
	const applications = useQuery(api.semesterPlanning.applications.queries.listForSemester, {
		semesterId: semester._id,
	});
	const members = useQuery(api.users.organization.queries.getAll);

	const rows = useMemo<Row[] | undefined>(() => {
		if (!applications) return undefined;
		const names = new Map<Id<"users">, string>(
			(members ?? []).map((member) => [member.userId, member.fullName]),
		);
		return applications.map((application) => ({
			...application,
			responsibleName: application.responsibleUserId
				? names.get(application.responsibleUserId)
				: undefined,
		}));
	}, [applications, members]);

	if (!rows) {
		return (
			<Box className="grid gap-2 p-4">
				{[0, 1, 2, 3].map((index) => (
					<Skeleton key={index} className="h-9" />
				))}
			</Box>
		);
	}

	return (
		<div className="space-y-8">
			<BaseDataTable
				columns={columns}
				data={rows}
				emptyMessage={<span className="text-muted-foreground">Ingen søknader ennå.</span>}
				onRowClick={(row) => router.push(`/semesterplan/soknad/${row.original._id}`)}
				styles={TABLE_STYLES}
			/>
			{semester.status !== "closed" && <InterestTable />}
		</div>
	);
}
