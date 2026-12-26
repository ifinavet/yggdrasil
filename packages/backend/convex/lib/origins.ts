import {
	BIFROST_LOCAL_URL,
	BIFROST_URL,
	HUGIN_LOCAL_URL,
	HUGIN_URL,
	MIDGARD_LOCAL_URL,
	MIDGARD_URL,
} from "@workspace/shared/constants";
import { isLocalConvexUrl } from "@workspace/shared/local";

function origin(local: string, hosted: string): string {
	return isLocalConvexUrl(process.env.CONVEX_CLOUD_URL) ? local : hosted;
}

export const bifrostOrigin = () => origin(BIFROST_LOCAL_URL, BIFROST_URL);
export const huginOrigin = () => origin(HUGIN_LOCAL_URL, HUGIN_URL);
export const midgardOrigin = () => origin(MIDGARD_LOCAL_URL, MIDGARD_URL);
