"use client";

import { api } from "@workspace/backend/convex/api";
import type { FeedbackReport, ReportTextAnswer } from "@workspace/shared/feedback/report";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { FeedbackReportView } from "@workspace/ui/components/feedback/report";
import { Heading } from "@workspace/ui/components/title";
import { parseReportTopic, type ReportTopic } from "@workspace/ui/lib/report-topics";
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
function useReportTopic() {
	const pathname = usePathname();
	const topic = parseReportTopic(useSearchParams().get("topic"));
	const setTopic = (nextTopic: ReportTopic | null) => {
		const search = nextTopic ? `?topic=${nextTopic}` : "";
		window.history.pushState(null, "", `${pathname}${search}${window.location.hash}`);
	};
	return [topic, setTopic] as const;
}

function CompanyReport({
	token,
	onRetry,
}: Readonly<{ token: string | null; onRetry: () => void }>) {
	const [topic, setTopic] = useReportTopic();
	const resolve = useAction(api.feedback.reports.public.resolveReport);
	const [result, setResult] = useState<{
		report: FeedbackReport;
		answers: ReportTextAnswer[];
	} | null>(null);
	const [state, setState] = useState<"loading" | "ready" | "invalid" | "error">("loading");
	useEffect(() => {
		let active = true;
		let loading = false;
		let loaded = false;
		async function load() {
			if (loading) return;
			loading = true;
			if (!token) {
				setState("invalid");
				return;
			}
			try {
				const answers: ReportTextAnswer[] = [];
				let cursor: string | null = null;
				while (active) {
					const page = await resolve({ token, paginationOpts: { cursor, numItems: 100 } });
					if (!active) return;
					if (!page) {
						setResult(null);
						setState("invalid");
						return;
					}
					answers.push(...page.answers);
					if (page.isDone) {
						setResult({ report: page.report, answers });
						setState("ready");
						loaded = true;
						return;
					}
					cursor = page.continueCursor;
				}
			} catch {
				if (active && !loaded) {
					setResult(null);
					setState("error");
				}
			} finally {
				loading = false;
			}
		}
		void load();
		const refresh = () => {
			if (document.visibilityState === "visible") void load();
		};
		const interval = window.setInterval(refresh, 60000);
		document.addEventListener("visibilitychange", refresh);
		return () => {
			active = false;
			window.clearInterval(interval);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, [token, resolve]);
	return (
		<Box className="mx-auto my-6 w-full max-w-5xl overflow-hidden text-left lg:w-5xl">
			{state === "ready" && result ? (
				<>
					<p className="border-b bg-muted/40 px-[22px] py-3 text-sm text-muted-foreground min-[521px]:px-[34px]">
						Du kan videresende lenken til andre som skal se rapporten.
					</p>
					<FeedbackReportView
						report={result.report}
						answers={result.answers}
						topic={topic}
						onTopicChange={setTopic}
					/>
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
