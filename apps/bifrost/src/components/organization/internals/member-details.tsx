"use client";

import { api } from "@workspace/backend/convex/api";
import { ACCESS_RIGHTS } from "@workspace/shared/constants";
import {
	type ContactField,
	contactSchemas,
	formatPhone,
} from "@workspace/shared/organization/contact";
import { isBoardMember } from "@workspace/shared/organization/position";
import { formatIsoDate } from "@workspace/shared/time";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation } from "convex/react";
import { LockKeyhole, Trash2 } from "lucide-react";
import { usePostHog } from "posthog-js/react";
import { useState } from "react";
import { toast } from "sonner";
import { boardMemberSchema } from "@/constants/schemas/boardmember-form-schema";
import { AddUioEmail } from "./add-uio-email";
import { GoogleMark, SlackMark } from "./brand-marks";
import { googleConnection, slackConnection } from "./connections";
import { DetailRow } from "./detail-row";
import { FieldEditor, type FieldEditorProps } from "./field-editor";
import { GroupEditor } from "./group-field";
import { MemberHistory } from "./member-history";
import {
	type ActiveMember,
	BOARD_SECTION,
	boardMemberFields,
	CONTACT_LABELS,
	type Member,
} from "./members";
import { PositionActions } from "./position-actions";

export type Viewer = Readonly<{ isAdmin: boolean; isSuperAdmin: boolean }>;

const CONTACT_INPUTS: Record<ContactField, FieldEditorProps["input"]> = {
	phone: { type: "tel", autoComplete: "off", placeholder: "412 34 567" },
	birthDate: { type: "date", autoComplete: "off" },
	privateEmail: { type: "email", autoComplete: "off", placeholder: "navn@eksempel.no" },
	cardNumber: { autoComplete: "off" },
};

function ContactRow({
	member,
	field,
	canEdit,
	value = member.contact[field],
	...row
}: Readonly<{
	member: Member;
	field: ContactField;
	canEdit: boolean;
	value?: string;
	href?: string;
	copy?: string;
	className?: string;
}>) {
	const save = useMutation(api.users.organization.contact.save);
	const saved = member.contact[field] ?? "";
	const label = CONTACT_LABELS[field];
	return (
		<DetailRow
			label={label}
			value={value}
			copy={value}
			{...row}
			renderEditor={
				canEdit
					? (close) => (
							<FieldEditor
								label={label}
								initialValue={field === "phone" ? formatPhone(saved) : saved}
								input={CONTACT_INPUTS[field]}
								validate={(input) =>
									input.trim() ? contactSchemas[field].safeParse(input).error?.issues[0] : undefined
								}
								onSave={(input) => save({ memberId: member._id, field, value: input })}
								onClose={close}
							/>
						)
					: undefined
			}
		/>
	);
}

function PositionRow({
	member,
	field,
	label,
	canEdit,
	input,
	...row
}: Readonly<{
	member: ActiveMember;
	field: "position" | "group" | "positionEmail" | "termEndsOn";
	label: string;
	canEdit: boolean;
	value?: string;
	muted?: boolean;
	href?: string;
	copy?: string;
}> &
	Pick<FieldEditorProps, "input">) {
	const saveBoardMember = useMutation(api.users.organization.mutations.upsertBoardMember);
	const saved = member[field] ?? "";
	const save = (next: string) =>
		saveBoardMember({ ...boardMemberFields(member), [field]: next.trim() });
	return (
		<DetailRow
			label={label}
			value={saved}
			{...row}
			renderEditor={
				canEdit
					? (close) =>
							field === "group" ? (
								<GroupEditor initialValue={saved} onSave={save} onClose={close} />
							) : (
								<FieldEditor
									label={label}
									initialValue={saved}
									input={input}
									validate={(next) =>
										boardMemberSchema.shape[field].safeParse(next).error?.issues[0]
									}
									onSave={save}
									onClose={close}
								/>
							)
					: undefined
			}
		/>
	);
}

