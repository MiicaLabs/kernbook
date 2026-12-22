import type { ReactNode, RefObject, UIEvent } from "react";
import { RuntimeChecklist } from "../components/onboarding/RuntimeChecklist";
import { useI18n } from "../i18n";
import { shortcutLabel } from "../lib/shortcuts";
import type { NotebookDocument, RecentWorkspace, UserPreferences } from "../ports";
import { DoctorView } from "../views/DoctorView";
import { OnboardingView } from "../views/OnboardingView";
import { RevisionsView } from "../views/RevisionsView";
import { RuntimesView } from "../views/RuntimesView";
import { SecretsView } from "../views/SecretsView";
import { SettingsView } from "../views/SettingsView";
import { WelcomeView } from "../views/WelcomeView";
import type { ActiveRoute } from "./notebook-helpers";
import type { Environment } from "./use-environment";
import type { FolderActions } from "./use-folder-actions";
import type { KernelSecrets } from "./use-kernel-secrets";
import type { ShellNavigation } from "./use-shell-navigation";
import type { Startup } from "./use-startup";

/** The scrolling main pane: the notebook (kept mounted) and the page the route shows. */
export function MainContent({
  view,
  mainRef,
  onScroll,
  notebookPane,
  nav,
  env,
  folder,
  doc,
  dirty,
  userPrefs,
  updateUserPrefs,
  secrets,
  onRestoreRevision,
  onToggleTrust,
  defaultFolder,
  chooseDefaultFolder,
  starterExists,
  workspaces,
  onRemoveWorkspace,
  onNewNotebook,
  onOpenNotebook,
  onOpenFile,
}: {
  view: ActiveRoute;
  mainRef: RefObject<HTMLElement | null>;
  onScroll: (e: UIEvent<HTMLElement>) => void;
  notebookPane: ReactNode;
  nav: ShellNavigation;
  env: Environment;
  folder: FolderActions;
  doc: NotebookDocument | null;
  dirty: boolean;
  userPrefs: UserPreferences;
  updateUserPrefs: (patch: Partial<UserPreferences>) => void;
  secrets: KernelSecrets;
  onRestoreRevision: (revisionId: number) => Promise<void>;
  onToggleTrust: (next: boolean) => void;
  defaultFolder: string;
  chooseDefaultFolder: Startup["chooseDefaultFolder"];
  starterExists: boolean | undefined;
  workspaces: RecentWorkspace[];
  onRemoveWorkspace: (path: string) => void;
  onNewNotebook: () => void;
  onOpenNotebook: () => void;
  onOpenFile: (path: string) => void;
}) {
  const { t } = useI18n();
  const { setRoute } = nav;
  const workspaceDir = env.status?.workspace_dir;
  return (
    <main ref={mainRef} onScroll={onScroll} className="flex-1 bg-surface overflow-y-auto px-6 py-5">
      {notebookPane}
      {view === "runtimes" && (
        <RuntimesView
          trusted={env.trusted}
          kernels={env.kernels}
          onDiscover={env.refreshKernels}
          checks={env.checks}
          checklist={
            <RuntimeChecklist
              statuses={env.languages}
              checks={env.checks}
              checking={env.checking}
              setupRun={env.setup.run}
              onCheck={env.recheckEnvironment}
              onSetUp={env.setUpLanguageInPlace}
              onOpenDoctor={() => setRoute("doctor")}
              className="max-w-none"
              pendingOnly
              title={t("runtimes.setupTitle")}
            />
          }
          onKernelChange={secrets.kernelChanged}
        />
      )}
      {view === "secrets" && (
        <SecretsView
          workspace={workspaceDir ?? ""}
          kernelStale={secrets.stale}
          kernelRestarting={secrets.restarting}
          onSecretsChange={secrets.onChange}
          onRestartKernel={secrets.onRestartKernel}
        />
      )}
      {view === "git" && (
        <RevisionsView
          key={nav.historyTarget ?? "none"}
          notebookPath={doc?.path || null}
          unsaved={!!doc && dirty}
          version={nav.revisionsVersion}
          initialRevisionId={nav.historyTarget}
          strategy={userPrefs.gitPullStrategy}
          onRestore={onRestoreRevision}
          onRenamed={nav.bumpRevisions}
          onGitChanged={() => {
            nav.bumpGit();
            nav.bumpRevisions();
          }}
        />
      )}
      {view === "doctor" && (
        <DoctorView checks={env.checks} loading={env.checking} onRerun={env.refreshChecks} setup={env.setup} />
      )}
      {view === "settings" && (
        <SettingsView
          key={nav.settingsSection}
          initialSection={nav.settingsSection}
          prefs={userPrefs}
          onUpdate={updateUserPrefs}
          workspacePath={workspaceDir || null}
          onOpenSecrets={() => setRoute("secrets")}
          onReplayOnboarding={() => setRoute("onboarding")}
          trusted={env.trusted}
          onToggleTrust={onToggleTrust}
          defaultFolder={defaultFolder}
          onChooseFolder={() => void chooseDefaultFolder()}
        />
      )}
      {view === "onboarding" && (
        <OnboardingView
          statuses={env.languages}
          checks={env.checks}
          checking={env.checking}
          setupRun={env.setup.run}
          onCheck={env.recheckEnvironment}
          onSetUp={env.setUpLanguageInPlace}
          onOpenDoctor={() => setRoute("doctor")}
          prefs={userPrefs}
          onUpdatePrefs={updateUserPrefs}
          defaultFolder={defaultFolder}
          onChangeFolder={chooseDefaultFolder}
          onPickFolder={folder.pickOnboardingFolder}
          onFinish={folder.finishOnboarding}
          paletteShortcut={shortcutLabel("palette")}
        />
      )}
      {view === "welcome" && (
        <WelcomeView
          workspaces={workspaces}
          onOpenWorkspace={(path) => void folder.openWorkspace(path)}
          onRemoveWorkspace={onRemoveWorkspace}
          onOpenFolder={() => void folder.openFolder()}
          onNewNotebook={onNewNotebook}
          onOpenNotebook={() => void onOpenNotebook()}
          onOpenStarter={folder.openStarter}
          starterExists={starterExists}
          needsAttention={env.checks.some((c) => c.severity !== "ok")}
          onOpenDoctor={() => setRoute("doctor")}
          favorites={userPrefs.favoriteNotebooks}
          onOpenFavorite={(path) => void onOpenFile(path)}
          shortcuts={{
            palette: shortcutLabel("palette"),
            newNotebook: shortcutLabel("newNotebook"),
            openNotebook: shortcutLabel("openNotebook"),
          }}
        />
      )}
    </main>
  );
}
