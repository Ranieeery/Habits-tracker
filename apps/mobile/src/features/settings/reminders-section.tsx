import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { ReminderTime } from "@habits/contracts";
import { MORNING_DIGEST_TIME } from "@habits/core";
import { usePalette } from "@/ui/theme.tsx";
import { type ComponentProps, useRef, useState } from "react";
import { Linking, Switch, Text, View } from "react-native";
import { errorMessage, isUnauthorized, toDataError } from "@/data/errors.ts";
import {
	DEFAULT_REMINDER_TIME,
	type EnableOutcome,
	useEnableDigest,
	usePushPermission,
	useEnableReminders,
	useSaveNotificationFlags,
	useSaveReminderTime,
	useSendTestPush,
} from "@/data/push-hooks.ts";
import type { PushPermission } from "@/data/push-logic.ts";
import { useLoadedSettings } from "@/data/today.ts";
import { Button } from "@/ui/button.tsx";
import { QuarterTimePicker } from "@/ui/time-picker.tsx";
import { useToast } from "@/ui/toast.tsx";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServices } from "@/data/services.ts";
import {
	reminderPreference,
	saveReminderPreference,
} from "@/data/reminder-preference.ts";

const DEVICE_STATUS: Record<PushPermission | EnableOutcome, string | null> = {
	granted: "O Android permite notificações neste aparelho.",
	enabled: "Este aparelho recebe os lembretes.",
	undetermined: null,
	denied:
		"O Android bloqueou as notificações neste aparelho. Para receber avisos, abra as configurações do Habits e permita as notificações. O resumo da manhã e a exibição dos nomes continuam disponíveis para os outros aparelhos.",
	unavailable:
		"Não foi possível ativar as notificações neste aparelho (emulador sem Google Play ou app sem a configuração do Firebase).",
};

/** A settings row: icon, title, description and a switch (44 dp+). */
function SwitchRow({
	icon,
	title,
	description,
	value,
	disabled,
	onChange,
}: {
	icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
	title: string;
	description: string;
	value: boolean;
	disabled: boolean;
	onChange: (value: boolean) => void;
}) {
	const palette = usePalette();
	return (
		<FocusPressable
			accessibilityRole="switch"
			accessibilityLabel={title}
			accessibilityHint={description}
			accessibilityState={{ checked: value, disabled }}
			disabled={disabled}
			onPress={() => onChange(!value)}
			className="min-h-touch flex-row items-center gap-3 rounded-xl border border-night-border bg-night-surface px-4 py-3"
		>
			<MaterialCommunityIcons name={icon} size={22} color={palette.muted} />
			<View className="flex-1">
				<Text className="font-semibold text-night-foreground">{title}</Text>
				<Text className="text-sm text-night-muted">{description}</Text>
			</View>
			<Switch
				value={value}
				disabled={disabled}
				onValueChange={onChange}
				importantForAccessibility="no-hide-descendants"
				trackColor={{
					false: palette.border.control,
					true: palette.accent.DEFAULT,
				}}
				thumbColor={palette.accent.on}
			/>
		</FocusPressable>
	);
}

function ReminderConfirmationSwitch() {
	const { local } = useServices();
	const toast = useToast();
	const preference = useQuery({
		queryKey: ["reminder-confirmation"],
		queryFn: () => reminderPreference(local),
		gcTime: 0,
	});
	const save = useMutation({
		mutationFn: ({ owner, enabled }: { owner: string; enabled: boolean }) =>
			saveReminderPreference(local, owner, enabled),
	});
	return (
		<SwitchRow
			icon="check-circle-outline"
			title="Confirmar conclusão no app"
			description={
				preference.isError
					? "Não foi possível ler a preferência deste aparelho."
					: "Só neste aparelho, para lembretes com uma única pendência simples de hoje e nome visível. Você precisa confirmar no app para concluir."
			}
			value={preference.data?.enabled ?? false}
			disabled={
				!preference.data ||
				preference.isError ||
				save.isPending ||
				preference.isFetching
			}
			onChange={(enabled) => {
				if (!preference.data) return;
				save.mutate(
					{ owner: preference.data.owner, enabled },
					{
						onSuccess: () => void preference.refetch(),
						onError: () =>
							toast("error", "Não foi possível salvar a preferência"),
					}
				);
			}}
		/>
	);
}

/**
 * Notifications: the morning digest at the fixed 09:00, the
 * daily reminder on/off and time in 15-minute steps, hiding habit names, plus
 * this device's status.
 */