function ManagementRows({
	member,
	isAdmin,
	isSuperAdmin,
}: Readonly<{ member: ActiveMember }> & Viewer) {
	const updateGroup = useMutation(api.users.organization.mutations.updateInternal);
	const updateRole = useMutation(api.auth.accessRights.upsertAccessRights);
	const { connections } = member;
	const onBoard = isBoardMember(member);
	const positionRow = { member, canEdit: isSuperAdmin };

	return (
		<>
			{isAdmin && onBoard && (
				<>
					<PositionRow {...positionRow} field="position" label="Verv" />
					{member.termStartsOn && (
						<DetailRow label="Verv fra" value={formatIsoDate(member.termStartsOn)} />
					)}
					<PositionRow
						{...positionRow}
						field="termEndsOn"
						label="Verv til"
						value={member.termEndsOn ? formatIsoDate(member.termEndsOn) : "Uten sluttdato"}
						muted={!member.termEndsOn}
						input={{ type: "date", autoComplete: "off" }}
					/>
				</>
			)}
			{isAdmin && !onBoard && (
				<DetailRow
					label="Gruppe"
					value={member.group}
					renderEditor={(close) => (
						<GroupEditor
							initialValue={member.group}
							clearLabel="Uten gruppe"
							onSave={(group) => updateGroup({ id: member._id, group })}
							onClose={close}
						/>
					)}
				/>
			)}
			{onBoard && (isSuperAdmin || member.group !== BOARD_SECTION) && (
				<PositionRow {...positionRow} field="group" label="Gruppe" />
			)}
			{isAdmin && (
				<>
					<DetailRow
						label="Tilgangsrolle"
						value={member.role ?? "Ingen"}
						icon={<LockKeyhole aria-hidden className="size-4 flex-none text-muted-foreground" />}
						className="capitalize"
						renderEditor={
							isSuperAdmin
								? (close) => (
										<FieldEditor
											label="Tilgangsrolle"
											initialValue={member.role ?? ""}
											choices={ACCESS_RIGHTS}
											choiceClassName="capitalize"
											onSave={(role) =>
												updateRole({
													userId: member.userId,
													role: role as (typeof ACCESS_RIGHTS)[number],
												})
											}
											onClose={close}
										/>
									)
								: undefined
						}
					/>
					{connections ? (
						<>
							<DetailRow
								label="Google Workspace"
								value={googleConnection(connections).text}
								muted={!googleConnection(connections).connected}
								icon={<GoogleMark aria-hidden className="size-4 flex-none" />}
							/>
							<DetailRow
								label="Slack"
								value={slackConnection(connections).text}
								muted={!slackConnection(connections).connected}
								icon={<SlackMark aria-hidden className="size-4 flex-none" />}
							/>
						</>
					) : (
						<p className="col-span-full py-3 text-sm text-pretty text-muted-foreground">
							Lagt til før Bifrost opprettet kontoer, så koblingene er ukjente.
						</p>
					)}
				</>
			)}
		</>
	);
}

function canEditContact(member: Member, isAdmin: boolean) {
	return isAdmin || (!member.pending && member.isSelf);
}

function canRemove(member: Member, { isAdmin, isSuperAdmin }: Viewer) {
	if (member.pending || !isAdmin || isBoardMember(member) || member.isSelf) return false;
	return isSuperAdmin || member.role === "internal" || !member.role;
}

