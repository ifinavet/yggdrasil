import { MIDGARD_URL } from "@workspace/shared/constants/urls";
import { Button, Heading, Link, Text } from "react-email";
import { EmailLayout } from "../components/email-layout.js";
import { EmailSignature, type Signature } from "../components/email-signature.js";

const CONTACT_URL = `${MIDGARD_URL}/contact`;

export default function FeedbackEmail({
	firstName,
	companyName,
	signature,
	url,
	reminder,
}: Readonly<{
	firstName: string;
	companyName: string;
	signature: Signature;
	url: string;
	reminder: boolean;
}>) {
	return (
		<EmailLayout
			preview={reminder ? "Husk å dele din tilbakemelding" : "Hva syntes du om arrangementet?"}
			showSignature={false}
		>
			<Text>{firstName ? `Hei ${firstName},` : "Hei,"}</Text>
			{reminder ? (
				<Text>
					{`Vi ser at du ikke har svart på tilbakemeldingsskjemaet for bedriftspresentasjonen med ${companyName} ennå. Skjemaet er obligatorisk for alle som deltar på bedriftspresentasjoner.`}
				</Text>
			) : (
				<>
					<Text>{`Takk for deltakelse på bedriftspresentasjonen med ${companyName}!`}</Text>
					<Text>
						For å forbedre bedriftspresentasjonene må du fylle ut et obligatorisk
						tilbakemeldingsskjema
					</Text>
				</>
			)}
			<Button
				href={url}
				style={{
					backgroundColor: "#17395c",
					color: "#ffffff",
					padding: "14px 20px",
					borderRadius: "6px",
				}}
			>
				Gi tilbakemelding
			</Button>
			<Text>
				Etter at du har svart på tilbakemeldingsskjemaet er du med på trekningen av en premie med
				verdi på <strong>2000 kr!</strong> Vi trekker den heldige vinneren etter den siste
				bedriftspresentasjonen for det semesteret.
			</Text>
			<Text>En siste takk til deg for at du deltar på Navet sine arrangementer!</Text>
			<Heading as="h2" style={{ fontSize: "18px" }}>
				Opplevd noe ugreit?
			</Heading>
			<Text>
				Har du andre tilbakemeldinger til Navet, eller opplevd noe ugreit oppfordrer vi deg til å gi
				oss tilbakemelding her: <Link href={CONTACT_URL}>{CONTACT_URL}</Link>
			</Text>
			<EmailSignature {...signature} />
		</EmailLayout>
	);
}
