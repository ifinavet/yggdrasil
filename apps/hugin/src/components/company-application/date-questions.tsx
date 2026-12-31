import { Note } from "@workspace/ui/components/note";
import { DateCalendar } from "@/components/date-calendar";
import { buildQuestionIds, formatFieldError } from "@/components/input-cards/question-block";
import { TEXT_LIMITS } from "@/lib/company-application";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";
import {
	ApplicationQuestion,
	buildAnswerAria,
	FormSection,
	LongTextAnswer,
} from "./application-question";
import type { ApplicationFormApi } from "./use-application-form";

export function DateQuestions({
	form,
	dates,
}: Readonly<{ form: ApplicationFormApi; dates: readonly string[] }>) {
	return (
		<>
			<FormSection>{COPY.sections.dates}</FormSection>

			<form.Field name="availableDates">
				{(field) => {
					const error = formatFieldError(field);
					return (
						<ApplicationQuestion name="availableDates" label={COPY.dates.label} error={error}>
							{dates.length === 0 ? (
								<Note tone="warn">{COPY.dates.none}</Note>
							) : (
								<DateCalendar
									dates={dates}
									value={field.state.value}
									onChange={field.handleChange}
									isInvalid={Boolean(error)}
									labelledBy={buildQuestionIds("availableDates").promptId}
									describedBy={buildAnswerAria("availableDates", error)["aria-describedby"]}
								/>
							)}
						</ApplicationQuestion>
					);
				}}
			</form.Field>

			<form.Field name="datePreferences">
				{(field) => {
					const error = formatFieldError(field);
					return (
						<ApplicationQuestion
							name="datePreferences"
							label={COPY.datePreferences.label}
							labelTargetId="datePreferences"
							error={error}
						>
							<LongTextAnswer
								id="datePreferences"
								value={field.state.value}
								onValueChange={field.handleChange}
								isInvalid={Boolean(error)}
								maxLength={TEXT_LIMITS.datePreferences}
								rows={2}
								className="min-h-[72px]"
								{...buildAnswerAria("datePreferences", error)}
							/>
						</ApplicationQuestion>
					);
				}}
			</form.Field>
		</>
	);
}
