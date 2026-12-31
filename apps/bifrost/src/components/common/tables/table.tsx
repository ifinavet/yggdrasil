"use client";

import type { ColumnDef, Row, RowData } from "@tanstack/react-table";
import BaseDataTable, { type DataTableFeatures } from "@/components/common/tables/data-table";

export function DataTable<TData extends RowData>({
	columns,
	data,
	onRowClick,
	getRowId,
	emptyMessage = "Ingen data funnet.",
}: Readonly<{
	columns: ColumnDef<DataTableFeatures, TData>[];
	data: TData[] | undefined;
	emptyMessage?: string;
	onRowClick?: (row: Row<DataTableFeatures, TData>) => void;
	getRowId?: (row: TData) => string;
}>) {
	return (
		<BaseDataTable
			columns={columns}
			data={data}
			emptyMessage={emptyMessage}
			onRowClick={onRowClick}
			getRowId={getRowId}
			styles={{
				header: "bg-accent font-bold",
				head: "font-bold",
				row: "hover:bg-muted/50",
			}}
		/>
	);
}
