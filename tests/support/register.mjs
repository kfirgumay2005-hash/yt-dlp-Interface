// Resolve `import ... from "obsidian"` to the test stub.
import { register } from "node:module";

register(
	"data:text/javascript," +
		encodeURIComponent(`
const stub = ${JSON.stringify(new URL("./obsidian-stub.ts", import.meta.url).href)};
export async function resolve(specifier, context, next) {
	if (specifier === "obsidian") return { url: stub, shortCircuit: true };
	return next(specifier, context);
}
`),
);
