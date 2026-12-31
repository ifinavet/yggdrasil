"use client";

import { api } from "@workspace/backend/convex/api";
import { EVENT_TEXT_PLACEHOLDER } from "@workspace/shared/events/checklist";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import EventForm from "@/components/events/event-form/event-form";
import { toEventMutationArgs } from "@/components/events/event-form/to-event-mutation-args";
import type { EventFormValues } from "@/constants/schemas/event-form-schema";
import { notifySave } from "@/lib/save-feedback";

export default function CreateEventForm() {
	const defaultValues: EventFormValues = {
		title: EVENT_TEXT_PLACEHOLDER,
		teaser: EVENT_TEXT_PLACEHOLDER,
		eventDate: new Date(new Date().setHours(16, 0, 0, 0)),
		registrationDate: new Date(new Date().setHours(12, 0, 0, 0)),
		description: EVENT_TEXT_PLACEHOLDER,
		foodItem: undefined,
		location: "",
		ageRestrictions: "",
		language: "Norsk",
		participantsLimit: 40,
		organizers: [],
		externalEvent: false,
		hostingCompany: {
			name: "",
			id: "",
		},
		externalUrl: "",
		productId: undefined,
	};

	const router = useRouter();
	const createEventMutation = useMutation(api.events.mutations.create);
	const handleSubmit = (values: EventFormValues, published: boolean) =>
		notifySave(createEventMutation(toEventMutationArgs(values, published)), {
			title: "Arrangementet ble opprettet!",
			description: "Arrangement opprettet",
			onSuccess: () => router.push("/events"),
		});

	const onDefaultSubmit = (values: EventFormValues) => handleSubmit(values, true);

	const onHiddenSubmit = (values: EventFormValues) => handleSubmit(values, false);

	return (
		<EventForm
			onDefaultSubmitAction={onDefaultSubmit}
			onSecondarySubmitAction={onHiddenSubmit}
			defaultValues={defaultValues}
			productRequired
		/>
	);
}
