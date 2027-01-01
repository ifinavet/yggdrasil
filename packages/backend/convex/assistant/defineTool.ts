import { type ToolExecutionOptions, tool } from "ai";
import type { Infer } from "convex/values";
import type { z } from "zod";
import type { toolCall } from "./schema";
import { addNewRules } from "./toolRules";

type ToolCall = Infer<typeof toolCall>;

export type ToolOutput = Readonly<{
	text: string;
	links?: ToolCall["links"];
	outcome?: ToolCall["outcome"];
	isRestricted?: boolean;
	rules?: readonly string[];
}>;

export const defineTool = <Input>(
	description: string,
	inputSchema: z.ZodType<Input>,
	execute: (
		input: Input,
		options: ToolExecutionOptions<unknown>,
	) => ToolOutput | Promise<ToolOutput>,
) =>
	tool({
		description,
		inputSchema,
		execute: async (input, options) => {
			const { rules = [], ...output } = await execute(input, options);
			return { ...output, text: addNewRules(output.text, rules, options.messages) };
		},
		toModelOutput: ({ output }) => ({ type: "text", value: output.text }),
	});
