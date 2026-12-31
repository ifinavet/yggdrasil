"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { actionClass } from "@/components/common/action-class";
import type { PublishedEvent } from "@/utils/published-event";
import CalendarLinks from "./calendar-links";
import { NotesField } from "./notes-field";
import { RegistrationBox } from "./registration-box";
import Unregister from "./unregister";

export default function EditRegistration({
	registration,
	canUnregister,
	disabled,
	event,
}: Readonly<{
	registration: Doc<"registrations">;
	canUnregister: boolean;
	disabled: boolean;
	event: PublishedEvent;
}>) {
	const updateNote = useMutation(api.events.registrations.mutations.updateNote);
	const form = useForm({ defaultValues: { notes: registration.note ?? "" } });
	const hasDraft = useSelector(form.store, (state) => !state.isDefaultValue);

	const save = async () => {
		const { notes } = form.state.values;
		await updateNote({ id: registration._id, note: notes });
		toast("Din endring ble lagret", {
			description: formatOsloDate(Date.now(), DATE_PATTERNS.weekdayDateTime),
			position: "top-center",
		});
		form.reset({ notes });
	};

	return (
		<RegistrationBox
			buttonLabel="Rediger din påmelding"
			buttonClassName={actionClass.edit}
			disabled={disabled}
			title="Rediger din påmelding"
			confirmLabel="Lagre endringer"
			draftNote={
				hasDraft ? "Endringen er ikke lagret ennå. Vi har tatt vare på det du skrev." : undefined
			}
			failureMessage="Oi! Det oppstod en feil! Prøv igjen senere"
			onSubmit={save}
		>
			<form.Field name="notes">{(field) => <NotesField field={field} />}</form.Field>
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div>
					<p className="mb-2 text-sm font-medium">Legg til i kalenderen:</p>
					<CalendarLinks event={event} source="edit-registration" />
				</div>
				{canUnregister && <Unregister registrationId={registration._id} eventId={event._id} />}
			</div>
		</RegistrationBox>
	);
}
