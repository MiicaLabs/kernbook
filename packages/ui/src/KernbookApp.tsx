import { CommandPalette } from "./components/CommandPalette";
import { TransportProvider } from "./context/transport-context";
import { I18nProvider, useI18n } from "./i18n";
import { Toaster } from "./kit";
import { PreferencesProvider } from "./lib/preferences-context";
import type { KernbookTransport, UserPreferences } from "./ports";
import { AppSidebar } from "./shell/AppSidebar";
import { BootSplash } from "./shell/BootSplash";
import { InspectorSlot } from "./shell/InspectorSlot";
import { MainContent } from "./shell/MainContent";
import { NotebookActions } from "./shell/NotebookActions";
import { NotebookPane } from "./shell/NotebookPane";
import { basename, outlineItems, type ActiveRoute } from "./shell/notebook-helpers";
import { ShellBanners } from "./shell/ShellBanners";
import { ShellDialogs } from "./shell/ShellDialogs";
import { ShellStatusBar } from "./shell/ShellStatusBar";
import { TitleBar } from "./shell/TitleBar";
import { useShell } from "./shell/use-shell";
import { useUserPreferences } from "./shell/use-user-preferences";

export type { ActiveRoute };

export function KernbookApp({ transport }: { transport: KernbookTransport }) {
  const { userPrefs, prefsLoaded, updateUserPrefs } = useUserPreferences(transport);
  return (
    <TransportProvider transport={transport}>
      <I18nProvider locale={userPrefs.locale}>
        <PreferencesProvider prefs={userPrefs}>
          <KernbookShell userPrefs={userPrefs} updateUserPrefs={updateUserPrefs} prefsLoaded={prefsLoaded} />
          <Toaster position="bottom-right" />
        </PreferencesProvider>
      </I18nProvider>
    </TransportProvider>
  );
}

