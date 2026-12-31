import { EVENT_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { Text } from "react-email";
import { EmailLayout } from "../components/email-layout.js";

export default function AdmissionsCancellationEmail({
	firstName,
	periodTitle,
	interviewTime,
	room,
}: Readonly<{ firstName: string; periodTitle: string; interviewTime: string; room?: string }>) {
	const location = room ? ` i ${room}` : "";
	return (
		<EmailLayout
			preview={`Intervjuet for ${periodTitle} er avlyst`}
			contactEmail={EVENT_CONTACT_EMAIL}
		>
			<Text>{`Hei ${firstName},`}</Text>
			<Text>{`Intervjuet ditt for ${periodTitle}, planlagt ${interviewTime}${location}, er avlyst.`}</Text>
			<Text>Vi beklager endringen. Vi tar kontakt hvis vi kan tilby et nytt tidspunkt.</Text>
		</EmailLayout>
	);
}
