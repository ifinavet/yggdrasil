"use client";

import { api } from "@workspace/backend/convex/api";
import {
	formatInsightSemester,
	isSameSemester,
	listInsightSemesters,
	parseSeason,
	parseSemesterCode,
	type SemesterScope,
} from "@workspace/shared/insight";
import {
	formatSemesterCode,
	getHourStart,
	getLatestSemester,
	isSemesterRunning,
} from "@workspace/shared/time";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { cn } from "@workspace/ui/lib/utils";
import { useQuery } from "convex/react";
import Link from "next/link";
import { useMemo } from "react";
import { useMinute } from "@/hooks/use-minute";
import { useStableQuery } from "@/hooks/use-stable-query";
import { AttendanceTab } from "./attendance-tab";
import { CompaniesTab } from "./companies-tab";
import { DemandTab } from "./demand-tab";
import { EngagementBreadcrumb } from "./engagement-breadcrumb";
import { InsightContext, useInsight } from "./insight-context";
import { InsightSkeleton } from "./insight-skeleton";
import { RevenueTab } from "./revenue-tab";
import { StudentsTab } from "./students-tab";
import { TipProvider } from "./tooltip";
import { UpcomingEventsPanel } from "./upcoming-events-panel";
import { INSIGHT_TABS, parseTab, useInsightParams } from "./use-insight-params";

const ALL_SCOPE = "all";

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
	const now = getHourStart(minute);
	const params = useInsightParams();

	const semesters = useMemo(() => listInsightSemesters(now), [now]);
	const open = getLatestSemester(now);
	const isRunning = isSemesterRunning(now);
	const semesterParam = params.get("semester");
	const scope = useMemo((): SemesterScope => {
		const requestedSemester = parseSemesterCode(semesterParam);
		return (
			semesters.find(
				(semester) => requestedSemester && isSameSemester(semester, requestedSemester),
			) ?? ALL_SCOPE
		);
	}, [semesterParam, semesters]);
	const season = parseSeason(params.get("season"));
	const tab = parseTab(params.get("tab"));
	const isLiveVisible = scope === ALL_SCOPE || (isRunning && isSameSemester(scope, open));
	const liveParam = params.get("live");
	const isLiveExpanded = liveParam === null ? tab === "oppmote" : liveParam === "1";

	const context = useMemo(
		() => ({ now, minute, semesters, open, isRunning, scope, season, params }),
		[now, minute, semesters, open, isRunning, scope, season, params],
	);

	return (
		<InsightContext.Provider value={context}>
			<TipProvider>
				<div className="mb-2 flex items-center gap-3">
					<div className="max-md:hidden">
						<EngagementBreadcrumb />
					</div>
					<div className="ml-auto max-md:w-full">
						<OptionSelect
							value={scope === ALL_SCOPE ? ALL_SCOPE : formatSemesterCode(scope)}
							onChange={(value) => params.update({ semester: value === ALL_SCOPE ? null : value })}
							options={[
								...[...semesters].reverse().map((semester) => formatSemesterCode(semester)),
								ALL_SCOPE,
							]}
							optionLabel={(code) => {
								const semester = semesters.find(
									(candidate) => formatSemesterCode(candidate) === code,
								);
								if (!semester) return "Alle semestre";
								return `${formatInsightSemester(semester)}${isRunning && isSameSemester(semester, open) ? " (pågår)" : ""}`;
							}}
							size="sm"
							aria-label="Semester"
							className="w-fit max-md:w-full"
						/>
					</div>
				</div>
				<nav
					aria-label="Innsikt"
					className="mb-4 flex gap-6.5 overflow-x-auto border-b max-md:mb-3 max-md:justify-between max-md:gap-3 max-md:text-caption max-[23.75rem]:gap-2 max-[23.75rem]:text-xs max-[21rem]:gap-1 max-[21rem]:text-xs"
				>
					{INSIGHT_TABS.map((item) => (
						<Link
							key={item.key}
							href={params.buildHref({
								tab: item.key === "oppmote" ? null : item.key,
								live: null,
								company: null,
								by: null,
							})}
							aria-current={item.key === tab ? "page" : undefined}
							className={cn(
								"-mb-px border-b-2 border-transparent py-2.5 whitespace-nowrap text-muted-foreground hover:text-foreground",
								item.key === tab && "border-primary font-medium text-foreground",
							)}
						>
							{item.label}
						</Link>
					))}
				</nav>
				<div className="grid gap-4 max-md:gap-3">
					{isLiveVisible && (
						<UpcomingEventsPanel isExpanded={isLiveExpanded} isCollapsible={tab === "oppmote"} />
					)}
					<TabContent tab={tab} />
				</div>
			</TipProvider>
		</InsightContext.Provider>
	);
}
