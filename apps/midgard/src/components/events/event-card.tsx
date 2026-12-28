import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { Heading } from "@workspace/ui/components/title";
import { CalendarDays, Users } from "lucide-react";
import Image from "next/image";

export type EventCardType = {
	companyImage: string | null;
	companyTitle: string;
	title: string;
	teaser: string;
	participationLimit?: number;
	eventDate?: Date;
};

export default function EventCard({ event }: Readonly<{ event: EventCardType }>) {
	return (
		<Box tone="plain" className="flex h-100 flex-col overflow-clip border-primary/10 shadow-md">
			<div className="dark:bg-logo relative grid h-32 place-content-center px-8 py-6 md:h-48 lg:h-52">
				{event.companyImage && (
					<Image
						src={event.companyImage}
						alt={event.companyTitle}
						className="object-contain p-6"
						sizes="(min-width: 1024px) 20rem, (min-width: 640px) 50vw, 100vw"
						fill
					/>
				)}
			</div>
			<div className="flex flex-1 flex-col justify-between gap-4 bg-primary p-6 text-primary-foreground">
				<div className="flex flex-col gap-4">
					<Heading size="xl">{event.title}</Heading>
					<p className="line-clamp-2 whitespace-normal">{event.teaser}</p>
				</div>
				{!!(event.eventDate && event.participationLimit) && (
					<div className="flex flex-col justify-center gap-4 sm:flex-row">
						<p className="flex gap-2">
							<Users /> {event.participationLimit}
						</p>
						<p className="flex gap-2">
							<CalendarDays />{" "}
							{formatOsloDate(event.eventDate.getTime(), DATE_PATTERNS.weekdayDate)}
						</p>
					</div>
				)}
			</div>
		</Box>
	);
}
