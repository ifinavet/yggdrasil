"use client";

import { formatSemesterDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { SearchField } from "@workspace/ui/components/search-field";
import { SegmentedControl, SegmentedControlItem } from "@workspace/ui/components/segmented-control";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { useBrowserOptIn } from "@workspace/ui/hooks/use-browser-opt-in";
import { cn } from "@workspace/ui/lib/utils";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AddPastMeetingsButton } from "./add-past-meetings-button";
import {
	type ArchivedMeeting,
	groupBySemester,
	type MeetingEntry,
	meetingYear,
	mergeMeetings,
	searchMeetings,
} from "./history";
import type { Meeting } from "./meeting-overview";

const RECENT_YEARS = 3;
const columns = "grid grid-cols-[5.5rem_1.75rem_minmax(0,1fr)_minmax(0,1.8fr)] gap-x-2 px-4";

function MeetingRow({ meeting, newMonth }: Readonly<{ meeting: MeetingEntry; newMonth: boolean }>) {
	const { href, date, secretary, name } = meeting;
	const label = formatSemesterDay(date, "longNoYear");
	const [weekday, day, month] = label.split(" ");
	const cancelled = name === "Avlyst";
	return (
		<li
			className={cn(
				columns,
				"relative items-baseline py-2.5 text-sm hover:bg-muted/60 has-[a:focus-visible]:ring-[3px] has-[a:focus-visible]:ring-ring/50 has-[a:focus-visible]:ring-inset",
				newMonth && "border-t",
			)}
		>
			<span aria-hidden className="text-muted-foreground">
				{newMonth && capitalize(month ?? "")}
			</span>
			<Link
				href={href}
				aria-label={`${capitalize(label)} ${meetingYear(date)}`}
				className={cn(
					"text-right font-medium tabular-nums outline-none after:absolute after:inset-0",
					cancelled && "text-muted-foreground line-through",
				)}
			>
				{day}
			</Link>
			<span className="text-muted-foreground">{weekday}</span>
			<span>{secretary}</span>
			{name && <span className="col-span-2 col-start-3">{name}</span>}
		</li>
	);
}

function Semester({
	title,
	meetings,
}: Readonly<{ title: string; meetings: readonly MeetingEntry[] }>) {
	return (
		<section aria-label={title}>
			<div className={cn(columns, "items-baseline pt-4 pb-2")}>
				<h4 className="col-span-3 font-semibold">{title}</h4>
				<span className="text-sm text-muted-foreground">Referent</span>
			</div>
			<ul>
				{meetings.map((meeting, index) => (
					<MeetingRow
						key={meeting.href}
						meeting={meeting}
						newMonth={meeting.date.slice(0, 7) !== meetings[index - 1]?.date.slice(0, 7)}
					/>
				))}
			</ul>
		</section>
	);
}

const searchIn = (params: Pick<URLSearchParams, "get">) => params.get("search") ?? "";

function MeetingHistory({ meetings }: Readonly<{ meetings: readonly MeetingEntry[] }>) {
	const params = useSearchParams();
	const pathname = usePathname();
	const urlSearch = searchIn(params);
	const [search, setSearch] = useState(urlSearch);
	const years = [...new Set(meetings.map(({ date }) => meetingYear(date)))];
	const year = years.find((option) => option === params.get("year")) ?? years[0] ?? "";
	const older = years.slice(RECENT_YEARS);
	const searching = search.trim() !== "";
	const chosen = searching ? "" : year;
	const shown = useMemo(
		() =>
			searching
				? searchMeetings(meetings, search)
				: meetings.filter(({ date }) => meetingYear(date) === year),
		[meetings, search, searching, year],
	);

	useEffect(() => {
		const settled = urlSearch === searchIn(new URLSearchParams(window.location.search));
		if (settled) setSearch(urlSearch);
	}, [urlSearch]);

	const show = (view: Readonly<{ year: string; search: string }>) => {
		setSearch(view.search);
		const next = new URLSearchParams(params);
		next.set("year", view.year);
		if (view.search) next.set("search", view.search);
		else next.delete("search");
		window.history.replaceState(null, "", `${pathname}?${next}`);
	};
	const pick = (option: string) => {
		if (option) show({ year: option, search: "" });
	};

	return (
		<div className="overflow-hidden rounded-lg border bg-card">
			<div className="flex flex-col gap-2 border-b bg-muted p-2 md:flex-row md:items-center md:justify-between">
				<div className="flex items-center gap-1">
					<SegmentedControl aria-label="År" value={chosen} onValueChange={pick} className="p-0">
						{years.slice(0, RECENT_YEARS).map((option) => (
							<SegmentedControlItem key={option} value={option} className="tabular-nums">
								{option}
							</SegmentedControlItem>
						))}
					</SegmentedControl>
					{older.length > 0 && (
						<Select value={older.includes(chosen) ? chosen : ""} onValueChange={pick}>
							<SelectTrigger
								size="sm"
								aria-label="Eldre år"
								className={cn(
									"w-20 border-transparent px-3 text-xs font-medium tabular-nums shadow-none dark:bg-transparent",
									older.includes(chosen) && "bg-card shadow-xs dark:bg-card",
								)}
							>
								<SelectValue placeholder="Eldre" />
							</SelectTrigger>
							<SelectContent>
								{older.map((option) => (
									<SelectItem key={option} value={option} className="tabular-nums">
										{option}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					)}
				</div>
				<SearchField
					value={search}
					onChange={(text) => show({ year, search: text })}
					placeholder="Søk på dato eller person"
					className="bg-card md:w-72"
				/>
			</div>
			{shown.length > 0 ? (
				<div className="grid gap-x-4 pb-2 lg:grid-cols-2">
					{groupBySemester(shown).map(([title, group]) => (
						<Semester key={title} title={title} meetings={group} />
					))}
				</div>
			) : (
				<p className="p-4 text-sm text-muted-foreground">Ingen møter passer til søket.</p>
			)}
		</div>
	);
}

export function PastMeetings({
	past,
	archive,
}: Readonly<{ past: readonly Meeting[]; archive: readonly ArchivedMeeting[] }>) {
	const canImport = useBrowserOptIn("meetingImport");
	const meetings = useMemo(() => mergeMeetings(past, archive), [past, archive]);
	if (meetings.length === 0 && !canImport) return null;
	return (
		<section className="grid gap-2">
			<div className="flex items-center justify-between gap-2">
				<h3 className="text-sm font-medium">Tidligere møter</h3>
				{canImport && <AddPastMeetingsButton />}
			</div>
			{meetings.length > 0 && <MeetingHistory meetings={meetings} />}
		</section>
	);
}
