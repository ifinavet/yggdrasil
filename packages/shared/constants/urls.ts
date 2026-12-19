export const MIDGARD_URL = "https://ifinavet.no";
export const BIFROST_URL = "https://bifrost.ifinavet.no";
/** Hugin, the site companies use to apply for and answer semester planning offers. */
export const HUGIN_URL = "https://hugin.ifinavet.no";

export const MIDGARD_LOCAL_URL = "http://localhost:3000";
export const BIFROST_LOCAL_URL = "http://localhost:3001";
export const HUGIN_LOCAL_URL = "http://localhost:3003";

export const GOOGLE_CALENDAR_API_URL = "https://www.googleapis.com/";
export const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_CALENDAR_DEFAULT_SCOPES = [
	"https://www.googleapis.com/auth/calendar.events",
	"https://www.googleapis.com/auth/calendar.calendarlist.readonly",
	"https://www.googleapis.com/auth/calendar.freebusy",
].join(" ");

export const SLACK_CHANNEL_URL = "https://slack.com/app_redirect?channel=";
export const SLACK_API_URL = "https://slack.com/api";
// Resources → Hvordan holde bedpress → Førstegangskontakt med bedrift.
export const COMPANY_FIRST_CONTACT_TEMPLATE_URL =
	"https://docs.google.com/document/d/1_uVBRa9qv0UJrnRwHTA689D_ZqOJqKeVFmvnki-pCIY/edit#heading=h.4irkmok4gxqa";

export const EVENT_EXPENSE_TEMPLATE_URL =
	"https://docs.google.com/document/d/145cmreHoMfoTP42c8-NKPad-QEshoL7JOMRHdUnBqnM/edit";
export const UIO_STAND_GUIDELINES_URL =
	"https://www.uio.no/om/regelverk/eiendom/praktiske-retningslinjer/regler-for-reklame-og-profilering/arrangementer-og-stands/";

export function roomUrl(room: string) {
	return `https://ifirom.no/${encodeURIComponent(room.trim().toLocaleLowerCase("nb"))}`;
}

export const IFI_ADDRESS = "Gaustadalléen 23B, Oslo";
export const IFI_MAP_URL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(IFI_ADDRESS)}`;
