"use client";

import { WEB_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { StatusCard } from "@workspace/ui/components/status-card";
import { AlertTriangle, Bug, Home, RefreshCw } from "lucide-react";
import Link from "next/link";
import posthog from "posthog-js";
import { useEffect } from "react";

interface ErrorProps {
	readonly error: Error & { digest?: string };
	readonly reset: () => void;
}

export default function ErrorPage({ error, reset }: Readonly<ErrorProps>) {
	useEffect(() => {
		posthog.captureException(error, { site: "bifrost" });
	}, [error]);

	return (
		<StatusCard
			icon={AlertTriangle}
			destructive
			title="500"
			description="Intern serverfeil"
			className="h-full"
		>
			<p className="text-lg text-muted-foreground">
				Beklager, det oppstod en uventet feil. Vi jobber med å løse problemet.
			</p>

			<Card className="bg-muted/50 text-left">
				<CardHeader>
					<CardTitle className="flex items-center gap-2 text-lg">
						<Bug className="h-5 w-5" />
						Utviklingsinformasjon
					</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3">
					<div>
						<p className="text-sm font-semibold">Feilmelding:</p>
						<p className="rounded border bg-background p-2 font-mono text-sm">
							{error.message || "Ukjent feil"}
						</p>
					</div>
					{error.stack && (
						<div>
							<p className="text-sm font-semibold">Stack trace:</p>
							<pre className="max-h-40 overflow-auto rounded border bg-background p-2 font-mono text-xs">
								{error.stack}
							</pre>
						</div>
					)}
					{error.digest && (
						<div>
							<p className="text-sm font-semibold">Feil-ID:</p>
							<p className="rounded border bg-background p-2 font-mono text-sm">{error.digest}</p>
						</div>
					)}
					<div>
						<p className="text-sm font-semibold">Feiltype:</p>
						<p className="text-sm">{error.name || "Error"}</p>
					</div>
				</CardContent>
			</Card>

			<div className="flex flex-col justify-center gap-3 sm:flex-row">
				<Button variant="default" onClick={reset} className="flex items-center gap-2">
					<RefreshCw className="h-4 w-4" />
					Prøv igjen
				</Button>
				<Button variant="outline" asChild className="flex items-center gap-2">
					<Link href="/">
						<Home className="h-4 w-4" />
						Tilbake til forsiden
					</Link>
				</Button>
			</div>

			<div className="border-t pt-4">
				<p className="text-sm text-muted-foreground">
					Hvis problemet vedvarer, vennligst{" "}
					<a href={`mailto:${WEB_CONTACT_EMAIL}`} className="text-primary hover:underline">
						kontakt webansvarlig
					</a>
					{error.digest && (
						<>
							{" "}
							og oppgi feil-ID:{" "}
							<code className="rounded bg-muted px-1 py-0.5 text-xs">{error.digest}</code>
						</>
					)}
				</p>
			</div>
		</StatusCard>
	);
}
