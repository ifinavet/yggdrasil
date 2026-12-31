import { getLanguageModel } from "./model";

const MAX_SMALL_STEPS = 3;
const MAIN_MODEL_TOOLS = new Set([
	"find_actions",
	"get_event_figures",
	"get_event_traffic",
	"get_statistics",
	"get_study_programs",
	"propose_action",
]);

type Step = Readonly<{ toolCalls: readonly { toolName: string }[] }>;

export class ModelChoice {
	private stepCount = 0;
	private needsMainModel = false;

	private get firstModel() {
		const isLargeTask = this.needsMainModel || this.stepCount >= MAX_SMALL_STEPS;
		return isLargeTask ? undefined : process.env.ASSISTANT_FIRST_MODEL;
	}

	readonly canPropose = () => !this.firstModel;

	chooseModel() {
		return getLanguageModel(this.firstModel);
	}

	finishStep({ toolCalls }: Step) {
		this.stepCount++;
		this.needsMainModel ||= toolCalls.some(({ toolName }) => MAIN_MODEL_TOOLS.has(toolName));
	}
}