/** The app's frame: title bar, banners, sidebar, main pane, Inspector, status bar, dialogs and palette. */
function KernbookShell(props: {
  userPrefs: UserPreferences;
  updateUserPrefs: (patch: Partial<UserPreferences>) => void;
  prefsLoaded: boolean;
}) {
  const { userPrefs, updateUserPrefs } = props;
  const { t } = useI18n();
  const shell = useShell(props);
  const { view, nav, notebook, layout, env, variables, rustCache, session, folder, startup, trust, runner } = shell;
  const { doc, dirty } = notebook;
  const { status, trusted } = env;
  const { setRoute } = nav;
  const { widths, isNotebook, showInspector } = layout;
  if (!startup.booted) return <BootSplash />;

  return (
    <PreferencesProvider prefs={shell.config.effectivePrefs}>
      <div className="app-viewport flex flex-col bg-surface text-on-surface font-sans antialiased overflow-hidden">
        <TitleBar
          view={view}
          sidebarOpen={layout.sidebarOpen}
          sidebarWidth={widths.left}
          focusView={layout.focusView}
          isNotebook={isNotebook}
          folderOpen={shell.folderOpen}
          dark={shell.theme.dark}
          locale={userPrefs.locale}
          gitVersion={nav.gitVersion}
          notebookActions={
            <NotebookActions
              doc={doc}
              dirty={dirty}
              onSave={(saveAs) => void session.save(saveAs)}
              trusted={trusted}
              runner={runner}
              activeCellId={notebook.activeCellId}
            />
          }
          onHome={() => setRoute("welcome")}
          onToggleSidebar={() => layout.setLeftOpen((v) => !v)}
          onOpenPalette={() => nav.setPaletteOpen(true)}
          onChangeLocale={(locale) => updateUserPrefs({ locale })}
          onOpenGit={() => nav.openHistory(null)}
          onToggleTheme={shell.theme.toggleDark}
          onToggleInspector={() => layout.setRightOpen((v) => !v)}
        />

        <ShellBanners
          update={shell.updates.update}
          dismissedUpdate={shell.updates.dismissed}
          onDismissUpdate={shell.updates.dismiss}
          restrictedFolder={!trusted && status?.workspace_dir ? status.workspace_dir : null}
          onInspectFiles={folder.inspectFiles}
          onTrust={() => void trust.toggleTrust(true)}
          draftFolder={view === "notebook" && doc && !doc.path ? startup.defaultFolder : null}
          onChooseFolder={() => void startup.chooseDefaultFolder()}
        />

        {/* The studio's three-column body. */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {layout.sidebarOpen && (
            <AppSidebar
              view={view}
              width={widths.left}
              maxWidth={layout.maxFor("left")}
              onResize={(w) => layout.resize("left", w)}
              emptyShell={shell.emptyShell}
              workspaces={shell.recent.workspaces}
              workspaceDir={status?.workspace_dir}
              config={shell.config}
              files={shell.files}
              doc={doc}
              dirty={dirty}
              favorites={userPrefs.favoriteNotebooks}
              folder={folder}
              onNavigate={setRoute}
              onNewNotebook={session.newNotebook}
              onOpenFile={session.openFile}
              onOpenDialog={session.openDialog}
              onCloseNotebook={session.closeNotebook}
              onToggleFavorite={shell.favorites.toggleFavorite}
              onPathChanged={shell.followPath}
            />
          )}

          <MainContent
            view={view}
            mainRef={layout.mainRef}
            onScroll={layout.onMainScroll}
            notebookPane={
              doc && (
                <NotebookPane
                  hidden={view !== "notebook"}
                  doc={doc}
                  trusted={trusted}
                  cachedOutputs={notebook.cachedOutputs}
                  fullWidth={userPrefs.canvasWidth === "full"}
                  findMode={nav.findMode}
                  onCloseFind={() => nav.setFindMode(null)}
                  cells={shell.cells}
                  onOpenEditorSettings={nav.openEditorSettings}
                  onMirror={() => layout.setRightOpen(true)}
                  onFocusCell={notebook.setActiveCellId}
                  onRunEnd={shell.afterRun}
                  registerRun={runner.registerRun}
                  onSetUpRuntime={env.setUpLanguage}
                />
              )
            }
            nav={nav}
            env={env}
            folder={folder}
            doc={doc}
            dirty={dirty}
            userPrefs={userPrefs}
            updateUserPrefs={updateUserPrefs}
            secrets={shell.secrets}
            onRestoreRevision={session.restoreRevision}
            onToggleTrust={(next) => void trust.toggleTrust(next)}
            defaultFolder={startup.defaultFolder}
            chooseDefaultFolder={startup.chooseDefaultFolder}
            starterExists={startup.starterExists}
            workspaces={shell.recent.workspaces}
            onRemoveWorkspace={(path) => void shell.recent.removeRecentWorkspace(path)}
            onNewNotebook={folder.newNotebookHere}
            onOpenNotebook={session.openDialog}
            onOpenFile={session.openFile}
          />

          {showInspector && doc && (
            <InspectorSlot
              maxWidth={layout.maxFor("right")}
              onResize={(w) => layout.resize("right", w)}
              trusted={trusted}
              packages={shell.packages.panel}
              history={doc.path ? { revisions: shell.revisions, onOpen: (id) => nav.openHistory(id) } : null}
              width={widths.right}
              activeCellLanguage={notebook.activeCellLanguage}
              cacheBytes={rustCache.bytes}
              onClearCache={() => void rustCache.clear()}
              variables={variables.variables}
              variablesLoading={variables.loading}
              onRefreshVariables={() => void variables.refresh()}
              outlineItems={outlineItems(doc, (n, language) => t("app.cellLabel", { n, language }))}
              tabRequest={layout.inspectorTab}
            />
          )}
        </div>

        {!shell.emptyShell && (
          <ShellStatusBar
            notebook={isNotebook && !!doc}
            status={status}
            doc={doc}
            onChangeKernel={shell.cells.changeKernel}
            lastRun={runner.lastRun}
            onShowVariables={() => layout.showInspectorTab("variables")}
          />
        )}

        <ShellDialogs
          notebookName={basename(doc?.path ?? "")}
          dirty={dirty}
          discardOpen={session.pendingDiscard !== null}
          onCancelDiscard={() => session.setPendingDiscard(null)}
          onConfirmDiscard={() => {
            session.pendingDiscard?.();
            session.setPendingDiscard(null);
          }}
          broadTrustOpen={trust.broadTrustAsk}
          workspaceDir={status?.workspace_dir}
          onCancelBroadTrust={() => trust.setBroadTrustAsk(false)}
          onConfirmBroadTrust={() => {
            trust.setBroadTrustAsk(false);
            void trust.toggleTrust(true, true);
          }}
          quitOpen={shell.quit.quitAsk}
          onCancelQuit={shell.quit.cancel}
          onQuit={shell.quit.quit}
          onSaveAndQuit={shell.quit.saveAndQuit}
        />

        <CommandPalette
          open={nav.paletteOpen}
          onOpenChange={nav.setPaletteOpen}
          onNavigate={setRoute}
          files={shell.config.visibleFiles}
          onOpenFile={session.openFile}
          onNewNotebook={folder.newNotebookHere}
          onSave={shell.commands.save}
          onSaveAs={shell.commands.saveAs}
          onToggleTheme={shell.theme.toggleDark}
          onRunAll={shell.commands.runAll}
          onInterrupt={runner.interrupt}
        />
      </div>
    </PreferencesProvider>
  );
}
