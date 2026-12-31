"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { Heading } from "@workspace/ui/components/title";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { copyText } from "@workspace/ui/lib/copy-text";
import { type Preloaded, useMutation, usePreloadedQuery } from "convex/react";
import { Copy, Mails } from "lucide-react";
import { usePostHog } from "posthog-js/react";
import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { DataTable } from "@/components/common/tables/table";
import { EventGuideHint } from "@/components/events/guide";
import QRScannerDialog from "@/components/events/registration-scanner/qr-scanner-dialog";
import { createColumns, type Registration } from "@/components/events/registrations/columns";

export function Registrations({
	preloadedRegistrations,
}: Readonly<{
	preloadedRegistrations: Preloaded<typeof api.events.registrations.queries.getByEventId>;
}>) {
	const registrations = usePreloadedQuery(preloadedRegistrations);

	const postHog = usePostHog();

	const deleteRegistration = useMutation(api.events.registrations.mutations.unregister);
	const undoableDelete = useUndoableDelete();
	const handleDeleteRegistration = useCallback(
		({ registrationId, userName }: Registration) => {
			return undoableDelete(`${userName || "Deltakeren"} er meldt av`, () =>
				deleteRegistration({ id: registrationId }),
			)
				.then((removed) => {
					postHog.capture("bifrost-registration_deleted", {
						eventId: removed.eventId,
						registrationId: removed.registrationId,
						status: removed.status,
					});
				})
				.catch((error) => {
					toast.error("Det oppsto en feil ved sletting av registreringen", {
						description: getConvexErrorMessage(error),
					});

					postHog.captureException(error, {
						site: "bifrost",
						error_name: "bifrost-registration_delete_error",
						registrationId,
					});
				});
		},
		[deleteRegistration, undoableDelete, postHog],
	);

	const updateRegistration = useMutation(api.events.registrations.mutations.updateAttendance);
	const handleUpdateRegistration = useCallback(
		(registrationId: Id<"registrations">, newStatus: string) => {
			return updateRegistration({
				id: registrationId,
				newStatus: newStatus as "confirmed" | "late" | "no_show",
			})
				.then(() => {
					postHog.capture("bifrost-attendance_updated", {
						site: "bifrost",
						newStatus,
						registrationId,
					});

					toast.success("Registreringen ble oppdatert", {
						description: formatOsloDate(Date.now(), DATE_PATTERNS.fullDateTime),
					});
				})
				.catch((error) => {
					toast.error("Det oppsto en feil ved oppdatering av registreringen", {
						description: getConvexErrorMessage(error),
					});

					postHog.captureException(error, {
						site: "bifrost",
						error_name: "bifrost-registration_update_error",
						registrationId,
						newStatus,
					});
				});
		},
		[updateRegistration, postHog],
	);

	const handleSendEmail = (isRegistered: boolean, isCopyOnly: boolean) => {
		const recipientRegistrations = isRegistered ? registrations.registered : registrations.waitlist;
		const emails = recipientRegistrations
			.filter((registration) => registration.status !== "pending" && registration.userEmail !== "")
			.map((registration) => registration.userEmail);

		if (isCopyOnly) {
			copyText(
				emails.join("\n"),
				"E-postlisten er kopiert til utklippstavlen",
				"Kunne ikke kopiere e-postlisten. Prøv igjen.",
			);
			return;
		}

		if (emails.length === 0) {
			toast.error("Ingen e-poster å sende til");
			return;
		}

		const mailto = `mailto:?bcc=${encodeURIComponent(emails.join(","))}`;
		window.open(mailto, "_blank", "noopener,noreferrer");
	};

	const handleCopyParticipantList = () => {
		const participantList = registrations.registered
			.map((registration) => {
				return `${registration.userName}\t${registration.userEmail.split("@")[0]}`;
			})
			.join("\n");

		copyText(
			participantList,
			"Deltaker liste kopiert",
			"Kunne ikke kopiere deltakerlisten. Prøv igjen.",
		);
	};

	const columns = useMemo(
		() => createColumns(handleDeleteRegistration, handleUpdateRegistration),
		[handleDeleteRegistration, handleUpdateRegistration],
	);

	const toRows = (list: NonNullable<typeof registrations>["registered"] = []) =>
		list.map(
			(registration) =>
				({
					registrationId: registration._id,
					userName: registration.userName,
					studentId: registration.studentId,
					note: registration.note,
					status: registration.status,
					registrationTime: new Date(registration.registrationTime),
					attendanceStatus: registration.attendanceStatus,
				}) as Registration,
		);
	const registeredRows = toRows(registrations?.registered);
	const waitlistRows = toRows(registrations.waitlist);

	return (
		<Tabs defaultValue="registered">
			<div className="flex w-full justify-between">
				<TabsList>
					<TabsTrigger value="registered">Påmeldte</TabsTrigger>
					<TabsTrigger value="waitlist" disabled={waitlistRows.length === 0}>
						Venteliste
					</TabsTrigger>
				</TabsList>
				<QRScannerDialog />
			</div>
			<TabsContent value="registered">
				<div className="my-2 flex flex-wrap items-center justify-between border-b">
					<Heading>Påmeldte</Heading>

					<div className="flex flex-wrap gap-2 md:gap-4">
						<EventGuideHint step="email">
							<div className="mb-3">
								<Popover>
									<PopoverTrigger asChild>
										<Button variant="outline">
											<Mails size={4} /> Send e-post
										</Button>
									</PopoverTrigger>
									<PopoverContent>
										<div className="flex flex-col gap-4">
											<Button
												onClick={() => handleSendEmail(true, false)}
												type="button"
												variant="default"
											>
												Send epost til deltakerne
											</Button>
											<Button onClick={() => handleSendEmail(true, true)}>
												Kopier epost listen
											</Button>
										</div>
									</PopoverContent>
								</Popover>
							</div>
						</EventGuideHint>
						<Button variant="outline" className="mb-3" onClick={handleCopyParticipantList}>
							<Copy size={4} /> Kopier deltakerliste
						</Button>
					</div>
				</div>
				<DataTable
					columns={columns}
					data={registeredRows}
					getRowId={({ registrationId }) => registrationId}
					emptyMessage="Fant ingen påmeldte"
				/>
			</TabsContent>

			<TabsContent value="waitlist">
				<div className="mt-4 mb-2">
					<Heading hasUnderline>Venteliste</Heading>
				</div>
				<DataTable
					columns={columns}
					data={waitlistRows}
					getRowId={({ registrationId }) => registrationId}
					emptyMessage="Ingen på venteliste"
				/>
			</TabsContent>
		</Tabs>
	);
}
