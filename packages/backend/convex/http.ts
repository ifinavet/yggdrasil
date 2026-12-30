import { httpRouter } from "convex/server";
import { registerAssistantSlackRoutes } from "./assistant/slack/http";
import { registerFeedbackEmailRoutes } from "./feedback/delivery/http";
import { registerClerkRoutes } from "./users/clerk/http";

const http = httpRouter();
registerFeedbackEmailRoutes(http);

registerClerkRoutes(http);

registerAssistantSlackRoutes(http);

export default http;
