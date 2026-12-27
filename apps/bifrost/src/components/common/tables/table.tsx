"use client";

import type { ColumnDef, Row, RowData } from "@tanstack/react-table";
import BaseDataTable, { type DataTableFeatures } from "@/components/common/tables/data-table";

export function DataTable<TData extends RowData>({
	className,
	columns,
	data,
	onRowClick,
	empty_message = "Ingen data funnet.",
}: Readonly<{
	className?: string;
	columns: ColumnDef<DataTableFeatures, TData>[];
	data: TData[];
	empty_message?: string;
	onRowClick?: (row: Row<DataTableFeatures, TData>) => void;
}>) {
	return (
		<BaseDataTable
			columns={columns}
			data={data}
			emptyMessage={empty_message}
			onRowClick={onRowClick}
			styles={{
				table: className,
				header: "bg-accent font-bold",
				head: "font-bold",
				row: "hover:bg-muted/50",
			}}
		/>
	);
}
