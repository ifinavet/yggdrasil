type Envelope = Readonly<{
	from: string;
	replyTo: readonly string[];
	to: readonly string[];
	cc: readonly string[];
	bcc: readonly string[];
	subject: string;
}>;

const joinAddresses = (addresses: readonly string[]) => addresses.join(", ");

export const listEmailFields = ({ from, replyTo, to, cc, bcc, subject }: Envelope) =>
	[
		{ label: "Fra", to: from },
		{ label: "Svar går til", to: joinAddresses(replyTo) },
		{ label: "Til", to: joinAddresses(to) },
		{ label: "Kopi", to: joinAddresses(cc) },
		{ label: "Blindkopi", to: joinAddresses(bcc) },
		{ label: "Emne", to: subject },
	].filter((field) => field.to);

export const formatEmailFields = (envelope: Envelope) =>
	listEmailFields(envelope)
		.map(({ label, to }) => `${label}: ${to}`)
		.join("\n");
