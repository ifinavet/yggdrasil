import { JOB_LISTING_ORDER_EMAIL } from "@workspace/shared/constants";
import { INFO_EMAIL } from "@workspace/shared/constants/contact";

export const orderSender = {
	from: `Navet <${INFO_EMAIL}>`,
	replyTo: [JOB_LISTING_ORDER_EMAIL],
};
