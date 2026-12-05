import { createNextConfig } from "@workspace/next-config";
import { htmlLimitedBots } from "./src/lib/html-limited-bots";

export default {
	...createNextConfig({
		project: "midgard",
		widenClientFileUpload: true,
	}),
	htmlLimitedBots,
};
