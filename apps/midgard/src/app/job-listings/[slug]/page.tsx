import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import ResponsiveCenterContainer from "@workspace/ui/components/responsive-center-container";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { Heading, Title } from "@workspace/ui/components/title";
import { cn } from "@workspace/ui/lib/utils";
import { fetchQuery } from "convex/nextjs";
import { BriefcaseBusiness, CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import { cache } from "react";
import { actionClass } from "@/components/common/action-class";
import { JsonLd } from "@/components/common/json-ld";
import { rethrowAsNotFound } from "@/lib/not-found-on-convex-error";
import { buildJobPostingJsonLd } from "@/lib/structured-data";

type JobListingParams = Readonly<{ params: Promise<{ slug: Id<"jobListings"> }> }>;

const fetchListingWithCompany = cache(async (listingId: Id<"jobListings">) => {
	const listing = await fetchQuery(api.jobListings.queries.getById, {
		id: listingId,
	}).catch(rethrowAsNotFound);
	const company = await fetchQuery(api.companies.queries.getById, {
		id: listing.company,
	});

	return { listing, company };
});

export async function generateMetadata({ params }: JobListingParams): Promise<Metadata> {
	const { slug: listingId } = await params;
	const { listing, company } = await fetchListingWithCompany(listingId);

	return {
		title: `${listing.title} hos ${company.name}`,
		description: listing.teaser,
		alternates: { canonical: `/job-listings/${listingId}` },
		openGraph: {
			images: company.imageUrl ? [{ url: company.imageUrl, alt: company.name }] : undefined,
		},
	};
}

export default async function JobListingPage({ params }: JobListingParams) {
	const { slug: listingId } = await params;
	const { listing, company } = await fetchListingWithCompany(listingId);

	return (
		<ResponsiveCenterContainer>
			<JsonLd data={buildJobPostingJsonLd({ listing, company })} />
			<Title>{listing.title}</Title>
			<div className="grid grid-cols-1 gap-6 md:grid-cols-5">
				<main className="gap-4 md:col-span-3">
					<div>
						<div className="grid h-fit grid-cols-2 items-center justify-between gap-4 rounded-xl bg-primary px-10 pt-6 pb-12 text-primary-foreground md:px-16 md:pt-8">
							<p className="flex items-center gap-2 font-semibold text-pretty md:text-lg">
								<CalendarDays className="size-8" />{" "}
								{formatOsloDate(listing.deadline, DATE_PATTERNS.weekdayDateTime)}
							</p>
							<p className="flex items-center gap-2 font-semibold md:text-lg">
								<BriefcaseBusiness className="size-8" /> {listing.type}
							</p>
						</div>
						<div className="-mt-8 mb-8 flex justify-center">
							<Button type="button" className={cn(actionClass.go, "px-4 md:w-3/4")} asChild>
								<a href={listing.applicationUrl} target="_blank" rel="noopener noreferrer">
									Søk her
								</a>
							</Button>
						</div>
					</div>
					<div className="flex flex-col gap-4 rounded-xl bg-muted px-10 py-8 md:px-12">
						<Heading as="h1" size="3xl" className="pb-2">
							{listing.teaser}
						</Heading>
						<SafeHtml html={listing.description} className="prose dark:prose-invert" />
					</div>
				</main>
				<aside className="flex flex-col gap-8 md:col-span-2">
					<div>
						<div className="relative aspect-square w-full">
							<div className="absolute top-0 left-0 h-1/2 w-full bg-transparent"></div>
							<div className="absolute bottom-0 left-0 h-1/2 w-full rounded-t-xl bg-muted"></div>
							<div className="border-logo-border bg-logo absolute inset-12 grid place-content-center rounded-full border-2 text-black">
								{company.imageUrl ? (
									<Image
										src={company.imageUrl}
										alt={company.name}
										width={200}
										height={200}
										className="p-4"
										loading="eager"
									/>
								) : (
									<p className="p-8 text-center text-xl font-semibold wrap-anywhere">
										{company.name}
									</p>
								)}
							</div>
						</div>
						<div className="rounded-b-xl bg-muted px-8 pb-8">
							<SafeHtml html={company.description} className="prose-lg dark:prose-invert" />
						</div>
					</div>
					<div className="grid grid-cols-1 gap-4">
						{listing.contacts.map((contact) => (
							<div key={contact.id} className="flex flex-wrap gap-4 rounded-xl bg-muted px-6 py-4">
								<div className="flex flex-col justify-between">
									<div>
										<p className="text-lg font-semibold">Har du spørsmål?</p>
										<p>Kontakt: {contact.name}</p>
									</div>
									{contact.email && (
										<Button variant="link" className="justify-start px-0" asChild>
											<a href={`mailto:${contact.email}`}>Send epost til {contact.email}</a>
										</Button>
									)}
									{contact.phone && (
										<Button variant="link" className="justify-start px-0" asChild>
											<a href={`tel:${contact.phone}`}>Ring {contact.phone}</a>
										</Button>
									)}
								</div>
							</div>
						))}
					</div>
				</aside>
			</div>
		</ResponsiveCenterContainer>
	);
}
