import type {
  PluginHookContext,
  PluginServerContext,
} from "@getpaseo/plugin/server";
import {
  watchLocalAgentTitles,
  type DeckBoardState,
} from "../shared/board-sync.ts";
import type { DeckPreferencesState } from "../shared/settings.ts";
import { withHostDaemon, type DaemonClient } from "./host-daemon.ts";
import { generateAgentTitle, type TitleAgent } from "./agent-title-model.ts";

export const AGENT_AUTO_TITLE = "paseo-deck.auto-title";
type AgentRef = ReturnType<PluginHookContext["paseo"]["agents"]["ref"]>;
type Timeline = Awaited<ReturnType<AgentRef["timeline"]["refetch"]>>;

function eligible(
  agent: TitleAgent | null | undefined,
  workspaceId: string,
): agent is TitleAgent {
  return (
    !!agent &&
    agent.workspaceId === workspaceId &&
    !agent.archivedAt &&
    !agent.internal &&
    !agent.background &&
    !agent.labels?.["paseo.parent-agent-id"] &&
    agent.status === "idle" &&
    !agent.activeTurn &&
    !!agent.lastUserMessageAt
  );
}

async function canRetitle(
  ref: AgentRef,
  agent: TitleAgent,
  turnKey: string,
  tail: Timeline,
) {
  const marker = agent.metadata?.[AGENT_AUTO_TITLE];
  if (marker !== undefined) {
    return (
      !!marker &&
      typeof marker === "object" &&
      !Array.isArray(marker) &&
      marker.title === agent.title &&
      marker.turnKey !== turnKey
    );
  }
  if (!agent.title?.trim()) return true;
  // Paseo initially uses the first nonblank prompt line, limited to 60 characters.
  // A custom title has no separate flag, so only adopt an exact match.
  const head = tail.hasOlder
    ? await ref.timeline.refetch({ direction: "after", limit: 5 })
    : tail;
  const first = head.entries.find(
    (entry) => entry.item.type === "user_message",
  )?.item;
  if (head.error || first?.type !== "user_message") return false;
  const initial = first.text
    .trim()
    .split(/\r?\n/, 1)[0]
    .replace(/\s+/g, " ")
    .slice(0, 60)
    .trim();
  return agent.title === initial;
}

async function conversation(client: DaemonClient, tail: Timeline) {
  // Long turns may have pushed the prompt out of the bounded tail.
  // Use prompt previews instead of pulling the full tool history.
  let requests = tail.entries.flatMap(({ item }) =>
    item.type === "user_message" ? [item.text] : [],
  );
  if (tail.hasOlder && !requests.length) {
    const { prompts } = await client.listAgentTimelinePrompts(tail.agentId);
    requests = prompts.slice(-3).map((p) => p.preview);
  }
  const messages = requests
    .slice(-3)
    .map((text) => text.trim().slice(0, 1000))
    .filter(Boolean)
    .map((text) => "User: " + text);
  if (!messages.length) return [];
  const last = tail.entries.findLast(
    (entry) => entry.item.type === "assistant_message",
  )?.item;
  if (last?.type === "assistant_message")
    messages.push("Assistant: " + last.text.trim().slice(0, 1200));
  return messages;
}

export function registerAgentAutoTitles(
  server: PluginServerContext,
  readPreferences: () => Promise<DeckPreferencesState>,
  readBoard: () => Promise<DeckBoardState>,
  connect = withHostDaemon,
  generate = generateAgentTitle,
) {
  if (typeof server.addHook !== "function") return () => {};
  const localBoards = new Set<Set<string>>();
  if (watchLocalAgentTitles) {
    server.handle(watchLocalAgentTitles, ({ agentIds }, { signal }) => {
      if (signal.aborted) return;
      const ids = new Set(agentIds);
      localBoards.add(ids);
      signal.addEventListener("abort", () => localBoards.delete(ids), {
        once: true,
      });
    });
  }
  const enabled = async (id: string, workspaceId: string) => {
    const prefs = await readPreferences();
    if (prefs.status !== "ready" || !prefs.values.autoCorrectAgentTitles)
      return false;
    for (const ids of localBoards) if (ids.has(id)) return true;
    const state = await readBoard();
    // The board is host scoped. Clients can store different local aliases
    // for the same host, so use the host's workspace and Agent IDs.
    return (
      state.status === "ready" &&
      state.values.board?.panes.some(
        (pane) =>
          pane.workspaceId === workspaceId &&
          pane.target.kind === "agent" &&
          pane.target.agentId === id,
      )
    );
  };
  const pending = new Map<string, { turnId: string | null }>();
  const removeBefore = server.addHook(
    "agent.turn.before",
    async ({ agent }) => {
      pending.delete(agent.id);
    },
  );
  const removeAfter = server.addHook(
    "agent.turn.after",
    async ({ agent, turnId = null, outcome }, { paseo, signal }) => {
      const { id, workspaceId } = agent;
      if (
        outcome.kind !== "completed" ||
        !workspaceId ||
        agent.background ||
        agent.parentAgentId ||
        pending.get(id)?.turnId === turnId
      )
        return;
      const job = { turnId };
      pending.set(id, job);
      const active = () => !signal.aborted && pending.get(id) === job;
      try {
        if (!(await enabled(id, workspaceId)) || !active()) return;
        const ref = paseo.agents.ref(id);
        const tail = await ref.timeline.refetch({
          direction: "tail",
          limit: 16,
        });
        const snapshot = tail.agent;
        const lastTurn = tail.entries.at(-1)?.turnId;
        if (
          tail.error ||
          !eligible(snapshot, workspaceId) ||
          (turnId && lastTurn && lastTurn !== turnId)
        )
          return;
        const turnKey = turnId ?? lastTurn ?? snapshot.lastUserMessageAt;
        if (
          !turnKey ||
          !(await canRetitle(ref, snapshot, turnKey, tail)) ||
          !active()
        )
          return;
        await connect(async (client) => {
          const host = client.getLastServerInfoMessage();
          if (
            host?.serverId !== ref.address.serverId ||
            !host.features?.toolPolicyEvaluation
          )
            return;
          const messages = await conversation(client, tail);
          if (!messages.length || !active()) return;
          const title = await generate(
            paseo,
            client,
            snapshot,
            messages,
            active,
          );
          if (!title || !active() || !(await enabled(id, workspaceId))) return;
          const current = (await ref.refresh())?.agent;
          if (
            !active() ||
            !eligible(current, workspaceId) ||
            current.title !== snapshot.title ||
            current.lastUserMessageAt !== snapshot.lastUserMessageAt
          )
            return;
          if (current.title !== title)
            await client.updateAgent(id, { name: title });
          await ref.setMetadata({ [AGENT_AUTO_TITLE]: { title, turnKey } });
        });
      } catch (error) {
        // Provider errors can contain the prompt. Keep conversation data out of logs.
        if (active())
          console.warn(
            "[Paseo Deck] Agent 标题生成失败",
            error instanceof Error ? error.name : "Error",
          );
      } finally {
        if (pending.get(id) === job) pending.delete(id);
      }
    },
  );
  return () => {
    pending.clear();
    localBoards.clear();
    removeBefore();
    removeAfter();
  };
}
