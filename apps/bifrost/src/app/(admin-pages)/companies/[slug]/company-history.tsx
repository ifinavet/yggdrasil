"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { Box } from "@workspace/ui/components/box";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Heading } from "@workspace/ui/components/title";
import { useQuery } from "convex/react";
import Link from "next/link";
import type { ReactNode } from "react";

const dateTime = new Intl.DateTimeFormat("nb-NO", {
	dateStyle: "medium",
	timeStyle: "short",
	timeZone: "Europe/Oslo",
});

export function CompanyHistory({ companyId }: Readonly<{ companyId: Id<"companies"> }>) {
	const history = useQuery(api.companies.history.getHistory, { companyId });
	let body: ReactNode;

	if (history === undefined) {
		body = (
			<Box className="space-y-3 p-4">
				<Skeleton className="h-5 w-2/3" />
				<Skeleton className="h-5 w-1/2" />
				<Skeleton className="h-5 w-3/5" />
			</Box>
		);
	} else if (history.length === 0) {
		body = (
			<Box as="p" className="p-4 text-muted-foreground">
				Ingen historikk er registrert ennå.
			</Box>
		);
	} else {
		body = (
			<Box as="ol" divided>
				{history.map((item) => {
					const content = (
						<div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
							<div>
								<p className="font-medium">{item.label}</p>
								{item.detail && <p className="text-sm text-muted-foreground">{item.detail}</p>}
							</div>
							<time
								dateTime={new Date(item.at).toISOString()}
								className="shrink-0 text-sm text-muted-foreground tabular-nums"
							>
								{item.dateLabel ? `${item.dateLabel} · ` : ""}
								{dateTime.format(item.at)}
							</time>
						</div>
					);
					return (
						<li key={item.id} className="px-4">
							{item.href ? (
								<Link href={item.href} className="block hover:text-primary">
									{content}
								</Link>
							) : (
								content
							)}
						</li>
					);
				})}
			</Box>
		);
	}

	return (
		<section aria-labelledby="company-history-heading" className="mt-8">
			<Heading size="xl" id="company-history-heading" className="mb-3">
				Historikk
			</Heading>
			<p className="mb-3 text-sm text-muted-foreground">Viser inntil 200 registrerte hendelser.</p>
			{body}
		</section>
	);
}
