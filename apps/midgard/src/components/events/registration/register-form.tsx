"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { useMutation } from "convex/react";
import { usePostHog } from "posthog-js/react";
import { toast } from "sonner";
import type { PublishedEvent } from "@/utils/published-event";
import CalendarLinks from "./calendar-links";
import { NotesField } from "./notes-field";
import { RegistrationBox } from "./registration-box";

export default function RegisterForm({
	event,
	className,
	waitlist,
}: Readonly<{
	className?: string;
	event: PublishedEvent;
	waitlist: boolean;
}>) {
	const postHog = usePostHog();

	const signUp = useMutation(api.events.registrations.mutations.register);
	const form = useForm({ defaultValues: { notes: "" } });
	const hasDraft = useSelector(form.store, (state) => !state.isDefaultValue);

	const register = async () => {
		const status = await signUp({ note: form.state.values.notes, eventId: event._id });
		if (status === "waitlist") {
			toast.warning(
				waitlist
					? "Du står nå på ventelisten og vil få en epost dersom det skulle bli en ledig plass til deg"
					: "Her gikk det unna! Du står nå på ventelisten og vil få en epost dersom det skulle bli en ledig plass til deg",
			);
		} else if (status === "registered") {
			toast.success("Du er påmeldt! Legg det i kalenderen så du ikke glemmer det.", {
				duration: 15_000,
				description: <CalendarLinks event={event} source="registration-toast" />,
			});
		}
		postHog.capture("midgard-student_register", {
			eventId: event._id,
			status: status,
		});
		form.reset();
	};

	return (
		<RegistrationBox
			buttonLabel={waitlist ? "Det er fullt! Meld deg på venteliste" : "Meld deg på"}
			buttonClassName={className}
			title="Meld meg på"
			description={
				<>
					Meld deg på arrangementet! Har du allergier eller andre ting vi bør vite om, kan du skrive
					det inn her.{" "}
					<span className="font-bold">
						NB! Dersom du melder deg på sent, eller blir flyttet fra ventelisten sent, er det ikke
						sikkert at vi kan ta hensyn til allergier.
					</span>
				</>
			}
			confirmLabel={waitlist ? "Meld meg på ventelisten!" : "Meld meg på!"}
			draftNote={
				hasDraft ? "Du er ikke påmeldt ennå. Vi har tatt vare på det du skrev." : undefined
			}
			failureMessage="Oops! Noe gikk galt! Prøv igjen senere."
			onOpen={() =>
				postHog.capture("midgard-student_register_clicked", {
					eventId: event._id,
					logged_in: true,
					waitlist: waitlist,
				})
			}
			onSubmit={register}
		>
			<form.Field name="notes">{(field) => <NotesField field={field} />}</form.Field>
		</RegistrationBox>
	);
}