export function RemindersSection() {
	const palette = usePalette();
	const settings = useLoadedSettings();
	const reminderTime = settings.reminder_time;
	const enabled = reminderTime !== null;
	const permission = usePushPermission();
	const enable = useEnableReminders();
	const save = useSaveReminderTime();
	const sendTest = useSendTestPush();
	const toast = useToast();
	const [outcome, setOutcome] = useState<EnableOutcome | null>(null);
	const [time, setTime] = useState(reminderTime ?? DEFAULT_REMINDER_TIME);
	const [timeError, setTimeError] = useState<string>();
	const lastRequested = useRef<string | null>(null);
	const flags = useSaveNotificationFlags();
	const enableDigest = useEnableDigest();

	const state =
		permission.data === "granted" && outcome === "unavailable"
			? outcome
			: (permission.data ?? outcome);
	const status = state ? DEVICE_STATUS[state] : null;
	const busy = enable.isPending || save.isPending;

	const onError = (title: string) => (error: Error) => {
		if (!isUnauthorized(error)) toast("error", title, errorMessage(error));
	};

	const toggle = (on: boolean) => {
		if (!on) {
			save.mutate(null, { onError: onError("Não foi possível salvar") });
			return;
		}
		const parsed = ReminderTime.safeParse(time);
		enable.mutate(parsed.success ? parsed.data : DEFAULT_REMINDER_TIME, {
			onSuccess: setOutcome,
			onError: onError("Não foi possível ativar os lembretes"),
		});
	};

	const toggleDigest = (on: boolean) => {
		if (!on) {
			flags.mutate(
				{ morning_digest_enabled: false },
				{ onError: onError("Não foi possível salvar") }
			);
			return;
		}
		enableDigest.mutate(undefined, {
			onSuccess: setOutcome,
			onError: onError("Não foi possível ativar o resumo"),
		});
	};

	const saveTime = (value: string) => {
		setTime(value);
		const parsed = ReminderTime.safeParse(value);
		if (!parsed.success) {
			setTimeError("Escolha um horário em passos de 15 minutos.");
			return;
		}
		if (!enabled) return;
		setTimeError(undefined);
		// "Done" on the keyboard and the blur that follows both land here:
		// save each value once.
		if (parsed.data === reminderTime || parsed.data === lastRequested.current) {
			return;
		}
		lastRequested.current = parsed.data;
		save.mutate(parsed.data, {
			onSuccess: () => toast("success", "Horário salvo", parsed.data),
			onError: (error) => {
				lastRequested.current = null;
				onError("Não foi possível salvar o horário")(error);
			},
		});
	};

	return (
		<View className="gap-4 border-t border-night-border pt-6">
			<Text
				accessibilityRole="header"
				className="text-lg font-bold text-night-foreground"
			>
				Notificações
			</Text>

			{status ? (
				<View className="flex-row gap-2">
					<MaterialCommunityIcons
						name="information-outline"
						size={18}
						color={palette.muted}
					/>
					<Text
						accessibilityLiveRegion="polite"
						className="flex-1 text-sm text-night-muted"
					>
						{status}
					</Text>
				</View>
			) : null}
			{state === "denied" ? (
				<Button
					variant="secondary"
					icon="cog-outline"
					label="Abrir configurações do Android"
					onPress={() =>
						void Linking.openSettings().catch(() =>
							toast(
								"error",
								"Abra Configurações → Apps → Habits → Notificações"
							)
						)
					}
				/>
			) : null}

			<SwitchRow
				icon="weather-sunset-up"
				title={`Resumo da manhã (${MORNING_DIGEST_TIME})`}
				description="Compromissos de hoje e amanhã, atrasados e metas semanais em andamento."
				value={settings.morning_digest_enabled}
				disabled={flags.isPending || enableDigest.isPending}
				onChange={toggleDigest}
			/>

			<SwitchRow
				icon="bell-outline"
				title="Lembrete diário"
				description={
					state === "denied" && !enabled
						? "Libere as notificações no Android para ativar o lembrete diário."
						: "Inclui metas semanais no sábado ou quando cada dia restante é necessário."
				}
				value={enabled}
				disabled={busy || (state === "denied" && !enabled)}
				onChange={toggle}
			/>

			<View className="gap-2">
				<QuarterTimePicker
					label="Horário do lembrete"
					value={time}
					disabled={busy}
					onChange={saveTime}
				/>
				<Text className="text-sm text-night-muted">
					No seu fuso horário, em passos de 15 minutos. Sem pendências, nenhum
					lembrete é enviado.
				</Text>
				{timeError ? (
					<Text className="text-sm text-night-danger">{timeError}</Text>
				) : null}
			</View>

			<SwitchRow
				icon="eye-off-outline"
				title="Mostrar nomes nas notificações"
				description="Desligado, o resumo oculta nomes. Metas semanais aparecem só em contagem."
				value={settings.show_titles_in_notifications}
				disabled={flags.isPending}
				onChange={(on) =>
					flags.mutate(
						{ show_titles_in_notifications: on },
						{ onError: onError("Não foi possível salvar") }
					)
				}
			/>

			<ReminderConfirmationSwitch />

			{state === "denied" ? (
				<Text className="text-sm text-night-muted">
					Com o bloqueio, o teste só pode aparecer nos outros aparelhos
					registrados.
				</Text>
			) : null}
			<Button
				variant="secondary"
				icon="bell-ring-outline"
				accessibilityHint="Envia para os aparelhos registrados na conta"
				label="Enviar notificação de teste"
				pending={sendTest.isPending}
				onPress={() =>
					sendTest.mutate(undefined, {
						onSuccess: ({ sent, failed }) =>
							sent > 0
								? toast(
										"success",
										"Notificação de teste enviada",
										failed > 0
											? `${sent} aparelho(s) receberam; ${failed} falharam.`
											: `Enviada para ${sent} aparelho(s).`
									)
								: toast(
										"error",
										"Nenhum aparelho recebeu o teste",
										"Ative o lembrete para registrar este aparelho."
									),
						onError: (error) => {
							if (isUnauthorized(error)) return;
							toast(
								"error",
								toDataError(error).kind === "rate_limited"
									? "Aguarde um minuto"
									: "Não foi possível enviar o teste",
								toDataError(error).kind === "rate_limited"
									? "Só é possível enviar um teste por minuto."
									: errorMessage(error)
							);
						},
					})
				}
			/>
		</View>
	);
}
