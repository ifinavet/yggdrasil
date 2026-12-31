"use client";

import { parseSeason } from "@workspace/shared/insight";
import { FilterSelect } from "./filter-select";
import { useInsight } from "./insight-context";
import { useIsPhone } from "./use-insight-params";

export function useSeasonFilter() {
	const { season, params } = useInsight();
	const isPhone = useIsPhone();
	if (isPhone && season === "all") return { controls: undefined, alwaysShowControls: false };
	return {
		alwaysShowControls: season !== "all",
		controls: (
			<FilterSelect
				label="Vis semestre"
				value={season === "all" ? null : season}
				options={[
					{ value: null, label: "Alle semestre" },
					{ value: "høst", label: "Bare høst" },
					{ value: "vår", label: "Bare vår" },
				]}
				onChange={(value) => params.update({ season: parseSeason(value) === "all" ? null : value })}
			/>
		),
	};
}
