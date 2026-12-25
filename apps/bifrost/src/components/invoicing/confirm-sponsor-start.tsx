"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Calendar } from "@workspace/ui/components/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { useMutation } from "convex/react";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import { CalendarIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

const YEARS_BACK = 10;

export function ConfirmSponsorStart({ companyId }: Readonly<{ companyId: Id<"companies"> }>) {
	const confirmStart = useMutation(api.companies.mutations.confirmSponsorStart);
	const [date, setDate] = useState<Date>();
	const [saving, setSaving] = useState(false);
	const today = new Date();

	const confirm = async () => {
		if (!date) return;
		setSaving(true);
		try {
			await confirmStart({ companyId, startDate: format(date, "yyyy-MM-dd") });
			toast.success("Startdatoen er bekreftet.");
		} catch (error) {
			toast.error(convexErrorMessage(error, "Kunne ikke bekrefte startdatoen."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Popover>
			<PopoverTrigger asChild>
				<Button size="sm" variant="outline">
					<CalendarIcon className="text-muted-foreground" />
					Velg startdato
				</Button>
			</PopoverTrigger>
			<PopoverContent className="w-auto p-0" align="start">
				<Calendar
					mode="single"
					ISOWeek
					locale={nb}
					captionLayout="dropdown"
					startMonth={new Date(today.getFullYear() - YEARS_BACK, 0)}
					endMonth={today}
					selected={date}
					onSelect={setDate}
					disabled={{ after: today }}
				/>
				<div className="border-t p-2">
					<Button size="sm" className="w-full" disabled={!date || saving} onClick={confirm}>
						{date ? `Bekreft ${format(date, "d. MMMM yyyy", { locale: nb })}` : "Velg en dag"}
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	);
}
