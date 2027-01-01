import { createNextConfig } from "@workspace/next-config";

export default createNextConfig({
	project: "bifrost",
	widenClientFileUpload: false,
	devIndicators: false,
	redirects: [
		{ source: "/", destination: "/events", permanent: false },
		{ source: "/admissions", destination: "/organization?tab=admissions", permanent: false },
		{ source: "/feedback-forms", destination: "/events/feedback-forms", permanent: false },
		{ source: "/invoicing", destination: "/finance", permanent: false },
		{ source: "/invoicing/:id", destination: "/finance?invoice=:id", permanent: false },
		{ source: "/products", destination: "/finance?panel=prices", permanent: false },
		{ source: "/products/:path+", destination: "/finance/products/:path+", permanent: false },
	],
});
