import { api } from "@workspace/backend/convex/api";
import { Button } from "@workspace/ui/components/button";
import {
	Carousel,
	CarouselContent,
	CarouselItem,
	CarouselNext,
	CarouselPrevious,
} from "@workspace/ui/components/carousel";
import { cn } from "@workspace/ui/lib/utils";
import { fetchQuery } from "convex/nextjs";
import { cacheLife } from "next/cache";
import Link from "next/link";
import NoMoreEventsEventCard from "../events/no-more-events-event-card";
import EventCard from "../events/upcoming-event-card";

export default async function EventsCarousel({ className }: Readonly<{ className?: string }>) {
	"use cache";
	cacheLife({
		stale: 300,
		revalidate: 60 * 60,
		expire: 60 * 60 * 48,
	});

	const upcomingEvents = await fetchQuery(api.events.queries.getUpcoming, { n: 3 });

	return (
		<div className={cn(className, "grid justify-center gap-4")}>
			<Carousel className="mx-6 w-full max-w-64 sm:max-w-80 md:max-w-96">
				<CarouselContent>
					{upcomingEvents.length > 0 ? (
						upcomingEvents.map((event) => (
							<CarouselItem key={event._id}>
								<div className="p-1">
									<EventCard event={event} />
								</div>
							</CarouselItem>
						))
					) : (
						<CarouselItem>
							<div className="p-1">
								<NoMoreEventsEventCard />
							</div>
						</CarouselItem>
					)}
				</CarouselContent>
				<CarouselPrevious />
				<CarouselNext />
			</Carousel>
			<Button
				asChild
				className="bg-go hover:bg-go-strong mx-8 py-6 font-semibold text-primary-foreground md:mx-16"
			>
				<Link href={"/events"}>Se alle arrangementer</Link>
			</Button>
		</div>
	);
}
