import { ChevronLeft } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { IntroScene } from "../components/onboarding/IntroScene";
import { EASE, gsap, reducedMotion, useGSAP } from "../components/onboarding/motion";
import { BEATS, PolyglotScene, type PolyglotSceneHandle } from "../components/onboarding/PolyglotScene";
import { RuntimeChecklist } from "../components/onboarding/RuntimeChecklist";
import { StarterPicker } from "../components/onboarding/StarterPicker";
import { WorkspaceSetup, type WorkspaceChoice } from "../components/onboarding/WorkspaceSetup";
import { Segmented } from "../components/settings/kit";
import type { SetupRun } from "../hooks/use-auto-configure";
import { useI18n, type TranslationKey } from "../i18n";
import type { LanguageId, LanguageStatus } from "../lib/language-status";
import { cn } from "../lib/utils";
import type { DoctorCheck, StarterTemplate, UserPreferences } from "../ports";
import { Button } from "../primitives/button";

export type { WorkspaceChoice };

export interface OnboardingFinish {
  template: StarterTemplate;
  /** Create the notebook in the folder opened at step 4 instead of the default folder. */
  inWorkspace: boolean;
  trust: boolean;
}

const STEPS = ["intro", "flow", "runtimes", "workspace", "starter"] as const;
type Step = (typeof STEPS)[number];
const COPY: Record<Step, { title: TranslationKey; body: TranslationKey; cta: TranslationKey }> = {
  intro: { title: "onboarding.intro.title", body: "onboarding.intro.body", cta: "onboarding.intro.cta" },
  flow: { title: "onboarding.flow.title", body: "onboarding.flow.body", cta: "onboarding.next" },
  runtimes: { title: "onboarding.runtimes.title", body: "onboarding.runtimes.body", cta: "onboarding.next" },
  workspace: { title: "onboarding.workspace.title", body: "onboarding.workspace.body", cta: "onboarding.continue" },
  starter: { title: "onboarding.starter.title", body: "onboarding.starter.body", cta: "onboarding.starter.cta" },
};

/**
 * First launch, and Settings → About → Replay welcome tour: five steps in a split screen, a scene on the left and
 * the copy and actions on the right. Every step can be passed; only the last one creates anything.
 */
