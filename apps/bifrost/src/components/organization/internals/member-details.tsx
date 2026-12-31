"use client";

import { api } from "@workspace/backend/convex/api";
import { ACCESS_RIGHT_LABELS, ACCESS_RIGHTS, type AccessRight } from "@workspace/shared/constants";
import {
	CONTACT_LABELS,
	type ContactField,
	formatPhone,
} from "@workspace/shared/organization/contact";
import { isBoardMember } from "@workspace/shared/organization/position";
import { formatDay } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { DetailRow } from "@workspace/ui/components/detail-row";
import { FieldEditor, type FieldEditorProps } from "@workspace/ui/components/field-editor";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation } from "convex/react";
import { LockKeyhole, Trash2 } from "lucide-react";
import { usePostHog } from "posthog-js/react";
import { toast } from "sonner";
import { boardMemberSchema } from "@/constants/schemas/board-member-form-schema";
import { AddUioEmail } from "./add-uio-email";
import { GoogleMark, SlackMark } from "./brand-marks";
import { getGoogleConnection, getSlackConnection } from "./connections";
import { MemberHistory } from "./member-history";
import {
	type ActiveMember,
	BOARD_SECTION,
	buildBoardMemberFields,
	CONTACT_INPUTS,
	findContactIssue,
	type Member,
} from "./members";
import { NameEditor } from "./name-editor";
import { PositionActions } from "./position-actions";

