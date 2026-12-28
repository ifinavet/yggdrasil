"use client";

import {
	type ColumnDef,
	flexRender,
	type Row,
	type RowData,
	tableFeatures,
	useTable,
} from "@tanstack/react-table";
import { Box } from "@workspace/ui/components/box";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { cn } from "@workspace/ui/lib/utils";
import type { ReactNode } from "react";
import { isRowClick } from "./row-click";

const features = tableFeatures({});

export type DataTableFeatures = typeof features;

export type DataTableStyles = {
	readonly container?: string;
	readonly table?: string;
	readonly header?: string;
	readonly head?: string;
	readonly row?: string;
	readonly emptyCell?: string;
};

export default function BaseDataTable<TData extends RowData>({
	columns,
	data,
	emptyMessage,
	styles = {},
	onRowClick,
}: Readonly<{
	columns: ColumnDef<DataTableFeatures, TData>[];
	data: TData[];
	emptyMessage: ReactNode;
	styles?: DataTableStyles;
	onRowClick?: (row: Row<DataTableFeatures, TData>) => void;
}>) {
	const table = useTable({
		features,
		data,
		columns,
	});

	const rows = table.getRowModel().rows;
	const clickRow = (row: Row<DataTableFeatures, TData>) => onRowClick && (() => onRowClick(row));

	return (
		<Box tone="plain" className={cn("overflow-clip", styles.container)}>
			<Table className={styles.table}>
				<TableHeader className={styles.header}>
					{table.getHeaderGroups().map((headerGroup) => (
						<TableRow key={headerGroup.id}>
							{headerGroup.headers.map((header) => (
								<TableHead key={header.id} className={styles.head}>
									{header.isPlaceholder
										? null
										: flexRender(header.column.columnDef.header, header.getContext())}
								</TableHead>
							))}
						</TableRow>
					))}
				</TableHeader>
				<TableBody>
					{rows.length ? (
						rows.map((row) => {
							const onClick = clickRow(row);
							return (
								<TableRow
									key={row.id}
									className={cn(onClick && "cursor-pointer", styles.row)}
									onClick={
										onClick
											? (event) => {
													if (isRowClick(event.currentTarget, event.target as Element)) onClick();
												}
											: undefined
									}
								>
									{row.getAllCells().map((cell) => (
										<TableCell key={cell.id}>
											{flexRender(cell.column.columnDef.cell, cell.getContext())}
										</TableCell>
									))}
								</TableRow>
							);
						})
					) : (
						<TableRow>
							<TableCell colSpan={columns.length} className={cn("text-center", styles.emptyCell)}>
								{emptyMessage}
							</TableCell>
						</TableRow>
					)}
				</TableBody>
			</Table>
		</Box>
	);
}
