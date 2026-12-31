"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { useAction, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

export function FeedbackManualSend({ eventId }: Readonly<{ eventId: Id<"events"> }>) {
	const registrants = useQuery(api.feedback.manualSend.eligibility.listRegistrants, { eventId });
	const send = useAction(api.feedback.manualSend.send.send);
	const [selectedUserId, setSelectedUserId] = useState<Id<"users">>();
	const [sending, setSending] = useState(false);
	const sendSelectedFeedback = async () => {
		if (!selectedUserId) return;
		setSending(true);
		try {
			const name = await send({ eventId, userId: selectedUserId });
			toast.success(`Sendte skjema til ${name}`);
			setSelectedUserId(undefined);
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke sende skjema"));
		} finally {
			setSending(false);
		}
	};
	return (
		<div className="flex flex-col items-start gap-3">
			<SearchSelect
				aria-label="Deltaker"
				className="w-full"
				items={registrants?.map(({ userId, name, email }) => ({
					id: userId,
					label: name,
					description: email,
				}))}
				value={selectedUserId ?? null}
				onChange={(userId) => setSelectedUserId(userId ? (userId as Id<"users">) : undefined)}
				placeholder="Velg en deltaker..."
				searchPlaceholder="Søk etter deltaker"
				emptyText="Fant ingen deltakere."
			/>
			<Button disabled={!selectedUserId || sending} onClick={() => void sendSelectedFeedback()}>
				Send skjema
			</Button>
		</div>
	);
}
