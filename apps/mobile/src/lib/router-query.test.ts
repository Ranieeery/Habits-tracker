import { createRequire } from "node:module";
import { expect, it } from "vitest";

// Exercise the actual CommonJS consumer of the patched ESM decoder.
it("decodes router parameters and tolerates malformed escapes", () => {
	const fromApp = createRequire(import.meta.url);
	const fromRouter = createRequire(fromApp.resolve("expo-router"));
	const query = fromRouter("query-string");
	expect(query.parse("nome=Caf%C3%A9+com+leite&tag=a&tag=b&v=%ZZ")).toEqual({
		nome: "Café com leite",
		tag: ["a", "b"],
		v: "%ZZ",
	});
	expect(query.stringify({ rota: "hábitos" })).toBe("rota=h%C3%A1bitos");
});
