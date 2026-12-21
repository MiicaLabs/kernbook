import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import {
  DEPENDENCY_LANGUAGES,
  hasPackageCells,
  notebookDependencies,
  removeDependency,
  upsertDependency,
  versionLabel,
  withDependencies,
} from "../lib/dependencies";
import type { PackagesPanelProps } from "../components/PackagesPanel";
import type { Dependency, DependencyLanguage, EcosystemStatus, NotebookDocument, UserPreferences } from "../ports";

/**
 * The open notebook's packages: hands them to the host, follows their install progress and edits the list. The
 * notebook itself stays with the caller, which passes it in with its setter and its dirty flag.
 */
export function usePackages({
  doc,
  setDoc,
  markDirty,
  prefs,
  activeLanguage,
  trusted,
}: {
  doc: NotebookDocument | null;
  setDoc: Dispatch<SetStateAction<NotebookDocument | null>>;
  markDirty: () => void;
  prefs: Pick<UserPreferences, "jsPackageManager" | "defaultCellLanguage">;
  activeLanguage: string | undefined;
  trusted: boolean;
}) {
  const transport = useTransport();
  const { t } = useI18n();
  const [statuses, setStatuses] = useState<EcosystemStatus[]>([]);
  // The notebook path the host last received packages for; a new path (Save As) installs them again.
  const syncedPath = useRef<string | null>(null);
  const openPath = useRef(doc?.path);
  openPath.current = doc?.path;

  // Crates load into the Rust kernel right away and the other ecosystems install in the background; their progress
  // arrives as status events.
  const sync = (path: string, dependencies: Dependency[], force = false) =>
    transport.syncDependencies(path, dependencies, prefs.jsPackageManager, force).then((result) => {
      setStatuses(result.statuses);
      if (result.restartRequired) toast.warning(t("app.restartForCrates"));
    });

  /**
   * Called when the open notebook changes: `path` is the new notebook (`""` for a draft, `null` for none). A failure
   * is shown only when `report` is set, as when a notebook is opened.
   */
  const syncFor = (path: string | null, dependencies: Dependency[], report = false) => {
    syncedPath.current = path;
    const task = sync(path ?? "", dependencies);
    task.catch((err) => report && toast.error(String(err)));
  };

  const change = (dependencies: Dependency[], done: string) => {
    if (!doc) return;
    syncedPath.current = doc.path;
    toast.promise(sync(doc.path, dependencies), {
      loading: t("app.updatingPackages"),
      success: () => {
        setDoc((d) => d && withDependencies(d, dependencies));
        markDirty();
        return done;
      },
      error: (err) => String(err),
    });
  };

  const save = (entered: Dependency, replacing?: Dependency) => {
    if (!doc) return;
    // A crate needs a version requirement; `*` means any.
    const dependency = entered.language === "rust" && entered.version === "" ? { ...entered, version: "*" } : entered;
    const current = notebookDependencies(doc);
    const name = dependency.language === "go" && dependency.module ? dependency.module : dependency.name;
    const existed = replacing !== undefined || current.some((d) => d.language === dependency.language && d.name === dependency.name);
    change(
      upsertDependency(current, dependency, replacing),
      existed ? t("app.packageUpdated", { name }) : t("app.packageAdded", { name, version: versionLabel(dependency) }),
    );
  };

  const remove = (dependency: Dependency) =>
    doc && change(removeDependency(notebookDependencies(doc), dependency), t("app.packageRemoved", { name: dependency.name }));

  // A notebook saved under a new name is another folder of packages: they install again for it.
  useEffect(() => {
    if (!doc || syncedPath.current === doc.path) return;
    syncedPath.current = doc.path;
    const dependencies = notebookDependencies(doc);
    if (dependencies.length > 0) sync(doc.path, dependencies).catch((err) => toast.error(String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new path re-syncs
  }, [doc?.path]);

  // Install progress comes from the host while the user keeps working.
  useEffect(
    () =>
      transport.onDependencyStatusChanged((event) => {
        if (event.notebookPath === openPath.current) setStatuses(event.statuses);
      }),
    [transport],
  );

  /** The Packages panel's props, or `null` when the notebook neither lists packages nor has a cell that uses them. */
  const panel: PackagesPanelProps | null = (() => {
    if (!doc) return null;
    const dependencies = notebookDependencies(doc);
    if (dependencies.length === 0 && !hasPackageCells(doc)) return null;
    const active = DEPENDENCY_LANGUAGES.find((l) => l === activeLanguage);
    const fallback: DependencyLanguage = DEPENDENCY_LANGUAGES.find((l) => l === prefs.defaultCellLanguage) ?? "rust";
    return {
      trusted,
      dependencies,
      statuses,
      manager: prefs.jsPackageManager,
      defaultLanguage: active ?? fallback,
      onSave: save,
      onRemove: remove,
      onRetry: () => void sync(doc.path, dependencies, true).catch((err) => toast.error(String(err))),
    };
  })();

  return { panel, syncFor };
}
