"use client";

import type { AnswerFilterId, FilterValues } from "@workspace/shared/feedback/report";
import { matchesSearch } from "@workspace/shared/utils";
import { AnswerQuotes, QUOTE_BOX } from "@workspace/ui/components/feedback/answer-list";
import { type ReportContent, RowValue } from "@workspace/ui/components/feedback/report-overview";
import { FilterSegments } from "@workspace/ui/components/filter-segments";
import { SearchField } from "@workspace/ui/components/search-field";
import { Heading } from "@workspace/ui/components/title";
import type { AnswerGroup, ReportFilter } from "@workspace/ui/lib/report-rows";
import { cn } from "@workspace/ui/lib/utils";
import { useId, useState } from "react";

type SelectedFilters = readonly (readonly [AnswerFilterId, string])[];

function listSelectedFilters(
	filters: readonly ReportFilter[],
	filterValues: FilterValues,
): SelectedFilters {
	return filters.flatMap(({ id, options }) => {
		const option = options.find(({ value }) => value === filterValues[id]);
		return option ? [[id, option.value] as const] : [];
	});
}

function FilterControl({
	filter: { label, options },
	value,
	onChange,
}: Readonly<{
	filter: ReportFilter;
	value: string | undefined;
	onChange: (value: string | undefined) => void;
}>) {
	const labelId = useId();
	return (
		<div className="grid content-start gap-2">
			<span id={labelId} className="text-sm font-medium wrap-anywhere">
				{label}
			</span>
			<FilterSegments
				aria-labelledby={labelId}
				options={options}
				value={value}
				onChange={onChange}
			/>
		</div>
	);
}

function QuestionAnswers({
	question: { label, answers },
	selectedFilters,
	search,
}: Readonly<{ question: AnswerGroup; selectedFilters: SelectedFilters; search: string }>) {
	const hasFilterValues = answers.some(({ filterValues }) => filterValues !== undefined);
	const isFilterUnavailable = selectedFilters.length > 0 && !hasFilterValues;
	const matches = answers.filter(
		({ text, filterValues }) =>
			selectedFilters.every(([id, value]) => filterValues?.[id] === value) &&
			matchesSearch([text], search),
	);
	const isFiltered = selectedFilters.length > 0 || search.trim() !== "";
	return (
		<section className="grid content-start justify-items-start gap-4">
			<div className="flex w-full items-baseline justify-between gap-4">
				<Heading as="h3" size="lg" className="min-w-0 wrap-anywhere">
					{label}
				</Heading>
				{!isFilterUnavailable && (
					<RowValue
						value={String(matches.length)}
						unit={isFiltered ? `av ${answers.length}` : "svar"}
					/>
				)}
			</div>
			{matches.length === 0 && (
				<p className="text-sm text-muted-foreground">
					{isFilterUnavailable ? "For få svar til å deles opp." : "Ingen treff."}
				</p>
			)}
			<AnswerQuotes
				answers={matches}
				quoteClassName={cn("mb-2", QUOTE_BOX)}
			/>
		</section>
	);
}

export function TextAnswerDetails({
	comments,
	filters,
	filterValues,
	onFilterChange,
}: Readonly<
	Pick<ReportContent, "comments" | "filters"> & {
		filterValues: FilterValues;
		onFilterChange: (filterValues: FilterValues) => void;
	}
>) {
	const [search, setSearch] = useState("");
	const selectedFilters = listSelectedFilters(filters, filterValues);
	const selection = Object.fromEntries(selectedFilters) as FilterValues;
	return (
		<div className="grid grid-cols-[minmax(0,1fr)] gap-10">
			<div className="flex flex-wrap items-end gap-x-10 gap-y-5">
				{filters.map((filter) => (
					<FilterControl
						key={filter.id}
						filter={filter}
						value={selection[filter.id]}
						onChange={(value) => {
							const { [filter.id]: _, ...otherValues } = selection;
							onFilterChange(value ? { ...otherValues, [filter.id]: value } : otherValues);
						}}
					/>
				))}
				<SearchField
					value={search}
					onChange={setSearch}
					placeholder="Søk i svarene"
					className="max-w-sm"
				/>
			</div>
			<div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 @min-[640px]:grid-cols-2">
				{comments.map((question) => (
					<QuestionAnswers
						key={question.key}
						question={question}
						selectedFilters={selectedFilters}
						search={search}
					/>
				))}
			</div>
		</div>
	);
}
