"use client";

import type { ColumnDef, Row } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { useCallback, useMemo } from "react";
import type { DataTableFeatures } from "@/components/common/tables/data-table";
import { DataTable } from "../common/tables/table";

const renderRowNumber = ({ row }: { row: { index: number } }) => <span>{row.index + 1}</span>;

export function StudentTable<T extends { id: string; name: string }>({
	columns,
	data,
}: Readonly<{ columns: ColumnDef<DataTableFeatures, T>[]; data: T[] | undefined }>) {
	const router = useRouter();

	const numbered = useMemo<ColumnDef<DataTableFeatures, T>[]>(
		() => [
			{ id: "index", header: "#", cell: renderRowNumber },
			{ id: "name", accessorFn: (student) => student.name, header: "Navn" },
			...columns,
		],
		[columns],
	);

	const openStudent = useCallback(
		(row: Row<DataTableFeatures, T>) => {
			if (row.original.id) router.push(`/students/${row.original.id}`);
		},
		[router],
	);

	return <DataTable columns={numbered} data={data} onRowClick={openStudent} />;
}
