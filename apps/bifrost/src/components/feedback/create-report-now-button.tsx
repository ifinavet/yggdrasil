"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { toast } from "sonner";

export function CreateReportNowButton({
	eventId,
	onClosed,
}: Readonly<{ eventId: Id<"events">; onClosed: () => void }>) {
	const close = useMutation(api.feedback.events.closeEventFeedback);
	const { isPending, run } = useAsyncAction(toast.error);

	const createReport = async () => {
		await run(
			() => close({ eventId }),
			() => {
				toast.success("Rapporten lages nå.");
				onClosed();
			},
			"Kunne ikke lage rapporten.",
		);
	};

	return (
		<ConfirmButton
			align="end"
			trigger={
				<Button variant="outline" disabled={isPending}>
					Lag rapport nå
				</Button>
			}
			title="Lage rapporten nå?"
			description="Skjemaet tar ikke imot flere svar, og påminnelsene som gjenstår sendes ikke. Rapporten blir klar til gjennomgang her før den sendes til bedriften."
			cancelLabel="Vent"
			confirmLabel="Lag rapport nå"
			disabled={isPending}
			onConfirm={createReport}
		/>
	);
}
