"use client";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { MailCheck } from "lucide-react";
import { useState } from "react";
import { FormStatePanel } from "@/components/form-state-panel";

const copy = {
	title: "Sjekk e-posten",
	resend: "Send e-posten på nytt",
	resending: "Sender ...",
	resent: "Ny e-post er sendt.",
	failed: "Kunne ikke sende e-posten. Prøv igjen.",
} as const;

export function EmailCheckScreen({
	body,
	onResend,
}: Readonly<{ body: string; onResend: () => Promise<unknown> }>) {
	const [isPending, setIsPending] = useState(false);
	const [message, setMessage] = useState("");
	async function resend() {
		setIsPending(true);
		setMessage("");
		try {
			await onResend();
			setMessage(copy.resent);
		} catch (error) {
			setMessage(getConvexErrorMessage(error, copy.failed));
		} finally {
			setIsPending(false);
		}
	}
	return (
		<FormStatePanel
			icon={<MailCheck className="size-6" />}
			title={copy.title}
			body={body}
			action={
				<Button type="button" variant="outline" disabled={isPending} onClick={() => void resend()}>
					{isPending ? copy.resending : copy.resend}
				</Button>
			}
			quiet={<output aria-live="polite">{message}</output>}
		/>
	);
}
