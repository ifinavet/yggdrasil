"use client";

import {
	formatInsightSemester,
	type SeasonFilter,
	type SemesterScope,
} from "@workspace/shared/insight";
import { type CalendarSemester, formatSemesterCode } from "@workspace/shared/time";
import { createContext, useContext } from "react";
import type { TrendColumn } from "./trend-chart";
import type { useInsightParams } from "./use-insight-params";

export type InsightContextValue = {
	now: number;
	minute: number;
	semesters: readonly CalendarSemester[];
	open: CalendarSemester;
	isRunning: boolean;
	scope: SemesterScope;
	season: SeasonFilter;
	params: ReturnType<typeof useInsightParams>;
};

export const InsightContext = createContext<InsightContextValue | null>(null);

export function useInsight() {
	const value = useContext(InsightContext);
	if (!value) throw new Error("useInsight must be used inside the insight page");
	return value;
}

export function buildTrendColumns(
	semesters: readonly CalendarSemester[],
	isRunning: boolean,
): TrendColumn[] {
	return semesters.map((semester, index) => ({
		code: formatSemesterCode(semester),
		name: formatInsightSemester(semester),
		season: semester.semester,
		open: isRunning && index === semesters.length - 1,
	}));
}

export function getScopeCode(scope: SemesterScope) {
	return scope === "all" ? null : formatSemesterCode(scope);
}
