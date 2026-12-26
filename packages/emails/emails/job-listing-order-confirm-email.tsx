import { Link, Text } from "react-email";
import { EmailButton, EmailLayout } from "../components/email-layout.js";

export default function JobListingOrderConfirmEmail({
	companyName,
	reference,
	url,
}: Readonly<{ companyName: string; reference: string; url: string }>) {
	return (
		<EmailLayout preview="Bekreft bestillingen av stillingsannonser">
			<Text>Hei,</Text>
			<Text>
				{`Vi har mottatt en bestilling av stillingsannonser for ${companyName} (${reference}). Bestillingen er ikke sendt til oss før du bekrefter den.`}
			</Text>
			<EmailButton href={url}>Bekreft bestillingen</EmailButton>
			<Text>
				Lenken virker i 24 timer. Fikk du ikke til å klikke på knappen, kan du lime inn denne lenken
				i nettleseren: <Link href={url}>{url}</Link>
			</Text>
			<Text>Har du ikke bestilt noe, kan du se bort fra denne e-posten.</Text>
		</EmailLayout>
	);
}

JobListingOrderConfirmEmail.PreviewProps = {
	companyName: "Fjordkode AS",
	reference: "JL-2026-0001",
	url: "https://hugin.ifinavet.no/bestill-stillingsannonse/bekreft#token=example",
};
