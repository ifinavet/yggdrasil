import { CharacterCount } from "@workspace/ui/components/character-count";
import { ChoiceGroup } from "@workspace/ui/components/choice-group";
import { buildQuestionIds, formatFieldError } from "@/components/input-cards/question-block";
import { TEXT_LIMITS } from "@/lib/company-application";
import { formatProductDescription } from "@/lib/company-application-format";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";
import {
	ApplicationQuestion,
	buildAnswerAria,
	FormSection,
	LongTextAnswer,
	TextAnswer,
} from "./application-question";
import type { ApplicationFormApi } from "./use-application-form";

export function EventQuestions({
	form,
	products,
}: Readonly<{
	form: ApplicationFormApi;
	products: readonly { _id: string; name: string; maxStudents?: number; unitPriceOre?: number }[];
}>) {
	return (
		<>
			<FormSection>{COPY.sections.event}</FormSection>

			<form.Field name="productId">
				{(field) => {
					const error = formatFieldError(field);
					return (
						<ApplicationQuestion name="productId" label={COPY.product.label} error={error}>
							<ChoiceGroup
								name="productId"
								options={products.map((product) => ({
									value: product._id,
									label: product.name,
									description: formatProductDescription(product),
								}))}
								value={field.state.value}
								onChange={field.handleChange}
								isInvalid={Boolean(error)}
								labelledBy={buildQuestionIds("productId").promptId}
								describedBy={buildAnswerAria("productId", error)["aria-describedby"]}
							/>
						</ApplicationQuestion>
					);
				}}
			</form.Field>

			<form.Field name="students">
				{(field) => {
					const error = formatFieldError(field);
					return (
						<ApplicationQuestion
							name="students"
							label={COPY.students.label}
							labelTargetId="students"
							error={error}
						>
							<TextAnswer
								id="students"
								value={field.state.value}
								onValueChange={field.handleChange}
								isInvalid={Boolean(error)}
								{...buildAnswerAria("students", error)}
							/>
						</ApplicationQuestion>
					);
				}}
			</form.Field>

			<form.Field name="description">
				{(field) => {
					const error = formatFieldError(field);
					const aria = buildAnswerAria("description", error);
					return (
						<ApplicationQuestion
							name="description"
							label={COPY.description.label}
							labelTargetId="description"
							error={error}
						>
							<LongTextAnswer
								id="description"
								value={field.state.value}
								onValueChange={field.handleChange}
								isInvalid={Boolean(error)}
								maxLength={TEXT_LIMITS.description}
								rows={4}
								{...aria}
								aria-describedby={[aria["aria-describedby"], "description-count"]
									.filter(Boolean)
									.join(" ")}
							/>
							<CharacterCount
								id="description-count"
								length={field.state.value.length}
								max={TEXT_LIMITS.description}
							/>
						</ApplicationQuestion>
					);
				}}
			</form.Field>
		</>
	);
}
