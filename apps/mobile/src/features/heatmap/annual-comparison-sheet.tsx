import {
	annualPeriods,
	type AnnualSide,
	type HeatmapPeriod,
} from "@habits/core";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	AccessibilityInfo,
	ScrollView,
	Text,
	useWindowDimensions,
	View,
} from "react-native";
import { useRefreshAll } from "@/data/hooks.ts";
import { useInsightWindows } from "@/data/insight-hooks.ts";
import { useWeeklyUser } from "@/features/weekly/use-weeklies.ts";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { Button, IconButton } from "@/ui/button.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { EmptyState, QueryState } from "@/ui/states.tsx";
import { compareSnapshot, type ComparisonWindows } from "./compare-snapshot.ts";

interface MapContext {
	kind: HeatmapPeriod;
	anchor: string;
	today: string;
	firstYear: number;
	habitIds: readonly string[];
}

export function AnnualComparisonSheet(props: MapContext) {
	const [open, setOpen] = useState(false);
	const title = useRef<View>(null);
	const trigger = useRef<View>(null);
	const restore = useRef(false);
	useEffect(() => {
		if (open || !restore.current) return;
		const timer = setTimeout(() => {
			if (trigger.current)
				AccessibilityInfo.sendAccessibilityEvent(trigger.current, "focus");
			restore.current = false;
		}, 350);
		return () => clearTimeout(timer);
	}, [open]);
	const close = () => {
		restore.current = true;
		setOpen(false);
	};
	return (
		<>
			<Button
				ref={trigger}
				label="Comparar com outro ano"
				variant="secondary"
				onPress={() => setOpen(true)}
			/>
			{open ? (
				<BottomSheet
					visible
					title="Comparar com outro ano"
					titleRef={title}
					onClose={close}
					onShow={() => {
						if (title.current)
							AccessibilityInfo.sendAccessibilityEvent(title.current, "focus");
					}}
				>
					<Comparison {...props} close={() => setOpen(false)} />
				</BottomSheet>
			) : null}
		</>
	);
}

function Comparison({
	kind,
	anchor,
	today,
	firstYear,
	habitIds,
	close,
}: MapContext & { close: () => void }) {
	const [year, setYear] = useState<number>();
	const [all, setAll] = useState(false);
	const { years, referenceYear, windows, message } = annualPeriods(
		kind,
		anchor,
		today,
		firstYear,
		year
	);
	const index = referenceYear === null ? -1 : years.indexOf(referenceYear);
	const earlier = years[index + 1],
		later = years[index - 1];
	return (
		<ScrollView contentContainerClassName="gap-4 pb-3">
			{referenceYear !== null ? (
				<View className="flex-row items-center gap-2">
					<IconButton
						icon="chevron-left"
						label="Ano anterior"
						disabled={earlier === undefined}
						onPress={() => setYear(earlier)}
					/>
					<View className="flex-1 items-center">
						<Text className="text-sm text-night-muted">Ano de referência</Text>
						<DisplayText
							accessibilityLiveRegion="polite"
							className="text-2xl text-night-foreground"
						>
							{referenceYear}
						</DisplayText>
					</View>
					<IconButton
						icon="chevron-right"
						label="Ano seguinte"
						disabled={later === undefined}
						onPress={() => setYear(later)}
					/>
				</View>
			) : null}
			{habitIds.length > 0 && windows ? (
				<Button
					label={all ? "Usar filtro do mapa" : "Limpar filtro da comparação"}
					variant="ghost"
					onPress={() => setAll(!all)}
				/>
			) : null}
			{windows ? (
				<Report
					key={windows.previous.from}
					windows={windows}
					today={today}
					habitIds={all ? [] : habitIds}
					close={close}
				/>
			) : (
				<EmptyState title={message ?? "Sem histórico anterior"} />
			)}
		</ScrollView>
	);
}

function Report({
	windows,
	today,
	habitIds,
	close,
}: {
	windows: ComparisonWindows;
	today: string;
	habitIds: readonly string[];
	close: () => void;
}) {
	const router = useRouter();
	const { refresh, refreshing } = useRefreshAll();
	const report = useInsightWindows(useWeeklyUser(), today, windows);
	const model = useMemo(
		() => report.data && compareSnapshot(report.data, windows, today, habitIds),
		[report.data, windows, today, habitIds]
	);
	const { width, fontScale } = useWindowDimensions();
	const wide = width >= 640 * Math.max(1, fontScale);
	return (
		<QueryState query={report} loadingLabel="Comparando períodos…">
			{(snapshot) => {
				if (snapshot.status !== "ready" || !model)
					return (
						<EmptyState
							title={
								snapshot.status === "unsupported"
									? "Comparação indisponível"
									: "Histórico incompleto"
							}
							description="Sincronize para consultar os dois períodos."
							action={
								<Button
									label="Sincronizar"
									pending={refreshing}
									onPress={() => void refresh()}
								/>
							}
						/>
					);
				return (
					<>
						{snapshot.pending ? (
							<Text className="text-base text-night-muted">
								Alterações pendentes de sincronização
							</Text>
						) : null}
						{snapshot.conflicts ? (
							<Button
								label="Revisar conflitos"
								variant="secondary"
								onPress={() => {
									close();
									router.push("/sync");
								}}
							/>
						) : null}
						<Text className="text-base font-semibold text-night-foreground">
							{model.selection}
						</Text>
						{model.warnings.map((warning) => (
							<Text key={warning} className="text-base text-night-muted">
								{warning}
							</Text>
						))}
						{model.sections.map((section) => (
							<View key={section.id} className="gap-2">
								<DisplayText
									accessibilityRole="header"
									className="text-xl text-night-foreground"
								>
									{section.title}
								</DisplayText>
								<View className={wide ? "flex-row items-start gap-3" : "gap-3"}>
									<Side side={section.current} wide={wide} />
									<Side side={section.previous} wide={wide} />
								</View>
								{section.changes.map((change) => (
									<Text
										key={change}
										className="text-base font-semibold text-night-accent-text"
									>
										{change}
									</Text>
								))}
								{section.warning ? (
									<Text className="text-base text-night-muted">
										{section.warning}
									</Text>
								) : null}
							</View>
						))}
					</>
				);
			}}
		</QueryState>
	);
}

function Side({ side, wide }: { side: AnnualSide; wide: boolean }) {
	const [expanded, setExpanded] = useState(false);
	return (
		<View
			className={`gap-1 rounded-xl bg-night-surface-raised p-3 ${wide ? "flex-1" : ""}`}
		>
			<Text accessibilityRole="header" className="text-base text-night-muted">
				{side.label}
			</Text>
			<DisplayText className="text-xl text-night-foreground">
				{side.summary}
			</DisplayText>
			{side.notes.map((note, i) => (
				<Text key={i} className="text-base text-night-muted">
					{note}
				</Text>
			))}
			{side.details.length ? (
				<Button
					variant="ghost"
					label={expanded ? "Ocultar composição" : "Ver composição"}
					accessibilityHint={side.label}
					onPress={() => setExpanded(!expanded)}
				/>
			) : null}
			{expanded
				? side.details.map((detail, i) => (
						<Text className="text-base text-night-foreground" key={i}>
							{detail}
						</Text>
					))
				: null}
		</View>
	);
}
