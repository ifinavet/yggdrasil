"use client";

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
import { hourStart, isSemesterRunning, latestSemester } from "@workspace/shared/time";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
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
import { LiveStrip } from "./live-strip";
import { RevenueTab } from "./revenue-tab";
import { StudentsTab } from "./students-tab";
import { TipProvider } from "./tooltip";
import { INSIGHT_TABS, parseTab, useInsightParams } from "./use-insight-params";

const ALL = "all";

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
	const now = hourStart(minute);
	const params = useInsightParams();

	const semesters = useMemo(() => insightSemesters(now), [now]);
	const open = latestSemester(now);
	const running = isSemesterRunning(now);
	const requested = params.get("semester");
	const scope = useMemo((): SemesterScope => {
		const parsed = parseSemesterCode(requested);
		return semesters.find((semester) => parsed && sameSemester(semester, parsed)) ?? ALL;
	}, [requested, semesters]);
	const season = parseSeason(params.get("season"));
	const tab = parseTab(params.get("tab"));
	const showLive = scope === ALL || (running && sameSemester(scope, open));
	const liveParam = params.get("live");
	const liveExpanded = liveParam === null ? tab === "oppmote" : liveParam === "1";

	const context = useMemo(
		() => ({ now, minute, semesters, open, running, scope, season, params }),
		[now, minute, semesters, open, running, scope, season, params],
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
							onValueChange={(value) => params.update({ semester: value === ALL ? null : value })}
						>
							<SelectTrigger size="sm" aria-label="Semester" className="max-md:w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{[...semesters].reverse().map((semester) => (
									<SelectItem key={semesterCode(semester)} value={semesterCode(semester)}>
										{semesterName(semester)}
										{running && sameSemester(semester, open) ? " (pågår)" : ""}
									</SelectItem>
								))}
								<SelectItem value={ALL}>Alle semestre</SelectItem>
							</SelectContent>
						</Select>
					</div>
				</div>
				<nav
					aria-label="Innsikt"
					className="mb-4 flex gap-6.5 overflow-x-auto border-b max-md:mb-3 max-md:justify-between max-md:gap-3 max-md:text-[13px] max-[23.75rem]:gap-2 max-[23.75rem]:text-xs max-[21rem]:gap-1 max-[21rem]:text-[11px]"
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
								"-mb-px border-b-2 border-transparent py-2.5 whitespace-nowrap text-muted-foreground hover:text-foreground",
								item.key === tab && "border-primary font-medium text-foreground",
							)}
						>
							{item.label}
						</Link>
					))}
				</nav>
				<div className="grid gap-4 max-md:gap-3">
					{showLive && <LiveStrip expanded={liveExpanded} collapsible={tab === "oppmote"} />}
					<TabContent tab={tab} />
				</div>
			</TipProvider>
		</InsightContext.Provider>
	);
}
