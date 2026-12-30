import { Text } from "react-email";
import { EmailLayout, SummaryTable } from "../components/email-layout.js";

export default function CompanyInterestEmail({
	companyName,
	email,
}: Readonly<{ companyName: string; email: string }>) {
	return (
		<EmailLayout preview={`${companyName} vil vite når søknadene åpner`} showSignature={false}>
			<Text>{`${companyName} vil ha beskjed når søknadene om bedriftspresentasjon åpner. Svar på denne e-posten for å skrive til dem.`}</Text>
			<SummaryTable
				rows={[
					["Bedrift", companyName],
					["E-post", email],
				]}
			/>
		</EmailLayout>
	);
}

CompanyInterestEmail.PreviewProps = {
	companyName: "Fjordkode AS",
	email: "ingrid@fjordkode.no",
};
