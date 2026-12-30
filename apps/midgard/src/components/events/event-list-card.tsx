import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { Heading } from "@workspace/ui/components/title";
import { CalendarDays, Clock, Users } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { EventWithParticipationCount } from "@/constants/event-types";
import { buildEventPath } from "@/lib/sitemap";

function getRegistrationStatus(event: EventWithParticipationCount) {
	const now = new Date();

	const registrationOpensDate = new Date(event.registrationOpens);
	const eventStartDate = new Date(event.eventStart);

	const participants = event.participationCount;
	const participantsLimit = event.participationLimit;

	const isRegistrationOpen = registrationOpensDate <= now;

	const followingEventDay = new Date(eventStartDate);
	followingEventDay.setDate(followingEventDay.getDate() + 1);
	followingEventDay.setHours(0, 0, 0, 0);

	const isBannerVisible = now < eventStartDate;
	const isDayAfterEvent = now >= followingEventDay;

	const todayStart = new Date(now);
	todayStart.setHours(0, 0, 0, 0);
	const tomorrowStart = new Date(todayStart);
	tomorrowStart.setDate(tomorrowStart.getDate() + 1);

	const isOpeningToday =
		isRegistrationOpen &&
		registrationOpensDate >= todayStart &&
		registrationOpensDate < tomorrowStart;

	let statusMessage = "Det er fortsatt ledige plasser";
	if (!isRegistrationOpen) {
		statusMessage = `Påmeldingen åpner ${formatOsloDate(registrationOpensDate.getTime(), DATE_PATTERNS.weekdayDateTime)}`;
	} else if (participants >= participantsLimit) {
		statusMessage = "Påmeldingen er full, sett deg på venteliste!";
	} else if (isOpeningToday) {
		statusMessage = "Påmeldingen er åpen";
	}

	return {
		showBanner: isBannerVisible,
		statusMessage,
		cardColor:
			isRegistrationOpen && !isDayAfterEvent
				? "border-go-strong bg-go-strong"
				: "border-idle-surface bg-idle-surface",
	};
}

function RegistrationStatusBanner({
	show,
	statusMessage,
	cardColor,
}: Readonly<{
	show: boolean;
	statusMessage: string;
	cardColor: string;
}>) {
	if (!show) return null;

	return (
		<div className="flex justify-end">
			<p
				className={`w-fit ${cardColor} -mb-2 rounded-t-md px-4 pt-4 pb-4 text-primary-foreground md:pb-0`}
			>
				{statusMessage}
			</p>
		</div>
	);
}

function EventDetails({ event }: Readonly<{ event: EventWithParticipationCount }>) {
	const participantsLimit = event.participationLimit;

	return (
		<div className="flex w-full flex-col justify-between gap-6 px-4 py-4 text-primary-foreground sm:pr-4 md:col-span-5 md:px-0 lg:pr-32">
			<EventHeader title={event.title} teaser={event.teaser} />
			<EventMetadata eventStart={event.eventStart} participantsLimit={participantsLimit} />
		</div>
	);
}

function EventHeader({
	title,
	teaser,
}: Readonly<{
	title: string | null;
	teaser: string | null;
}>) {
	return (
		<div className="grid w-full gap-2">
			<Heading>{title}</Heading>
			<p className="line-clamp-2 scroll-m-20 text-lg font-medium tracking-tight">{teaser}</p>
		</div>
	);
}

function EventMetadata({
	eventStart,
	participantsLimit,
}: Readonly<{
	eventStart: number;
	participantsLimit: number;
}>) {
	return (
		<div className="flex w-full flex-col justify-between gap-2 pb-2 text-lg font-semibold sm:flex-row">
			<div className="flex items-center gap-2">
				<CalendarDays className="size-6" />
				{formatOsloDate(eventStart, DATE_PATTERNS.weekdayDate)}
			</div>
			<div className="flex items-center gap-2">
				<Clock className="size-6" />
				{formatOsloDate(eventStart, DATE_PATTERNS.time)}
			</div>
			<div className="flex items-center gap-2">
				<Users className="size-6" />
				{participantsLimit}
			</div>
		</div>
	);
}

function CompanyImage({
	imageUrl,
	title,
}: Readonly<{
	imageUrl: string | null;
	title: string;
}>) {
	return (
		<div className="bg-logo relative col-span-2 grid h-full min-h-32 place-content-center rounded-r-md px-6 py-4">
			{imageUrl && (
				<Image
					src={imageUrl}
					alt={title}
					className="object-contain px-4 py-6 md:px-6"
					sizes="(min-width: 768px) 20rem, 100vw"
					fill
				/>
			)}
		</div>
	);
}

export default function EventCard({
	event,
}: Readonly<{
	event: EventWithParticipationCount;
}>) {
	const { showBanner: isBannerVisible, statusMessage, cardColor } = getRegistrationStatus(event);

	return (
		<Link href={buildEventPath(event)}>
			{!event.externalUrl && (
				<RegistrationStatusBanner
					show={isBannerVisible}
					statusMessage={statusMessage}
					cardColor={cardColor}
				/>
			)}
			<Box
				tone="plain"
				className={`overflow-hidden border-3 md:h-56 ${cardColor} grid gap-4 md:grid-cols-7`}
			>
				<CompanyImage imageUrl={event.hostingCompanyLogoUrl} title={event.title} />
				<EventDetails event={event} />
			</Box>
		</Link>
	);
}
