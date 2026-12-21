import { Star } from "lucide-react";
import { useI18n } from "../../i18n";
import { Button } from "../../kit";

const name = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

/** The FAVORITES group of the sidebar: starred notebooks, in starring order. Renders nothing without any. */
export function FavoritesList({ paths, activePath, onOpen }: { paths: string[]; activePath: string | null; onOpen: (path: string) => void }) {
  const { t } = useI18n();
  if (paths.length === 0) return null;
  return (
    <nav aria-label={t("sidebar.favorites")} className="flex flex-col gap-0.5">
      <h2 className="px-2.5 pb-1 type-overline text-on-surface-muted">{t("sidebar.favorites")}</h2>
      {paths.map((path) => (
        <Button
          key={path}
          variant="quiet"
          title={path}
          aria-current={path === activePath ? "page" : undefined}
          onClick={() => onOpen(path)}
          className="h-auto justify-start gap-2 rounded-full px-2.5 py-1.5 text-left type-label font-medium aria-[current=page]:bg-primary-container aria-[current=page]:text-on-primary-container"
        >
          <Star aria-hidden className="size-3.5 shrink-0 fill-current text-amber" />
          <span className="truncate">{name(path)}</span>
        </Button>
      ))}
    </nav>
  );
}
