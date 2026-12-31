import type { ModelMessage, ToolCallPart } from "ai";
import type { ToolOutput } from "./defineTool";

type FinishedCall = Readonly<{ call: Omit<ToolCallPart, "type">; output: ToolOutput }>;

export class FinishedLookups {
	private readonly messages: ModelMessage[] = [];
	private interrupted: FinishedCall[] = [];
	private roundCount = 0;

	get rounds() {
		return this.roundCount;
	}

	get interruptedCalls(): readonly FinishedCall[] {
		return this.interrupted;
	}

	addResult({ toolCallId, toolName, input }: FinishedCall["call"], output: ToolOutput) {
		this.interrupted.push({ call: { toolCallId, toolName, input }, output });
	}

	finishRound(messages: readonly ModelMessage[]) {
		this.messages.push(...messages);
		const results = messages.flatMap(({ role, content }) => (role === "tool" ? content : []));
		const finishedIds = new Set(
			results.map((result) => result.type === "tool-result" && result.toolCallId),
		);
		this.interrupted = this.interrupted.filter(({ call }) => !finishedIds.has(call.toolCallId));
		this.roundCount++;
	}

	collect(): ModelMessage[] {
		if (this.interrupted.length > 0)
			this.finishRound([
				{
					role: "assistant",
					content: this.interrupted.map(({ call }) => ({ type: "tool-call", ...call })),
				},
				{
					role: "tool",
					content: this.interrupted.map(({ call: { toolCallId, toolName }, output }) => ({
						type: "tool-result",
						toolCallId,
						toolName,
						output: { type: "text", value: output.text },
					})),
				},
			]);
		return [...this.messages];
	}
}
