"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { Button } from "@workspace/ui/components/button";
import { Heading } from "@workspace/ui/components/title";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import { toast } from "sonner";
import { useHasPassed } from "@/hooks/use-has-passed";

export default function Register({
	registrationId,
	eventId,
	eventStart,
}: Readonly<{
	registrationId: Id<"registrations">;
	eventId: Id<"events">;
	eventStart: number;
}>) {
	const hasStarted = useHasPassed(eventStart);
	const router = useRouter();
	const posthog = usePostHog();

	const acceptRegistration = useMutation(
		api.events.registrations.mutations.acceptPendingRegistration,
	);
	const handleAccept = () =>
		acceptRegistration({ id: registrationId })
			.then(() => {
				toast.success("Registreringen er akseptert!");
				router.push(`/events/${eventId}`);
			})
			.catch(() => {
				toast.error(
					"Oi! Det oppsto en feil! Prøv igjen senere eller kontakt ansvarlige for arrangementet",
				);
			});

	const unregister = useMutation(api.events.registrations.mutations.unregister);
	const undoableDelete = useUndoableDelete();
	const handleUnregister = () =>
		undoableDelete("Du er meldt av arrangementet", () => unregister({ id: registrationId }))
			.then((removed) => {
				posthog.capture("midgard-student_unregister", {
					unregistration_type: "Waitlist unregistration",
					eventId: removed.eventId,
					registrationId: removed.registrationId,
					status: removed.status,
				});

				router.push(`/events/${eventId}`);
			})
			.catch(() => {
				toast.error(
					"Oi! Det oppsto en feil! Prøv igjen senere eller kontakt ansvarlige for arrangementet",
				);
			});

	if (hasStarted) {
		return (
			<p className="text-center">
				Arrangementet har startet, så du kan ikke lenger svare på tilbudet.
			</p>
		);
	}

	return (
		<div className="mx-auto flex w-3/4 flex-col gap-4">
			<Heading as="h3">Du har fått tilbud om plass til arrangementet</Heading>

			<p className="leading-7 not-first:mt-2">
				Du har fått muligheten til å delta på arrangementet. Hvis du godtar, vil du bli registrert
				som deltaker. Hvis du ikke ønsker å delta, kan du avregistrere deg.
			</p>

			<div className="flex gap-4">
				<Button onClick={() => void handleAccept()}>Godta tilbudet</Button>
				<Button onClick={() => void handleUnregister()} variant={"destructive"}>
					Avregistrer deg
				</Button>
			</div>
		</div>
	);
}
