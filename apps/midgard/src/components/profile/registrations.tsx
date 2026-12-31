import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { cn } from "@workspace/ui/lib/utils";
import { fetchQuery } from "convex/nextjs";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import type { ReactNode } from "react";

type Registration = FunctionReturnType<
	typeof api.events.registrations.queries.getCurrentUser
>[number];

function formatAttendanceSummary({
	status,
	attendanceStatus,
}: Pick<Registration, "status" | "attendanceStatus">) {
	if (status === "waitlist") return "Du var på venteliste";
	if (attendanceStatus === "confirmed") return "Du møtte tidsnok til arrangementet";
	if (attendanceStatus === "late") return "Du møtte sent til arrangementet";
	return "Du møtte ikke til arrangementet";
}

function formatRegistrationText({ status }: Pick<Registration, "status">) {
	return status === "registered"
		? "påmeldt dette arrangementet"
		: "på venteliste til dette arrangementet";
}

function RegistrationCard({
	registration,
	children,
}: Readonly<{ registration: Registration; children: ReactNode }>) {
	return (
		<Card>
			<CardHeader>
				<CardTitle>{registration.eventTitle}</CardTitle>
				<CardDescription>
					Du registrerte deg til arrangementet{" "}
					{formatOsloDate(registration.registrationTime, DATE_PATTERNS.weekdayDateTime)}.
				</CardDescription>
			</CardHeader>
			{children}
			<CardFooter>
				<Button asChild className="text-primary-foreground">
					<Link href={`/events/${registration.eventId}`}>Gå til arrangementet</Link>
				</Button>
			</CardFooter>
		</Card>
	);
}

export default async function Registrations({ className }: Readonly<{ className?: string }>) {
	const token = await getAuthToken();
	const registrations = await fetchQuery(
		api.events.registrations.queries.getCurrentUser,
		{},
		{ token },
	);

	const pastRegistrations = registrations.filter(
		(registration) => registration.eventStart < Date.now(),
	);
	const upcomingRegistrations = registrations.filter(
		(registration) => registration.eventStart >= Date.now(),
	);

	return (
		<Tabs defaultValue="upcoming" className={cn(className, "max-w-full overflow-y-scroll")}>
			<TabsList className="w-full">
				<TabsTrigger value="upcoming">Kommende</TabsTrigger>
				<TabsTrigger value="previous">Tidligere</TabsTrigger>
			</TabsList>
			<TabsContent value="upcoming">
				<div className="grid gap-4">
					{upcomingRegistrations.map((registration) => (
						<RegistrationCard key={registration._id} registration={registration}>
							<CardContent>
								<p className="font-semibold tracking-normal text-balance">
									Du er {formatRegistrationText(registration)}.
								</p>
								<p className="text-balance">
									Arragnementet starter{" "}
									{formatOsloDate(registration.eventStart, DATE_PATTERNS.weekdayDateTime)}
								</p>
							</CardContent>
						</RegistrationCard>
					))}
				</div>
			</TabsContent>
			<TabsContent value="previous">
				<div className="grid grid-cols-1 gap-4">
					{pastRegistrations.map((registration) => (
						<RegistrationCard key={registration._id} registration={registration}>
							<CardContent className="grid gap-2">
								<p className="font-semibold tracking-normal text-balance">
									Du var {formatRegistrationText(registration)}.
								</p>
								<p className="text-balance">
									Arragnementet startet{" "}
									{formatOsloDate(registration.eventStart, DATE_PATTERNS.weekdayDateTime)}
								</p>
								<p className="text-balance">{formatAttendanceSummary(registration)}.</p>
							</CardContent>
						</RegistrationCard>
					))}
				</div>
			</TabsContent>
		</Tabs>
	);
}
