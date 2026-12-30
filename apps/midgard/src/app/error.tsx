"use client";

import { Button } from "@workspace/ui/components/button";
import { AlertTriangle, RefreshCcw } from "lucide-react";
import posthog from "posthog-js";
import { useEffect, useMemo } from "react";
import StatusPage from "@/components/common/status-page";

function getErrorMessage(error: unknown): string {
	if (!error) return "Ukjent feil.";
	if (typeof error === "string") return error;
	if (error instanceof Error) return error.message || "Ukjent feil.";
	try {
		return JSON.stringify(error);
	} catch {
		return "Ukjent feil.";
	}
}

export default function GlobalError({
	error,
	reset,
}: Readonly<{
	readonly error: unknown;
	readonly reset: () => void;
}>) {
	useEffect(() => {
		posthog.captureException(error, { site: "midgard" });
	}, [error]);

	const message = useMemo(() => getErrorMessage(error), [error]);

	return (
		<StatusPage
			code={500}
			title="Oisann! Noe gikk galt på serveren."
			description="Det oppstod en intern feil. Prøv igjen om litt, eller gå tilbake til forsiden. Hvis problemet vedvarer, kontakt oss gjerne."
			details={
				<div className="mx-auto mb-8 max-w-xl text-left">
					<div className="mb-2 inline-flex items-center gap-2 text-sm font-medium text-foreground">
						<AlertTriangle className="size-4 text-destructive" />
						Feildetaljer
					</div>
					<pre className="overflow-x-auto rounded-md border bg-muted/40 p-3 text-left font-mono text-xs leading-relaxed text-muted-foreground">
						{message}
					</pre>
				</div>
			}
			action={
				<Button variant="outline" onClick={() => reset()}>
					<RefreshCcw className="mr-2 size-4" />
					Prøv igjen
				</Button>
			}
			hints={[
				["Hva skjedde?", "En intern serverfeil oppstod under lasting av siden."],
				["Prøv på nytt", "Last siden på nytt, eller kom tilbake senere."],
			]}
			mailLabel="Send oss en mail!"
		/>
	);
}
