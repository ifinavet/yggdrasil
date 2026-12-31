"use client";

import { getHuginUrl } from "@workspace/shared/constants/hugin-url";
import { buildOfferPath } from "@workspace/shared/semester/application";
import { formatDay } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { copyText } from "@workspace/ui/lib/copy-text";
import { cn } from "@workspace/ui/lib/utils";
import { Copy, Link2, Mail } from "lucide-react";

export function buildOfferUrl(token: string): string {
	return `${getHuginUrl()}${buildOfferPath(token)}`;
}

export type OfferEmail = { to: string; subject: string; body: string };

export function buildOfferEmail({
	to,
	contactName,
	date,
	url,
}: Readonly<{
	to: string;
	contactName: string;
	date: string;
	url: string;
}>): OfferEmail {
	const day = formatDay(date, "long");
	const firstName = contactName.split(/\s+/)[0] ?? contactName;

	return {
		to,
		subject: `Tilbud om bedriftsarrangement ${day}`,
		body: `Hei ${firstName},\n\nTakk for søknaden om bedriftsarrangement hos Navet. Vi kan tilby dere ${day}.\n\nSe tilbudet og svar her:\n${url}\n\nDer kan dere godta datoen, be om en annen dato eller takke nei.\n\nVennlig hilsen\nNavet`,
	};
}

function copy(text: string, label: string) {
	copyText(text, `${label} er kopiert.`, "Kunne ikke kopiere. Marker teksten og kopier den selv.");
}

export function OfferLink({
	url,
	email,
	className,
}: Readonly<{ url: string; email: OfferEmail; className?: string }>) {
	const mailto = `mailto:${encodeURIComponent(email.to)}?subject=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}`;

	return (
		<div className={cn("grid gap-2", className)}>
			<div className="flex flex-wrap gap-2">
				<Button size="sm" variant="outline" onClick={() => copy(url, "Lenken")}>
					<Link2 /> Kopier lenke
				</Button>
				<Button size="sm" variant="outline" onClick={() => copy(email.body, "E-postteksten")}>
					<Copy /> Kopier e-posttekst
				</Button>
				<Button size="sm" asChild>
					<a href={mailto}>
						<Mail /> Åpne e-post
					</a>
				</Button>
			</div>
		</div>
	);
}
