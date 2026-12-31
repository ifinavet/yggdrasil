import type { QueryCtx } from "../convex/_generated/server";

export function countRoundTrips(ctx: QueryCtx) {
	let inflight = 0;
	let roundTrips = 0;
	const wrap = <T extends object>(target: T): T =>
		new Proxy(target, {
			get(object, property, receiver) {
				const value = Reflect.get(object, property, receiver);
				if (typeof value !== "function") return value;
				return (...args: unknown[]) => {
					const out = value.apply(object, args);
					if (out instanceof Promise) {
						if (inflight === 0) roundTrips += 1;
						inflight += 1;
						return out.finally(() => {
							inflight -= 1;
						});
					}
					return out && typeof out === "object" ? wrap(out) : out;
				};
			},
		});
	return { ctx: { ...ctx, db: wrap(ctx.db) } as QueryCtx, waves: () => roundTrips };
}
