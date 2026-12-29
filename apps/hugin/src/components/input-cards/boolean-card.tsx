import type { AnyFieldApi } from "@tanstack/react-form";
import { ChoiceGroup } from "@workspace/ui/components/choice-group";
import { isFieldInvalid } from "@workspace/ui/components/form-fields";
import { buildQuestionIds, formatFieldError, QuestionBlock } from "./question-block";

const CHOICES = [
	{ value: "ja", label: "Ja" },
	{ value: "nei", label: "Nei" },
] as const;

export function BooleanCard({
	field,
	number,
	label,
	required = true,
}: Readonly<{ field: AnyFieldApi; number: number; label: string; required?: boolean }>) {
	const invalid = isFieldInvalid(field);
	const { promptId, errorId } = buildQuestionIds(field.name);

	return (
		<QuestionBlock
			name={field.name}
			number={number}
			label={label}
			invalid={invalid}
			error={formatFieldError(field)}
		>
			<ChoiceGroup
				name={field.name}
				layout="row"
				options={CHOICES}
				value={field.state.value}
				onChange={(next) => field.handleChange(next)}
				invalid={invalid}
				required={required}
				labelledBy={promptId}
				describedBy={invalid ? errorId : undefined}
			/>
		</QuestionBlock>
	);
}
