import { Heading, Text } from "react-email";
import { MistakeContactText } from "../components/mistake-contact-text.js";
import { TailwindEmailLayout } from "../components/tailwind-email-layout.js";

export default function FreeForAllEmail({
	event,
	url,
	availableSeats,
}: Readonly<{ event: string; url: string; availableSeats: number }>) {
	return (
		<TailwindEmailLayout preview={`Det er er ${availableSeats} ledige plasser!`}>
			<Heading as="h1" className="text-primary dark:text-primary-light">
				Det er {availableSeats} ledige plasser på "{event}"!
			</Heading>

			<Text className="text-lg">
				Det er første mann til mølla, dersom plassene er tatt så kan du sette deg på venteliste.
			</Text>

			<Text className="pt-4">
				<a href={url}>Trykker her for å gå til arrangementet</a>
				<br />
				<br />
				Dersom det ikke funker å trykke på lenken, kan du kopiere og lime inn denne lenken i
				nettleseren din: <br />
				{url}
			</Text>

			<Text className="pt-4">Hvis du ikke ønsker å delta, kan du ignorere denne eposten.</Text>

			<MistakeContactText />
		</TailwindEmailLayout>
	);
}
