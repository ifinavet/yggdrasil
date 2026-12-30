"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { useQuery } from "convex/react";
import type { DataTableFeatures } from "@/components/common/tables/data-table";
import { StudentTable } from "./student-table";

type StudentColumns = {
	id: Id<"students">;
	name: string;
	points: number;
};

const NO_STUDENTS: StudentColumns[] = [];

const columns: ColumnDef<DataTableFeatures, StudentColumns>[] = [
	{
		accessorKey: "points",
		header: "# Prikker",
	},
];

export default function StudentsWithPointsOverview() {
	const students = useQuery(api.users.students.queries.getAllWithPoints);

	return <StudentTable columns={columns} data={students ?? NO_STUDENTS} />;
}
