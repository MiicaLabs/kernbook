import type { WorkspaceEntryKind } from "../../../ports";
import { useI18n } from "../../../i18n";
import { NameInput } from "./NameInput";

/** The inline name input of a new notebook or folder, indented as a child at `depth`. */
export function CreateRow({
  depth,
  kind,
  problem,
  onCancel,
  onCommit,
}: {
  depth: number;
  kind: WorkspaceEntryKind;
  problem: (name: string) => string | null;
  onCancel: () => void;
  onCommit: (name: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div role="none" className="flex items-center gap-1.5 py-0.5 pr-2" style={{ paddingLeft: 8 + depth * 14 + 18 }}>
      <NameInput
        initial=""
        label={kind === "folder" ? t("tree.newFolderName") : t("tree.newNotebookName")}
        placeholder={kind === "folder" ? t("tree.folderPlaceholder") : t("tree.notebookPlaceholder")}
        testId={kind === "folder" ? "tree-new-folder-input" : "tree-new-notebook-input"}
        problem={problem}
        onCancel={onCancel}
        onCommit={onCommit}
      />
    </div>
  );
}