export function OnboardingView({
  statuses,
  checks,
  checking,
  setupRun,
  onCheck,
  onSetUp,
  onOpenDoctor,
  prefs,
  onUpdatePrefs,
  defaultFolder,
  onChangeFolder,
  onPickFolder,
  onFinish,
  paletteShortcut,
}: {
  statuses: LanguageStatus[];
  checks: DoctorCheck[];
  checking: boolean;
  setupRun: SetupRun;
  /** Re-reads the environment; called when the runtime step shows and whenever the window regains focus. */
  onCheck: () => void;
  onSetUp: (id: LanguageId) => void;
  onOpenDoctor: () => void;
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  defaultFolder: string;
  onChangeFolder: () => void;
  /** Opens the folder dialog and moves to the chosen folder; null when cancelled. */
  onPickFolder: () => Promise<string | null>;
  /** Safe to call twice: an existing notebook is opened, never overwritten. */
  onFinish: (finish: OnboardingFinish) => void;
  paletteShortcut: string;
}) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const [beat, setBeat] = useState(0);
  const [choice, setChoice] = useState<WorkspaceChoice>("starter");
  const [trust, setTrust] = useState(true);
  const [openedFolder, setOpenedFolder] = useState<string | null>(null);
  const [template, setTemplate] = useState<StarterTemplate>("welcome");
  const [announced, setAnnounced] = useState("");
  const scene = useRef<PolyglotSceneHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  // Each step eases in where the last one stood; focus moves to its title so a screen reader announces it.
  useGSAP(
    () => {
      root.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
      gsap.from(".ob-step", { opacity: 0, y: reducedMotion() ? 0 : 6, duration: 0.3, ease: EASE, stagger: 0.04 });
    },
    { scope: root, dependencies: [index] },
  );

  const chooseWorkspace = (next: WorkspaceChoice) => {
    if (next === "starter") return setChoice("starter");
    void onPickFolder().then((dir) => {
      if (!dir) return;
      setOpenedFolder(dir);
      setChoice("open");
    });
  };

  const advance = () => {
    if (!last) return setIndex(index + 1);
    onFinish({ template, inWorkspace: choice === "open" && !!openedFolder, trust });
  };

  const scenes: Record<Step, ReactNode> = {
    intro: <IntroScene />,
    flow: <PolyglotScene ref={scene} onBeat={setBeat} />,
    runtimes: (
      <RuntimeChecklist
        statuses={statuses}
        checks={checks}
        checking={checking}
        setupRun={setupRun}
        onCheck={onCheck}
        onSetUp={onSetUp}
        onOpenDoctor={onOpenDoctor}
      />
    ),
    workspace: (
      <WorkspaceSetup
        choice={choice}
        onChoice={chooseWorkspace}
        trust={trust}
        onTrust={setTrust}
        defaultFolder={defaultFolder}
        onChangeFolder={onChangeFolder}
        openedFolder={openedFolder}
        prefs={prefs}
        onUpdatePrefs={onUpdatePrefs}
      />
    ),
    starter: <StarterPicker template={template} onTemplate={setTemplate} paletteShortcut={paletteShortcut} />,
  };

  return (
    <div ref={root} className="h-full overflow-y-auto">
      <div className="mx-auto grid min-h-full max-w-[1240px] grid-cols-1 gap-6 p-6 lg:grid-cols-2">
        <section
          key={`scene-${step}`}
          className="ob-step flex min-h-[420px] rounded-3xl border border-divider bg-surface-panel p-8"
        >
          {scenes[step]}
        </section>

        <section className="flex min-h-[420px] flex-col gap-6 py-2 lg:px-6">
          <div className="flex items-center gap-4">
            <Button
              variant="outline"
              size="icon"
              aria-label={t("onboarding.back")}
              onClick={() => setIndex(index - 1)}
              className={cn("rounded-full", index === 0 && "invisible")}
            >
              <ChevronLeft aria-hidden />
            </Button>
            <div
              role="progressbar"
              aria-label={t("onboarding.progress", { step: index + 1, total: STEPS.length })}
              aria-valuemin={1}
              aria-valuemax={STEPS.length}
              aria-valuenow={index + 1}
              className="mx-auto flex w-full max-w-[220px] gap-1.5"
            >
              {STEPS.map((s, i) => (
                <span
                  key={s}
                  className={cn("h-1.5 flex-1 rounded-full transition-colors duration-200", i <= index ? "bg-primary" : "bg-divider")}
                />
              ))}
            </div>
            <Segmented
              label={t("onboarding.language")}
              value={prefs.locale}
              options={[
                { value: "en", label: "EN" },
                { value: "fr", label: "FR" },
              ]}
              onChange={(locale) => onUpdatePrefs({ locale })}
            />
          </div>

          <div key={`copy-${step}`} className="flex flex-1 flex-col justify-center gap-4">
            <h1 tabIndex={-1} className="ob-step text-[34px] font-semibold leading-[1.15] tracking-[-0.6px] text-on-surface outline-none">
              {t(COPY[step].title)}
            </h1>
            <p className="ob-step max-w-[46ch] text-[15px] leading-6 text-on-surface-variant">{t(COPY[step].body)}</p>

            {step === "flow" && (
              <ol className="ob-step flex flex-col gap-1">
                {Array.from({ length: BEATS }, (_, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      aria-current={beat === i ? "step" : undefined}
                      onClick={() => {
                        scene.current?.seek(i);
                        setAnnounced(t(`onboarding.flow.beat${i + 1}` as TranslationKey));
                      }}
                      className={cn(
                        "w-full rounded-lg px-3 py-1.5 text-left text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                        beat === i ? "bg-surface-inset font-medium text-on-surface" : "text-on-surface-muted hover:text-on-surface-variant",
                      )}
                    >
                      {t(`onboarding.flow.beat${i + 1}` as TranslationKey)}
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {/* Only a chosen beat is announced: the loop itself would speak every two seconds. */}
            <p aria-live="polite" className="sr-only">
              {step === "flow" ? announced : ""}
            </p>
            {step === "runtimes" && <p className="ob-step text-xs text-on-surface-muted">{t("onboarding.runtimes.optional")}</p>}

            <div className="ob-step mt-2 flex flex-wrap items-center gap-4">
              <Button size="lg" onClick={advance} className="h-10 rounded-full px-6 text-[14px]">
                {t(COPY[step].cta)}
              </Button>
              {step === "workspace" && (
                <Button variant="link" onClick={advance} className="h-auto p-0 text-[13px] text-on-surface-muted">
                  {t("onboarding.skip")}
                </Button>
              )}
            </div>
          </div>

          <p className="text-xs text-on-surface-muted">{t("onboarding.footer")}</p>
        </section>
      </div>
    </div>
  );
}
