import { defineRpc, type SettingsDefinition } from "@getpaseo/plugin";
import { z } from "zod";

export function isWorkspaceRelativePath(path: string) {
  return (
    !/^[a-z]:|[\\\x00-\x1f]/i.test(path) &&
    path
      .split("/")
      .every((part) => Boolean(part) && part !== "." && part !== "..")
  );
}

export function mobilePageUrl(value: string): string | null {
  const address = value.trim();
  const absolute = /^(https?):\/\/([^/?#@\s\\]+)([/?#].*)?$/i.exec(address);
  if (!absolute || /[\s\\]/.test(address)) return null;
  const normalized = `${absolute[1].toLowerCase()}://${absolute[2]}${absolute[3] || "/"}`;
  try {
    const url = new URL(normalized);
    // React Native's URL implementation can rewrite the path when read back.
    if (url.hostname && !url.username && !url.password) return normalized;
  } catch {
    // The resource picker shows an error for an invalid address.
  }
  return null;
}

const identifier = z.string().min(1);
const workspacePath = z.string().refine(isWorkspaceRelativePath);
const fileText = z.string().max(1024 * 1024);
const mobileTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("agent"), agentId: identifier }),
  z.object({ kind: z.literal("terminal"), terminalId: identifier }),
  z.object({
    kind: z.literal("file"),
    path: workspacePath,
    preview: z.literal(true).optional(),
  }),
  z.object({
    kind: z.literal("browser"),
    url: z.string().refine((url) => mobilePageUrl(url) === url),
  }),
]);
export const mobileCardSchema = z.object({
  workspaceId: identifier,
  workspaceName: identifier,
  projectId: identifier,
  projectName: identifier,
  title: identifier,
  target: mobileTargetSchema,
});
const mobileDeckSchema = z.object({
  cards: z.array(mobileCardSchema).default([]),
});
export type MobileCard = z.infer<typeof mobileCardSchema>;
export type MobileTarget = MobileCard["target"];
export type MobileKind = MobileTarget["kind"];

// Older desktop clients still load the bundle and retain their own layout.
export const mobileDeckSettings = {
  id: "mobile-deck",
  scope: "host",
  version: 1,
  schema: mobileDeckSchema,
} satisfies SettingsDefinition;

const settingsError = z.object({
  status: z.literal("invalid"),
  error: z.string(),
});
export const readMobileDeckRpc = defineRpc({
  name: "settings.mobile-deck.read",
  input: z.object({}),
  output: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("ready"),
      revision: z.string(),
      values: mobileDeckSchema,
    }),
    settingsError,
  ]),
});
export const writeMobileDeckRpc = defineRpc({
  name: "settings.mobile-deck.write",
  input: z.object({ revision: z.string(), values: mobileDeckSchema }),
  output: z.discriminatedUnion("status", [
    z.object({ status: z.literal("saved") }),
    z.object({ status: z.literal("conflict"), error: z.string() }),
    settingsError,
  ]),
});

export function mobileCardKind({ target }: MobileCard): MobileKind {
  return target.kind === "file" && target.preview ? "browser" : target.kind;
}

export function mobileCardKey({ workspaceId, target }: MobileCard) {
  const identifier =
    target.kind === "agent"
      ? target.agentId
      : target.kind === "terminal"
        ? target.terminalId
        : target.kind === "file"
          ? target.preview
            ? ["preview", target.path]
            : target.path
          : target.url;
  return JSON.stringify([workspaceId, target.kind, identifier]);
}

export function appendMobileCards(current: MobileCard[], added: MobileCard[]) {
  const known = new Set(current.map(mobileCardKey));
  const newCards: MobileCard[] = [];
  for (const card of added) {
    const key = mobileCardKey(card);
    if (known.has(key)) continue;
    known.add(key);
    newCards.push(card);
  }
  return newCards.length ? [...current, ...newCards] : current;
}

export const mobileProjectIconRpc = defineRpc({
  name: "mobile_project_icon",
  input: z.object({ projectId: identifier }),
  output: z.union([
    z.object({ uri: z.string() }),
    z.object({ svg: z.string() }),
    z.null(),
  ]),
});
const workspaceLocation = z.object({
  workspaceId: identifier,
  path: workspacePath,
});
export const mobileDirectoryRpc = defineRpc({
  name: "mobile_directory",
  input: workspaceLocation.extend({
    path: z.union([z.literal("."), workspacePath]),
  }),
  output: z.array(
    z.object({
      name: z.string(),
      path: workspacePath,
      kind: z.enum(["directory", "file"]),
    }),
  ),
});
const fileVersion = z.object({
  modifiedAt: z.string(),
  revision: z.string().optional(),
});
const mobileFileContents = fileVersion.extend({ text: fileText });
export type MobileFileContents = z.infer<typeof mobileFileContents>;
export const readMobileFileRpc = defineRpc({
  name: "mobile_file_read",
  input: workspaceLocation,
  output: mobileFileContents,
});
export const writeMobileFileRpc = defineRpc({
  name: "mobile_file_write",
  input: workspaceLocation.extend(mobileFileContents.shape),
  output: z.discriminatedUnion("status", [
    fileVersion.extend({ status: z.literal("written") }),
    z.object({ status: z.literal("conflict") }),
  ]),
});

export const mobileScriptRpc = defineRpc({
  name: "mobile_workspace_script",
  input: z.object({
    workspaceId: identifier,
    scriptName: identifier,
    action: z.enum(["start", "stop", "restart"]),
  }),
  output: z.object({ terminalId: identifier.nullable() }),
});
