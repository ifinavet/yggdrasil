"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { POINT_LIMIT, totalPoints } from "@workspace/shared/constants";
import { Button } from "@workspace/ui/components/button";
import { useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import { actionClass } from "@/components/common/action-class";
import { appendRedirect } from "@/utils/auth-redirect";
import type { PublishedEvent } from "@/utils/published-event";
import EditRegistration from "./edit-registration";
import RegisterForm from "./register-form";
import type { EventRegistrationSummary } from "./registration-summary";

export default function RegistrationButton({
	registrationSummary,
	availableSpots,
	canUnregister,
	isEditingClosed,
	event,
}: Readonly<{
	registrationSummary: EventRegistrationSummary;
	availableSpots: number;
	canUnregister: boolean;
	isEditingClosed: boolean;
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
			<Button type="button" className={actionClass.inverse} asChild>
				<Link
					href={appendRedirect("/sign-in", path)}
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
			<Button asChild className={actionClass.caution}>
				<Link href="/profile#prikker">For mange prikker til å kunne melde deg på.</Link>
			</Button>
		);
	}

	if (!ownRegistration) {
		return (
			<RegisterForm
				event={event}
				className={actionClass.go}
				waitlist={availableSpots <= 0 || registrationSummary.waitlistCount > 0}
			/>
		);
	}

	if (ownRegistration.status === "pending") {
		return (
			<Button asChild className={actionClass.go}>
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
			disabled={isEditingClosed}
			event={event}
		/>
	);
}
