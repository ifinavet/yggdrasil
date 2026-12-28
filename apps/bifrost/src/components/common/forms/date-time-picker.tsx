import { DATE_PATTERNS } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { Calendar } from "@workspace/ui/components/calendar";
import { type FormField, LabeledField } from "@workspace/ui/components/form-fields";
import { Input } from "@workspace/ui/components/input";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { cn } from "@workspace/ui/lib/utils";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import { CalendarIcon } from "lucide-react";
export default function DateTimePicker({
	field,
	label,
	description,
	latestDate,
}: Readonly<{
	field: FormField<Date | undefined, Date>;
	label: string;
	description?: string;
	latestDate?: Date;
}>) {
	const handleDateChange = (date: Date | undefined) => {
		if (date) {
			const currentDateTime = field.state.value ?? new Date();
			const newDateTime = new Date(date);
			newDateTime.setHours(currentDateTime.getHours());
			newDateTime.setMinutes(currentDateTime.getMinutes());
			newDateTime.setSeconds(currentDateTime.getSeconds());
			newDateTime.setMilliseconds(currentDateTime.getMilliseconds());
			field.handleChange(newDateTime);
		}
	};

	const handleTimeChange = (timeValue: string) => {
		if (timeValue) {
			const [hours, minutes] = timeValue.split(":").map(Number);
			if (hours !== undefined && minutes !== undefined) {
				const currentDateTime = field.state.value ?? new Date();
				const newDateTime = new Date(currentDateTime);
				newDateTime.setHours(hours);
				newDateTime.setMinutes(minutes);
				field.handleChange(newDateTime);
			}
		}
	};

	return (
		<LabeledField field={field} label={label} description={description}>
			{(control) => (
				<div className="flex flex-wrap gap-6">
					<Popover>
						<PopoverTrigger asChild>
							<Button
								variant={"outline"}
								className={cn(
									"w-60 pl-3 text-left font-normal",
									!field.state.value && "text-muted-foreground",
								)}
							>
								{field.state.value ? (
									format(field.state.value, DATE_PATTERNS.longDate, { locale: nb })
								) : (
									<span>Pick a date</span>
								)}
								<CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
							</Button>
						</PopoverTrigger>
						<PopoverContent className="w-auto p-0" align="start">
							<Calendar
								mode="single"
								ISOWeek={true}
								locale={nb}
								selected={field.state.value}
								onSelect={handleDateChange}
								captionLayout="dropdown"
								disabled={latestDate ? { after: latestDate } : undefined}
								endMonth={latestDate}
							/>
						</PopoverContent>
					</Popover>
					<Input
						type="time"
						lang="nb"
						{...control}
						name={field.name}
						value={field.state.value ? format(field.state.value, DATE_PATTERNS.time) : ""}
						onChange={(e) => handleTimeChange(e.target.value)}
						onBlur={field.handleBlur}
						className="w-fit appearance-none bg-background [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none"
					/>
				</div>
			)}
		</LabeledField>
	);
}
