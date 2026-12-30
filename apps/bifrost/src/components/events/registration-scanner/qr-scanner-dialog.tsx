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
import RegisterAttendanceByQr from "./register-by-qr-code";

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
				toast.success("Registration successful", {
					description: formatOsloDate(Date.now(), DATE_PATTERNS.fullDateTime),
				});

				postHog.capture("bifrost-attendance_updated", {
					site: "bifrost",
					newStatus,
					registrationId,
				});
			})
			.catch((e) => {
				toast.error("An error occurred, please try again or register manually.", {
					description:
						"If the error persists, please notify the Web Administrator. The event has been logged.",
				});

				postHog.captureException("bifrost-registration_by_qr_code_error", {
					site: "bifrost",
					registrationId,
					newStatus,
					error: e,
				});
			})
			.finally(() => setRegistrationId(null));

	return (
		<Dialog>
			<DialogTrigger asChild>
				<Button>
					<QrCode className="size-4" /> Scan QR
				</Button>
			</DialogTrigger>
			<DialogContent className="mx-auto sm:max-w-md md:max-w-xl xl:w-auto">
				<DialogHeader>
					<DialogTitle>Scan QR kode</DialogTitle>
					<DialogDescription>Bruk kameraet til å registrere oppmøte.</DialogDescription>
				</DialogHeader>
				<QRScanner onDecodedAction={(text) => setRegistrationId(text as Id<"registrations">)} />
				<p>
					<strong>Student: </strong>
					{registrant ? `${registrant?.firstName} ${registrant?.lastName}` : "venter..."}
				</p>
				{registrationId ? (
					<RegisterAttendanceByQr
						onRegisterAction={(newStatus) => void handleRegister(newStatus)}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
