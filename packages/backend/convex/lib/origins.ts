import {
	BIFROST_LOCAL_URL,
	BIFROST_URL,
	HUGIN_LOCAL_URL,
	HUGIN_URL,
	MIDGARD_LOCAL_URL,
	MIDGARD_URL,
} from "@workspace/shared/constants";
import { isLocalConvexUrl } from "@workspace/shared/local";

function resolveOrigin(local: string, hosted: string): string {
	return isLocalConvexUrl(process.env.CONVEX_CLOUD_URL) ? local : hosted;
}

export const getBifrostOrigin = () => resolveOrigin(BIFROST_LOCAL_URL, BIFROST_URL);
export const getHuginOrigin = () => resolveOrigin(HUGIN_LOCAL_URL, HUGIN_URL);
export const getMidgardOrigin = () => resolveOrigin(MIDGARD_LOCAL_URL, MIDGARD_URL);
