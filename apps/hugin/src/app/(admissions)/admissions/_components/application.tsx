"use client";
import { api } from "@workspace/backend/convex/api";
import { getMidgardUrl } from "@workspace/shared/constants/hugin-url";
import { getOsloDay, getUpcomingTerm } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Spinner } from "@workspace/ui/components/spinner";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ApplicationForm } from "./application-form";
import { ApplicationNotice, ApplicationStatus } from "./application-status";

type Context = NonNullable<FunctionReturnType<typeof api.admissions.queries.applicationContext>>;
export type InitialApplication = Context["application"];
export type Period = Context["period"];

export default function AdmissionsApplication() {
	const [reapply, setReapply] = useState<string>();
	const [currentTime, setCurrentTime] = useState(() => Date.now());
	const context = useQuery(api.admissions.queries.applicationContext, { now: currentTime });
	const profile = useQuery(api.users.students.queries.getCurrent, { allowMissing: true });
	const period = context?.period;
	useEffect(() => {
		if (!period) return;
		const boundary =
			currentTime < period.applicationStartAt
				? period.applicationStartAt
				: period.applicationEndAt + 1;
		if (boundary <= currentTime) return;
		const timer = window.setTimeout(
			() => setCurrentTime(Date.now()),
			Math.min(boundary - currentTime, 2_147_483_647),
		);
		return () => window.clearTimeout(timer);
	}, [currentTime, period]);

	if (context === undefined || profile === undefined) return <ApplicationLoading />;
	if (
		profile &&
		context?.application &&
		(context.application.status === "submitted" || context.application.readOnly)
	)
		return (
			<ApplicationStatus
				application={context.application}
				period={context.period}
				isApplicationWindowClosed={!context.isOpen || context.application.readOnly}
			/>
		);
	const application = context?.application;
	if (
		context &&
		application?.status === "withdrawn" &&
		reapply !== `${application._id}-${application.revision}`
	)
		return (
			<ApplicationNotice title="Søknaden er trukket">
				<p>Du er ikke lenger med i opptaket.</p>
				{context.isOpen && (
					<ActionButton
						hint="Åpne søknadsskjemaet igjen. Du må sende inn på nytt."
						onClick={() => setReapply(`${application._id}-${application.revision}`)}
					>
						Søk på nytt
					</ActionButton>
				)}
			</ApplicationNotice>
		);
	if (!context || (!context.isOpen && application?.status !== "submitted")) {
		const { term } = getUpcomingTerm(getOsloDay(currentTime));
		return (
			<ApplicationNotice title="Søknadsperioden er avsluttet">
				<p>
					Søknadsperioden for dette semesteret er ferdig. Neste opptak åpner i starten av{" "}
					{term === "autumn" ? "høstsemesteret" : "vårsemesteret"}.
				</p>
			</ApplicationNotice>
		);
	}
	if (!profile)
		return (
			<ApplicationNotice title="Studentprofilen din er ikke klar ennå">
				<p>Opprett studentprofilen din før du søker.</p>
				<ActionButton
					hint="Åpne profilen for å fylle ut studieopplysninger."
					asChild
					variant="outline"
				>
					<Link href={`${getMidgardUrl()}/profile`}>Åpne profilen</Link>
				</ActionButton>
			</ApplicationNotice>
		);
	return (
		<ApplicationForm
			period={context.period}
			initialApplication={application ?? null}
			profile={profile}
		/>
	);
}
function ApplicationLoading() {
	return (
		<output className="mx-auto block max-w-2xl py-16" aria-label="Laster søknaden">
			<Spinner aria-hidden className="size-6" />
		</output>
	);
}
