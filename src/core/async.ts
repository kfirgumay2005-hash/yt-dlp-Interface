import { log } from "./log.ts";

/**
 * Wrap an async event handler (click, change, …) so the caller gets a plain void function and a
 * failure is logged instead of becoming an unhandled rejection.
 */
export function asyncHandler<A extends unknown[]>(fn: (...args: A) => Promise<unknown>): (...args: A) => void {
	return (...args: A) => {
		fn(...args).catch((e: unknown) => log.error("An action failed", e));
	};
}
