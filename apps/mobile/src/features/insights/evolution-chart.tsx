import type { InsightChart, InsightPoint, InsightSeries } from "@habits/core";
import { useState } from "react";
import { Text, View } from "react-native";
import { Button } from "@/ui/button.tsx";
import { Choice } from "@/ui/choice.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import type { ChartSelection } from "./detail-model.ts";

type Selection = {
	point: InsightPoint | null;
	select: (next: ChartSelection | null) => void;
};

const RECENT = 6;

function Series({
	series,
	point,
	select,
}: Selection & { series: InsightSeries }) {
	const [expanded, expand] = useState(false);
	const points = expanded ? series.points : series.points.slice(-RECENT);
	return (
		<View className="gap-2">
			<Text
				accessibilityRole="header"
				className="text-base font-semibold text-night-foreground"
			>
				{series.title}
			</Text>
			<Text className="text-base text-night-foreground">{series.summary}</Text>
			{series.notes.map((note, i) => (
				<Text key={i} className="text-sm text-night-muted">
					{note}
				</Text>
			))}
			{series.points.length > RECENT ? (
				<Button
					label={
						expanded
							? "Mostrar só os últimos 6"
							: "Mostrar todos os períodos (" + series.points.length + ")"
					}
					variant="secondary"
					onPress={() => expand(!expanded)}
				/>
			) : null}
			{points.map((p) => {
				const selected = p === point;
				return (
					<FocusPressable
						key={p.from + p.to}
						accessibilityRole="button"
						accessibilityState={{ selected }}
						accessibilityLabel={[
							series.title,
							p.label,
							p.text,
							...p.notes,
						].join(". ")}
						accessibilityHint={
							selected
								? "Limpar seleção"
								: "Filtrar registros abaixo por este trecho"
						}
						className={`min-h-touch gap-1 rounded-lg px-2 py-2 active:bg-night-surface-raised ${selected ? "bg-night-surface-raised" : ""}`}
						onPress={() =>
							select(
								selected ? null : { series: series.id, from: p.from, to: p.to }
							)
						}
					>
						<View className="flex-row flex-wrap justify-between gap-x-2">
							<Text className="text-sm text-night-muted">{p.label}</Text>
							<Text className="text-sm font-semibold text-night-foreground">
								{p.text}
							</Text>
						</View>
						{p.ratio !== null ? (
							<View className="h-2 overflow-hidden rounded-full bg-night-border">
								<View
									className="h-full rounded-full bg-night-accent-text"
									style={{ width: `${p.ratio * 100}%` }}
								/>
							</View>
						) : null}
						{p.notes.map((note, i) => (
							<Text key={i} className="text-sm text-night-muted">
								{note}
							</Text>
						))}
						{selected ? (
							<Text className="text-sm font-semibold text-night-accent-text">
								Trecho selecionado
							</Text>
						) : null}
					</FocusPressable>
				);
			})}
		</View>
	);
}

export function EvolutionChart({
	chart,
	point,
	select,
	values,
	showValues,
}: Selection & {
	chart: InsightChart;
	values: boolean;
	showValues: (v: boolean) => void;
}) {
	return (
		<View className="gap-3">
			<DisplayText
				accessibilityRole="header"
				className="text-xl text-night-foreground"
			>
				Evolução
			</DisplayText>
			{chart.values.length ? (
				<View
					accessibilityRole="radiogroup"
					accessibilityLabel="Indicador"
					className="flex-row flex-wrap gap-2"
				>
					<Choice
						label="Cumprimento"
						role="radio"
						selected={!values}
						onPress={() => values && showValues(false)}
					/>
					<Choice
						label="Valores"
						role="radio"
						selected={values}
						onPress={() => !values && showValues(true)}
					/>
				</View>
			) : null}
			<Text className="text-sm text-night-muted">
				Selecione um trecho para filtrar os registros abaixo.
			</Text>
			{(values ? chart.values : [chart.compliance]).map((series) => (
				<Series key={series.id} series={series} point={point} select={select} />
			))}
		</View>
	);
}
