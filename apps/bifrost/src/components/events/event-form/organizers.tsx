"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { ORGANIZER_ROLE_LABELS, type OrganizerRole } from "@workspace/shared/constants";
import { Button } from "@workspace/ui/components/button";
import { type FormField, LabeledField } from "@workspace/ui/components/form-fields";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { useQuery } from "convex/react";
import { useMemo, useState } from "react";
import InternalMemberSelect from "@/components/common/forms/internal-member-select";
import BaseDataTable from "@/components/common/tables/data-table";
import { createColumns } from "./columns";

type Organizer = { userId: Id<"users">; role: OrganizerRole };

export default function Organizers({
	field,
}: Readonly<{
	field: FormField<Organizer[]>;
}>) {
	const internalMembers = useQuery(api.users.organization.queries.getAll);
	const [pendingMemberId, setPendingMemberId] = useState<Id<"users"> | null>(null);

	const [selectedOrganizerType, setSelectedOrganizerType] = useState<OrganizerRole>("medhjelper");

	const selectedOrganizers = useMemo(() => {
		if (!internalMembers) return [];

		return field.state.value.map((organizer) => ({
			id: organizer.userId,
			name:
				internalMembers.find((member) => member.userId === organizer.userId)?.fullName || "Ukjent",
			role: organizer.role,
		}));
	}, [internalMembers, field.state.value]);

	if (!internalMembers) return <div>Loading members...</div>;

	const handleRoleChange = (userId: Id<"users">, newRole: OrganizerRole) => {
		const currentOrganizers = field.state.value;
		const updatedOrganizers = currentOrganizers.map((organizer) =>
			organizer.userId === userId ? { ...organizer, role: newRole } : organizer,
		);
		field.handleChange(updatedOrganizers);
	};

	const handleDeleteOrganizer = (organizerId: string) => {
		const currentOrganizers = field.state.value;
		const updatedOrganizers = currentOrganizers.filter(
			(organizer) => organizer.userId !== organizerId,
		);
		field.handleChange(updatedOrganizers);
	};

	const columns = createColumns(handleRoleChange, handleDeleteOrganizer);

	return (
		<LabeledField field={field} label="Ansvarlige">
			{(control) => (
				<div className="flex flex-col gap-4">
					<div className="flex flex-col gap-4 sm:flex-row">
						<InternalMemberSelect
							{...control}
							value={pendingMemberId}
							onChange={setPendingMemberId}
						/>
						<OptionSelect
							value={selectedOrganizerType}
							onChange={setSelectedOrganizerType}
							options={Object.keys(ORGANIZER_ROLE_LABELS) as OrganizerRole[]}
							optionLabel={(role) => ORGANIZER_ROLE_LABELS[role]}
							aria-label="Ansvarlig type"
							className="sm:w-[180px]"
						/>
						<Button
							type="button"
							onClick={() => {
								if (!pendingMemberId) return;

								const isAlreadyAdded = field.state.value.some(
									(organizer) => organizer.userId === pendingMemberId,
								);
								if (!isAlreadyAdded) {
									field.handleChange([
										...field.state.value,
										{ userId: pendingMemberId, role: selectedOrganizerType },
									]);
								}

								setPendingMemberId(null);
								setSelectedOrganizerType("medhjelper");
							}}
						>
							Legg til ansvarlig
						</Button>
					</div>
					<BaseDataTable
						columns={columns}
						data={selectedOrganizers}
						emptyMessage="Ingen ansvarlige er lagt til."
						styles={{ container: "rounded-md border", emptyCell: "h-24" }}
					/>
				</div>
			)}
		</LabeledField>
	);
}
