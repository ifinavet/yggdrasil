import { api } from "@workspace/backend/convex/api";
import { getHuginUrl } from "@workspace/shared/constants/hugin-url";
import { formatSemesterName } from "@workspace/shared/semester/labels";
import {
	formatDay,
	getOsloDay,
	pickDefaultSemester,
	type SemesterRef,
} from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Heading } from "@workspace/ui/components/title";
import { cn } from "@workspace/ui/lib/utils";
import { fetchQuery } from "convex/nextjs";
import { ArrowRight } from "lucide-react";
import { cacheLife } from "next/cache";
import ContainerCard from "@/components/cards/container-card";

const CARD = "gap-3 bg-primary-light dark:bg-muted";

export default async function ApplyForEventCard() {
	"use cache";
	cacheLife("minutes");

	const today = getOsloDay(Date.now());
	const semester = pickDefaultSemester(
		today,
		await fetchQuery(api.semesterPlanning.semesters.queries.listOpenForApplications, {}),
	);
	if (!semester) {
		return (
			<ContainerCard className={CARD}>
				<Heading className="text-primary">Søknadene er stengt akkurat nå</Heading>
				<p className="text-base">
					Legg igjen e-posten deres, så sier vi ifra så fort dere kan søke om bedriftsarrangement.
				</p>
				<Button size="lg" variant="contrast" className="w-full sm:w-fit" asChild>
					<a href={`${getHuginUrl()}/bestill-bedpres`}>
						Gi oss beskjed <ArrowRight aria-hidden />
					</a>
				</Button>
			</ContainerCard>
		);
	}

	return <ApplyForEventCardContent semester={semester} today={today} />;
}

export function ApplyForEventCardContent({
	semester,
	today,
	href = `${getHuginUrl()}/bestill-bedpres`,
	className,
}: Readonly<{
	semester: SemesterRef & { applicationDeadline: string };
	today: string;
	href?: string;
	className?: string;
}>) {
	const deadline = formatDay(semester.applicationDeadline, "long");
	const deadlinePassed = semester.applicationDeadline < today;

	return (
		<ContainerCard className={cn(CARD, className)}>
			<Heading className="text-primary">
				Søk om bedriftsarrangement{" "}
				{formatSemesterName(semester.term, semester.year, { inSentence: true })}
			</Heading>
			<p className="text-base">
				{deadlinePassed ? "Søknadsfristen var" : "Søknadsfrist"}
				<b className="block text-xl font-semibold text-primary first-letter:uppercase">
					{deadline}
				</b>
				{deadlinePassed && (
					<span className="mt-1 block text-sm text-muted-foreground">
						Vi tar inn sene søknader så lenge det er ledige datoer.
					</span>
				)}
			</p>
			<Button size="lg" variant="contrast" className="w-full sm:w-fit" asChild>
				<a href={href}>
					Søk her <ArrowRight aria-hidden />
				</a>
			</Button>
		</ContainerCard>
	);
}

export function ApplyForEventCardSkeleton() {
	return (
		<ContainerCard className={CARD}>
			<Skeleton className="h-8 w-3/4 rounded-md" />
			<Skeleton className="h-12 w-1/2 rounded-md" />
			<Skeleton className="h-10 w-40 rounded-md" />
		</ContainerCard>
	);
}
