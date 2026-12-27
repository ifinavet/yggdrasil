"use client";

import { useForm, useStore } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { ACCESS_RIGHTS } from "@workspace/shared/constants";
import { boardTermEnd } from "@workspace/shared/organization/term";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { useMutation } from "convex/react";
import { useId } from "react";
import { toast } from "sonner";
import InternalMemberSelect from "@/components/common/forms/internal-member-select";
import {
	type BoardMemberFormValues,
	boardMemberSchema,
} from "@/constants/schemas/boardmember-form-schema";
import { EntryForm } from "../entry-form";
import { groupNames, isBoardMember, type Member } from "../internals/members";
import { TextField } from "../internals/text-field";

const EMPTY: Omit<BoardMemberFormValues, "termEndsOn"> = {
	userId: "",
	position: "",
	group: "",
	positionEmail: "",
	role: "admin",
};

export function AddBoardMember({
	members,
	onClose,
	className,
}: Readonly<{ members: readonly Member[]; onClose: () => void; className?: string }>) {
	const memberLabelId = useId();
	const roleId = useId();
	const saveBoardMember = useMutation(api.users.organization.mutations.upsertBoardMember);
	const active = members.filter((member) => !member.pending);
	const boardUserIds = new Set<string>(active.filter(isBoardMember).map(({ userId }) => userId));

	const form = useForm({
		defaultValues: { ...EMPTY, termEndsOn: boardTermEnd(Date.now()) },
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
					description: convexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});
	const isSubmitting = useStore(form.store, (state) => state.isSubmitting);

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
					{(field) => {
						const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
						return (
							<Field data-invalid={isInvalid} className="gap-2">
								<FieldLabel id={memberLabelId}>Medlem</FieldLabel>
								<InternalMemberSelect
									labelId={memberLabelId}
									value={field.state.value}
									onChange={field.handleChange}
									exclude={boardUserIds}
									invalid={isInvalid}
									className="sm:w-full"
								/>
								{isInvalid && <FieldError errors={field.state.meta.errors} />}
							</Field>
						);
					}}
				</form.Field>
				<form.Field name="position">
					{(field) => <TextField field={field} label="Verv" placeholder="f.eks. Leder" />}
				</form.Field>
				<form.Field name="group">
					{(field) => (
						<TextField
							field={field}
							label="Gruppe"
							suggestions={groupNames(members)}
							placeholder="f.eks. Webgruppen"
						/>
					)}
				</form.Field>
				<form.Field name="positionEmail">
					{(field) => (
						<TextField
							field={field}
							label="Verv-e-post (valgfri)"
							type="email"
							placeholder="f.eks. leder@ifinavet.no"
						/>
					)}
				</form.Field>
				<form.Field name="termEndsOn">
					{(field) => <TextField field={field} label="Verv til" type="date" />}
				</form.Field>
				<form.Field name="role">
					{(field) => (
						<Field className="gap-2">
							<FieldLabel htmlFor={roleId}>Tilgangsrolle</FieldLabel>
							<Select
								value={field.state.value}
								onValueChange={(role) => field.handleChange(role as (typeof ACCESS_RIGHTS)[number])}
							>
								<SelectTrigger id={roleId} className="w-full capitalize">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{ACCESS_RIGHTS.map((accessRight) => (
										<SelectItem key={accessRight} value={accessRight} className="capitalize">
											{accessRight}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Field>
					)}
				</form.Field>
			</div>
		</EntryForm>
	);
}
