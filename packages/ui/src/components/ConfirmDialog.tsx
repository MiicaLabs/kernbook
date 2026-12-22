import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "../primitives/alert-dialog";

const PILL = "h-9 rounded-full px-4 text-[13px] font-medium";

/**
 * Asks before an irreversible or risky action. Escape and the cancel button dismiss it without acting.
 * `icon` sits left of the title, tinted by the action's tone. `extra` adds a primary action after the confirm
 * one; `destructive` false drops the error styling.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = true,
  icon,
  extra,
  confirmTestId,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  icon?: ReactNode;
  extra?: ReactNode;
  confirmTestId?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialogContent className="gap-6 rounded-2xl bg-surface-card p-6 shadow-[0_24px_64px_-16px_rgb(0_0_0/0.35)] ring-divider data-[size=default]:sm:max-w-[26rem]">
        <AlertDialogHeader className="flex flex-col items-stretch gap-0 text-left place-items-start">
          <div className="flex items-start gap-4">
            {icon && (
              <AlertDialogMedia
                className={`mb-0 size-10 shrink-0 rounded-full [&_svg]:size-5 ${
                  destructive
                    ? "bg-error-container text-on-error-container"
                    : "bg-primary-container text-on-primary-container"
                }`}
              >
                {icon}
              </AlertDialogMedia>
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <AlertDialogTitle className="text-[17px] font-semibold tracking-[-0.2px] text-on-surface">
                {title}
              </AlertDialogTitle>
              <AlertDialogDescription className="text-[13px] leading-5 text-on-surface-variant">
                {description}
              </AlertDialogDescription>
            </div>
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter className="mx-0 mb-0 flex-wrap gap-2 rounded-none border-t-0 bg-transparent p-0 sm:justify-end">
          <AlertDialogCancel variant="ghost" className={`${PILL} text-on-surface-variant hover:text-on-surface`}>
            {cancelLabel ?? t("common.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            data-testid={confirmTestId}
            variant={destructive ? "default" : "outline"}
            className={`${PILL} ${
              destructive
                ? "bg-error-container text-on-error-container hover:bg-error-container hover:opacity-90"
                : "border-divider"
            }`}
          >
            {confirmLabel}
          </AlertDialogAction>
          {extra}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
