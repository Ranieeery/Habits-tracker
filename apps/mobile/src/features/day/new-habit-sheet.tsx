import { finishHabitSave } from "@habits/core";
import { useHabitFooter } from "@/features/habits/habit-form-controls.tsx";
import type { CalendarDate } from "@habits/contracts";
import { DISCARD_CHANGES, NO_RESCHEDULES, newHabitNotice } from "@habits/core";
import { useEffect, useRef, useState } from "react";
import type { View } from "react-native";
import {
	AccessibilityInfo,
	ScrollView,
	Text,
	type TextInput,
	useWindowDimensions,
} from "react-native";
import { DataError, errorMessage, isUnauthorized } from "@/data/errors.ts";
import {
	useCreateHabit,
	useNewId,
	useReuseArchivedTask,
} from "@/data/hooks.ts";
import { useUserTimeZone } from "@/data/today.ts";
import {
	type HabitConfirmRequest,
	HabitForm,
	type HabitFormValues,
} from "@/features/habits/habit-form.tsx";
import { useDiscardGuard } from "@/features/habits/use-discard-guard.ts";
import { useTodayState } from "@/features/today/today-state.tsx";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { Button } from "@/ui/button.tsx";
import { ConfirmDialog } from "@/ui/confirm-dialog.tsx";
import { useToast } from "@/ui/toast.tsx";

/**
 * "Novo hábito" (or "Criar primeiro hábito" when `firstHabit` is true) for
 * today's view: a full-width button (the screen's fixed footer, in reach of
 * the thumb) that opens a bottom sheet with the habits form. Normal creations
 * write to the device database (the outbox), so they work offline; reusing an
 * archived task requires an active connection. Closing gives accessibility
 * focus back to the button. With unsaved changes, "Fechar", a tap outside and
 * Android back ask first (2.16.2, `useDiscardGuard`).
 */
