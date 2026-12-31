import {
	ESCAPE_ANSWERS,
	ESCAPE_LABELS,
	FOOD_PURCHASER_LABELS,
	FOOD_PURCHASERS,
	VENUE_LABELS,
	VENUES,
} from "@workspace/shared/semester/labels";
import { ChoiceGroup } from "@workspace/ui/components/choice-group";
import { buildQuestionIds, formatFieldError } from "@/components/input-cards/question-block";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";
import { ApplicationQuestion, buildAnswerAria, FormSection } from "./application-question";
import type { ApplicationFormApi } from "./use-application-form";

const VENUE_OPTIONS = VENUES.map((value) => ({ value, label: VENUE_LABELS[value] }));
const ESCAPE_OPTIONS = ESCAPE_ANSWERS.map((value) => ({ value, label: ESCAPE_LABELS[value] }));
const FOOD_PURCHASER_OPTIONS = FOOD_PURCHASERS.map((value) => ({
	value,
	label: FOOD_PURCHASER_LABELS[value],
}));
const YES_NO = [
	{ value: "yes", label: COPY.yesNo.yes },
	{ value: "no", label: COPY.yesNo.no },
] as const;

function formatYesNo(value: boolean | null): "yes" | "no" | "" {
	if (value === null) return "";
	return value ? "yes" : "no";
}

const PURCHASER_PROMPT_ID = "food-purchaser";

export function PracticalQuestions({ form }: Readonly<{ form: ApplicationFormApi }>) {
	return (
		<>
			<FormSection>{COPY.sections.practical}</FormSection>

			<form.Field name="venue">
				{(field) => {
					const error = formatFieldError(field);
					return (
						<ApplicationQuestion name="venue" label={COPY.venue.label} error={error}>
							<ChoiceGroup
								name="venue"
								options={VENUE_OPTIONS}
								value={field.state.value}
								onChange={field.handleChange}
								isInvalid={Boolean(error)}
								labelledBy={buildQuestionIds("venue").promptId}
								describedBy={buildAnswerAria("venue", error)["aria-describedby"]}
							/>
						</ApplicationQuestion>
					);
				}}
			</form.Field>

			<form.Field name="foodPurchasedBy">
				{(purchaser) => (
					<form.Field name="foodAndDrinks">
						{(food) => {
							const foodError = formatFieldError(food);
							const purchaserError = formatFieldError(purchaser);
							const error = foodError ?? purchaserError;
							return (
								<ApplicationQuestion name="foodAndDrinks" label={COPY.food.label} error={error}>
									<ChoiceGroup
										name="foodAndDrinks"
										layout="row"
										options={YES_NO}
										value={formatYesNo(food.state.value)}
										onChange={(next) => food.handleChange(next === "yes")}
										isInvalid={Boolean(foodError)}
										labelledBy={buildQuestionIds("foodAndDrinks").promptId}
										describedBy={buildAnswerAria("foodAndDrinks", error)["aria-describedby"]}
									/>
									{food.state.value && (
										<div className="mt-3.5">
											<p id={PURCHASER_PROMPT_ID} className="m-0 mb-2 text-sm font-semibold">
												{COPY.food.purchaser}
											</p>
											<ChoiceGroup
												name="foodPurchasedBy"
												options={FOOD_PURCHASER_OPTIONS}
												value={purchaser.state.value}
												onChange={purchaser.handleChange}
												isInvalid={Boolean(purchaserError)}
												labelledBy={PURCHASER_PROMPT_ID}
												describedBy={
													buildAnswerAria("foodAndDrinks", purchaserError)["aria-describedby"]
												}
											/>
										</div>
									)}
								</ApplicationQuestion>
							);
						}}
					</form.Field>
				)}
			</form.Field>

			<form.Field name="wantsToUseEscape">
				{(field) => {
					const error = formatFieldError(field);
					return (
						<ApplicationQuestion
							name="wantsToUseEscape"
							label={COPY.escape.label}
							hint={COPY.escape.hint}
							error={error}
						>
							<ChoiceGroup
								name="wantsToUseEscape"
								layout="row"
								options={ESCAPE_OPTIONS}
								value={field.state.value}
								onChange={field.handleChange}
								isInvalid={Boolean(error)}
								labelledBy={buildQuestionIds("wantsToUseEscape").promptId}
								describedBy={
									buildAnswerAria("wantsToUseEscape", error, { hasHint: true })["aria-describedby"]
								}
							/>
						</ApplicationQuestion>
					);
				}}
			</form.Field>
		</>
	);
}
