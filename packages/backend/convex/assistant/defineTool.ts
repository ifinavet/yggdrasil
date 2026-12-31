import { type ToolExecutionOptions, tool } from "ai";
import type { Infer } from "convex/values";
import type { z } from "zod";
import type { toolCall } from "./schema";

type ToolCall = Infer<typeof toolCall>;

export type ToolOutput = Readonly<{
	text: string;
	links?: ToolCall["links"];
	outcome?: ToolCall["outcome"];
	isRestricted?: boolean;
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
		execute,
		toModelOutput: ({ output }) => ({ type: "text", value: output.text }),
	});
