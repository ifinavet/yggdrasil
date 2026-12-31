import { EVENT_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { buildRoomUrl, IFI_ADDRESS, IFI_MAP_URL } from "@workspace/shared/constants/urls";
import { Link, Section, Text } from "react-email";
import { EmailButton, EmailLayout } from "../components/email-layout.js";
export default function AdmissionsInterviewEmail({
	firstName,
	periodTitle,
	interviewTime,
	room,
	applicationUrl,
	calendarUrl,
	reminder = false,
	changed = false,
	roomChangedOnly: isRoomOnlyChange = false,
}: Readonly<{
	firstName: string;
	periodTitle: string;
	interviewTime: string;
	room: string;
	applicationUrl: string;
	calendarUrl?: string;
	reminder?: boolean;
	changed?: boolean;
	roomChangedOnly?: boolean;
}>) {
	const variant =
		(reminder && "reminder") || (isRoomOnlyChange && "room") || (changed && "changed") || "invite";
	const messages = {
		reminder: {
			preview: "Påminnelse om intervju",
			intro: `Dette er en påminnelse om intervjuet ditt for ${periodTitle}.`,
		},
		room: {
			preview: "Nytt intervjurom",
			intro: `Intervjuet ditt for ${periodTitle} har fått nytt rom. Tidspunktet er uendret.`,
		},
		changed: {
			preview: "Ny intervjutid",
			intro: `Intervjuet ditt for ${periodTitle} har fått ny tid. Den gamle tiden gjelder ikke lenger.`,
		},
		invite: {
			preview: "Intervju",
			intro: `Intervjutiden er bekreftet! Vi gleder oss til å møte deg til intervju for ${periodTitle}.`,
		},
	}[variant];
	return (
		<EmailLayout
			preview={`${messages.preview} for ${periodTitle}`}
			contactEmail={EVENT_CONTACT_EMAIL}
		>
			<Text>{`Hei ${firstName},`}</Text>
			<Text>{messages.intro}</Text>
			<Section style={{ backgroundColor: "#f6f7f9", padding: "16px" }}>
				<Text>{`Tid: ${interviewTime}`}</Text>
				<Text>
					Sted: Institutt for informatikk (IFI), <Link href={IFI_MAP_URL}>{IFI_ADDRESS}</Link>
				</Text>
				<Text>
					Rom: <Link href={buildRoomUrl(room)}>{room}</Link>
				</Text>
			</Section>
			{calendarUrl && (
				<>
					<Text>
						Har du allerede invitasjonen i kalenderen, trenger du ikke legge den til på nytt.
					</Text>
					<EmailButton href={calendarUrl}>Legg til i Google Kalender</EmailButton>
				</>
			)}
			<Text>Passer ikke tiden? Bruk knappen under for å se eller avlyse intervjuet.</Text>
			<EmailButton href={applicationUrl}>Se eller avlys intervjuet</EmailButton>
		</EmailLayout>
	);
}
