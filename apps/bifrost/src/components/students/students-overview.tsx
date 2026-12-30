"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { api } from "@workspace/backend/convex/api";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { usePaginatedQuery } from "convex/react";
import { useState } from "react";
import type { DataTableFeatures } from "@/components/common/tables/data-table";
import { StudentTable } from "./student-table";

type StudentColumns = {
	id: string;
	name: string;
	status: "Aktiv" | "Låst" | "Ikke registrert";
	program: string;
	year: number;
};

const statusColors = {
	"Ikke registrert": "bg-warning-surface text-warning-surface-foreground",
	Aktiv: "bg-success-surface text-success-surface-foreground",
	Låst: "bg-danger-surface text-danger-surface-foreground",
} as const;

const columns: ColumnDef<DataTableFeatures, StudentColumns>[] = [
	{
		id: "status",
		header: "Status",
		cell: ({ row }) => {
			const status = row.original.status;
			const color = statusColors[status] || "bg-muted text-muted-foreground";
			return (
				<span className={`rounded-full px-2 py-1 text-xs font-medium ${color}`}>{status}</span>
			);
		},
	},
	{
		accessorKey: "program",
		header: "Studieprogram",
	},
	{
		accessorKey: "year",
		header: "År",
	},
];

export default function StudentsOverview() {
	const [search, setSearch] = useState("");

	const {
		results: students,
		status,
		loadMore,
	} = usePaginatedQuery(
		api.users.students.queries.getAllPaged,
		{ search },
		{ initialNumItems: 25 },
	);

	const data = students.map((student) => ({
		id: student._id,
		name: student.name,
		status: student.status,
		program: student.studyProgram,
		year: student.year,
	})) as StudentColumns[];

	return (
		<div className="flex flex-col gap-4">
			<div className="space-y-2">
				<Label htmlFor="search">Søk etter student</Label>
				<Input
					type="text"
					id="search"
					value={search}
					onChange={(e) => setSearch(e.target.value)}
					placeholder="eks. Ola nordmann..."
					className="max-w-[80ch]"
				/>
			</div>
			<StudentTable columns={columns} data={status === "LoadingFirstPage" ? undefined : data} />
			<Button
				onClick={() => loadMore(25)}
				disabled={status !== "CanLoadMore"}
				className="w-fit self-center"
			>
				Last inn flere studenter
			</Button>
		</div>
	);
}
