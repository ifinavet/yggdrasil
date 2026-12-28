import { defineConfig } from "vitest/config";

const tests = "convex/**/*.test.ts";
const isolatedTests = "convex/**/*.isolated.test.ts";

export default defineConfig({
	test: {
		environment: "edge-runtime",
		coverage: {
			enabled: true,
			provider: "v8",
			include: [
				"convex/events/registrations/statistics.ts",
				"convex/events/food.ts",
				"convex/feedback/forms/{helpers,mutations,queries}.ts",
				"convex/feedback/responses/{access,actions,mutations,queries}.ts",
				"convex/feedback/{draw,events}.ts",
				"convex/feedback/reports/{access,build,helpers,queries,mutations,public,messages,mail,live}.ts",
				"convex/feedback/delivery/{campaigns,messages,mail,queue,workflows,http}.ts",
				"convex/emailAnalytics/capture.ts",
				"convex/feedback/manualSend/{eligibility,send}.ts",
				"convex/products/{helpers,mutations,queries,seed,sales,stats,tagging}.ts",
				"convex/engagement/{alerts,audience,backfill,snapshot,log}.ts",
				"convex/invoicing/{schedule,details,admin}.ts",
				"convex/leaderboard/{queries,ranking}.ts",
				"convex/companies/history.ts",
				"convex/users/guides/{queries,mutations}.ts",
			],
			thresholds: { 100: true },
		},
		server: { deps: { inline: ["convex-test", "@convex-dev/workflow"] } },
		projects: [
			{
				extends: true,
				test: {
					name: "shared",
					isolate: false,
					include: [tests],
					exclude: [isolatedTests],
					setupFiles: ["test/restoreSharedState.ts"],
				},
			},
			{ extends: true, test: { name: "isolated", include: [isolatedTests] } },
		],
		env: {
			APP_ENV: "test",
			CONVEX_CLOUD_URL: "https://test-placeholder.convex.cloud",
			CLERK_WEBHOOK_SECRET: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
		},
	},
});
