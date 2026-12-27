"use client";

import { api } from "@workspace/backend/convex/api";
import {
	type ContactField,
	formatBirthDate,
	formatPhone,
} from "@workspace/shared/organization/contact";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { convexErrorMessage } from "@workspace/shared/utils";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation, useQuery } from "convex/react";
import { ChevronDown, History, Undo2 } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { CONTACT_LABELS, type Member } from "./members";

type HistoryProps = Readonly<{ memberId: Member["_id"] }>;

function formatContact(field: ContactField, value: string | undefined) {
	if (!value) return "Mangler";
	if (field === "phone") return formatPhone(value);
	return field === "birthDate" ? formatBirthDate(value) : value;
}

export function ContactHistory({ memberId }: HistoryProps) {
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
				{open && <ChangeList memberId={memberId} />}
			</div>
		</div>
	);
}

function ChangeList({ memberId }: HistoryProps) {
	const changes = useQuery(api.users.organization.contact.history, { memberId });
	const save = useMutation(api.users.organization.contact.save);

	if (!changes) return null;
	if (changes.length === 0) {
		return <p className="pb-2 text-sm text-muted-foreground">Ingen endringer ennå.</p>;
	}

	const restore = (field: ContactField, value = "") =>
		save({ memberId, field, value }).then(
			() => toast.success(`${CONTACT_LABELS[field]} er hentet tilbake`),
			(error) =>
				toast.error("Kunne ikke hente tilbake", {
					description: convexErrorMessage(error, "Prøv igjen om litt."),
				}),
		);

	return (
		<ul className="divide-y">
			{changes.map(({ field, before, after, changedBy, changedAt }) => (
				<li key={`${changedAt}-${field}`} className="flex items-center gap-1 py-2">
					<div className="min-w-0 flex-1 text-sm wrap-anywhere">
						<p>
							{CONTACT_LABELS[field]}:{" "}
							<del className="text-muted-foreground">{formatContact(field, before)}</del>{" "}
							<ins className="no-underline">{formatContact(field, after)}</ins>
						</p>
						<p className="text-xs text-muted-foreground">
							{changedBy}, {formatOsloDate(changedAt, DATE_PATTERNS.shortDateWithYear)}
						</p>
					</div>
					<ActionButton
						hint="Hent tilbake"
						variant="ghost"
						size="icon-lg"
						className="text-muted-foreground"
						aria-label={`Hent tilbake ${CONTACT_LABELS[field].toLowerCase()} ${formatContact(field, before)}`}
						onClick={() => restore(field, before)}
					>
						<Undo2 aria-hidden />
					</ActionButton>
				</li>
			))}
		</ul>
	);
}
