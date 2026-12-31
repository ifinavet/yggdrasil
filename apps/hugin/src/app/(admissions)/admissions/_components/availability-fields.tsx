"use client";
import {
	AVAILABILITY_INTERVAL_MINUTES,
	type AvailabilityWindow,
	hasValidHours,
	MAX_ADMISSION_AVAILABILITY_WINDOWS,
} from "@workspace/shared/admissions";
import { formatClockTime as clock, MINUTE_MS } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Box } from "@workspace/ui/components/box";

import { Checkbox } from "@workspace/ui/components/checkbox";
import { Input } from "@workspace/ui/components/input";
import { Plus } from "lucide-react";
import type { Period } from "./application";

type Hours = Pick<Period, "dayStart" | "dayEnd">;
export function AvailabilityFields({
	dates,
	hours,
	windows,
	onChange,
}: Readonly<{
	dates: { day: string; label: string }[];
	hours: Hours;
	windows: AvailabilityWindow[];
	onChange: (windows: AvailabilityWindow[]) => void;
}>) {
	function updateDay(day: string, values: AvailabilityWindow[]) {
		onChange(
			[...windows.filter((window) => window.day !== day), ...values].sort((a, b) =>
				a.day.localeCompare(b.day),
			),
		);
	}
	return (
		<div className="grid gap-2">
			{dates.map(({ day, label }) => {
				const dayWindows = windows.filter((window) => window.day === day);
				const isSelected = dayWindows.length > 0;
				const isValid = hasValidHours(dayWindows, hours);
				const nextWindow = findNextWindow(dayWindows, hours);
				const addWindow = () => {
					if (nextWindow) updateDay(day, [...dayWindows, { day, ...nextWindow }]);
				};
				return (
					<Box as="fieldset" tone="plain" key={day} className="min-w-0 rounded-xl px-4 py-3">
						<legend className="sr-only">{label}</legend>
						<label
							className="flex cursor-pointer items-center gap-3 text-sm font-medium"
							htmlFor={`interview-day-${day}`}
						>
							<Checkbox
								id={`interview-day-${day}`}
								aria-label={`Velg ${label}`}
								checked={isSelected}
								disabled={!isSelected && windows.length >= MAX_ADMISSION_AVAILABILITY_WINDOWS}
								onCheckedChange={(checked) => (checked === true ? addWindow() : updateDay(day, []))}
							/>
							{label}
						</label>
						{dayWindows.map((window, index) => {
							const id = `time-${day}-${index}`;
							const updateWindow = (key: "start" | "end", minutes: number) =>
								updateDay(
									day,
									dayWindows.map((item) => (item === window ? { ...item, [key]: minutes } : item)),
								);
							return (
								<div className="mt-3 flex flex-wrap items-end gap-3" key={id}>
									{(["start", "end"] as const).map((key) => (
										<label
											className="grid min-w-0 flex-1 gap-1 text-sm"
											key={key}
											htmlFor={`${id}-${key}`}
										>
											{key === "start" ? "Fra" : "Til"}
											<Input
												type="time"
												id={`${id}-${key}`}
												step={AVAILABILITY_INTERVAL_MINUTES * 60}
												min={clock(hours.dayStart)}
												max={clock(hours.dayEnd)}
												value={Number.isFinite(window[key]) ? clock(window[key]) : ""}
												aria-invalid={!isValid}
												required
												onChange={(event) =>
													updateWindow(key, event.currentTarget.valueAsNumber / MINUTE_MS)
												}
											/>
										</label>
									))}
									<ActionButton
										hint="Fjern bare dette tidsrommet fra dagen."
										type="button"
										variant="ghost"
										aria-label={`Fjern tidsrom ${index + 1} for ${label}`}
										onClick={() =>
											updateDay(
												day,
												dayWindows.filter((item) => item !== window),
											)
										}
									>
										Fjern
									</ActionButton>
								</div>
							);
						})}
						{isSelected && !isValid && (
							<p role="alert" className="mt-2 text-sm text-destructive">
								Velg hele kvarter mellom {clock(hours.dayStart)} og {clock(hours.dayEnd)}. Slutt må
								være etter start, og tidsrommene kan ikke overlappe.
							</p>
						)}
						{isSelected && (
							<ActionButton
								hint="Legg til et nytt tidsrom på denne dagen."
								disabled={
									!isValid || !nextWindow || windows.length >= MAX_ADMISSION_AVAILABILITY_WINDOWS
								}
								type="button"
								variant="link"
								className="mt-2 px-0"
								onClick={addWindow}
							>
								<Plus aria-hidden />
								Legg til tidsrom
							</ActionButton>
						)}
					</Box>
				);
			})}
		</div>
	);
}
function findNextWindow(windows: AvailabilityWindow[], hours: Hours) {
	let start = hours.dayStart;
	for (const time of [...windows].sort((a, b) => a.start - b.start)) {
		if (time.start - start >= AVAILABILITY_INTERVAL_MINUTES)
			return { start, end: Math.min(start + 60, time.start) };
		start = Math.max(start, time.end);
	}
	if (hours.dayEnd - start < AVAILABILITY_INTERVAL_MINUTES) return;
	return { start, end: Math.min(start + 60, hours.dayEnd) };
}
