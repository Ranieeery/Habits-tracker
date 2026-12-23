import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

// Resolve the exact CommonJS consumer used by Expo's Xcode plugin.
// simple-plist 1.3.1 declares plist 3, but the security override installs ESM.
it("reads XML and binary property lists through Expo's Xcode dependency", () => {
	const app = createRequire(import.meta.url);
	const expo = createRequire(app.resolve("expo"));
	const plugins = createRequire(expo.resolve("@expo/config-plugins"));
	const xcode = createRequire(plugins.resolve("xcode"));
	const plist = xcode("simple-plist");
	const dir = mkdtempSync(join(tmpdir(), "habits-plist-"));
	try {
		const file = join(dir, "Info.plist");
		const data = { name: "Hábitos & café", enabled: true, days: [1, 3, 5] };
		plist.writeFileSync(file, data);
		expect(plist.readFileSync(file)).toEqual(data);
		plist.writeBinaryFileSync(file, data);
		expect(plist.readFileSync(file)).toEqual(data);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
