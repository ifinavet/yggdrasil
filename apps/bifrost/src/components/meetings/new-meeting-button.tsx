"use client";

import { api } from "@workspace/backend/convex/api";
import { formatDay } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { TitledPopover } from "@workspace/ui/components/titled-popover";
import { useMutation, useQuery } from "convex/react";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PlanForm } from "./plan-form";

export function NewMeetingButton() {
	const settings = useQuery(api.boardMeetings.settings.get, {});
	const create = useMutation(api.boardMeetings.meetings.create);
	const [open, setOpen] = useState(false);

	const trigger = (
		<Button variant="outline" disabled={!settings}>
			<Plus aria-hidden /> Nytt møte
		</Button>
	);
	if (!settings) return trigger;

	return (
		<TitledPopover
			open={open}
			onOpenChange={setOpen}
			trigger={trigger}
			title="Nytt møte"
			description={`Innkallingen sendes ${settings.noticeDays} dager før, eller med en gang hvis møtet er tidligere enn det.`}
		>
			<PlanForm
				plan={{ date: "", time: settings.time, room: settings.room }}
				submitLabel="Opprett møtet"
				onSubmit={async (plan) => {
					await create(plan);
					toast.success(`Møtet ${formatDay(plan.date, "longNoYear")} er opprettet.`);
					setOpen(false);
				}}
			/>
		</TitledPopover>
	);
}
