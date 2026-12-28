import { MeetingView } from "@/components/meetings/meeting-details";

export const instant = false;

export default async function MeetingPage({
	params,
}: Readonly<{ params: Promise<{ meetingId: string }> }>) {
	const { meetingId } = await params;
	return <MeetingView meetingId={meetingId} />;
}
