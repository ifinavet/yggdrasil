"use client";

import { api } from "@workspace/backend/convex/api";
import { formatSemesterName, isActiveStatus } from "@workspace/shared/semester/labels";
import { Button } from "@workspace/ui/components/button";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Panel } from "@workspace/ui/components/panel";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Heading } from "@workspace/ui/components/title";
import { type Preloaded, useMutation, usePreloadedQuery, useQuery } from "convex/react";
import { CalendarDays, ExternalLink, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DETAIL_COLUMNS } from "@/components/common/layout-classes";
import { EventStepsById } from "@/components/events/steps/event-steps-panel";
import { formatTimestamp } from "../format";
import { SemesterPlanBreadcrumb } from "../semester-plan-breadcrumb";
import { AssignDatePanel } from "./assign-date";
import { CompanyCard } from "./company-card";
import { BillingCard, ContactCard } from "./contact-card";
import { DatesCard } from "./dates-card";
import { EventInfoCard } from "./event-info-card";
import { HistoryCard } from "./history-card";
import {
	type ApplicationDetails,
	canAssignDate,
	type SemesterContext,
	useRunMutation,
} from "./model";
import { PlanningCard } from "./planning-card";
import { StatusCard, WithdrawButton } from "./status-card";

export function ApplicationPage({
	preloadedDetails,
}: Readonly<{
	preloadedDetails: Preloaded<typeof api.semesterPlanning.applications.queries.get>;
}>) {
	const details = usePreloadedQuery(preloadedDetails);
	const { application } = details;

	const semesterDetails = useQuery(api.semesterPlanning.semesters.queries.get, {
		semesterId: application.semesterId,
	});
	const applications = useQuery(api.semesterPlanning.applications.queries.listForSemester, {
		semesterId: application.semesterId,
	});
	const members = useQuery(api.users.organization.queries.getAll);

	const context = useMemo<SemesterContext | undefined>(() => {
		if (!semesterDetails || !applications || !members) return undefined;
		return {
			semester: semesterDetails.semester,
			dates: semesterDetails.dates,
			companyByDate: new Map(
				applications
					.filter(
						(other) =>
							other._id !== application._id && other.assignedDate && isActiveStatus(other.status),
					)
					.map((other) => [other.assignedDate as string, other.registry.name]),
			),
			memberNames: new Map(members.map((member) => [member.userId, member.fullName])),
		};
	}, [semesterDetails, applications, members, application._id]);

	const [isChangingDate, setIsChangingDate] = useState(false);
	const hasEvent = application.status === "confirmed" && application.eventId !== undefined;
	const canChangeDate =
		context !== undefined && hasEvent && canAssignDate(application, context.semester);
	const companyName = details.companyName ?? application.registry.name;
	const semesterLink = `/semesterplan?semester=${application.semesterId}&tab=soknader`;

	return (
		<>
			<SemesterPlanBreadcrumb
				trail={[{ label: "Søknader", href: semesterLink }, { label: companyName }]}
			/>

			<div className="mb-5 flex flex-wrap items-center gap-3">
				<CompanyLogo name={companyName} url={details.logoUrl} size="lg" />
				<div className="min-w-0">
					<Heading as="h1" className="break-words">
						{companyName}
					</Heading>
					<p className="mt-0.5 text-caption text-muted-foreground tabular-nums">
						{context && `${formatSemesterName(context.semester.term, context.semester.year)} · `}
						søkte {formatTimestamp(application._creationTime, "longDay")} via Hugin
					</p>
				</div>
				<div className="ml-auto flex flex-wrap items-center justify-end gap-2">
					{context && hasEvent && (
						<>
							{canChangeDate && (
								<Button
									variant="outline"
									aria-expanded={isChangingDate}
									onClick={() => setIsChangingDate(!isChangingDate)}
								>
									<CalendarDays /> Endre dato
								</Button>
							)}
							<WithdrawButton details={details} companyName={companyName} />
						</>
					)}
					<EventButton details={details} />
				</div>
			</div>

			{canChangeDate && isChangingDate && (
				<AssignDatePanel
					className="mb-4"
					application={application}
					companyName={companyName}
					context={context}
					requestedDates={[]}
					onClose={() => setIsChangingDate(false)}
				/>
			)}

			{context ? (
				<div className={DETAIL_COLUMNS}>
					<div className="flex min-w-0 flex-col gap-4">
						{application.status === "confirmed" && application.eventId ? (
							<EventStepsById eventId={application.eventId} />
						) : (
							<StatusCard details={details} context={context} companyName={companyName} />
						)}
						<EventInfoCard application={application} />
						{(application.status === "applied" || !isActiveStatus(application.status)) && (
							<DatesCard details={details} context={context} companyName={companyName} />
						)}
					</div>
					<div className="flex min-w-0 flex-col gap-4">
						<Panel className="divide-y">
							<CompanyCard details={details} />
							<ContactCard application={application} />
							<BillingCard application={application} billing={details.billing} />
						</Panel>
						<PlanningCard application={application} />
						<HistoryCard details={details} memberNames={context.memberNames} />
					</div>
				</div>
			) : (
				<ApplicationSkeleton />
			)}
		</>
	);
}

function EventButton({ details }: Readonly<{ details: ApplicationDetails }>) {
	const { application } = details;
	const router = useRouter();
	const createEvent = useMutation(api.semesterPlanning.applications.mutations.createEvent);
	const { isPending, run } = useRunMutation();

	if (application.eventId) {
		return (
			<Button asChild variant="outline">
				<Link href={`/events/${application.eventId}`}>
					<ExternalLink /> Åpne arrangementet
				</Link>
			</Button>
		);
	}

	if (application.status === "confirmed") {
		return (
			<Button
				disabled={isPending}
				onClick={() =>
					void run(
						() => createEvent({ applicationId: application._id }),
						(eventId) => router.push(`/events/${eventId}`),
					)
				}
			>
				<Plus /> Opprett arrangement
			</Button>
		);
	}

	const reason = "Bare bekreftede søknader kan få et arrangement.";
	return (
		<span title={reason} className="inline-flex">
			<Button variant="outline" disabled aria-describedby="event-button-reason">
				<Plus /> Opprett arrangement
			</Button>
			<span id="event-button-reason" className="sr-only">
				{reason}
			</span>
		</span>
	);
}

export function ApplicationSkeleton() {
	return (
		<LoadingRegion label="Laster søknaden" className={DETAIL_COLUMNS}>
			<div className="grid gap-4">
				<Skeleton className="h-36 rounded-lg" />
				<Skeleton className="h-56 rounded-lg" />
				<Skeleton className="h-44 rounded-lg" />
			</div>
			<div className="grid gap-4">
				<Skeleton className="h-32 rounded-lg" />
				<Skeleton className="h-28 rounded-lg" />
				<Skeleton className="h-60 rounded-lg" />
			</div>
		</LoadingRegion>
	);
}
