"use client";

import { WEB_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { Box } from "@workspace/ui/components/box";

import { Button } from "@workspace/ui/components/button";
import ResponsiveCenterContainer from "@workspace/ui/components/responsive-center-container";
import { AlertTriangle, Home, RefreshCcw } from "lucide-react";
import Link from "next/link";
import posthog from "posthog-js";
import { useEffect, useMemo } from "react";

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
		<ResponsiveCenterContainer className="text-center">
			<div className="mx-auto w-full max-w-xl">
				<div className="mb-6 inline-flex items-center rounded-full border px-3 py-1 text-xs text-muted-foreground">
					<span className="mr-2 inline-flex h-2 w-2 rounded-full bg-destructive" /> Feil 500
				</div>

				<h1 className="mb-3 text-4xl font-bold tracking-tight sm:text-5xl">
					Oisann! Noe gikk galt på serveren.
				</h1>

				<p className="mb-6 text-balance text-muted-foreground">
					Det oppstod en intern feil. Prøv igjen om litt, eller gå tilbake til forsiden. Hvis
					problemet vedvarer, kontakt oss gjerne.
				</p>

				<div className="mx-auto mb-8 max-w-xl text-left">
					<div className="mb-2 inline-flex items-center gap-2 text-sm font-medium text-foreground">
						<AlertTriangle className="size-4 text-destructive" />
						Feildetaljer
					</div>
					<pre className="overflow-x-auto rounded-md border bg-muted/40 p-3 text-left font-mono text-xs leading-relaxed text-muted-foreground">
						{message}
					</pre>
				</div>

				<div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
					<Button asChild className="text-primary-foreground">
						<Link href="/">
							<Home className="mr-2 size-4" />
							Gå til forsiden
						</Link>
					</Button>

					<Button variant="outline" onClick={() => reset()}>
						<RefreshCcw className="mr-2 size-4" />
						Prøv igjen
					</Button>
				</div>

				<div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-3">
					<Box tone="plain" className="p-4 text-left">
						<h3 className="mb-1 font-semibold">Hva skjedde?</h3>
						<p className="text-sm text-muted-foreground">
							En intern serverfeil oppstod under lasting av siden.
						</p>
					</Box>
					<Box tone="plain" className="p-4 text-left">
						<h3 className="mb-1 font-semibold">Prøv på nytt</h3>
						<p className="text-sm text-muted-foreground">
							Last siden på nytt, eller kom tilbake senere.
						</p>
					</Box>
					<Box tone="plain" className="p-4 text-left">
						<h3 className="mb-1 font-semibold">Kontakt oss</h3>
						<p className="text-sm text-muted-foreground">
							Trenger du hjelp? Ta kontakt med support hvis problemet vedvarer.
						</p>
						<a
							className="text-sm text-muted-foreground italic"
							href={`mailto:${WEB_CONTACT_EMAIL}`}
						>
							Send oss en mail!
						</a>
					</Box>
				</div>
			</div>
		</ResponsiveCenterContainer>
	);
}
