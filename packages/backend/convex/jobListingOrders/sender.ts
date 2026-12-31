import { JOB_LISTING_ORDER_EMAIL } from "@workspace/shared/constants";
import { NAVET_SENDER } from "../lib/emailAddress";

export const orderSender = {
	from: NAVET_SENDER,
	replyTo: [JOB_LISTING_ORDER_EMAIL],
};
