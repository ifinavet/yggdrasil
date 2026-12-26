export const ORGANIZER_ROLES = ["hovedansvarlig", "organsvarlig", "medhjelper"] as const;
export type OrganizerRole = (typeof ORGANIZER_ROLES)[number];

export const ORGANIZER_ROLE_LABELS = {
	medhjelper: "Medhjelper",
	hovedansvarlig: "Hovedansvarlig",
	organsvarlig: "Org-ansvarlig",
} as const satisfies Record<OrganizerRole, string>;
