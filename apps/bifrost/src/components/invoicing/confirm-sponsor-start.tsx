"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	SPONSOR_BASIS_MAX_LENGTH,
	sponsorStartSchema,
} from "@workspace/shared/organization/sponsor-start";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Calendar } from "@workspace/ui/components/calendar";
import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { Textarea } from "@workspace/ui/components/textarea";
import { useMutation } from "convex/react";
import { format, parseISO } from "date-fns";
import { nb } from "date-fns/locale";
import { CalendarIcon } from "lucide-react";
import { toast } from "sonner";

const YEARS_BACK = 10;

export function ConfirmSponsorStart({ companyId }: Readonly<{ companyId: Id<"companies"> }>) {
	const confirmStart = useMutation(api.companies.mutations.confirmSponsorStart);
	const today = new Date();
	const form = useForm({
		defaultValues: { startDate: "", basis: "" },
		validators: { onSubmit: sponsorStartSchema },
		onSubmit: async ({ value }) => {
			try {
				await confirmStart({ companyId, ...value });
				toast.success("Startdatoen er bekreftet.");
			} catch (error) {
				toast.error(convexErrorMessage(error, "Kunne ikke bekrefte startdatoen."));
			}
		},
	});

	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);

	return (
		<Popover>
			<PopoverTrigger asChild>
				<Button size="sm" variant="outline">
					<CalendarIcon className="text-muted-foreground" />
					Velg startdato
				</Button>
			</PopoverTrigger>
			<PopoverContent className="w-auto p-0" align="start">
				<form
					noValidate
					onSubmit={(event) => {
						event.preventDefault();
						void form.handleSubmit();
					}}
				>
					<form.Field name="startDate">
						{(field) => (
							<Calendar
								mode="single"
								ISOWeek
								locale={nb}
								captionLayout="dropdown"
								startMonth={new Date(today.getFullYear() - YEARS_BACK, 0)}
								endMonth={today}
								selected={field.state.value ? parseISO(field.state.value) : undefined}
								onSelect={(date) => field.handleChange(date ? format(date, "yyyy-MM-dd") : "")}
								disabled={{ after: today }}
							/>
						)}
					</form.Field>
					<div className="grid w-0 min-w-full gap-3 border-t p-3">
						<form.Field name="basis">
							{(field) => {
								const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
								return (
									<Field data-invalid={isInvalid}>
										<FieldLabel htmlFor="sponsor-start-basis">Grunnlag</FieldLabel>
										<Textarea
											id="sponsor-start-basis"
											rows={2}
											maxLength={SPONSOR_BASIS_MAX_LENGTH}
											placeholder="Avtale signert 12.08.2026"
											aria-invalid={isInvalid}
											value={field.state.value}
											onBlur={field.handleBlur}
											onChange={(event) => field.handleChange(event.target.value)}
										/>
										{isInvalid && <FieldError errors={field.state.meta.errors} />}
									</Field>
								);
							}}
						</form.Field>
						<form.Subscribe selector={({ values }) => values.startDate}>
							{(startDate) => (
								<Button type="submit" size="sm" disabled={!startDate || isSubmitting}>
									{startDate
										? `Bekreft ${format(parseISO(startDate), "d. MMMM yyyy", { locale: nb })}`
										: "Velg en dag"}
								</Button>
							)}
						</form.Subscribe>
					</div>
				</form>
			</PopoverContent>
		</Popover>
	);
}
