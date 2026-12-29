import { tool } from "ai";
import type { Infer } from "convex/values";
import type { z } from "zod";
import type { toolCall } from "./schema";

type ToolCall = Infer<typeof toolCall>;

export type ToolOutput = Readonly<{
	text: string;
	links?: ToolCall["links"];
	outcome?: ToolCall["outcome"];
}>;

export const defineTool = <Input>(
	description: string,
	inputSchema: z.ZodType<Input>,
	execute: (input: Input) => Promise<ToolOutput>,
) =>
	tool({
		description,
		inputSchema,
		execute: (input: Input) => execute(input),
		toModelOutput: ({ output }) => ({ type: "text", value: output.text }),
	});
