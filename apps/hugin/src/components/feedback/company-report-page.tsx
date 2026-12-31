"use client";

import { api } from "@workspace/backend/convex/api";
import type { CompanyReportData } from "@workspace/shared/feedback/report";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { FeedbackReportView } from "@workspace/ui/components/feedback/report";
import { Heading } from "@workspace/ui/components/title";
import { formatReportView, parseReportView, type ReportView } from "@workspace/ui/lib/report-view";
import { useAction } from "convex/react";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { readFeedbackToken } from "@/lib/feedback/form";
import { useLocationHash } from "@/lib/use-location-hash";

const stateHeadings = {
	loading: "Henter rapport …",
	error: "Kunne ikke hente rapporten",
	invalid: "Rapporten er ikke tilgjengelig",
	ready: "Rapport fra bedriftspresentasjon",
};

export function CompanyReportPage() {
	const [attempt, setAttempt] = useState(0);
	const fragment = useLocationHash("");
	return (
		<CompanyReport
			key={`${fragment}:${attempt}`}
			token={readFeedbackToken(fragment)}
			onRetry={() => setAttempt(attempt + 1)}
		/>
	);
}
function useReportView() {
	const pathname = usePathname();
	const view = parseReportView(useSearchParams());
	const setView = (nextView: ReportView) => {
		const url = `${pathname}${formatReportView(nextView)}${window.location.hash}`;
		if (nextView.topic === view.topic) window.history.replaceState(null, "", url);
		else window.history.pushState(null, "", url);
	};
	return [view, setView] as const;
}

function CompanyReport({
	token,
	onRetry,
}: Readonly<{ token: string | null; onRetry: () => void }>) {
	const [view, setView] = useReportView();
	const resolveReport = useAction(api.feedback.reports.public.resolveReport);
	const [result, setResult] = useState<CompanyReportData | null>(null);
	const [state, setState] = useState<"loading" | "ready" | "invalid" | "error">("loading");
	useEffect(() => {
		let active = true;
		let isLoading = false;
		let isLoaded = false;
		async function load() {
			if (isLoading) return;
			isLoading = true;
			if (!token) {
				setState("invalid");
				return;
			}
			try {
				const companyReport = await resolveReport({ token });
				if (!active) return;
				setResult(companyReport);
				setState(companyReport ? "ready" : "invalid");
				isLoaded = true;
			} catch {
				if (active && !isLoaded) {
					setResult(null);
					setState("error");
				}
			} finally {
				isLoading = false;
			}
		}
		void load();
		const refresh = () => {
			if (document.visibilityState === "visible") void load();
		};
		const refreshTimer = window.setInterval(refresh, 60000);
		document.addEventListener("visibilitychange", refresh);
		return () => {
			active = false;
			window.clearInterval(refreshTimer);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, [token, resolveReport]);
	return (
		<Box className="mx-auto my-6 w-full max-w-5xl overflow-hidden text-left lg:w-5xl">
			{state === "ready" && result ? (
				<>
					<p className="border-b bg-muted/40 px-[22px] py-3 text-sm text-muted-foreground min-[521px]:px-[34px]">
						Du kan videresende lenken til andre som skal se rapporten.
					</p>
					<FeedbackReportView {...result} view={view} onViewChange={setView} />
				</>
			) : (
				<div className="space-y-4 p-8">
					<Heading as="h1">{stateHeadings[state]}</Heading>
					{state === "invalid" ? (
						<p>Kontakt arrangøren dersom du trenger tilgang til rapporten.</p>
					) : null}
					{state === "error" ? (
						<Button
							onClick={() => {
								setState("loading");
								onRetry();
							}}
						>
							Prøv igjen
						</Button>
					) : null}
				</div>
			)}
		</Box>
	);
}
