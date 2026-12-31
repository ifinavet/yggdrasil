"use client";

import { formatDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { SearchField } from "@workspace/ui/components/search-field";
import { SegmentedControl, SegmentedControlItem } from "@workspace/ui/components/segmented-control";
import { cn } from "@workspace/ui/lib/utils";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
	type ArchivedMeeting,
	getMeetingYear,
	groupBySemester,
	type MeetingEntry,
	mergeMeetings,
	searchMeetings,
} from "./history";
import type { Meeting } from "./meeting-overview";

const RECENT_YEARS = 3;
const columns = "grid grid-cols-[5.5rem_1.75rem_minmax(0,1fr)_minmax(0,1.8fr)] gap-x-2 px-4";

function MeetingRow({
	meeting,
	isNewMonth,
}: Readonly<{ meeting: MeetingEntry; isNewMonth: boolean }>) {
	const { href, date, secretary, name } = meeting;
	const label = formatDay(date, "longNoYear");
	const [weekday, day, month] = label.split(" ");
	const isCancelled = name === "Avlyst";
	return (
		<li
			className={cn(
				columns,
				"relative items-baseline py-2.5 text-sm hover:bg-muted/60 has-[a:focus-visible]:ring-[3px] has-[a:focus-visible]:ring-ring/50 has-[a:focus-visible]:ring-inset",
				isNewMonth && "border-t",
			)}
		>
			<span aria-hidden className="text-muted-foreground">
				{isNewMonth && capitalize(month ?? "")}
			</span>
			<Link
				href={href}
				aria-label={`${capitalize(label)} ${getMeetingYear(date)}`}
				className={cn(
					"text-right font-medium tabular-nums outline-none after:absolute after:inset-0",
					isCancelled && "text-muted-foreground line-through",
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
						isNewMonth={meeting.date.slice(0, 7) !== meetings[index - 1]?.date.slice(0, 7)}
					/>
				))}
			</ul>
		</section>
	);
}

const readSearch = (params: Pick<URLSearchParams, "get">) => params.get("search") ?? "";

function MeetingHistory({ meetings }: Readonly<{ meetings: readonly MeetingEntry[] }>) {
	const params = useSearchParams();
	const pathname = usePathname();
	const urlSearch = readSearch(params);
	const [search, setSearch] = useState(urlSearch);
	const years = [...new Set(meetings.map(({ date }) => getMeetingYear(date)))];
	const year = years.find((option) => option === params.get("year")) ?? years[0] ?? "";
	const olderYears = years.slice(RECENT_YEARS);
	const isSearching = search.trim() !== "";
	const selectedYear = isSearching ? "" : year;
	const visibleMeetings = useMemo(
		() =>
			isSearching
				? searchMeetings(meetings, search)
				: meetings.filter(({ date }) => getMeetingYear(date) === year),
		[meetings, search, isSearching, year],
	);

	useEffect(() => {
		const isSettled = urlSearch === readSearch(new URLSearchParams(window.location.search));
		if (isSettled) setSearch(urlSearch);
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
		<Box className="overflow-hidden">
			<div className="flex flex-col gap-2 border-b bg-muted p-2 md:flex-row md:items-center md:justify-between">
				<div className="flex items-center gap-1">
					<SegmentedControl
						aria-label="År"
						value={selectedYear}
						onValueChange={pick}
						className="p-0"
					>
						{years.slice(0, RECENT_YEARS).map((option) => (
							<SegmentedControlItem key={option} value={option} className="tabular-nums">
								{option}
							</SegmentedControlItem>
						))}
					</SegmentedControl>
					{olderYears.length > 0 && (
						<OptionSelect
							value={olderYears.includes(selectedYear) ? selectedYear : ""}
							onChange={pick}
							options={olderYears}
							placeholder="Eldre"
							optionClassName="tabular-nums"
							size="sm"
							aria-label="Eldre år"
							className={cn(
								"w-20 border-transparent px-3 text-xs font-medium shadow-none dark:bg-transparent",
								olderYears.includes(selectedYear) && "bg-card shadow-xs dark:bg-card",
							)}
						/>
					)}
				</div>
				<SearchField
					value={search}
					onChange={(text) => show({ year, search: text })}
					placeholder="Søk på dato eller person"
					className="bg-card md:w-72"
				/>
			</div>
			{visibleMeetings.length > 0 ? (
				<div className="grid gap-x-4 pb-2 lg:grid-cols-2">
					{groupBySemester(visibleMeetings).map(([title, group]) => (
						<Semester key={title} title={title} meetings={group} />
					))}
				</div>
			) : (
				<p className="p-4 text-sm text-muted-foreground">Ingen møter passer til søket.</p>
			)}
		</Box>
	);
}

export function PastMeetings({
	past,
	archive,
}: Readonly<{ past: readonly Meeting[]; archive: readonly ArchivedMeeting[] }>) {
	const meetings = useMemo(() => mergeMeetings(past, archive), [past, archive]);
	if (meetings.length === 0) return null;
	return (
		<section className="grid gap-2">
			<h3 className="text-sm font-medium">Tidligere møter</h3>
			<MeetingHistory meetings={meetings} />
		</section>
	);
}
