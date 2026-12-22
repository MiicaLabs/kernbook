import { FolderCog } from "lucide-react";
import type { SettingsSection } from "./kit";
import { Caches } from "./workspace-section/Caches";
import { DefaultFolder } from "./workspace-section/DefaultFolder";
import { SecretsEntry } from "./workspace-section/SecretsEntry";
import { ManifestEditor } from "./workspace-section/ManifestEditor";

export const workspaceSection: SettingsSection = {
  id: "workspace",
  label: "settings.section.workspace",
  icon: FolderCog,
  items: [
    {
      id: "manifest",
      title: "settings.manifest.title",
      description: "settings.manifest.desc",
      keywords: ["settings.manifest.name", "settings.manifest.description", "settings.manifest.defaultLanguage", "settings.manifest.ignore"],
      rawKeywords: [".kernbook", "ignore", "keychain"],
      control: <ManifestEditor />,
    },
    { id: "default-folder", title: "settings.defaultFolder.title", description: "settings.defaultFolder.desc", control: <DefaultFolder /> },
    { id: "caches", title: "settings.caches.title", description: "settings.caches.desc", keywords: ["settings.caches.output", "settings.caches.rust"], rawKeywords: ["SQLite", "cache"], control: <Caches /> },
    { id: "secrets", title: "settings.secrets.title", description: "settings.secrets.desc", layout: "row", control: <SecretsEntry /> },
  ],
};
