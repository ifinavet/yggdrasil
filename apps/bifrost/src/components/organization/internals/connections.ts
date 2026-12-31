import type { api } from "@workspace/backend/convex/api";
import type { FunctionReturnType } from "convex/server";

export type Connections = NonNullable<
	FunctionReturnType<typeof api.users.organization.queries.getAllInternals>[number]["connections"]
>;

export type ConnectionState = Readonly<{ isConnected: boolean; text: string }>;

const GOOGLE_TEXT: Record<Connections["google"], ConnectionState> = {
	pending: { isConnected: false, text: "Oppretter konto" },
	created: { isConnected: true, text: "Konto opprettet av Bifrost" },
	existing: { isConnected: true, text: "Bruker en konto som fantes fra før" },
	suspended: { isConnected: false, text: "Suspendert" },
	not_applicable: { isConnected: false, text: "Har ingen konto på domenet" },
};

export function getGoogleConnection(connections: Connections): ConnectionState {
	return GOOGLE_TEXT[connections.google];
}

export function getSlackConnection(connections: Connections): ConnectionState {
	if (connections.slackLinked) return { isConnected: true, text: "Er med i Slack" };
	if (connections.welcomeSent)
		return { isConnected: false, text: "Invitert, har ikke blitt med ennå" };
	return { isConnected: false, text: "Ikke invitert ennå" };
}
