"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { api } from "@workspace/backend/convex/api";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { LIST_HEAD } from "@/components/common/table-classes";
import BaseDataTable, { type DataTableFeatures } from "@/components/common/tables/data-table";

export const TABLE_STYLES = {
	container: "overflow-x-auto rounded-lg border bg-card",
	head: `${LIST_HEAD} whitespace-nowrap`,
	row: "hover:bg-muted/50 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2.5",
	emptyCell: "py-10",
};

type Interest = FunctionReturnType<typeof api.semesterPlanning.interest.queries.list>[number];

const interestColumns: ColumnDef<DataTableFeatures, Interest>[] = [
	{
		header: "Bedrift",
		cell: ({ row: { original } }) =>
			original.companyId ? (
				<Link href={`/companies/${original.companyId}`} className="font-medium hover:underline">
					{original.companyName}
				</Link>
			) : (
				<span className="font-medium">{original.companyName}</span>
			),
	},
	{
		header: "E-post",
		cell: ({ row: { original } }) => (
			<a href={`mailto:${original.email}`} className="break-all hover:underline">
				{original.email}
			</a>
		),
	},
];

export function InterestTable() {
	const interested = useQuery(api.semesterPlanning.interest.queries.list);
	if (!interested?.length) return null;
	return (
		<section aria-labelledby="interest-heading">
			<h2 id="interest-heading" className="mb-3 text-xl font-semibold">
				Interesse
			</h2>
			<BaseDataTable
				columns={interestColumns}
				data={interested}
				emptyMessage={null}
				styles={{
					...TABLE_STYLES,
					row: "hover:bg-muted/50 [&>td]:px-3 [&>td]:py-2.5 [&>td]:whitespace-normal",
				}}
			/>
		</section>
	);
}
