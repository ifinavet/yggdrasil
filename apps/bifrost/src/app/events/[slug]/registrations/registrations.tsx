"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { type Preloaded, useMutation, usePreloadedQuery } from "convex/react";
import { Copy, Mails } from "lucide-react";
import { usePostHog } from "posthog-js/react";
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
	const handleDeleteRegistration = (registrationId: Id<"registrations">) => {
		const name = [...registrations.registered, ...registrations.waitlist].find(
			({ _id }) => _id === registrationId,
		)?.userName;
		return undoableDelete(`${name ?? "Deltakeren"} er meldt av`, () =>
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
					description: `${error.name}: ${error.message}`,
				});

				postHog.captureException("bifrost-registration_delete_error", {
					site: "bifrost",
					error,
					registrationId,
				});
			});
	};

	const updateRegistration = useMutation(api.events.registrations.mutations.updateAttendance);
	const handleUpdateRegistration = (registrationId: Id<"registrations">, newStatus: string) => {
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
					description: `${error.name}: ${error.message}`,
				});

				postHog.captureException("bifrost-registration_update_error", {
					site: "bifrost",
					error,
					registrationId,
					newStatus,
				});
			});
	};

	const handleSendEmail = async (registered: boolean, copy: boolean) => {
		const registrationsToUse = registered ? registrations.registered : registrations.waitlist;
		const emails = registrationsToUse
			.filter((reg) => reg.status !== "pending" && reg.userEmail !== "")
			.map((reg) => reg.userEmail);

		if (copy) {
			try {
				await navigator.clipboard.writeText(emails.join("\n"));
				toast.success("E-postlisten er kopiert til utklippstavlen");
			} catch {
				toast.error("Kunne ikke kopiere e-postlisten. Prøv igjen.");
			}
			return;
		}

		if (emails.length === 0) {
			toast.error("Ingen e-poster å sende til");
			return;
		}

		const mailto = `mailto:?bcc=${encodeURIComponent(emails.join(","))}`;
		window.open(mailto, "_blank", "noopener,noreferrer");
	};

	const handleCopyParticipantList = async () => {
		const participantList = registrations.registered
			.map((registration) => {
				return `${registration.userName}\t${registration.userEmail.split("@")[0]}`;
			})
			.join("\n");

		try {
			await navigator.clipboard.writeText(participantList);
			toast.success("Deltaker liste kopiert");
		} catch {
			toast.error("Kunne ikke kopiere deltakerlisten. Prøv igjen.");
		}
	};

	const columns = createColumns(
		(registrationId) => void handleDeleteRegistration(registrationId),
		(registrationId, newStatus) => void handleUpdateRegistration(registrationId, newStatus),
	);

	const registeredData =
		registrations?.registered?.map(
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
		) ?? [];

	const waitlistData =
		registrations.waitlist?.map(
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
		) ?? [];

	return (
		<Tabs defaultValue="registered">
			<div className="flex w-full justify-between">
				<TabsList>
					<TabsTrigger value="registered">Påmeldte</TabsTrigger>
					<TabsTrigger value="waitlist" disabled={waitlistData.length === 0}>
						Venteliste
					</TabsTrigger>
				</TabsList>
				<QRScannerDialog />
			</div>
			<TabsContent value="registered">
				<div className="my-2 flex flex-wrap items-center justify-between border-b">
					<h2 className="scroll-m-20 text-2xl font-semibold tracking-tight first:mt-0">Påmeldte</h2>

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
												onClick={() => void handleSendEmail(true, false)}
												type="button"
												variant="default"
											>
												Send epost til deltakerne
											</Button>
											<Button onClick={() => void handleSendEmail(true, true)}>
												Kopier epost listen
											</Button>
										</div>
									</PopoverContent>
								</Popover>
							</div>
						</EventGuideHint>
						<Button
							variant="outline"
							className="mb-3"
							onClick={() => void handleCopyParticipantList()}
						>
							<Copy size={4} /> Kopier deltakerliste
						</Button>
					</div>
				</div>
				<DataTable
					columns={columns}
					data={registeredData}
					empty_message="Fant ingen påmeldte"
					className="overflow-clip rounded-lg"
				/>
			</TabsContent>

			<TabsContent value="waitlist">
				<div className="mt-4 mb-2">
					<h2 className="scroll-m-20 border-b pb-2 text-2xl font-semibold tracking-tight first:mt-0">
						Venteliste
					</h2>
				</div>
				<DataTable
					columns={columns}
					data={waitlistData}
					empty_message="Ingen på venteliste"
					className="overflow-clip rounded-lg"
				/>
			</TabsContent>
		</Tabs>
	);
}