export type Viewer = Readonly<{ isAdmin: boolean; isSuperAdmin: boolean }>;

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
	copyableText?: string;
	className?: string;
}>) {
	const save = useMutation(api.users.organization.contact.save);
	const saved = member.contact[field] ?? "";
	const label = CONTACT_LABELS[field];
	return (
		<DetailRow
			label={label}
			value={value}
			copyableText={value}
			{...row}
			renderEditor={
				canEdit
					? (close) => (
							<FieldEditor
								label={label}
								initialValue={field === "phone" ? formatPhone(saved) : saved}
								input={CONTACT_INPUTS[field]}
								validate={(input) => findContactIssue(field, input)}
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
	field: "position" | "group" | "termEndsOn";
	label: string;
	canEdit: boolean;
	value?: string;
	isMuted?: boolean;
}> &
	Pick<FieldEditorProps, "input">) {
	const saveBoardMember = useMutation(api.users.organization.mutations.upsertBoardMember);
	const saved = member[field] ?? "";
	const save = (next: string) =>
		saveBoardMember({ ...buildBoardMemberFields(member), [field]: next.trim() });
	return (
		<DetailRow
			label={label}
			value={saved}
			{...row}
			renderEditor={
				canEdit
					? (close) =>
							field !== "termEndsOn" ? (
								<NameEditor list={field} initialValue={saved} onSave={save} onClose={close} />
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
	const isOnBoard = isBoardMember(member);
	const positionRowProps = { member, canEdit: isSuperAdmin };

	return (
		<>
			{isAdmin && isOnBoard && (
				<>
					<PositionRow {...positionRowProps} field="position" label="Verv" />
					{member.termStartsOn && (
						<DetailRow label="Verv fra" value={formatDay(member.termStartsOn, "numeric")} />
					)}
					<PositionRow
						{...positionRowProps}
						field="termEndsOn"
						label="Verv til"
						value={member.termEndsOn ? formatDay(member.termEndsOn, "numeric") : "Uten sluttdato"}
						isMuted={!member.termEndsOn}
						input={{ type: "date", autoComplete: "off" }}
					/>
				</>
			)}
			{isAdmin && !isOnBoard && (
				<DetailRow
					label="Gruppe"
					value={member.group}
					renderEditor={(close) => (
						<NameEditor
							list="group"
							initialValue={member.group}
							clearLabel="Uten gruppe"
							onSave={(group) => updateGroup({ id: member._id, group })}
							onClose={close}
						/>
					)}
				/>
			)}
			{isOnBoard && (isSuperAdmin || member.group !== BOARD_SECTION) && (
				<PositionRow {...positionRowProps} field="group" label="Gruppe" />
			)}
			{isAdmin && (
				<>
					<DetailRow
						label="Tilgangsrolle"
						value={member.role ? ACCESS_RIGHT_LABELS[member.role] : "Ingen"}
						icon={<LockKeyhole aria-hidden className="size-4 flex-none text-muted-foreground" />}
						className="capitalize"
						renderEditor={
							isSuperAdmin
								? (close) => (
										<FieldEditor
											label="Tilgangsrolle"
											initialValue={member.role ?? ""}
											options={ACCESS_RIGHTS}
											optionLabel={(role) => ACCESS_RIGHT_LABELS[role as AccessRight]}
											optionClassName="capitalize"
											onSave={(role) =>
												updateRole({
													userId: member.userId,
													role: role as AccessRight,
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
								value={getGoogleConnection(connections).text}
								isMuted={!getGoogleConnection(connections).isConnected}
								icon={<GoogleMark aria-hidden className="size-4 flex-none" />}
							/>
							<DetailRow
								label="Slack"
								value={getSlackConnection(connections).text}
								isMuted={!getSlackConnection(connections).isConnected}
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
	const contactRowProps = { member, canEdit: canEditContact(member, isAdmin) };

	return (
		<dl className="grid grid-cols-1 px-4 pb-2 sm:grid-cols-2 sm:gap-x-8 xl:grid-cols-3">
			<ContactRow
				{...contactRowProps}
				field="phone"
				value={phone}
				copyableText={phone?.replaceAll(" ", "")}
				href={`tel:${contact.phone}`}
				className="text-lg tabular-nums"
			/>
			<ContactRow
				{...contactRowProps}
				field="birthDate"
				value={contact.birthDate && formatDay(contact.birthDate, "numeric")}
				className="tabular-nums"
			/>
			<DetailRow
				label="Navet-e-post"
				value={member.email}
				copyableText={member.email}
				href={`mailto:${member.email}`}
			/>
			{!member.pending && member.positionEmail && (
				<DetailRow
					label="Verv-e-post"
					value={member.positionEmail}
					copyableText={member.positionEmail}
					href={`mailto:${member.positionEmail}`}
				/>
			)}
			<ContactRow
				{...contactRowProps}
				field="privateEmail"
				href={`mailto:${contact.privateEmail}`}
			/>
			<DetailRow
				label="UiO-e-post"
				value={member.uioEmail}
				copyableText={member.uioEmail}
				href={`mailto:${member.uioEmail}`}
				renderEditor={
					isAdmin && !member.pending && !member.uioEmail
						? (close) => <AddUioEmail memberId={member._id} onClose={close} />
						: undefined
				}
			/>
			<DetailRow label="Linje" value={member.studyProgram} copyableText={member.studyProgram} />
			<ContactRow {...contactRowProps} field="cardNumber" />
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
	const removeMember = useMutation(api.users.organization.mutations.removeInternal);
	const undoableDelete = useUndoableDelete();
	const postHog = usePostHog();

	const remove = async () => {
		if (member.pending) return false;
		try {
			await undoableDelete(
				`${member.fullName} er fjernet. Google-kontoen suspenderes. Husk å deaktivere Slack-kontoen.`,
				() => removeMember({ id: member._id }),
			);
			postHog.capture("delete-internal-member", { internalId: member._id });
			return true;
		} catch (error) {
			toast.error("Kunne ikke fjerne personen", {
				description: getConvexErrorMessage(error, "Prøv igjen om litt."),
			});
			postHog.captureException(error, {
				site: "bifrost",
				error_name: "delete-internal-member-error",
				internalId: member._id,
			});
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
					<ConfirmButton
						trigger={
							<Button
								variant="outline"
								className="h-10 text-destructive hover:text-destructive max-sm:w-full"
							>
								<Trash2 aria-hidden />
								Fjern medlem
							</Button>
						}
						title={`Fjerne ${member.fullName}?`}
						description="Google-kontoen blir suspendert og tilgangen til Bifrost fjernes. Slack-kontoen må du deaktivere selv etterpå. Personen kan legges til igjen fra «Tidligere medlemmer»."
						confirmLabel="Fjern"
						isDestructive
						onConfirm={remove}
					/>
				)}
			</div>
		</>
	);
}
