import { auth } from "@workspace/auth/server";
import { api } from "@workspace/backend/convex/api";
import { Heading } from "@workspace/ui/components/title";
import { preloadQuery } from "convex/nextjs";
import FavoriteResources from "@/components/home/favorited-resources";
import UpcomingEventsOverview from "@/components/home/upcomming-events-overview";
import { WELCOME_MESSAGES } from "@/constants/welcome-messages";

export default async function Page() {
	const { userId, redirectToSignIn } = await auth();

	if (!userId) return redirectToSignIn();

	const preloadedEvents = await preloadQuery(api.events.queries.getLatest, { n: 7 });

	return (
		<div className="flex max-h-full flex-col gap-4 overflow-clip">
			<Heading as="h3" size="3xl" underline>
				{WELCOME_MESSAGES[new Date().getDay()]}
			</Heading>

			<div className="grid max-h-full max-w-[1500px] grid-cols-1 gap-6 overflow-clip lg:grid-cols-2 xl:grid-cols-3">
				<div>
					<Heading as="h3" className="mb-2">
						Kommende arrangementer
					</Heading>
					<UpcomingEventsOverview preloadedEvents={preloadedEvents} />
				</div>

				<div>
					<Heading as="h3" className="mb-2">
						Nyttige ressurser
					</Heading>
					<FavoriteResources />
				</div>
			</div>
		</div>
	);
}
