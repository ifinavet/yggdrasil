import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { fetchQuery } from "convex/nextjs";
import type { Metadata } from "next";
import { RightsGate } from "../rights-gate";

export const metadata: Metadata = {
	title: "Styremøter",
};

async function canManageMeetings() {
	const token = await getAuthToken();
	return await fetchQuery(api.boardMeetings.access.canManage, {}, { token });
}

export default function MeetingsLayout({
	children,
}: Readonly<{
	readonly children: React.ReactNode;
}>) {
	return <RightsGate hasRights={canManageMeetings}>{children}</RightsGate>;
}
