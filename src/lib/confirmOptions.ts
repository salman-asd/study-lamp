export type ConfirmTone = "danger" | "warning" | "neutral";

export type ConfirmIconKey = "trash" | "warning" | "help";

export interface ConfirmToneStyle {
  icon: ConfirmIconKey;
  iconWrapClass: string;
  buttonVariant: "destructive" | "default";
}

export const CONFIRM_DEFAULT_LABELS = {
  confirmLabel: "Confirm",
  cancelLabel: "Cancel",
} as const;

const TONES: Record<ConfirmTone, ConfirmToneStyle> = {
  danger: {
    icon: "trash",
    iconWrapClass: "bg-destructive/10 text-destructive",
    buttonVariant: "destructive",
  },
  warning: {
    icon: "warning",
    iconWrapClass: "bg-priorityMedium/15 text-priorityMedium",
    buttonVariant: "default",
  },
  neutral: {
    icon: "help",
    iconWrapClass: "bg-secondary text-muted-foreground",
    buttonVariant: "default",
  },
};

export function getConfirmTone(tone: ConfirmTone | null | undefined): ConfirmToneStyle {
  return TONES[tone ?? "neutral"] ?? TONES.neutral;
}

export function resolveConfirmLabels(options: {
  confirmLabel?: string;
  cancelLabel?: string;
}): { confirmLabel: string; cancelLabel: string } {
  return {
    confirmLabel: options.confirmLabel?.trim() || CONFIRM_DEFAULT_LABELS.confirmLabel,
    cancelLabel: options.cancelLabel?.trim() || CONFIRM_DEFAULT_LABELS.cancelLabel,
  };
}
