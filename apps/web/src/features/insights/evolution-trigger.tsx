import type { InsightDetailPeriod } from "@habits/core";
import { lazy, Suspense, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog.tsx";

const Detail = lazy(() => import("./insight-detail.tsx"));

export function EvolutionTrigger({
	id,
	name,
	period = 4,
}: {
	id: string;
	name: string;
	period?: InsightDetailPeriod;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger asChild>
				<Button variant="link" size="sm" aria-label={"Ver evolução de " + name}>
					Ver evolução
				</Button>
			</DialogTrigger>
			{open && (
				<DialogContent
					className="grid-cols-[minmax(0,1fr)] gap-4 p-4 sm:max-w-2xl sm:p-6"
					aria-describedby={undefined}
				>
					<DialogTitle className="pr-10 [overflow-wrap:anywhere]">
						{name}
					</DialogTitle>
					<Suspense fallback={<p role="status">Carregando evolução…</p>}>
						<Detail id={id} initial={period} />
					</Suspense>
				</DialogContent>
			)}
		</Dialog>
	);
}
