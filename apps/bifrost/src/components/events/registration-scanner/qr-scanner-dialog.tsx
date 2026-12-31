"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@workspace/ui/components/dialog";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useMutation, useQuery } from "convex/react";
import { QrCode } from "lucide-react";
import dynamic from "next/dynamic";
import { usePostHog } from "posthog-js/react";
import { useState } from "react";
import { toast } from "sonner";
import AttendanceButtons from "./attendance-buttons";

const QRScanner = dynamic(() => import("@/components/events/registration-scanner/qr-scanner"), {
	ssr: false,
	loading: () => (
		<LoadingRegion label="Starter kameraet">
			<Skeleton className="aspect-square w-full" />
		</LoadingRegion>
	),
});

export default function QRScannerDialog() {
	const [registrationId, setRegistrationId] = useState<Id<"registrations"> | null>(null);

	const registrant = useQuery(
		api.events.registrations.queries.getUserByRegistrationId,
		registrationId ? { id: registrationId } : "skip",
	);

	const postHog = usePostHog();

	const register = useMutation(api.events.registrations.mutations.updateAttendance);
	const handleRegister = (newStatus: "confirmed" | "late") =>
		register({
			id: registrationId as Id<"registrations">,
			newStatus: newStatus,
		})
			.then(() => {
				toast.success("Oppmøtet er registrert", {
					description: formatOsloDate(Date.now(), DATE_PATTERNS.fullDateTime),
				});

				postHog.capture("bifrost-attendance_updated", {
					site: "bifrost",
					newStatus,
					registrationId,
				});
			})
			.catch((error) => {
				toast.error("Kunne ikke registrere oppmøtet. Prøv igjen, eller registrer det manuelt.", {
					description: "Kontakt webansvarlig hvis feilen vedvarer. Feilen er logget.",
				});

				postHog.captureException(error, {
					site: "bifrost",
					error_name: "bifrost-registration_by_qr_code_error",
					registrationId,
					newStatus,
				});
			})
			.finally(() => setRegistrationId(null));

	return (
		<Dialog>
			<DialogTrigger asChild>
				<Button>
					<QrCode className="size-4" /> Skann QR-kode
				</Button>
			</DialogTrigger>
			<DialogContent className="mx-auto sm:max-w-md md:max-w-xl xl:w-auto">
				<DialogHeader>
					<DialogTitle>Skann QR-koden</DialogTitle>
					<DialogDescription>Bruk kameraet til å registrere oppmøte.</DialogDescription>
				</DialogHeader>
				<QRScanner onDecodedAction={(text) => setRegistrationId(text as Id<"registrations">)} />
				<p>
					<strong>Student: </strong>
					{registrant ? `${registrant?.firstName} ${registrant?.lastName}` : "venter..."}
				</p>
				{registrationId ? (
					<AttendanceButtons onRegisterAction={(newStatus) => void handleRegister(newStatus)} />
				) : null}
			</DialogContent>
		</Dialog>
	);
}
