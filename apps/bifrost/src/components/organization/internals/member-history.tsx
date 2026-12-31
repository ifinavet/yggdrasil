"use client";

import { api } from "@workspace/backend/convex/api";
import { ACCESS_RIGHT_LABELS, type AccessRight } from "@workspace/shared/constants";
import { CONTACT_FIELDS, formatPhone } from "@workspace/shared/organization/contact";
import { MEMBER_FIELDS, type MemberField } from "@workspace/shared/organization/history";
import { NO_POSITION } from "@workspace/shared/organization/position";
import { DATE_PATTERNS, formatDay, formatOsloDate } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { NewValue, OldValue } from "@workspace/ui/components/change-card";
import { LoadingRegion, TextSkeleton } from "@workspace/ui/components/loading-skeletons";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronDown, History, Undo2 } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { MEMBER_LABELS, type Member } from "./members";

type HistoryProps = Readonly<{ member: Member; canEditGroup: boolean }>;
type Change = FunctionReturnType<typeof api.users.organization.contact.history>[number];

const EMPTY_LABELS: Partial<Record<MemberField, string>> = {
	group: "Uten gruppe",
	termEndsOn: "Uten sluttdato",
	role: "Ingen",
	semesterPlanAccess: "Nei",
};

function formatValue(field: MemberField, value: string | undefined) {
	if (!value) return EMPTY_LABELS[field] ?? "Mangler";
	if (field === "phone") return formatPhone(value);
	if (field === "semesterPlanAccess") return "Ja";
	if (field === "role") return ACCESS_RIGHT_LABELS[value as AccessRight];
	return field === "birthDate" || field === "termEndsOn" ? formatDay(value, "numeric") : value;
}

function groupChangesByTime(changes: readonly Change[]) {
	const changesByTime = new Map<number, Change[]>();
	for (const change of changes) {
		changesByTime.set(change.changedAt, [...(changesByTime.get(change.changedAt) ?? []), change]);
	}
	return [...changesByTime].map(([changedAt, parts]) => ({
		changedAt,
		changedBy: parts[0]?.changedBy,
		parts: [...parts].sort(
			(a, b) => MEMBER_FIELDS.indexOf(a.field) - MEMBER_FIELDS.indexOf(b.field),
		),
	}));
}

export function MemberHistory(props: HistoryProps) {
	const [open, setOpen] = useState(false);
	const listId = useId();
	return (
		<div className={cn(open && "w-full")}>
			<Button
				variant="ghost"
				className="-ml-3 h-10 text-muted-foreground"
				aria-expanded={open}
				aria-controls={listId}
				onClick={() => setOpen(!open)}
			>
				<History aria-hidden />
				Endringer
				<ChevronDown aria-hidden className={cn(open && "rotate-180")} />
			</Button>
			<div id={listId} hidden={!open}>
				{open && <ChangeList {...props} />}
			</div>
		</div>
	);
}

function ChangeText({ field, before, after }: Readonly<Change>) {
	if (field === "joined") return <p>{MEMBER_LABELS.joined}</p>;
	if (field === "position" && before === NO_POSITION) return <p>Fikk vervet {after}</p>;
	if (field === "position" && after === NO_POSITION) return <p>Er ikke lenger {before}</p>;
	return (
		<p>
			{MEMBER_LABELS[field]}:{" "}
			<OldValue className={cn(field === "role" && "capitalize")}>
				{formatValue(field, before)}
			</OldValue>{" "}
			<NewValue className={cn(field === "role" && "capitalize")}>
				{formatValue(field, after)}
			</NewValue>
		</p>
	);
}

function ChangeList({ member, canEditGroup }: HistoryProps) {
	const changes = useQuery(api.users.organization.contact.history, { memberId: member._id });
	const saveContact = useMutation(api.users.organization.contact.save);
	const saveGroup = useMutation(api.users.organization.mutations.updateInternal);

	if (!changes) {
		return (
			<LoadingRegion label="Laster endringer">
				<TextSkeleton className="py-3" />
			</LoadingRegion>
		);
	}

	const buildRestoration = ({ field, before = "" }: Change) => {
		const contactField = CONTACT_FIELDS.find((name) => name === field);
		if (contactField)
			return () => saveContact({ memberId: member._id, field: contactField, value: before });
		if (field === "group" && canEditGroup && !member.pending)
			return () => saveGroup({ id: member._id, group: before });
	};

	const restoreField = (field: MemberField, save: () => Promise<unknown>) =>
		save().then(
			() => toast.success(`${MEMBER_LABELS[field]} er hentet tilbake`),
			(error) =>
				toast.error("Kunne ikke hente tilbake", {
					description: getConvexErrorMessage(error, "Prøv igjen om litt."),
				}),
		);

	return (
		<ul className="divide-y">
			{groupChangesByTime(changes).map(({ changedAt, changedBy, parts }) => {
				const [change] = parts;
				const save = parts.length === 1 && change ? buildRestoration(change) : undefined;
				const date = formatOsloDate(changedAt, DATE_PATTERNS.shortDateWithYear);
				return (
					<li key={changedAt} className="flex min-h-14 items-center gap-1 py-2">
						<div className="min-w-0 flex-1 text-sm wrap-anywhere">
							{parts.map((part) => (
								<ChangeText key={part.field} {...part} />
							))}
							<p className="text-xs text-muted-foreground">
								{changedBy ? `${changedBy}, ${date}` : date}
							</p>
						</div>
						{save && change && (
							<ActionButton
								hint="Hent tilbake"
								variant="ghost"
								size="icon-lg"
								className="text-muted-foreground"
								aria-label={`Hent tilbake ${MEMBER_LABELS[change.field].toLowerCase()} ${formatValue(change.field, change.before)}`}
								onClick={() => void restoreField(change.field, save)}
							>
								<Undo2 aria-hidden />
							</ActionButton>
						)}
					</li>
				);
			})}
		</ul>
	);
}
