import { useState } from "react";
import { useI18n } from "../../i18n";
import type { SecretScope } from "../../ports";
import { Button } from "../../kit";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "../../primitives/dialog";
import { Input } from "../../primitives/input";
import { isValidSecretName } from "./secrets";

/** The "New secret" button and the dialog that stores one in `scope`. */
export function NewSecretDialog({
  scope,
  disabled,
  onCreate,
}: {
  scope: SecretScope;
  disabled: boolean;
  /** Stores the secret; calls `onStored` once it is saved. */
  onCreate: (key: string, value: string, onStored: () => void) => Promise<void>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const keyError = isValidSecretName(newKey) ? null : t("secrets.nameError");

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKey.trim() || !newValue.trim() || keyError) return;
    await onCreate(newKey, newValue, () => {
      setNewKey("");
      setNewValue("");
      setOpen(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        disabled={disabled}
        className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-primary text-on-primary type-label font-medium hover:opacity-90 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {t("secrets.new")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md" closeLabel={t("common.close")}>
        <DialogHeader>
          <DialogTitle className="pr-8">{t("secrets.storeTitle", { scope: t(`secrets.scope.${scope}`) })}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleCreate} className="flex flex-col gap-3 mt-2">
          <Input
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder={t("secrets.namePlaceholder")}
            aria-invalid={keyError !== null}
            aria-describedby={keyError ? "secret-name-error" : undefined}
            className="font-mono type-label"
          />
          {keyError && (
            <p id="secret-name-error" role="alert" className="type-label text-on-error-container">
              {keyError}
            </p>
          )}
          <Input
            type="password"
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            placeholder={t("secrets.valuePlaceholder")}
            className="font-mono type-label"
          />
          <DialogFooter className="border-divider">
            <Button type="submit" disabled={keyError !== null} className="rounded-full">
              {t("secrets.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
