import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { BIFROST_LOCAL_URL, BIFROST_URL } from "@workspace/shared/constants";
import { isLocalConvexUrl } from "@workspace/shared/local";
import { Button } from "@workspace/ui/components/button";
import ResponsiveCenterContainer from "@workspace/ui/components/responsive-center-container";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { Title } from "@workspace/ui/components/title";
import { fetchQuery, preloadedQueryResult, preloadQuery } from "convex/nextjs";
import type { Metadata } from "next";
import Image from "next/image";
import { cache, Suspense } from "react";
import ContainerCard from "@/components/cards/container-card";
import LargeUserCard from "@/components/cards/large-user";
import { JsonLd } from "@/components/common/json-ld";
import { EventMetadata } from "@/components/events/event-metadata";
import TwoColumnsLoading from "@/components/loaders/two-columns-loading";
import { notFoundOnConvexError } from "@/lib/not-found-on-convex-error";
import { eventPath } from "@/lib/sitemap";
import { eventJsonLd } from "@/lib/structured-data";

const bifrostOrigin = isLocalConvexUrl(process.env.NEXT_PUBLIC_CONVEX_URL)
	? BIFROST_LOCAL_URL
	: BIFROST_URL;

const loadAuthToken = cache(getAuthToken);

const preloadEvent = cache(async (identifier: string) => {
	const token = await loadAuthToken();
	return preloadQuery(api.events.queries.getEvent, { identifier }, { token });
});

export async function generateMetadata({
	params,
}: Readonly<{
	params: Promise<{ slug: string }>;
}>): Promise<Metadata> {
	const { slug: identifier } = await params;

	const event = await preloadEvent(identifier)
		.then(preloadedQueryResult)
		.catch(() => null);

	if (!event) return {};

	return {
		openGraph: {
			images: event.hostingCompanyLogoUrl
				? [
						{
							url: event.hostingCompanyLogoUrl,
							secureUrl: event.hostingCompanyLogoUrl,
							type: "image/*",
							alt: event.hostingCompanyName,
						},
					]
				: [],
		},
		title: event.title,
		description: event.teaser,
		alternates: { canonical: eventPath(event) },
	};
}

type Props = Readonly<{
	params: Promise<{ slug: string }>;
}>;

export default function EventPage(props: Props) {
	return (
		<Suspense
			fallback={
				<ResponsiveCenterContainer>
					<TwoColumnsLoading />
				</ResponsiveCenterContainer>
			}
		>
			<Event {...props} />
		</Suspense>
	);
}

async function Event({ params }: Props) {
	const { slug: identifier } = await params;

	const token = await loadAuthToken();
	const [hasAdminAccess, preloadedEvent, preloadedRegistrationSummary] = await Promise.all([
		fetchQuery(
			api.auth.accessRights.checkRights,
			{ right: ["internal", "editor", "admin", "super-admin"] },
			{ token },
		),
		preloadEvent(identifier).catch(notFoundOnConvexError),
		preloadQuery(
			api.events.registrations.queries.getEventRegistrationSummary,
			{ eventIdentifier: identifier },
			{ token },
		).catch(notFoundOnConvexError),
	]);
	const event = preloadedQueryResult(preloadedEvent);

	return (
		<ResponsiveCenterContainer>
			<JsonLd data={eventJsonLd(event)} />
			<Title>{event.title}</Title>
			<div className="grid grid-cols-1 gap-6 md:grid-cols-5">
				<main className="gap-4 md:col-span-3">
					<EventMetadata
						preloadedEvent={preloadedEvent}
						preloadedRegistrationSummary={preloadedRegistrationSummary}
					/>
					<ContainerCard>
						<h1 className="scroll-m-20 text-balance pb-2 font-bold text-3xl tracking-normal">
							{event.teaser}
						</h1>
						<SafeHtml html={event.description} className="prose dark:prose-invert" />
					</ContainerCard>
				</main>
				<aside className="flex flex-col gap-8 md:col-span-2">
					<div>
						<div className="relative aspect-square w-full">
							<div className="absolute top-0 left-0 h-1/2 w-full bg-transparent"></div>
							<div className="absolute bottom-0 left-0 h-1/2 w-full rounded-t-xl bg-zinc-100 dark:bg-zinc-800"></div>
							<div className="absolute inset-12 grid place-content-center rounded-full border-2 border-neutral-300 bg-white dark:bg-white/90">
								{event.hostingCompanyLogoUrl && (
									<Image
										src={event.hostingCompanyLogoUrl}
										alt={event.hostingCompanyName}
										fill
										sizes="(min-width: 768px) 24rem, 100vw"
										className="object-contain p-10 sm:p-18 md:p-10 lg:p-16"
										loading="eager"
									/>
								)}
							</div>
						</div>
						<div className="rounded-b-xl bg-zinc-100 px-8 pb-8 dark:bg-zinc-800">
							<SafeHtml
								html={event.hostingCompanyDescription}
								className="prose-lg dark:prose-invert"
							/>
						</div>
					</div>
					<div className="grid grid-cols-1 gap-4">
						{event.organizers
							.sort((a, b) => {
								if (a.role === "hovedansvarlig" && b.role !== "hovedansvarlig") return -1;
								if (a.role !== "hovedansvarlig" && b.role === "hovedansvarlig") return 1;
								return 0;
							})
							.map((organizer) =>
								organizer.role === "hovedansvarlig" ? (
									<LargeUserCard
										title="Hovedansvarlig"
										key={organizer.id}
										fullName={organizer.name}
										imageUrl={organizer.imageUrl}
										email={organizer.email}
									/>
								) : (
									<div
										key={organizer.id}
										className="flex flex-wrap items-center gap-4 rounded-xl bg-zinc-100 px-6 py-4 dark:bg-zinc-800"
									>
										<Image
											src={organizer.imageUrl}
											alt={organizer.name}
											width={64}
											height={64}
											className="aspect-square max-h-16 max-w-16 rounded-full"
											loading="lazy"
										/>
										<div className="flex flex-col justify-between">
											<div>
												<p className="font-semibold text-lg">Medhjelper</p>
												<p>{organizer.name}</p>
											</div>
											<Button
												asChild
												className="text-primary-foreground dark:bg-primary-light dark:text-primary"
											>
												<a href={`mailto:${organizer.email}`} rel="noopener" target="_blank">
													Ta kontakt
												</a>
											</Button>
										</div>
									</div>
								),
							)}
					</div>
					{hasAdminAccess && (
						<Button
							variant={"outline"}
							type="button"
							className="h-18 rounded-xl border-primary font-semibold text-lg text-primary dark:text-primary-foreground"
							asChild
						>
							<a
								href={`${bifrostOrigin}/events/${event.slug ?? event._id}/registrations`}
								rel="nofollow noopener noreferrer external"
								target="_blank"
							>
								Administrer arrangementet
							</a>
						</Button>
					)}
				</aside>
			</div>
		</ResponsiveCenterContainer>
	);
}
