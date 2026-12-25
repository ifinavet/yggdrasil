"use client";

import type { ColumnDef, RowData } from "@tanstack/react-table";
import BaseDataTable, { type DataTableFeatures } from "@/components/common/tables/data-table";

export function PointsTable<TData extends RowData>({
	columns,
	data,
}: Readonly<{
	columns: ColumnDef<DataTableFeatures, TData>[];
	data: TData[];
}>) {
	return (
		<BaseDataTable
			columns={columns}
			data={data}
			emptyMessage="Ingen prikker funnet"
			styles={{ container: "overflow-clip rounded-md border" }}
		/>
	);
}
