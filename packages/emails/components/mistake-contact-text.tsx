import { EVENT_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { Text } from "react-email";

export function MistakeContactText() {
	return (
		<Text className="py-4 text-sm text-muted-foreground">
			Dersom du mener at dette er en feil kan du svare på eposten, eller sende en epost til{" "}
			<a href={`mailto:${EVENT_CONTACT_EMAIL}`}>{EVENT_CONTACT_EMAIL}</a>
		</Text>
	);
}
