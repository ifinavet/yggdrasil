import { getLanguageModel } from "./model";

const MAX_SMALL_STEPS = 3;
const CHANGE_TOOLS = new Set(["find_actions", "propose_action"]);

type Step = Readonly<{ toolCalls: readonly { toolName: string }[] }>;

export class ModelChoice {
	private stepCount = 0;
	private hasChange = false;

	private get firstModel() {
		const isLargeTask = this.hasChange || this.stepCount >= MAX_SMALL_STEPS;
		return isLargeTask ? undefined : process.env.ASSISTANT_FIRST_MODEL;
	}

	readonly canPropose = () => !this.firstModel;

	chooseModel() {
		return getLanguageModel(this.firstModel);
	}

	finishStep({ toolCalls }: Step) {
		this.stepCount++;
		this.hasChange ||= toolCalls.some(({ toolName }) => CHANGE_TOOLS.has(toolName));
	}
}
