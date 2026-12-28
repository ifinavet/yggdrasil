"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { Id } from "@workspace/backend/convex/dataModel";
import { ORGANIZER_ROLE_LABELS, type OrganizerRole } from "@workspace/shared/constants";
import { Button } from "@workspace/ui/components/button";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { Trash2 } from "lucide-react";
import type { DataTableFeatures } from "@/components/common/tables/data-table";

export type Organizer = {
	id: Id<"users">;
	name: string;
	role: OrganizerRole;
};

export const createColumns = (
	onRoleChange: (userId: Id<"users">, newRole: OrganizerRole) => void,
	onDelete: (userId: Id<"users">) => void,
): ColumnDef<DataTableFeatures, Organizer>[] => [
	{
		accessorKey: "name",
		header: "Navn",
	},
	{
		id: "role",
		accessorKey: "role",
		header: "Rolle",
		cell: ({ row }) => {
			return (
				<OptionSelect
					value={row.original.role}
					onChange={(role) => onRoleChange(row.original.id, role)}
					options={Object.keys(ORGANIZER_ROLE_LABELS) as OrganizerRole[]}
					optionLabel={(role) => ORGANIZER_ROLE_LABELS[role]}
					placeholder="Ansvarlig type"
					className="w-[180px]"
				/>
			);
		},
	},
	{
		id: "actions",
		cell: ({ row }) => {
			return (
				<div className="text-right">
					<Button
						variant="destructive"
						size="icon"
						onClick={() => onDelete(row.original.id)}
						title={`Fjern ${row.original.name} som arrangør`}
					>
						<Trash2 className="size-4" />
					</Button>
				</div>
			);
		},
	},
];
