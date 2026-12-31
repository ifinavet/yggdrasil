"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { Box } from "@workspace/ui/components/box";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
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
			<LoadingRegion label="Laster historikk">
				<ListSkeleton rows={3} />
			</LoadingRegion>
		);
	} else if (history.length === 0) {
		body = (
			<Box as="p" className="p-4 text-muted-foreground">
				Ingen historikk er registrert ennå.
			</Box>
		);
	} else {
		body = (
			<Box as="ol" isDivided>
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
