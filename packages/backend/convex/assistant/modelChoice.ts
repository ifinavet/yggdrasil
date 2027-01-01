import { getAnalysisModel, getFirstModel } from "./model";

const ANALYSIS_TOOLS = new Set(["get_event_figures", "get_forecast", "read_code"]);

type Step = Readonly<{ toolCalls: readonly { toolName: string }[] }>;

export class ModelChoice {
	private isAnalysis = false;

	chooseModel() {
		return this.isAnalysis ? getAnalysisModel() : getFirstModel();
	}

	finishStep({ toolCalls }: Step) {
		this.isAnalysis ||= toolCalls.some(({ toolName }) => ANALYSIS_TOOLS.has(toolName));
	}
}
