import StatusPage from "@/components/common/status-page";

export default function NotFound() {
	return (
		<StatusPage
			code={404}
			title="Oisann! Siden ble ikke funnet."
			description="Siden du leter etter finnes ikke, kan ha blitt flyttet eller er midlertidig utilgjengelig. Sjekk nettadressen, eller gå videre med et av valgene under."
			hints={[
				["Sjekk URL", "Vennligst kontroller at nettadressen er skrevet riktig."],
				["Gå til forsiden", "Finn det du trenger fra forsiden eller toppmenyen."],
			]}
			mailLabel="Send oss en mail"
		/>
	);
}
