import { formatSemesterLabel } from "@workspace/shared/products";
import {
	formatSemesterValue,
	type SemesterOption,
} from "@/components/insight/common/engagement-format";

export const LIFETIME = "totalt";

export type LeaderboardScope = SemesterOption | typeof LIFETIME;

export function formatScopeValue(scope: LeaderboardScope) {
	return scope === LIFETIME ? LIFETIME : formatSemesterValue(scope);
}

export function formatScopeLabel(scope: LeaderboardScope) {
	return scope === LIFETIME ? "Gjennom tidene" : formatSemesterLabel(scope);
}

export function buildScopeArgs(scope: LeaderboardScope) {
	return scope === LIFETIME ? {} : { semester: scope };
}
