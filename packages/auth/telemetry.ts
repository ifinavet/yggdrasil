import * as Sentry from "@sentry/nextjs";
import { isLocalDevelopment } from "./local";

export const sentryPrivacyOptions = {
	traceLifecycle: "static" as const,
	dataCollection: {
		userInfo: false,
		cookies: false,
		httpHeaders: {
			request: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
			response: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
		},
		httpBodies: [],
		urlQueryParams: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
		genAI: { inputs: false, outputs: false },
		databaseQueryData: false,
		queues: false,
		graphQL: { document: false, variables: false },
	},
};

export function addTelemetry<T extends object>(options: T): T & { enabled?: boolean } {
	return isLocalDevelopment ? { ...options, enabled: false } : options;
}

export function runTelemetry(initialize: () => void): void {
	if (!isLocalDevelopment) initialize();
}

export type IsPrivateUrl = (value: string | undefined) => boolean;

export function buildPrivatePageFilters(isPrivateUrl: IsPrivateUrl) {
	const dropPrivateEvent = <E extends Sentry.Event>(event: E): E | null =>
		isPrivateUrl(event.request?.url) || isPrivateUrl(event.transaction) ? null : event;
	return {
		beforeSend: dropPrivateEvent,
		beforeSendTransaction: dropPrivateEvent,
		beforeBreadcrumb: (breadcrumb: Sentry.Breadcrumb) =>
			[breadcrumb.data?.url, breadcrumb.data?.from, breadcrumb.data?.to].some((value) =>
				isPrivateUrl(typeof value === "string" ? value : undefined),
			)
				? null
				: breadcrumb,
	};
}

export function initializeSentry(
	dsn: string,
	{ isPrivateUrl }: { isPrivateUrl?: IsPrivateUrl } = {},
): void {
	Sentry.init(
		addTelemetry({
			dsn,

			tracesSampleRate: 1,
			...sentryPrivacyOptions,

			debug: false,

			...(isPrivateUrl ? buildPrivatePageFilters(isPrivateUrl) : {}),
		}),
	);
}