export function NewHabitSheet({
	today,
	firstHabit = false,
}: {
	today: CalendarDate;
	firstHabit?: boolean;
}) {
	const { height } = useWindowDimensions();
	const toast = useToast();
	const newId = useNewId();
	const timeZone = useUserTimeZone();
	const { setHighlightedNewHabitId } = useTodayState();
	const create = useCreateHabit();
	const reuse = useReuseArchivedTask();
	// The id of the habit being created: one per opening, null when closed.
	const [habitId, setHabitId] = useState<string | null>(null);
	const [error, setError] = useState<string>();
	const [saveError, setSaveError] = useState<unknown>();
	const [formConfirm, setFormConfirm] = useState<HabitConfirmRequest | null>(
		null
	);
	const sending = useRef(false);
	const wasOpen = useRef(false);
	const buttonRef = useRef<View>(null);
	const nameRef = useRef<TextInput>(null);
	const scrollRef = useRef<ScrollView>(null);

	useEffect(() => {
		if (habitId !== null) {
			wasOpen.current = true;
			return;
		}
		if (!wasOpen.current) return;
		wasOpen.current = false;
		// After the slide-out, so TalkBack lands on the button again.
		const timer = setTimeout(() => {
			if (buttonRef.current) {
				AccessibilityInfo.sendAccessibilityEvent(buttonRef.current, "focus");
			}
		}, 350);
		return () => clearTimeout(timer);
	}, [habitId]);

	const open = () => {
		setError(undefined);
		setSaveError(undefined);
		setFormConfirm(null);
		setHabitId(newId());
	};

	const guard = useDiscardGuard();
	const close = () => {
		if (sending.current) return;
		setFormConfirm(null);
		setHabitId(null);
	};
	const requestClose = () => {
		if (sending.current) return;
		if (formConfirm) {
			setFormConfirm(null);
			return;
		}
		guard.request(close);
	};

	const submit = ({
		name,
		description,
		schedule,
		start_date,
		lifecycle,
		saveGoal,
		reuse: reuseInput,
	}: HabitFormValues) => {
		if (habitId === null || sending.current) return;
		if (reuseInput) {
			sending.current = true;
			setError(undefined);
			setSaveError(undefined);
			reuse.mutate(
				{ id: habitId, name, description, ...reuseInput },
				{
					onSuccess: ({ id }) => {
						sending.current = false;
						setFormConfirm(null);
						setHabitId(null);
						const notice = newHabitNotice(
							{
								id,
								schedule: reuseInput.schedule,
								start_date:
									reuseInput.schedule.type === "once"
										? reuseInput.schedule.date
										: today,
								archived_at: null,
								deleted_at: null,
							},
							today,
							{ timeZone, reschedules: NO_RESCHEDULES }
						);
						if (notice) toast("success", notice);
						else setHighlightedNewHabitId(id);
					},
					onError: (failure) => {
						sending.current = false;
						setFormConfirm(null);
						setSaveError(failure);
						if (!isUnauthorized(failure)) {
							if (failure instanceof DataError && failure.kind === "offline") {
								setError(
									"Conecte-se à internet para reutilizar uma tarefa arquivada. Seu rascunho foi mantido."
								);
							} else {
								setError(
									`Não foi possível criar a tarefa. ${errorMessage(failure)}`
								);
							}
						}
					},
				}
			);
			return;
		}
		if (!schedule) return;
		sending.current = true;
		setError(undefined);
		setSaveError(undefined);
		create.mutate(
			// Starts today or later ("Começa em"): never rewrites past days.
			{ id: habitId, name, description, schedule, start_date, lifecycle },
			{
				onSuccess: (habit) => {
					sending.current = false;
					finishHabitSave(saveGoal, habit.id, () => {
						setFormConfirm(null);
						setHabitId(null);
						const notice = newHabitNotice(habit, today, {
							timeZone,
							reschedules: NO_RESCHEDULES,
						});
						if (notice) toast("success", notice);
						else setHighlightedNewHabitId(habit.id);
					});
				},
				onError: (failure) => {
					sending.current = false;
					setFormConfirm(null);
					setSaveError(failure);
					if (!isUnauthorized(failure)) {
						setError(
							`Não foi possível criar o hábito. ${errorMessage(failure)}`
						);
					}
				},
			}
		);
	};

	const pending = create.isPending || reuse.isPending;
	const form = useHabitFooter(pending, false, firstHabit);

	return (
		<>
			<Button
				ref={buttonRef}
				icon="plus"
				label={firstHabit ? "Criar primeiro hábito" : "Novo hábito"}
				accessibilityHint="Abre um formulário para criar um hábito que começa hoje"
				onPress={open}
				className="min-h-14"
			/>
			<BottomSheet
				visible={habitId !== null}
				title={form.title}
				onClose={requestClose}
				onShow={() => nameRef.current?.focus()}
				overlay={
					guard.asking ? (
						<ConfirmDialog
							inline
							visible
							title={DISCARD_CHANGES.title}
							body={DISCARD_CHANGES.body}
							cancelLabel={DISCARD_CHANGES.keep}
							confirmLabel={DISCARD_CHANGES.discard}
							onCancel={guard.keep}
							onConfirm={guard.discard}
						/>
					) : formConfirm ? (
						<ConfirmDialog
							inline
							visible
							title={formConfirm.title}
							body={formConfirm.body}
							cancelLabel={formConfirm.cancelLabel}
							confirmLabel={formConfirm.confirmLabel}
							onCancel={() => setFormConfirm(null)}
							onConfirm={formConfirm.onConfirm}
						/>
					) : null
				}
			>
				{habitId !== null ? (
					// The form grows with the repetition fields: it scrolls
					// inside the sheet, and shrinks with it above the keyboard.
					<>
						<ScrollView
							ref={scrollRef}
							style={{ maxHeight: height * 0.6, flexShrink: 1 }}
							keyboardShouldPersistTaps="handled"
						>
							<HabitForm
								key={habitId}
								today={today}
								timeZone={timeZone}
								firstHabit={firstHabit}
								allowArchivedReuse
								onWeeklyCreated={() => {
									toast("success", "Meta semanal criada");
									close();
								}}
								{...form.fields}
								pending={pending}
								error={error}
								saveError={saveError}
								nameRef={nameRef}
								scrollRef={scrollRef}
								onConfirmRequest={setFormConfirm}
								onDirtyChange={guard.onDirtyChange}
								onSubmit={submit}
							/>
							<Text className="text-sm text-night-muted">
								Começa a contar na data escolhida e não muda os dias anteriores.
							</Text>
						</ScrollView>
						{form.footer}
					</>
				) : null}
			</BottomSheet>
		</>
	);
}
