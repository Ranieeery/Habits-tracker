import {
	CircleCheckIcon,
	InfoIcon,
	Loader2Icon,
	OctagonXIcon,
	TriangleAlertIcon,
} from "lucide-react";
import type * as React from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { useTheme } from "@/lib/theme.ts";

function Toaster(props: ToasterProps) {
	const theme = useTheme();
	return (
		<Sonner
			theme={theme?.theme ?? "dark"}
			className="toaster group"
			icons={{
				success: <CircleCheckIcon className="size-4 text-night-accent-text" />,
				info: <InfoIcon className="size-4" />,
				warning: <TriangleAlertIcon className="size-4" />,
				error: <OctagonXIcon className="size-4 text-night-danger" />,
				loading: <Loader2Icon className="size-4 animate-spin" />,
			}}
			style={
				{
					"--normal-bg": "var(--color-night-surface-overlay)",
					"--normal-text": "var(--color-night-foreground)",
					"--normal-border": "var(--color-night-border)",
					"--border-radius": "var(--radius-lg)",
				} as React.CSSProperties
			}
			{...props}
		/>
	);
}

export { Toaster };