function DetailList({
	member,
	viewer: { isAdmin, isSuperAdmin },
}: Readonly<{
	member: Member;
	viewer: Viewer;
}>) {
	const { contact } = member;
	const phone = contact.phone && formatPhone(contact.phone);
	const editable = { member, canEdit: canEditContact(member, isAdmin) };

	return (
		<dl className="grid grid-cols-1 px-4 pb-2 sm:grid-cols-2 sm:gap-x-8 xl:grid-cols-3">
			<ContactRow
				{...editable}
				field="phone"
				value={phone}
				copy={phone?.replaceAll(" ", "")}
				href={`tel:${contact.phone}`}
				className="text-lg tabular-nums"
			/>
			<ContactRow
				{...editable}
				field="birthDate"
				value={contact.birthDate && formatIsoDate(contact.birthDate)}
				className="tabular-nums"
			/>
			<DetailRow
				label="Navet-e-post"
				value={member.email}
				copy={member.email}
				href={`mailto:${member.email}`}
			/>
			{!member.pending && isBoardMember(member) && (member.positionEmail || isSuperAdmin) && (
				<PositionRow
					member={member}
					canEdit={isSuperAdmin}
					field="positionEmail"
					label="Verv-e-post"
					copy={member.positionEmail}
					href={`mailto:${member.positionEmail}`}
					input={{ type: "email", autoComplete: "off", placeholder: "leder@ifinavet.no" }}
				/>
			)}
			<ContactRow {...editable} field="privateEmail" href={`mailto:${contact.privateEmail}`} />
			<DetailRow
				label="UiO-e-post"
				value={member.uioEmail}
				copy={member.uioEmail}
				href={`mailto:${member.uioEmail}`}
				renderEditor={
					isAdmin && !member.pending && !member.uioEmail
						? (close) => <AddUioEmail internalId={member._id} onClose={close} />
						: undefined
				}
			/>
			<DetailRow label="Linje" value={member.studyProgram} copy={member.studyProgram} />
			<ContactRow {...editable} field="cardNumber" />
			{!member.pending && (
				<ManagementRows member={member} isAdmin={isAdmin} isSuperAdmin={isSuperAdmin} />
			)}
		</dl>
	);
}

export function MemberDetails({
	member,
	viewer,
}: Readonly<{
	member: Member;
	viewer: Viewer;
}>) {
	const [removing, setRemoving] = useState(false);
	const removeInternal = useMutation(api.users.organization.mutations.removeInternal);
	const undoableDelete = useUndoableDelete();
	const postHog = usePostHog();

	const remove = async () => {
		if (member.pending) return false;
		try {
			await undoableDelete(
				`${member.fullName} er fjernet. Google-kontoen suspenderes. Husk å deaktivere Slack-kontoen.`,
				() => removeInternal({ id: member._id }),
			);
			postHog.capture("delete-internal-member", { internalId: member._id });
			return true;
		} catch (error) {
			toast.error("Kunne ikke fjerne personen", {
				description: convexErrorMessage(error, "Prøv igjen om litt."),
			});
			postHog.capture("delete-internal-member-error", { error, internalId: member._id });
			return false;
		}
	};

	return (
		<>
			<DetailList member={member} viewer={viewer} />
			<div className="flex flex-wrap items-start justify-between gap-2 px-4 pb-4">
				{canEditContact(member, viewer.isAdmin) && (
					<MemberHistory
						member={member}
						canEditGroup={isBoardMember(member) ? viewer.isSuperAdmin : viewer.isAdmin}
					/>
				)}
				{viewer.isSuperAdmin && !member.pending && isBoardMember(member) && (
					<PositionActions member={member} />
				)}
				{canRemove(member, viewer) && (
					<Button
						variant="outline"
						className="h-10 text-destructive hover:text-destructive max-sm:w-full"
						onClick={() => setRemoving(true)}
					>
						<Trash2 aria-hidden />
						Fjern medlem
					</Button>
				)}
			</div>
			<ConfirmDialog
				open={removing}
				onOpenChange={setRemoving}
				title={`Fjerne ${member.fullName}?`}
				description="Google-kontoen blir suspendert og tilgangen til Bifrost fjernes. Slack-kontoen må du deaktivere selv etterpå. Personen kan legges til igjen fra «Tidligere medlemmer»."
				confirmLabel="Fjern"
				destructive
				onConfirm={remove}
			/>
		</>
	);
}
