import { HEATMAP_LEVEL_COUNT, type HeatmapLevel } from "@habits/core";
import { cn } from "@/lib/utils.ts";
import {
	LEVEL_CLASSES,
	PREVIEW_CLASSES,
	PAUSE_MARK,
	ZERO_MARK,
	PERFECT_MARK,
} from "./heatmap-utils.ts";

// Matches `heatmapLevel` in @habits/core: one level per 20%.
const LEVEL_DESCRIPTIONS: Record<HeatmapLevel, string> = {
	0: "sem previsão",
	1: "menos de 20%",
	2: "de 20% a 40%",
	3: "de 40% a 60%",
	4: "de 60% a 80%",
	5: "80% ou mais",
};

const LEVELS = Array.from(
	{ length: HEATMAP_LEVEL_COUNT },
	(_, level) => level as HeatmapLevel
);

export function HeatmapLegend() {
	return (
		<div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-night-muted">
			<div className="flex items-center gap-2">
				<span aria-hidden="true">Menos</span>
				<ul aria-label="Legenda de intensidade" className="flex gap-1">
					{LEVELS.map((level) => (
						<li
							key={level}
							title={LEVEL_DESCRIPTIONS[level]}
							className={cn("size-3.5 rounded-[4px]", LEVEL_CLASSES[level])}
						>
							<span className="sr-only">
								Nível {level}: {LEVEL_DESCRIPTIONS[level]}
							</span>
						</li>
					))}
				</ul>
				<span aria-hidden="true">Mais</span>
			</div>
			{[
				["Sem previsão", LEVEL_CLASSES[0]],
				["0%", cn(LEVEL_CLASSES[0], ZERO_MARK)],
				["100%", cn(LEVEL_CLASSES[5], PERFECT_MARK)],
				["Pausa", cn(LEVEL_CLASSES[0], PAUSE_MARK)],
				["Futuro", PREVIEW_CLASSES],
			].map(([label, style]) => (
				<span key={label} className="flex items-center gap-1.5">
					<span
						aria-hidden="true"
						className={cn("size-3.5 rounded-[4px]", style)}
					/>
					{label}
				</span>
			))}
		</div>
	);
}
