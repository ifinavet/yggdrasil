import { Heading, Text } from "react-email";
import { MistakeContactText } from "../components/mistake-contact-text.js";
import { TailwindEmailLayout } from "../components/tailwind-email-layout.js";

export default function AvailableSeatEmail({
	event,
	url,
}: Readonly<{ event: string; url: string }>) {
	return (
		<TailwindEmailLayout
			preview={`Det er blitt en ledig plass på ${event}, vennligst bekreft din deltagelse`}
		>
			<Heading as="h1" className="text-primary dark:text-primary-light">
				Du har fått mulighet til å bli med på "{event}", vennligst bekreft til deltagelse!
			</Heading>

			<Text className="text-lg">
				Du har nå 24 timer på deg til å godta tilbudet om plass. Hvis ikke så vil du bli flyttet
				tilbake på venstelisten, og havne nederst.
			</Text>

			<Text className="pt-4">
				<a href={url}>Trykker her for å godta eller avslå tilbudet om plass</a>
				<br />
				<br />
				Dersom det ikke funker å trykke på lenken, kan du kopiere og lime inn denne lenken i
				nettleseren din: <br />
				{url}
			</Text>

			<MistakeContactText />
		</TailwindEmailLayout>
	);
}
