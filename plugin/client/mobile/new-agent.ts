import type { PluginClientContext } from "@getpaseo/plugin/client";
import type { PaseoAgent } from "../paseo-types";

type Snapshot = Awaited<
  ReturnType<PluginClientContext["paseo"]["providers"]["snapshot"]>
>;
type Provider =
  | Snapshot["entries"][number]
  | NonNullable<Snapshot["compactSnapshot"]>["entries"][number];
type Source = Pick<PaseoAgent, "provider" | "model">;

// Some clients keep the wire payload, where entries is deliberately empty.
// Both representations carry the provider on the parent and the same model
// fields used by the picker. Do not concatenate them on clients that expand it.
export function providerEntries(snapshot: Snapshot): readonly Provider[] {
  return snapshot.entries.length
    ? snapshot.entries
    : (snapshot.compactSnapshot?.entries ?? []);
}

export function agentModels(entries: readonly Provider[]) {
  return entries.flatMap((entry) => {
    if (!entry.enabled || entry.status !== "ready") return [];
    return (entry.models ?? [])
      .filter((m) => m.isSelectable !== false && m.id)
      .map((model) => ({
        provider: entry.provider,
        providerLabel: entry.label || entry.provider,
        model: model.id,
        modelLabel: model.label || model.id,
        isDefault: !!model.isDefault,
        // Model identifiers can themselves contain slashes.
        value: `${entry.provider}/${model.id}`,
      }));
  });
}

export function preferredModel(
  models: ReturnType<typeof agentModels>,
  source?: Source,
) {
  const matching = models.filter((m) => m.provider === source?.provider);
  const candidates = matching.length ? matching : models;
  return (
    matching.find((m) => m.model === source?.model) ??
    candidates.find((m) => m.isDefault) ??
    candidates[0]
  );
}

// Retry an interrupted request with the same key. A different workspace, model
// or title represents a separate action even when the form stays mounted.
export function agentRequest(
  workspaceId: string,
  provider: string,
  title: string,
  previous?: { signature: string; idempotencyKey: string },
) {
  const name = title.trim();
  const signature = JSON.stringify([workspaceId, provider, name]);
  const idempotencyKey =
    previous?.signature === signature
      ? previous.idempotencyKey
      : `deck-mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return {
    signature,
    idempotencyKey,
    options: {
      config: { provider },
      ...(name ? { title: name } : {}),
      idempotencyKey,
    },
  };
}
