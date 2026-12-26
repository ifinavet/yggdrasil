"use client";

import type { ColumnDef, Row } from "@tanstack/react-table";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import type { DataTableFeatures } from "@/components/common/tables/data-table";
import { DataTable } from "../common/tables/table";

type StudentColumns = {
	id: Id<"students">;
	name: string;
	points: number;
};

const NO_STUDENTS: StudentColumns[] = [];

const columns: ColumnDef<DataTableFeatures, StudentColumns>[] = [
	{
		id: "index",
		header: "#",
		cell: ({ row }) => {
			return <span>{row.index + 1}</span>;
		},
	},
	{
		id: "name",
		accessorKey: "name",
		header: "Navn",
	},
	{
		accessorKey: "points",
		header: "# Prikker",
	},
];

export default function StudentsWithPointsOverview() {
	const students = useQuery(api.users.students.queries.getAllWithPoints);

	const router = useRouter();

	const handleRowClick = useCallback(
		(row: Row<DataTableFeatures, StudentColumns>) => {
			if (row.original.id) {
				router.push(`/students/${row.original.id}`);
			}
		},
		[router],
	);

	return (
		<div className="overflow-clip rounded-md border">
			<DataTable columns={columns} data={students ?? NO_STUDENTS} onRowClick={handleRowClick} />
		</div>
	);
}
