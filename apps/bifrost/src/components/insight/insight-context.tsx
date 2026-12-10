"use client";

import {
	type InsightSemester,
	type SeasonFilter,
	type SemesterScope,
	semesterCode,
	semesterName,
} from "@workspace/shared/insight";
import { createContext, useContext } from "react";
import type { TrendColumn } from "./trend-chart";
import type { useInsightParams } from "./use-insight-params";

export type InsightContextValue = {
	now: number;
	minute: number;
	semesters: readonly InsightSemester[];
	open: InsightSemester;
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

export function trendColumns(semesters: readonly InsightSemester[]): TrendColumn[] {
	return semesters.map((semester, index) => ({
		code: semesterCode(semester),
		name: semesterName(semester),
		season: semester.semester,
		open: index === semesters.length - 1,
	}));
}

export function scopeName(scope: SemesterScope) {
	return scope === "all" ? "alle semestre" : semesterName(scope).toLowerCase();
}

export function scopeCode(scope: SemesterScope) {
	return scope === "all" ? null : semesterCode(scope);
}
