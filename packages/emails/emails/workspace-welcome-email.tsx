import { BIFROST_URL } from "@workspace/shared/constants/urls";
import {
	Button,
	Container,
	Font,
	Head,
	Heading,
	Html,
	Img,
	Preview,
	pixelBasedPreset,
	Section,
	Tailwind,
	Text,
} from "react-email";
import { BRAND_PRIMARY_COLOR, NAVET_LOGO_URL } from "../constants.js";

export type WorkspaceWelcomeEmailProps = Readonly<{
	firstName: string;
	workspaceEmail: string;
	temporaryPassword?: string;
	slackInviteLink?: string;
}>;

export default function WorkspaceWelcomeEmail({
	firstName,
	workspaceEmail,
	temporaryPassword,
	slackInviteLink,
}: WorkspaceWelcomeEmailProps) {
	return (
		<Html lang="no">
			<Head>
				<Font fontFamily="Helvetica" fallbackFontFamily="sans-serif" />
			</Head>

			<Preview>Velkommen til Navet, her er kontoen din.</Preview>

			<Tailwind
				config={{
					presets: [pixelBasedPreset],
					theme: { extend: { colors: { primary: BRAND_PRIMARY_COLOR } } },
				}}
			>
				<Container className="mx-auto my-auto w-full max-w-[600px] px-4 py-8">
					<Img src={NAVET_LOGO_URL} alt="Navet Logo" height="50px" className="pb-4" />

					<Heading as="h1" className="text-primary">
						Velkommen til Navet, {firstName}! 💙
					</Heading>

					<Text className="text-lg">
						Nå er Navet-kontoen din klar! Følg disse tre stegene for å komme i gang.
					</Text>

					<Heading as="h2" className="text-primary text-xl">
						1. Logg inn på Google
					</Heading>
					<Section className="rounded-md bg-gray-100 px-4 py-2">
						<Text className="m-0 text-sm text-gray-600">E-post</Text>
						<Text className="mt-0 text-lg font-bold">{workspaceEmail}</Text>
						{temporaryPassword ? (
							<>
								<Text className="m-0 text-sm text-gray-600">Midlertidig passord</Text>
								<Text className="mt-0 font-mono text-lg font-bold">{temporaryPassword}</Text>
							</>
						) : (
							<Text className="text-gray-700">
								Du har allerede en konto med denne adressen, så passordet ditt er det samme som før.
							</Text>
						)}
					</Section>

					{temporaryPassword ? (
						<Text>
							Logg inn på gmail.com med adressen over. Du blir bedt om å velge et nytt passord
							første gang.
						</Text>
					) : null}

					<Heading as="h2" className="text-primary text-xl">
						2. Bli med i Slack (obligatorisk)
					</Heading>
					<Text>
						Alle i Navet må være med i Slack. Her får du viktige beskjeder og holder kontakt med
						gruppen din. Bruk Navet-adressen din når du blir med.
					</Text>
					{slackInviteLink ? (
						<Button href={slackInviteLink} className="bg-primary rounded-md px-5 py-3 text-white">
							Bli med i Slack
						</Button>
					) : (
						<Text>Svar på denne e-posten for å få en invitasjon til Slack.</Text>
					)}
					<Heading as="h2" className="text-primary text-xl">
						3. Logg inn i Bifrost
					</Heading>
					<Text>
						På ifinavet.no finner studentene arrangementene våre. Bifrost er Navets interne
						plattform, der vi planlegger alle arrangementene og holder orden på den daglige driften.
					</Text>
					<Text>
						Etter at du har logget inn på Google, går du til{" "}
						<a className="text-primary underline" href={BIFROST_URL}>
							bifrost.ifinavet.no
						</a>{" "}
						og logger inn med den samme Navet-kontoen.
					</Text>

					<Button href={BIFROST_URL} className="bg-primary rounded-md px-5 py-3 text-white">
						Åpne Bifrost
					</Button>

					<Text className="py-4 text-sm text-gray-700">
						Har du spørsmål, kan du svare på denne e-posten.
					</Text>
				</Container>
			</Tailwind>
		</Html>
	);
}

WorkspaceWelcomeEmail.PreviewProps = {
	firstName: "Ola",
	workspaceEmail: "ola.nordmann@ifinavet.no",
	temporaryPassword: "Midlertidig-passord",
	slackInviteLink: "https://join.slack.com/t/ifinavet/shared_invite/eksempel",
} satisfies WorkspaceWelcomeEmailProps;
