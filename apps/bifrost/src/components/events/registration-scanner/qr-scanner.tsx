"use client";

import { Button } from "@workspace/ui/components/button";
import { Scanner, type ScannerErrorKind } from "@yudiel/react-qr-scanner";
import { useState } from "react";
import { toast } from "sonner";

const ERROR_MESSAGES: Record<ScannerErrorKind, string> = {
	"permission-denied": "Kameraet mangler tillatelse. Gi tilgang og prøv igjen.",
	"no-camera": "Fant ingen kamera på denne enheten.",
	"in-use": "Kameraet er i bruk av en annen app eller fane.",
	overconstrained: "Kameraet støtter ikke de nødvendige innstillingene.",
	"insecure-context": "Kameraet krever en sikker tilkobling (HTTPS).",
	unsupported: "Nettleseren støtter ikke kamerabruk.",
	aborted: "Kameraet ble avbrutt. Prøv igjen.",
	security: "Nettleseren blokkerte tilgang til kameraet.",
	"type-error": "Kunne ikke starte kameraet med disse innstillingene.",
	unknown: "Kunne ikke starte skanneren.",
};

export default function QRScanner({
	onDecodedAction,
}: Readonly<{
	onDecodedAction: (text: string) => void;
}>) {
	const [isPaused, setIsPaused] = useState(false);

	return (
		<div className="grid max-w-[480px] gap-2">
			<Scanner
				formats={["qr_code"]}
				constraints={{ facingMode: "environment" }}
				paused={isPaused}
				components={{ finder: true }}
				classNames={{
					container: "relative aspect-square w-full overflow-hidden rounded-lg bg-black",
					video: "h-full w-full object-cover",
				}}
				onScan={(codes) => {
					const value = codes[0]?.rawValue;
					if (value) onDecodedAction(value);
				}}
				onError={(error) => {
					setIsPaused(true);
					toast.error(ERROR_MESSAGES[error.kind]);
				}}
			/>
			<Button type="button" variant="outline" onClick={() => setIsPaused(!isPaused)}>
				{isPaused ? "Slå på kameraet" : "Slå av kameraet"}
			</Button>
		</div>
	);
}
