import { ArchivedMeetingView } from "@/components/meetings/archived-meeting";

export const instant = false;

export default async function ArchivedMeetingPage({
	params,
}: Readonly<{ params: Promise<{ archiveId: string }> }>) {
	const { archiveId } = await params;
	return <ArchivedMeetingView archiveId={archiveId} />;
}
