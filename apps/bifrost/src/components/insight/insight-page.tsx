"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import {
	insightSemesters,
	parseSeason,
	parseSemesterCode,
	type SemesterScope,
	sameSemester,
	semesterCode,
	semesterName,
} from "@workspace/shared/insight";
import { eventSemesterOf, startOfHourAt } from "@workspace/shared/time";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useEffect, useMemo } from "react";
import { useMinute } from "@/hooks/use-minute";
import { useStableQuery } from "@/hooks/use-stable-query";
import { EngagementBreadcrumb } from "../engagement/engagement-breadcrumb";
import { AttendanceTab } from "./attendance-tab";
import { CompaniesTab } from "./companies-tab";
import { DemandTab } from "./demand-tab";
import { InsightContext, useInsight } from "./insight-context";
import { InsightSkeleton } from "./insight-skeleton";
import { LiveStrip } from "./live-strip";
import { RevenueTab } from "./revenue-tab";
import { StudentsTab } from "./students-tab";
import { TipProvider } from "./tooltip";
import { INSIGHT_TABS, parseTab, useInsightParams } from "./use-insight-params";

const ALL = "all";

function useRegistrationLogBackfill() {
	const { isAuthenticated } = useConvexAuth();
	const pending = useQuery(api.engagement.backfill.pending, isAuthenticated ? {} : "skip");
	const outcome = useQuery(api.engagement.backfill.importOutcome, isAuthenticated ? {} : "skip");
	const setup = useMutation(api.engagement.backfill.setup);

	useEffect(() => {
		if (pending) void setup({});
	}, [pending, setup]);

	useEffect(() => {
		if (outcome?.state === "failed") console.error("Unregistration import failed", outcome);
	}, [outcome]);
}

function EventsView({ tab }: Readonly<{ tab: "oppmote" | "ettersporsel" | "bedrifter" }>) {
	const { now } = useInsight();
	const events = useStableQuery(api.engagement.insight.events, { now });
	const companies = useQuery(
		api.engagement.insight.companies,
		tab === "bedrifter" ? { now } : "skip",
	);
	if (!events) return <InsightSkeleton />;
	if (tab === "oppmote") return <AttendanceTab events={events} />;
	if (tab === "ettersporsel") return <DemandTab events={events} />;
	return companies ? <CompaniesTab events={events} data={companies} /> : <InsightSkeleton />;
}

function StudentsView() {
	const { now } = useInsight();
	const students = useStableQuery(api.engagement.insight.students, { now });
	return students ? <StudentsTab data={students} /> : <InsightSkeleton />;
}

function RevenueView() {
	const { now } = useInsight();
	const revenue = useStableQuery(api.engagement.insight.revenue, { now });
	return revenue ? <RevenueTab data={revenue} /> : <InsightSkeleton />;
}

function TabContent({ tab }: Readonly<{ tab: ReturnType<typeof parseTab> }>) {
	const { params } = useInsight();
	if (params.get("state") === "loading") return <InsightSkeleton />;
	if (tab === "studenter") return <StudentsView />;
	if (tab === "inntekter") return <RevenueView />;
	return <EventsView tab={tab} />;
}

export function InsightPage() {
	const minute = useMinute();
	const now = startOfHourAt(minute);
	const params = useInsightParams();
	useRegistrationLogBackfill();

	const semesters = useMemo(() => insightSemesters(now), [now]);
	const open = eventSemesterOf(now);
	const requested = params.get("semester");
	const scope = useMemo((): SemesterScope => {
		if (requested === ALL) return ALL;
		const parsed = parseSemesterCode(requested);
		return semesters.find((semester) => parsed && sameSemester(semester, parsed)) ?? open;
	}, [requested, semesters, open]);
	const season = parseSeason(params.get("season"));
	const tab = parseTab(params.get("tab"));
	const openSelected = scope !== ALL && sameSemester(scope, open);
	const liveParam = params.get("live");
	const liveExpanded = liveParam === null ? tab === "oppmote" : liveParam === "1";

	const context = useMemo(
		() => ({ now, minute, semesters, open, scope, season, params }),
		[now, minute, semesters, open, scope, season, params],
	);

	return (
		<InsightContext.Provider value={context}>
			<TipProvider>
				<div className="mb-2 flex items-center gap-3">
					<div className="max-md:hidden">
						<EngagementBreadcrumb />
					</div>
					<div className="ml-auto max-md:w-full">
						<Select
							value={scope === ALL ? ALL : semesterCode(scope)}
							onValueChange={(value) =>
								params.update({ semester: value === semesterCode(open) ? null : value })
							}
						>
							<SelectTrigger size="sm" aria-label="Semester" className="max-md:w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{[...semesters].reverse().map((semester) => (
									<SelectItem key={semesterCode(semester)} value={semesterCode(semester)}>
										{semesterName(semester)}
										{sameSemester(semester, open) ? " (pågår)" : ""}
									</SelectItem>
								))}
								<SelectItem value={ALL}>Alle semestre</SelectItem>
							</SelectContent>
						</Select>
					</div>
				</div>
				<nav
					aria-label="Innsikt"
					className="mb-4 flex gap-6.5 overflow-x-auto border-b max-md:mb-3 max-md:gap-4.5"
				>
					{INSIGHT_TABS.map((item) => (
						<Link
							key={item.key}
							href={params.hrefWith({
								tab: item.key === "oppmote" ? null : item.key,
								live: null,
								company: null,
								by: null,
							})}
							aria-current={item.key === tab ? "page" : undefined}
							className={cn(
								"text-muted-foreground hover:text-foreground -mb-px border-b-2 border-transparent py-2.5 whitespace-nowrap",
								item.key === tab && "border-primary text-foreground font-medium",
							)}
						>
							{item.label}
						</Link>
					))}
				</nav>
				<div className="grid gap-4 max-md:gap-3">
					{openSelected && <LiveStrip expanded={liveExpanded} collapsible={tab === "oppmote"} />}
					<TabContent tab={tab} />
				</div>
			</TipProvider>
		</InsightContext.Provider>
	);
}
