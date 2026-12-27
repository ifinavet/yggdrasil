"use client";

import { api } from "@workspace/backend/convex/api";
import { ACCESS_RIGHTS } from "@workspace/shared/constants";
import {
	type ContactField,
	contactSchemas,
	formatBirthDate,
	formatPhone,
} from "@workspace/shared/organization/contact";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
} from "@workspace/ui/components/sheet";
import { useIsMobile } from "@workspace/ui/hooks/use-mobile";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import { LockKeyhole, Trash2 } from "lucide-react";
import { usePostHog } from "posthog-js/react";
import { useState } from "react";
import { toast } from "sonner";
import { boardMemberSchema } from "@/constants/schemas/boardmember-form-schema";
import { AddUioEmail } from "./add-uio-email";
import { GoogleMark, SlackMark } from "./brand-marks";
import { googleConnection, slackConnection } from "./connections";
import { ContactHistory } from "./contact-history";
import { DetailRow } from "./detail-row";
import { FieldEditor, type FieldEditorProps } from "./field-editor";
import { MemberAvatar } from "./member-avatar";
import {
	type ActiveMember,
	BOARD_SECTION,
	boardMemberFields,
	CONTACT_LABELS,
	isBoardMember,
	type Member,
	memberTitle,
	PENDING_TEXT,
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
	suggestions,
	input,
	...row
}: Readonly<{
	member: ActiveMember;
	field: "position" | "group" | "positionEmail";
	label: string;
	canEdit: boolean;
	href?: string;
	copy?: string;
}> &
	Pick<FieldEditorProps, "suggestions" | "input">) {
	const save = useMutation(api.users.organization.mutations.upsertBoardMember);
	const value = member[field] ?? "";
	return (
		<DetailRow
			label={label}
			value={value}
			{...row}
			renderEditor={
				canEdit
					? (close) => (
							<FieldEditor
								label={label}
								initialValue={value}
								suggestions={suggestions}
								input={input}
								validate={(next) => boardMemberSchema.shape[field].safeParse(next).error?.issues[0]}
								onSave={(next) => save({ ...boardMemberFields(member), [field]: next.trim() })}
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
	groups,
}: Readonly<{ member: ActiveMember; groups: readonly string[] }> & Viewer) {
	const updateGroup = useMutation(api.users.organization.mutations.updateInternal);
	const updateRole = useMutation(api.auth.accessRights.upsertAccessRights);
	const { connections } = member;
	const onBoard = isBoardMember(member);
	const positionRow = { member, canEdit: isSuperAdmin };

	return (
		<>
			{isAdmin && onBoard && <PositionRow {...positionRow} field="position" label="Verv" />}
			{isAdmin && !onBoard && (
				<DetailRow
					label="Gruppe"
					value={member.group}
					renderEditor={(close) => (
						<FieldEditor
							label="Gruppe"
							initialValue={member.group}
							suggestions={groups}
							onSave={(group) => updateGroup({ id: member._id, group: group.trim() })}
							onClose={close}
						/>
					)}
				/>
			)}
			{onBoard && (isSuperAdmin || member.group !== BOARD_SECTION) && (
				<PositionRow {...positionRow} field="group" label="Gruppe" suggestions={groups} />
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
						<p className="py-3 text-sm text-pretty text-muted-foreground">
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

function MemberDetails({
	member,
	viewer: { isAdmin, isSuperAdmin },
	groups,
}: Readonly<{
	member: Member;
	viewer: Viewer;
	groups: readonly string[];
}>) {
	const { contact } = member;
	const phone = contact.phone && formatPhone(contact.phone);
	const editable = { member, canEdit: canEditContact(member, isAdmin) };

	return (
		<dl className="px-4">
			<ContactRow
				{...editable}
				field="phone"
				value={phone}
				copy={phone?.replaceAll(" ", "")}
				href={`tel:${contact.phone}`}
				className="text-lg tabular-nums sm:text-base"
			/>
			<ContactRow
				{...editable}
				field="birthDate"
				value={contact.birthDate && formatBirthDate(contact.birthDate)}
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
				<ManagementRows
					member={member}
					isAdmin={isAdmin}
					isSuperAdmin={isSuperAdmin}
					groups={groups}
				/>
			)}
		</dl>
	);
}

export function MemberSheet({
	member,
	open,
	onClose,
	viewer,
	groups,
}: Readonly<{
	member: Member | undefined;
	open: boolean;
	onClose: () => void;
	viewer: Viewer;
	groups: readonly string[];
}>) {
	const isMobile = useIsMobile();
	const [removing, setRemoving] = useState(false);
	const removeInternal = useMutation(api.users.organization.mutations.removeInternal);
	const undoableDelete = useUndoableDelete();
	const postHog = usePostHog();

	if (!member) return null;

	const onBoard = !member.pending && isBoardMember(member);

	const remove = async () => {
		if (member.pending) return false;
		try {
			await undoableDelete(
				`${member.fullName} er fjernet. Google-kontoen suspenderes. Husk å deaktivere Slack-kontoen.`,
				() => removeInternal({ id: member._id }),
			);
			postHog.capture("delete-internal-member", { internalId: member._id });
			onClose();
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
			<Sheet open={open} onOpenChange={(next) => !next && onClose()}>
				<SheetContent
					side={isMobile ? "bottom" : "right"}
					closeLabel="Lukk"
					className={cn(
						"ph-no-capture gap-0",
						isMobile ? "max-h-[88dvh] rounded-t-2xl" : "sm:max-w-md",
					)}
					onEscapeKeyDown={(event) => {
						if ((event.target as Element).closest("[data-field-editor]")) event.preventDefault();
					}}
				>
					<SheetHeader className="flex-row items-center gap-3 border-b pr-14">
						<MemberAvatar member={member} className="size-12 text-base" />
						<div className="min-w-0">
							<SheetTitle className="text-lg leading-tight wrap-anywhere">
								{member.fullName}
							</SheetTitle>
							<SheetDescription>
								{memberTitle(member)}
								{member.pending && `, ${PENDING_TEXT.toLowerCase()}`}
							</SheetDescription>
						</div>
					</SheetHeader>
					<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
						<MemberDetails key={member._id} member={member} viewer={viewer} groups={groups} />
						{canEditContact(member, viewer.isAdmin) && (
							<ContactHistory key={`changes-${member._id}`} memberId={member._id} />
						)}
					</div>
					{viewer.isSuperAdmin && onBoard && (
						<SheetFooter className="border-t pb-[max(1rem,env(safe-area-inset-bottom))]">
							<PositionActions key={member._id} member={member} onDone={onClose} />
						</SheetFooter>
					)}
					{canRemove(member, viewer) && (
						<SheetFooter className="border-t pb-[max(1rem,env(safe-area-inset-bottom))]">
							<Button
								variant="outline"
								className="h-10 text-destructive hover:text-destructive"
								onClick={() => setRemoving(true)}
							>
								<Trash2 aria-hidden />
								Fjern medlem
							</Button>
						</SheetFooter>
					)}
				</SheetContent>
			</Sheet>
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
