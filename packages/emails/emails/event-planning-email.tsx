import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { splitPlanningEmail } from "@workspace/shared/events/planning-email";
import { Text } from "react-email";
import { EmailButton, EmailLayout } from "../components/email-layout.js";

export default function EventPlanningEmail({
	subject,
	text,
	url,
	confirmation,
}: Readonly<{ subject: string; text: string; url: string; confirmation: boolean }>) {
	const { body, signature } = splitPlanningEmail(text);
	return (
		<EmailLayout preview={subject} contactEmail={COMPANY_CONTACT_EMAIL} showSignature={false}>
			<Text style={{ whiteSpace: "pre-line", lineHeight: "1.7" }}>{body}</Text>
			<EmailButton href={url}>
				{confirmation ? "Bekreft opplysningene" : "Planlegg bedriftspresentasjon"}
			</EmailButton>
			{signature && <Text style={{ whiteSpace: "pre-line", lineHeight: "1.7" }}>{signature}</Text>}
		</EmailLayout>
	);
}
