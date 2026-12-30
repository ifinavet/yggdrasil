"use client";

import { api } from "@workspace/backend/convex/api";
import { getHuginUrl } from "@workspace/shared/constants/hugin-url";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Heading } from "@workspace/ui/components/title";
import { useQuery } from "convex/react";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

function useAdmissionsRefresh(
	period: { applicationStartAt: number; applicationEndAt: number } | null | undefined,
	currentTime: number,
	setCurrentTime: (value: number) => void,
) {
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
	}, [currentTime, period, setCurrentTime]);
}

export function PublicAdmissionsBanner() {
	const [currentTime, setCurrentTime] = useState(() => Date.now());
	const applicationWindow = useQuery(api.admissions.queries.openApplicationWindow, {
		now: currentTime,
	});
	useAdmissionsRefresh(applicationWindow, currentTime, setCurrentTime);
	if (!applicationWindow) return null;
	return <AdmissionsNote />;
}

export function AdmissionsBanner() {
	const [currentTime, setCurrentTime] = useState(() => Date.now());
	const context = useQuery(api.admissions.queries.applicationContext, { now: currentTime });
	const period = context?.period;
	useAdmissionsRefresh(period, currentTime, setCurrentTime);
	if (context?.application?.status === "submitted") return <AdmissionsNote submitted />;
	if (!period || period.hidden || !context?.isOpen) return null;
	return <AdmissionsNote />;
}

function AdmissionsNote({ submitted = false }: Readonly<{ submitted?: boolean }>) {
	return (
		<div className="mx-auto mb-6 w-full max-w-6xl px-4 sm:px-6">
			<section
				aria-label="Opptak i Navet"
				className="flex flex-col items-start gap-4 rounded-2xl bg-(--navet-blue) px-6 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:py-6"
			>
				<div className="grid gap-1 text-white">
					<Heading size="xl" className="sm:text-2xl">
						{submitted ? "Du har søkt om å bli med i Navet" : "Bli med i Navet!"}
					</Heading>
					<p className="max-w-prose text-sm leading-relaxed text-pretty sm:text-base">
						{submitted
							? "Se status, finn intervjutiden din eller gjør endringer i søknaden."
							: "Bli kjent med flere på IFI og lag arrangementer for medstudentene dine. Vi vil ha deg med på laget!"}
					</p>
				</div>
				<ActionButton
					hint={
						submitted
							? "Åpne søknaden i Hugin for å se status og administrere intervjuet."
							: "Åpne søknadsskjemaet i Hugin."
					}
					asChild
					variant="outline"
				>
					<Link href={`${getHuginUrl()}/admissions`}>
						{submitted ? "Administrer søknaden" : "Søk nå"}
						<ArrowRight aria-hidden />
					</Link>
				</ActionButton>
			</section>
		</div>
	);
}
