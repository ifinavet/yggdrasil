"use client";

import { api } from "@workspace/backend/convex/api";
import { Button } from "@workspace/ui/components/button";
import { useQuery } from "convex/react";
import { Building, ChartPie, FileText, Pencil, Users } from "lucide-react";
import Link from "next/link";
import { EventGuideHint } from "./guide";

export function EventNav({ identifier }: Readonly<{ identifier: string }>) {
	const links = useQuery(api.events.queries.getLinks, { identifier });

	return (
		<div className="flex flex-wrap items-center gap-4">
			<Button asChild variant="link" className="text-foreground">
				<Link href={`/events/${identifier}`}>
					<Pencil className="size-4" /> Rediger og administrer
				</Link>
			</Button>
			<EventGuideHint step="registrations">
				<Button asChild variant="link" className="text-foreground">
					<Link href={`/events/${identifier}/registrations`}>
						<Users className="size-4" /> Påmeldte
					</Link>
				</Button>
			</EventGuideHint>
			<EventGuideHint step="report">
				<Button asChild variant="link" className="text-foreground">
					<Link href={`/events/${identifier}/report`}>
						<ChartPie className="size-4" /> Rapport
					</Link>
				</Button>
			</EventGuideHint>
			{links?.applicationId && (
				<Button asChild variant="link" className="text-foreground">
					<Link href={`/semesterplan/soknad/${links.applicationId}`}>
						<FileText className="size-4" /> Søknad
					</Link>
				</Button>
			)}
			{links?.companyId && (
				<Button asChild variant="link" className="text-foreground">
					<Link href={`/companies/${links.companyId}`}>
						<Building className="size-4" /> Bedriftsprofil
					</Link>
				</Button>
			)}
		</div>
	);
}
