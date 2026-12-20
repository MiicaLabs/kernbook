import { BotOff, ChevronLeft, EyeOff, FileText } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { IntroScene } from "../components/onboarding/IntroScene";
import { EASE, gsap, reducedMotion, useGSAP } from "../components/onboarding/motion";
import { CHAPTERS } from "../components/onboarding/chapters";
import { ChapterScene, type ChapterSceneHandle } from "../components/onboarding/ChapterScene";
import { RuntimeChecklist } from "../components/onboarding/RuntimeChecklist";
import { StarterPicker } from "../components/onboarding/StarterPicker";
import { WorkspaceSetup, type WorkspaceChoice } from "../components/onboarding/WorkspaceSetup";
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
const FOOTER: { label: TranslationKey; icon: typeof FileText }[] = [
  { label: "onboarding.footer.md", icon: FileText },
  { label: "onboarding.footer.telemetry", icon: EyeOff },
  { label: "onboarding.footer.ai", icon: BotOff },
];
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
  /** Picks another default folder; null when cancelled. */
  onChangeFolder: () => Promise<{ path: string; empty: boolean } | null>;
  /** Opens the folder dialog and moves to the chosen folder; null when cancelled. */
  onPickFolder: () => Promise<string | null>;
  /** Safe to call twice: an existing notebook is opened, never overwritten. */
  onFinish: (finish: OnboardingFinish) => void;
  paletteShortcut: string;
}) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const [chapter, setChapter] = useState(0);
  const [choice, setChoice] = useState<WorkspaceChoice>("starter");
  const [trust, setTrust] = useState(true);
  const [openedFolder, setOpenedFolder] = useState<string | null>(null);
  const [template, setTemplate] = useState<StarterTemplate>("welcome");
  const [announced, setAnnounced] = useState("");
  const scene = useRef<ChapterSceneHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  // Each step slides in from the side it comes from; focus moves to its title so a screen reader announces it.
  useGSAP(
    () => {
      root.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
      const direction = Math.sign(index - shown.current);
      shown.current = index;
      gsap.fromTo(
        ".ob-step",
        { opacity: 0, x: reducedMotion() ? 0 : direction * 12 },
        { opacity: 1, x: 0, duration: 0.22, ease: EASE, stagger: 0.03, overwrite: "auto" },
      );
    },
    { scope: root, dependencies: [index] },
  );

  // Step 2's highlight glides to the active chapter. Its height is animated rather than scaled, so the rounded corners
  // and the accent line along them keep their shape.
  useGSAP(
    () => {
      const item = root.current?.querySelector<HTMLElement>(`[data-chapter="${chapter}"]`);
      if (!item || !indicator.current) return;
      gsap.to(indicator.current, {
        y: item.offsetTop,
        scaleY: 1, // drops the stretch a hot-reloaded page still holds from the previous scale-based highlight
        height: item.offsetHeight,
        duration: reducedMotion() ? 0 : 0.22,
        ease: EASE,
        overwrite: "auto",
      });
    },
    { scope: root, dependencies: [chapter, step, prefs.locale] },
  );

  // Trust stays on only for an empty folder: one that already holds files is opted in consciously.
  const changeFolder = () =>
    void onChangeFolder().then((picked) => {
      if (picked) setTrust(picked.empty);
    });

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
    flow: <ChapterScene ref={scene} chapter={chapter} onChapter={setChapter} />,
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
        onChangeFolder={changeFolder}
        openedFolder={openedFolder}
        prefs={prefs}
        onUpdatePrefs={onUpdatePrefs}
      />
    ),
    starter: <StarterPicker template={template} onTemplate={setTemplate} paletteShortcut={paletteShortcut} />,
  };

  return (
    <div ref={root} className="h-full overflow-y-auto">
      {/* Step 2's tour takes the whole left half of the window, top to bottom; the other scenes sit in a centred grid. */}
      <div
        className={cn(
          "grid min-h-full grid-cols-1 lg:grid-cols-2 lg:grid-rows-[1fr_auto]",
          step === "flow" ? "gap-y-6" : "mx-auto max-w-[1240px] gap-6 p-6",
        )}
      >
        <section key={`scene-${step}`} className={cn("ob-step flex min-h-[420px]", step === "flow" ? "lg:row-span-2" : "p-2")}>
          {scenes[step]}
        </section>

        <section className={cn("flex min-h-[420px] flex-col gap-6 py-2 lg:px-6", step === "flow" && "px-6 lg:px-12")}>
          {/* Back and progress sit right above the copy; the language switch lives in the title bar. */}
          <div className="flex flex-1 flex-col justify-center gap-8">
            <div className="flex items-center gap-4">
              <Button
                variant="outline"
                size="icon"
                aria-label={t("onboarding.back")}
                onClick={() => setIndex(index - 1)}
                className={cn("rounded-full active:scale-[0.97]", index === 0 && "hidden")}
              >
                <ChevronLeft aria-hidden />
              </Button>
              <div
                role="progressbar"
                aria-label={t("onboarding.progress", { step: index + 1, total: STEPS.length })}
                aria-valuemin={1}
                aria-valuemax={STEPS.length}
                aria-valuenow={index + 1}
                className="flex w-full max-w-[220px] gap-1.5"
              >
                {STEPS.map((s, i) => (
                  <span key={s} className="h-1.5 flex-1 overflow-hidden rounded-full bg-divider">
                    <span
                      className={cn(
                        "block size-full origin-left rounded-full bg-primary transition-transform duration-200 ease-[cubic-bezier(0.2,0.7,0.2,1)]",
                        i <= index ? "scale-x-100" : "scale-x-0",
                      )}
                    />
                  </span>
                ))}
              </div>
            </div>

            <div key={`copy-${step}`} className="flex flex-col gap-4">
              <h1 tabIndex={-1} className="ob-step text-[34px] font-semibold leading-[1.15] tracking-[-0.6px] text-on-surface outline-none">
                {t(COPY[step].title)}
              </h1>
              <p className="ob-step max-w-[52ch] text-[17px] leading-7 text-on-surface-variant">{t(COPY[step].body)}</p>

              {step === "flow" && (
                <ol className="ob-step relative flex flex-col gap-1">
                  <span
                    ref={indicator}
                    aria-hidden
                    className="absolute inset-x-0 top-0 h-0 rounded-lg border-l-2 border-primary bg-surface-inset"
                  />
                  {CHAPTERS.map(({ title }, i) => (
                    <li key={title} data-chapter={i}>
                      <button
                        type="button"
                        aria-current={chapter === i ? "step" : undefined}
                        onClick={() => {
                          scene.current?.seek(i);
                          setAnnounced(t(title));
                        }}
                        className={cn(
                          "relative flex w-full cursor-pointer items-baseline gap-3 rounded-lg px-3 py-2 text-left text-[15px] leading-6 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                          chapter === i ? "font-medium text-on-surface" : "text-on-surface-muted hover:text-on-surface-variant",
                        )}
                      >
                        <span className="font-mono text-[11px] text-on-surface-muted">{i + 1}</span>
                        {t(title)}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {/* Only a chosen chapter is announced: the tour itself would speak every few seconds. */}
              <p aria-live="polite" className="sr-only">
                {step === "flow" ? announced : ""}
              </p>
              {step === "runtimes" && <p className="ob-step text-[14px] leading-6 text-on-surface-muted">{t("onboarding.runtimes.optional")}</p>}

              <div className="ob-step mt-2 flex flex-wrap items-center gap-4">
                <Button size="lg" onClick={advance} className="h-10 rounded-full px-6 text-[14px] active:scale-[0.97]">
                  {t(COPY[step].cta)}
                </Button>
              </div>
            </div>
          </div>

        </section>

        <ul className={cn("col-span-full flex flex-wrap justify-center gap-2", step === "flow" && "px-6 pb-6 lg:col-span-1")}>
          {FOOTER.map(({ label, icon: Icon }) => (
            <li
              key={label}
              className="inline-flex items-center gap-1.5 rounded-full border border-divider bg-surface-card px-2.5 py-1 text-[12px] text-on-surface-variant"
            >
              <Icon aria-hidden className="size-3.5" />
              {t(label)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
