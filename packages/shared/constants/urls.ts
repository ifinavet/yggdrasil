export const MIDGARD_URL = "https://ifinavet.no";
export const BIFROST_URL = "https://bifrost.ifinavet.no";
export const HUGIN_URL = "https://hugin.ifinavet.no";
export const REPOSITORY_URL = "https://github.com/ifinavet/yggdrasil";

export const ADMISSIONS_PATH = "/organization?tab=admissions";
export const FINANCE_PATH = "/finance";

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

export const GOOGLE_DRIVE_API_URL = "https://www.googleapis.com/drive/v3/files";
export const GOOGLE_DOCS_API_URL = "https://docs.googleapis.com/v1/documents";
export const GOOGLE_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
export const GOOGLE_DRIVE_READ_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
export const BOARD_MEETINGS_FOLDER_ID = "1LzhUSleaceYwF4rP8tYUskEL9FZrQH0F";

export const SLACK_CHANNEL_URL = "https://slack.com/app_redirect?channel=";
export const SLACK_API_URL = "https://slack.com/api";
export const COMPANY_FIRST_CONTACT_TEMPLATE_URL =
	"https://docs.google.com/document/d/1_uVBRa9qv0UJrnRwHTA689D_ZqOJqKeVFmvnki-pCIY/edit#heading=h.4irkmok4gxqa";

export const EVENT_EXPENSE_GUIDE_URL = `${BIFROST_URL}/resources/kn7b9jtmm9r9y1zh6dzy2cyx8x8h3ctn`;

export function buildInvoicePath(invoiceId: string) {
	return `${FINANCE_PATH}?invoice=${invoiceId}`;
}

export function buildDocUrl(docId: string) {
	return `https://docs.google.com/document/d/${docId}/edit`;
}

export function buildRoomUrl(room: string) {
	return `https://ifirom.no/${encodeURIComponent(room.trim().toLocaleLowerCase("nb"))}`;
}

export const IFI_ADDRESS = "Gaustadalléen 23B, Oslo";
export const IFI_MAP_URL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(IFI_ADDRESS)}`;
