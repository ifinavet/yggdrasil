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

type Registration = FunctionReturnType<
	typeof api.events.registrations.queries.getCurrentUser
>[number];

function attendanceSummary({
	status,
	attendanceStatus,
}: Pick<Registration, "status" | "attendanceStatus">) {
	if (status === "waitlist") return "Du var på venteliste";
	if (attendanceStatus === "confirmed") return "Du møtte tidsnok til arrangementet";
	if (attendanceStatus === "late") return "Du møtte sent til arrangementet";
	return "Du møtte ikke til arrangementet";
}

export default async function Registrations({ className }: Readonly<{ className?: string }>) {
	const token = await getAuthToken();
	const registrations = await fetchQuery(
		api.events.registrations.queries.getCurrentUser,
		{},
		{ token },
	);

	const previousEvents = registrations.filter(
		(registration) => registration.eventStart < Date.now(),
	);
	const upcomingEvents = registrations.filter(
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
					{upcomingEvents.map((registration) => (
						<Card key={registration._id}>
							<CardHeader>
								<CardTitle>{registration.eventTitle}</CardTitle>
								<CardDescription>
									Du registrerte deg til arrangementet{" "}
									{formatOsloDate(registration.registrationTime, DATE_PATTERNS.weekdayDateTime)}.
								</CardDescription>
							</CardHeader>
							<CardContent>
								<p className="font-semibold tracking-normal text-balance">
									Du er{" "}
									{registration.status === "registered"
										? "påmeldt dette arrangementet"
										: "på venteliste til dette arrangementet"}
									.
								</p>
								<p className="text-balance">
									Arragnementet starter{" "}
									{formatOsloDate(registration.eventStart, DATE_PATTERNS.weekdayDateTime)}
								</p>
							</CardContent>
							<CardFooter>
								<Button asChild className="text-primary-foreground">
									<Link href={`/events/${registration.eventId}`}>Gå til arrangementet</Link>
								</Button>
							</CardFooter>
						</Card>
					))}
				</div>
			</TabsContent>
			<TabsContent value="previous">
				<div className="grid grid-cols-1 gap-4">
					{previousEvents.map((registration) => (
						<Card key={registration._id}>
							<CardHeader>
								<CardTitle>{registration.eventTitle}</CardTitle>
								<CardDescription>
									Du registrerte deg til arrangementet{" "}
									{formatOsloDate(registration.registrationTime, DATE_PATTERNS.weekdayDateTime)}.
								</CardDescription>
							</CardHeader>
							<CardContent className="grid gap-2">
								<p className="font-semibold tracking-normal text-balance">
									Du var{" "}
									{registration.status === "registered"
										? "påmeldt dette arrangementet"
										: "på venteliste til dette arrangementet"}
									.
								</p>
								<p className="text-balance">
									Arragnementet startet{" "}
									{formatOsloDate(registration.eventStart, DATE_PATTERNS.weekdayDateTime)}
								</p>
								<p className="text-balance">{attendanceSummary(registration)}.</p>
							</CardContent>
							<CardFooter>
								<Button asChild className="text-primary-foreground">
									<Link href={`/events/${registration.eventId}`}>Gå til arrangementet</Link>
								</Button>
							</CardFooter>
						</Card>
					))}
				</div>
			</TabsContent>
		</Tabs>
	);
}
