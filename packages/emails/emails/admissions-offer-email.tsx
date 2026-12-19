import { EVENT_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { Section, Text } from "react-email";
import { OrderButton, OrderLayout } from "../components/order-layout.js";

export default function AdmissionsOfferEmail({
	firstName,
	periodTitle,
	group,
	responseUrl,
	deadline,
}: Readonly<{
	firstName: string;
	periodTitle: string;
	group?: string;
	responseUrl: string;
	deadline?: string;
}>) {
	const placement = group ? `${group} i Navet` : "Navet";
	return (
		<OrderLayout
			preview={`Vi vil ha deg med i ${group ?? "Navet"}! 💙`}
			contactEmail={EVENT_CONTACT_EMAIL}
		>
			<Text>{`Gratulerer, ${firstName}! 🎉`}</Text>
			<Text>{`Vi har lyst til å ha deg med på laget! Du får tilbud om plass i ${placement}.`}</Text>
			{deadline && <Text>{`Svar innen ${deadline} (norsk tid).`}</Text>}
			<Text>Vi håper du takker ja og gleder oss til å bli bedre kjent med deg! 💙</Text>
			<Section style={{ margin: "24px 0" }}>
				<OrderButton href={responseUrl}>Svar på tilbudet</OrderButton>
			</Section>
			<Text>{`Tilbudet gjelder ${periodTitle}. Bare du kan takke ja eller nei.`}</Text>
		</OrderLayout>
	);
}
