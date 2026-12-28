import { getAuthToken } from "@workspace/auth";
import { auth } from "@workspace/auth/server";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import ResponsiveCenterContainer from "@workspace/ui/components/responsive-center-container";
import { Title } from "@workspace/ui/components/title";
import { fetchQuery } from "convex/nextjs";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { notFoundOnConvexError } from "@/lib/not-found-on-convex-error";
import { withRedirect } from "@/utils/auth-redirect";
import Register from "./register";

type Props = Readonly<{
	params: Promise<{ slug: Id<"events">; slug1: Id<"registrations"> }>;
}>;

export default function RegistrationPage(props: Props) {
	return (
		<Suspense fallback={null}>
			<Registration {...props} />
		</Suspense>
	);
}

async function Registration({ params }: Props) {
	const { isAuthenticated } = await auth();
	const { slug: eventId, slug1: registrationId } = await params;

	const headerList = await headers();
	const pathname = headerList.get("x-pathname") || "/";

	if (!isAuthenticated) return redirect(withRedirect("/sign-in", pathname));

	const token = await getAuthToken();
	const event = await fetchQuery(
		api.events.queries.getEvent,
		{ identifier: eventId },
		{ token },
	).catch(notFoundOnConvexError);

	return (
		<ResponsiveCenterContainer>
			<Title>Det har blitt en ledig plass til deg!</Title>
			<h2 className="mb-4 scroll-m-20 pb-2 text-center text-3xl font-semibold tracking-tight first:mt-0">
				Arrangement: {event.title} den {formatOsloDate(event.eventStart, DATE_PATTERNS.weekdayDate)}
			</h2>

			<Suspense fallback={null}>
				<RegistrationStatusHandler
					registrationId={registrationId}
					eventId={eventId}
					eventStart={event.eventStart}
				/>
			</Suspense>
		</ResponsiveCenterContainer>
	);
}

async function RegistrationStatusHandler({
	registrationId,
	eventId,
	eventStart,
}: Readonly<{
	registrationId: Id<"registrations">;
	eventId: Id<"events">;
	eventStart: number;
}>) {
	const token = await getAuthToken();
	const registration = await fetchQuery(
		api.events.registrations.queries.getById,
		{ id: registrationId },
		{ token },
	).catch(notFoundOnConvexError);

	if (registration.status === "pending") {
		return <Register registrationId={registration._id} eventId={eventId} eventStart={eventStart} />;
	}

	if (registration.status === "registered") {
		return (
			<div className="text-center">
				<p>Du er allerede registrert</p>
			</div>
		);
	}

	return (
		<div className="text-center">
			<p>Du er på venteliste</p>
		</div>
	);
}
