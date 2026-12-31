export { ACCESS_RIGHT_LABELS, ACCESS_RIGHTS, type AccessRight } from "./access-levels";
export {
	ASSISTANT_NAME,
	ASSISTANT_RETENTION_DAYS,
	ASSISTANT_TITLE,
	MAX_ASSISTANT_QUESTION_LENGTH,
	MAX_ASSISTANT_REPORT_LENGTH,
	PROPOSAL_TEXTS,
} from "./assistant";
export { COMPANY_CONTACT_EMAIL, JOB_LISTING_ORDER_EMAIL } from "./contact";
export {
	DEGREE_TYPES,
	DEGREE_YEARS,
	DEGREES,
	type Degree,
	findDegreeKey,
	getDegreeName,
	STUDY_YEARS,
} from "./degrees";
export { getFolderName } from "./folders";
export { JOB_TYPES } from "./job-types";
export { LISTING_COLORS } from "./listing-colors";
export { ORGANIZER_ROLE_LABELS, ORGANIZER_ROLES, type OrganizerRole } from "./organizer-roles";
export {
	isRevokedPoint,
	POINT_LIMIT,
	POINT_REMOVAL_REASONS,
	type PointRemovalReason,
	sumPoints,
} from "./points";
export { STUDY_PROGRAMS, type StudyProgram } from "./programs";
export {
	ATTENDANCE_STATUS_LABELS,
	REGISTRATION_STATUS_LABELS,
	REGISTRATION_STATUSES,
	type RegistrationStatus,
} from "./registration-statuses";
export {
	calculateNextStudy,
	clampStudyYear,
	findStudentProfileIssue,
	listDegrees,
	listYears,
	pickFittingDegree,
	refineStudentProfile,
	type StudentProfile,
} from "./students";
export { UNDO_WINDOW_MS } from "./undo";
export {
	BIFROST_LOCAL_URL,
	BIFROST_URL,
	BOARD_MEETINGS_FOLDER_ID,
	buildDocUrl,
	COMPANY_FIRST_CONTACT_TEMPLATE_URL,
	EVENT_EXPENSE_GUIDE_URL,
	GOOGLE_CALENDAR_API_URL,
	GOOGLE_CALENDAR_DEFAULT_SCOPES,
	GOOGLE_DOCS_API_URL,
	GOOGLE_DRIVE_API_URL,
	GOOGLE_DRIVE_READ_SCOPE,
	GOOGLE_DRIVE_SCOPE,
	GOOGLE_OAUTH_TOKEN_URL,
	HUGIN_LOCAL_URL,
	HUGIN_URL,
	MIDGARD_LOCAL_URL,
	MIDGARD_URL,
	REPOSITORY_URL,
	SLACK_API_URL,
	SLACK_CHANNEL_URL,
} from "./urls";
export { buildUtmParams, UTM_CAMPAIGN, UTM_MEDIUM, UTM_SOURCE } from "./utm";
