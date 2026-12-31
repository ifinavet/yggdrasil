"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { ACCESS_RIGHT_LABELS, ACCESS_RIGHTS } from "@workspace/shared/constants";
import { isBoardMember } from "@workspace/shared/organization/position";
import { getBoardTermEnd } from "@workspace/shared/organization/term";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { LabeledField, SelectField, TextField } from "@workspace/ui/components/form-fields";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import InternalMemberSelect from "@/components/common/forms/internal-member-select";
import {
	type BoardMemberFormValues,
	boardMemberSchema,
} from "@/constants/schemas/boardmember-form-schema";
import { EntryForm } from "../entry-form";
import type { Member } from "../internals/members";
import { NameField } from "../internals/name-choice";

const EMPTY: Omit<BoardMemberFormValues, "termEndsOn"> = {
	userId: "",
	position: "",
	group: "",
	role: "admin",
};

export function AddBoardMember({
	members,
	onClose,
	className,
}: Readonly<{ members: readonly Member[]; onClose: () => void; className?: string }>) {
	const saveBoardMember = useMutation(api.users.organization.mutations.upsertBoardMember);
	const active = members.filter((member) => !member.pending);
	const boardUserIds = new Set<string>(
		active.filter((member) => isBoardMember(member)).map(({ userId }) => userId),
	);

	const form = useForm({
		defaultValues: { ...EMPTY, termEndsOn: getBoardTermEnd(Date.now()) },
		validators: { onSubmit: boardMemberSchema },
		onSubmit: async ({ value }) => {
			const member = active.find(({ userId }) => userId === value.userId);
			if (!member) return;
			try {
				await saveBoardMember({
					...boardMemberSchema.parse(value),
					id: member._id,
					userId: member.userId,
				});
				toast.success(`${member.fullName} er lagt til i styret`);
				onClose();
			} catch (error) {
				toast.error("Kunne ikke legge til styremedlemmet", {
					description: getConvexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});
	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);

	return (
		<EntryForm
			title="Nytt styremedlem"
			description="Personen må være medlem fra før."
			isSubmitting={isSubmitting}
			onSubmit={form.handleSubmit}
			onClose={onClose}
			className={className}
		>
			<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
				<form.Field name="userId">
					{(field) => (
						<LabeledField field={field} label="Medlem">
							{(control) => (
								<InternalMemberSelect
									{...control}
									value={field.state.value}
									onChange={field.handleChange}
									exclude={boardUserIds}
									className="sm:w-full"
								/>
							)}
						</LabeledField>
					)}
				</form.Field>
				<form.Field name="position">
					{(field) => <NameField list="position" field={field} />}
				</form.Field>
				<form.Field name="group">{(field) => <NameField list="group" field={field} />}</form.Field>
				<form.Field name="termEndsOn">
					{(field) => <TextField field={field} label="Verv til" type="date" />}
				</form.Field>
				<form.Field name="role">
					{(field) => (
						<SelectField
							field={field}
							label="Tilgangsrolle"
							options={ACCESS_RIGHTS}
							optionLabel={(role) => ACCESS_RIGHT_LABELS[role]}
							optionClassName="capitalize"
						/>
					)}
				</form.Field>
			</div>
		</EntryForm>
	);
}
