"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation } from "convex/react";
import { usePostHog } from "posthog-js/react";
import { toast } from "sonner";

export default function Unregister({
	eventId,
	registrationId,
}: Readonly<{
	eventId: Id<"events">;
	registrationId: Id<"registrations">;
}>) {
	const posthog = usePostHog();

	const unregister = useMutation(api.events.registrations.mutations.unregister);
	const undoableDelete = useUndoableDelete();
	const onUnregister = () =>
		undoableDelete("Du er meldt av arrangementet", () => unregister({ id: registrationId }))
			.then((removed) =>
				posthog.capture("midgard-student_unregister", {
					unregistration_type: "Regular unregistration",
					eventId: removed.eventId,
					registrationId: removed.registrationId,
					status: removed.status,
				}),
			)
			.catch((error) => {
				toast.error("Oi! Noe gikk galt! Prøv igjen senere");
				posthog.captureException(error, {
					site: "midgard",
					error_name: "midgard-student_unregister_error",
					eventId,
					registrationId,
				});
			});

	return (
		<ConfirmButton
			align="start"
			trigger={
				<Button type="button" variant="destructive">
					Meld meg av
				</Button>
			}
			title="Melde deg av?"
			description="Hvis du melder deg av og andre står på venteliste, mister du plassen din og havner på venteliste hvis du melder deg på igjen. NB! Melder du deg av under 24 timer før arrangementet, får du en prikk."
			confirmLabel="Meld meg av"
			cancelLabel="Behold plassen"
			isDestructive
			onConfirm={onUnregister}
		/>
	);
}
