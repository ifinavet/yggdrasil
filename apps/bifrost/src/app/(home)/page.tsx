import { auth } from "@workspace/auth/server";
import { api } from "@workspace/backend/convex/api";
import { preloadQuery } from "convex/nextjs";
import FavoriteResources from "@/components/home/favorited-resources";
import { HomeLayout } from "@/components/home/home-layout";
import UpcomingEventsOverview from "@/components/home/upcomming-events-overview";
import { WELCOME_MESSAGES } from "@/constants/welcome-messages";

export default async function Page() {
	const { userId, redirectToSignIn } = await auth();

	if (!userId) return redirectToSignIn();

	const preloadedEvents = await preloadQuery(api.events.queries.getLatest, { n: 7 });

	return (
		<HomeLayout
			title={WELCOME_MESSAGES[new Date().getDay()]}
			events={<UpcomingEventsOverview preloadedEvents={preloadedEvents} />}
			favorites={<FavoriteResources />}
		/>
	);
}
