"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

export function CreateReportNowButton({ eventId }: Readonly<{ eventId: Id<"events"> }>) {
	const close = useMutation(api.feedback.events.closeEventFeedback);
	const [pending, setPending] = useState(false);

	const createReport = async () => {
		setPending(true);
		try {
			await close({ eventId });
			toast.success("Rapporten lages nå.");
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke lage rapporten."));
		} finally {
			setPending(false);
		}
	};

	return (
		<ConfirmButton
			align="start"
			trigger={
				<Button size="sm" variant="outline" className="self-start" disabled={pending}>
					Lag rapport nå
				</Button>
			}
			title="Lage rapporten nå?"
			description="Skjemaet tar ikke imot flere svar, og påminnelsene som gjenstår sendes ikke. Rapporten blir klar til gjennomgang her før den sendes til bedriften."
			cancelLabel="Vent"
			confirmLabel="Lag rapport nå"
			disabled={pending}
			onConfirm={createReport}
		/>
	);
}
