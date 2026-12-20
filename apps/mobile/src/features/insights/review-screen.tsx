import { reviewPeriod, weeklyReview, type ReviewRow } from "@habits/core";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useRefreshAll } from "@/data/hooks.ts";
import { useReviewReport } from "@/data/insight-hooks.ts";
import { useToday } from "@/data/today.ts";
import { useWeeklyUser } from "@/features/weekly/use-weeklies.ts";
import {
	capitalizeFirst,
	formatCompactDate,
	formatFullDate,
} from "@/lib/format.ts";
import { Button } from "@/ui/button.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { PressableScale } from "@/ui/pressable-scale.tsx";
import { Screen } from "@/ui/screen.tsx";
import { EmptyState, QueryState } from "@/ui/states.tsx";
import { WeeklyOccurrence } from "./detail-screen.tsx";
import { reviewDayLabel } from "./review-label.ts";

function Results({
	title,
	description,
	rows,
	open,
}: {
	title: string;
	description?: string;
	rows: readonly ReviewRow[];
	open: (row: ReviewRow) => void;
}) {
	return (
		<View className="gap-2">
			<Text
				accessibilityRole="header"
				className="text-lg font-semibold text-night-foreground"
			>
				{title}
			</Text>
			{description ? (
				<Text className="text-base text-night-muted">{description}</Text>
			) : null}
			{rows.map((row, i) => (
				<PressableScale
					key={row.habitId + row.date + i}
					accessibilityRole="button"
					onPress={() => open(row)}
					className="min-h-touch gap-1 rounded-xl border border-night-border bg-night-surface p-4 active:bg-night-surface-raised"
				>
					<Text className="text-base font-semibold text-night-foreground">
						{row.name}
					</Text>
					<Text className="text-sm text-night-muted">{row.label}</Text>
					<Text className="text-base text-night-foreground">{row.result}</Text>
					{row.notes.map((note, index) => (
						<Text className="text-sm text-night-muted" key={index}>
							{note}
						</Text>
					))}
					<Text className="text-sm font-medium text-night-accent-text">
						{row.weekly ? "Ver semana" : "Ver dia"} ›
					</Text>
				</PressableScale>
			))}
		</View>
	);
}

