/* global localStorage, matchMedia, document */
// Blocking, same-origin script. Apply the saved palette before CSS paints,
// even when the React bundle is still loading. Keep in sync with lib/theme.ts.
(() => {
	try {
		const preference = localStorage.getItem("habits.theme");
		if (
			preference === "light" ||
			(preference === "system" &&
				matchMedia("(prefers-color-scheme: light)").matches)
		) {
			document.documentElement.dataset.theme = "light";
		}
	} catch {
		// Storage can be blocked. The stylesheet defaults to dark.
	}
})();
