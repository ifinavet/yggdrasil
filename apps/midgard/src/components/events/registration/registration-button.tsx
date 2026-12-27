"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { POINT_LIMIT, totalPoints } from "@workspace/shared/constants";
import { Button } from "@workspace/ui/components/button";
import { useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import { withRedirect } from "@/utils/auth-redirect";
import type { PublishedEvent } from "@/utils/published-event";
import EditRegistration from "./edit-registration";
import RegisterForm from "./register-form";
import type { EventRegistrationSummary } from "./registration-summary";

export default function RegistrationButton({
	registrationSummary,
	availableSpots,
	canUnregister,
	editingClosed,
	event,
}: Readonly<{
	registrationSummary: EventRegistrationSummary;
	availableSpots: number;
	canUnregister: boolean;
	editingClosed: boolean;
	event: PublishedEvent;
}>) {
	const path = usePathname();
	const postHog = usePostHog();

	const { isAuthenticated } = useConvexAuth();
	const currentUsersPoints = useQuery(
		api.points.queries.getCurrentStudentsPoints,
		isAuthenticated ? undefined : "skip",
	);
	const numberOfPoints = totalPoints(currentUsersPoints ?? []);

	const { ownRegistration } = registrationSummary;

	if (!isAuthenticated) {
		return (
			<Button
				type="button"
				className="w-3/4 rounded-xl bg-zinc-800 py-8 text-center text-lg text-balance whitespace-normal text-primary-foreground hover:cursor-pointer hover:bg-zinc-700"
				asChild
			>
				<Link
					href={withRedirect("/sign-in", path)}
					onClick={() =>
						postHog.capture("midgard-student_register_clicked", {
							eventId: event._id,
							logged_in: false,
						})
					}
				>
					Logg inn og meld deg på
				</Link>
			</Button>
		);
	}

	if (numberOfPoints >= POINT_LIMIT && !ownRegistration) {
		return (
			<Button
				asChild
				className="h-auto w-3/4 rounded-xl bg-amber-600 py-8 text-lg text-balance whitespace-normal text-primary-foreground hover:cursor-pointer hover:bg-amber-700"
			>
				<Link href="/profile#prikker">For mange prikker til å kunne melde deg på.</Link>
			</Button>
		);
	}

	if (!ownRegistration) {
		return (
			<RegisterForm
				event={event}
				className={`w-3/4 rounded-xl bg-emerald-600 px-6 py-8 text-center text-lg font-semibold text-balance whitespace-normal text-primary-foreground hover:cursor-pointer hover:bg-emerald-700 md:w-1/2`}
				waitlist={availableSpots <= 0 || registrationSummary.waitlistCount > 0}
			/>
		);
	}

	if (ownRegistration.status === "pending") {
		return (
			<Button
				asChild
				className="w-3/4 rounded-xl bg-emerald-600 px-6 py-8 text-center text-lg font-semibold text-balance whitespace-normal text-primary-foreground hover:bg-emerald-700 md:w-1/2"
			>
				<Link href={`/events/${event._id}/registration/${ownRegistration._id}`}>
					Svar på tilbudet
				</Link>
			</Button>
		);
	}

	return (
		<EditRegistration
			registration={ownRegistration}
			canUnregister={canUnregister}
			disabled={editingClosed}
			event={event}
		/>
	);
}