export function WeeklyReviewScreen() {
	const router = useRouter();
	const today = useToday();
	const [selection, select] = useState<string>();
	const [goal, setGoal] = useState<ReviewRow | null>(null);
	const { week, previous, next, current } = reviewPeriod(today, selection);
	const report = useReviewReport(useWeeklyUser(), today, current);
	const { refresh, refreshing } = useRefreshAll();
	const model = useMemo(() => {
		const data = report.data;
		if (data?.status !== "ready") return null;
		return weeklyReview(data.facts, {
			today,
			timeZone: data.timeZone,
			anchor: week.from,
		});
	}, [report.data, today, week.from]);
	const day = (date: string) =>
		router.push({ pathname: "/day/[date]", params: { date } });
	const open = (row: ReviewRow) => (row.weekly ? setGoal(row) : day(row.date));
	return (
		<Screen edges={[]} refreshing={refreshing} onRefresh={() => void refresh()}>
			<View className="gap-5">
				<View className="gap-2">
					<DisplayText
						accessibilityRole="header"
						accessibilityLiveRegion="polite"
						className="text-xl text-night-foreground"
					>
						{formatFullDate(week.from)} a {formatFullDate(week.end)}
					</DisplayText>
					<View className="flex-row flex-wrap gap-2">
						<Button
							label="Anterior"
							variant="secondary"
							disabled={!previous}
							onPress={() => previous && select(previous)}
						/>
						<Button
							label="Próxima"
							variant="secondary"
							disabled={!next}
							onPress={() => next && select(next)}
						/>
						{week.open ? (
							<Text className="self-center text-base font-semibold text-night-accent-text">
								Em andamento
							</Text>
						) : (
							<Button
								label="Semana atual"
								variant="ghost"
								onPress={() => select("current")}
							/>
						)}
					</View>
				</View>
				<QueryState query={report} loadingLabel="Consultando a semana…">
					{(snapshot) => {
						if (snapshot.status !== "ready" || !model)
							return (
								<EmptyState
									title={
										snapshot.status === "incomplete"
											? "Histórico incompleto"
											: "Revisão indisponível"
									}
									description="Sincronize para consultar os registros desta semana."
									action={
										<Button
											label="Sincronizar"
											pending={refreshing}
											onPress={() => void refresh()}
										/>
									}
								/>
							);
						const live = model.days.find((d) => d.date === today);
						return (
							<View className="gap-6">
								{snapshot.pending ? (
									<Text className="text-sm text-night-muted">
										Alterações pendentes de sincronização
									</Text>
								) : null}
								{snapshot.conflicts ? (
									<Button
										label="Revisar conflitos"
										variant="secondary"
										onPress={() => router.push("/sync")}
									/>
								) : null}
								<View className="gap-2 rounded-xl bg-night-surface-raised p-4">
									<Text
										accessibilityRole="header"
										className="text-base font-semibold text-night-foreground"
									>
										{week.open ? "Planejado até ontem" : "Planejado"}
									</Text>
									<DisplayText className="text-2xl text-night-foreground">
										{model.planned}
									</DisplayText>
									<Text className="text-base text-night-muted">
										Sem cumprir · {model.missed.length}
									</Text>
									<Text className="text-base text-night-muted">
										Recuperações · {model.recoveries.length}
									</Text>
									<Text className="text-base text-night-muted">
										Metas semanais · {model.weekly}
									</Text>
								</View>
								{live ? (
									<Results
										title="Hoje"
										description={
											live.rows.length
												? "Fora do balanço até o dia terminar."
												: "Sem obrigações diárias hoje."
										}
										rows={live.rows}
										open={open}
									/>
								) : null}
								<View>
									<Text
										accessibilityRole="header"
										className="text-lg font-semibold text-night-foreground"
									>
										Dia a dia
									</Text>
									{model.days.map((d) => {
										const future = d.date > today;
										return (
											<PressableScale
												key={d.date}
												disabled={future}
												accessibilityState={{ disabled: future }}
												accessibilityRole="button"
												accessibilityLabel={reviewDayLabel(
													d.date,
													today,
													d.score
												)}
												accessibilityHint={future ? undefined : "Abrir dia"}
												className="min-h-touch flex-row flex-wrap items-center justify-between gap-2 border-b border-night-border py-3 active:bg-night-surface-raised"
												onPress={() => day(d.date)}
											>
												<Text className="text-base text-night-foreground">
													{capitalizeFirst(formatCompactDate(d.date))}
												</Text>
												<Text className="text-base font-semibold text-night-muted">
													{d.date === today ? "Hoje" : d.score}
													{future ? "" : " ›"}
												</Text>
											</PressableScale>
										);
									})}
								</View>
								{model.missed.length ? (
									<Results
										title="Sem cumprir"
										description={
											"Faltas registradas · " + model.registeredMisses
										}
										rows={model.missed}
										open={open}
									/>
								) : null}
								{model.recoveries.length ? (
									<Results
										title="Recuperações"
										description={
											"Da própria semana · " +
											(model.recoveries.length - model.earlierRecoveries) +
											" · De semanas anteriores · " +
											model.earlierRecoveries
										}
										rows={model.recoveries}
										open={open}
									/>
								) : null}
								{model.excused.length ? (
									<Results title="Dispensas" rows={model.excused} open={open} />
								) : null}
								{model.movedOut.length ? (
									<Results
										title="Adiamentos para outra semana"
										rows={model.movedOut}
										open={open}
									/>
								) : null}
								{model.goals.length ? (
									<Results
										title="Metas semanais"
										rows={model.goals}
										open={open}
									/>
								) : null}
							</View>
						);
					}}
				</QueryState>
				{goal ? (
					<WeeklyOccurrence
						id={goal.habitId}
						date={goal.date}
						today={today}
						dismiss={() => setGoal(null)}
					/>
				) : null}
			</View>
		</Screen>
	);
}
