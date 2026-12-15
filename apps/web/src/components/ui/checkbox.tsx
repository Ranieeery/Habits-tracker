import { CheckIcon } from "lucide-react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/lib/utils.ts";

// Only completed habits use green. A selection uses the action palette.
function Checkbox({
	className,
	completion = false,
	...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root> & {
	completion?: boolean;
}) {
	return (
		<CheckboxPrimitive.Root
			data-slot="checkbox"
			className={cn(
				"peer flex size-7 shrink-0 items-center justify-center rounded-md border-2 border-night-border-control bg-night-bg disabled:cursor-not-allowed disabled:opacity-60",
				completion
					? "text-night-bg data-[state=checked]:border-night-success data-[state=checked]:bg-night-success"
					: "text-night-accent-on data-[state=checked]:border-night-accent data-[state=checked]:bg-night-accent",
				className
			)}
			{...props}
		>
			<CheckboxPrimitive.Indicator
				forceMount
				data-slot="checkbox-indicator"
				className="grid place-content-center data-[state=unchecked]:scale-50 data-[state=unchecked]:opacity-0 motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-safe:ease-out"
			>
				<CheckIcon className="size-4" strokeWidth={3} />
			</CheckboxPrimitive.Indicator>
		</CheckboxPrimitive.Root>
	);
}

export { Checkbox };
