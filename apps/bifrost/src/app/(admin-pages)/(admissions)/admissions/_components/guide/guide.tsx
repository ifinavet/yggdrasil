"use client";

import { ADMISSIONS_GUIDE_STEPS, ADMISSIONS_GUIDE_STORAGE_KEY } from "@workspace/shared/admissions";
import { createGuide } from "@/components/common/guide";

export const { GuideProvider, GuideHint, GuideReplay } = createGuide({
	steps: ADMISSIONS_GUIDE_STEPS,
	storageKey: ADMISSIONS_GUIDE_STORAGE_KEY,
	hints: {
		calendars:
			"Viktig! Be alle intervjuere markere tidene de ikke kan som «Opptatt» i ifinavet.no-kalenderen. Velg kalenderne her. Planleggeren bruker ledig tid til intervjuer.",
		generate: "Lager et forslag til intervjuplan ut fra kalenderne og intervjudagene.",
		approve:
			"Godkjenn når forslaget ser riktig ut. Da får kandidatene tiden på e-post, intervjuene legges i kalenderen og intervjuerne får beskjed i Slack.",
		candidates: "Åpne en kandidat for å lese søknaden og skrive intervjunotater fra samtalen.",
		selection:
			"Flytt kandidatene mellom kolonnene, én runde om gangen, til du vet hvem som tas opp.",
		send: "Se gjennom alle usendte tilbud og avslag før du sender dem. Du kan også sende ett tilbud fra kandidatens søknad.",
	},
});
