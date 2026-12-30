import assert from "node:assert/strict";
import test from "node:test";
import {
  appendMobileCards,
  isWorkspaceRelativePath,
  mobileCardKey,
  mobileDeckSettings,
  mobilePageUrl,
} from "../plugin/shared/mobile-deck.ts";

import {
  addPane,
  boardSchema,
  emptyBoard,
  moveTab,
} from "../plugin/shared/model.ts";
import { bindWorkspace } from "../plugin/shared/workspace-binding.ts";
import { detachWorkspace } from "../plugin/shared/workspace-actions.ts";
import { entries, join, pane } from "./workspace-fixture.mjs";
import { layoutChoices, moveChoices } from "../plugin/client/split-menu.ts";
import * as drafts from "../plugin/client/mobile/file-drafts.ts";
import * as actions from "../plugin/client/mobile/deck-actions.ts";
import { cardForPane } from "../plugin/client/mobile/data.ts";

function card(workspaceId, target) {
  return {
    workspaceId,
    workspaceName: workspaceId,
    projectId: "same-project",
    projectName: "Deck",
    title: "Sample",
    target,
  };
}

test("a project's different workspaces retain independent file cards", () => {
  const target = { kind: "file", path: "src/main.ts" };
  const main = card("main", target);
  const mobile = card("mobile-ui", target);

  assert.notEqual(mobileCardKey(main), mobileCardKey(mobile));
  assert.deepEqual(appendMobileCards([main], [mobile, main, mobile]), [
    main,
    mobile,
  ]);
});

test("adding a reference again preserves the existing card and leaves other types independent", () => {
  const session = card("main", { kind: "agent", agentId: "shared" });
  const terminal = card("main", { kind: "terminal", terminalId: "shared" });
  const original = [session];

  assert.equal(
    appendMobileCards(original, [{ ...session, title: "Renamed" }]),
    original,
  );
  assert.deepEqual(appendMobileCards(original, [terminal]), [
    session,
    terminal,
  ]);
});

test("browser handoff accepts HTTP(S) addresses and preserves the exact page path", () => {
  const link = "https://localhost:5173/docs?view=mobile#heading";
  assert.equal(mobilePageUrl(link), link);
  assert.equal(
    mobilePageUrl(" http://localhost:5173 "),
    "http://localhost:5173/",
  );
  for (const input of [
    "about:blank",
    "file:///tmp/index.html",
    "https://user:secret@example.com",
    "https://example.com\\alternate",
  ]) {
    assert.equal(mobilePageUrl(input), null);
  }
});

test("file and URL cards validate before the settings document is stored", () => {
  for (const path of [
    "",
    "/README.md",
    "../README.md",
    "docs/../README.md",
    "C:/README.md",
  ]) {
    assert.equal(isWorkspaceRelativePath(path), false);
  }
  assert.equal(isWorkspaceRelativePath("docs/移动 说明.md"), true);
  assert.deepEqual(mobileDeckSettings.schema.parse({}), { cards: [] });
  assert.equal(
    mobileDeckSettings.schema.safeParse({
      cards: [card("main", { kind: "browser", url: "file:///tmp/test" })],
    }).success,
    false,
  );
});

const bound = bindWorkspace(emptyBoard, join);
const group = bound.groups[0];

test("mobile add targets the selected binding only, promotes a follower and rejects stale destinations", () => {
  const dest = actions.mobileDestination(group);
  const picked = actions.addMobilePanes(bound, [pane("b"), pane("new")], dest);
  assert.equal(picked.panes.find((p) => p.id === "b").followedBy, undefined);
  assert.equal(picked.groups[0].activeTabId, "b");
  assert.equal(picked.panes.length, 5);
  assert.throws(() =>
    actions.addMobilePanes(bound, [pane("other", "x")], dest),
  );
  const unbound = detachWorkspace(bound, join.bindingId);
  assert.throws(() => actions.addMobilePanes(unbound, [pane("new")], dest));
  assert.throws(() =>
    actions.addMobilePanes(
      bound,
      [pane("new")],
      actions.mobileDestination(unbound.groups[0]),
    ),
  );
  assert.throws(() =>
    actions.addMobilePanes(unbound, [pane("new")], {
      focusedGroupId: "missing",
    }),
  );
  const free = actions.addMobilePanes(bound, [pane("other", "x")], {});
  assert.equal(free.groups.length, 2);
  assert.equal(free.groups[1].binding, undefined);
  assert.deepEqual(free.groups[0], group);
  boardSchema.parse(free);
});

test("a fully bound mobile layout disallows wrong destinations and undersized presets", () => {
  let full = bound;
  for (let i = 1; i < 8; i++)
    full = bindWorkspace(full, {
      ...join,
      workspaceId: "w" + i,
      bindingId: "b" + i,
      groupId: "g" + i,
      entries: [],
    });
  assert.throws(
    () => actions.addMobilePanes(full, [pane("other", "x")], {}),
    /自由分屏/,
  );
  assert.ok(
    !moveChoices(full, group, "b", (p) => p.title).some(
      (c) =>
        c.command.kind === "move" ||
        (c.command.kind === "split" && !c.disabled),
    ),
  );
  assert.ok(
    layoutChoices(full)
      .filter((c) => ["two", "three", "four", "grid"].includes(c.command))
      .every((c) => c.disabled),
  );
});

test("single mobile close hides followed agents and terminals, rejects stale approvals", () => {
  for (const [preferred, target] of [
    ["archive", { kind: "agent", agentId: "a" }],
    ["kill", { kind: "terminal", terminalId: "a" }],
  ]) {
    const source = { ...join.entries[0], pane: { ...pane("a"), target } };
    const b = bindWorkspace(emptyBoard, { ...join, entries: [source] });
    const req = actions.prepareMobileClose(
      b,
      b.groups[0],
      b.panes[0],
      "single",
      preferred,
    );
    assert.equal(req.intent, "hide");
    const hidden = actions.applyMobileClose(b, req, false);
    assert.equal(hidden.panes.length, 0);
    assert.equal(hidden.groups[0].binding.entries[0].hidden, true);
    const manual = actions.addMobilePanes(
      b,
      [source.pane],
      actions.mobileDestination(b.groups[0]),
    );
    const destructive = actions.prepareMobileClose(
      manual,
      manual.groups[0],
      manual.panes[0],
      "single",
      preferred,
    );
    assert.equal(destructive.intent, preferred);
    assert.throws(() => actions.validateMobileClose(b, destructive));
    assert.throws(() => actions.validateMobileClose(manual, req));
    assert.throws(() =>
      actions.applyMobileClose(
        { ...manual, panes: [pane("a", "other")] },
        destructive,
        false,
      ),
    );
    const moved = moveTab(manual, "a", "split", true);
    assert.throws(() => actions.validateMobileClose(moved, destructive));
  }
});

test("bulk mobile close includes locators and placeholders but skips late tabs and rejects changed source cycles", () => {
  const current = bindWorkspace(addPane(emptyBoard, pane("a")), {
    ...join,
    entries: [
      ...entries("a", "b"),
      { id: "x", sourceIds: ["x"], reason: "unsupported" },
    ],
  });
  const req = actions.prepareMobileClose(
    current,
    current.groups[0],
    current.panes[0],
    "all",
    "archive",
  );
  const late = addPane(current, pane("new"));
  const result = actions.applyMobileClose(late, req, false);
  assert.deepEqual(
    result.panes.map((p) => p.id),
    ["new"],
  );
  assert.ok(result.groups.at(-1).binding.entries.every((e) => e.hidden));
  boardSchema.parse(result);
  const changed = structuredClone(late);
  changed.groups[1].binding.entries[2].sourceIds = ["new-cycle"];
  assert.throws(() => actions.applyMobileClose(changed, req, false));
});

test("detach removes only followers, confirmation expires if new followers arrive", () => {
  const current = addPane(bound, pane("manual"));
  const req = actions.prepareMobileClose(
    current,
    current.groups[0],
    current.panes[0],
    "detach",
    "archive",
  );
  assert.deepEqual(
    req.panes.map((p) => p.id),
    ["a", "b", "c", "d"],
  );
  const detached = actions.applyMobileClose(current, req, false);
  assert.deepEqual(detached.groups[0].tabIds, ["manual"]);
  assert.equal(detached.groups[0].binding, undefined);
  const added = bindWorkspace(emptyBoard, {
    ...join,
    entries: [...join.entries, ...entries("new")],
  });
  assert.throws(() => actions.applyMobileClose(added, req, false));
});

test("remote removal and retarget leave local drafts recoverable until save or explicit discard", async () => {
  const file = card("w", { kind: "file", path: "main.ts" });
  const key = mobileCardKey(file);
  const draft = {
    original: { text: "base", modifiedAt: 1, revision: "a" },
    text: "private edit",
  };
  const local = drafts.updateDraft({}, file, () => draft);
  assert.deepEqual(drafts.pendingDrafts(local, [file]), []);
  const replacement = card("w", { kind: "file", path: "other.ts" });
  for (const tabs of [[], [replacement]]) {
    assert.deepEqual(drafts.pendingDrafts(local, tabs), [file]);
  }
  const failing = async () => {
    throw new Error("offline");
  };
  await assert.rejects(
    drafts.writeDraft(
      { workspaceId: file.workspaceId, path: file.target.path },
      draft,
      failing,
    ),
    /offline/,
  );
  assert.equal(local[key].draft, draft);
  const saved = await drafts.writeDraft(
    { workspaceId: file.workspaceId, path: file.target.path },
    draft,
    async (request) => {
      assert.equal(request.revision, "a");
      assert.equal(request.workspaceId, "w");
      assert.equal(request.path, "main.ts");
      return { status: "written", modifiedAt: 2, revision: "b" };
    },
  );
  assert.deepEqual(
    drafts.updateDraft(local, file, (current) =>
      drafts.afterSave(current, draft, saved),
    ),
    {},
  );
  const edited = { ...draft, text: "new text" };
  assert.deepEqual(drafts.afterSave(edited, draft, saved), {
    ...edited,
    original: saved,
  });
  assert.deepEqual(
    drafts.updateDraft(local, file, () => undefined),
    {},
  );
});

test("bound picker limits every resource kind, running agent and new agent context by workspace", () => {
  const dir = {
    projects: [],
    agents: [{ workspaceId: "w" }, { workspaceId: "other" }],
    workspaces: [{ id: "w" }, { id: "other" }],
    terminals: [{ workspaceId: "other" }],
  };
  assert.equal(actions.pickerDirectory(dir), dir);
  assert.deepEqual(actions.pickerDirectory(dir, "w"), {
    projects: [],
    agents: [dir.agents[0]],
    workspaces: [dir.workspaces[0]],
    terminals: [],
  });
  assert.deepEqual(actions.pickerDirectory(dir, "missing").workspaces, []);
});

test("independent locations in the same file keep their own drafts after one is removed", () => {
  const location = (lineStart) =>
    cardForPane({
      ...pane("src"),
      target: {
        kind: "file",
        path: "main.ts",
        lineStart,
        lineEnd: lineStart + 1,
      },
    });
  const first = location(1),
    second = location(5);
  const draft = {
    original: { text: "base", modifiedAt: 1, revision: "a" },
    text: "first edit",
  };
  const local = drafts.updateDraft({}, first, () => draft);
  assert.deepEqual(drafts.pendingDrafts(local, [second]), [first]);
  const next = drafts.updateDraft(local, second, () => ({
    ...draft,
    text: "second edit",
  }));
  assert.equal(Object.keys(next).length, 2);
  const recovered = drafts.pendingDrafts(next, [second]);
  assert.equal(recovered[0].target.lineStart, 1);
});
test("confirmation cannot discard a newer draft", () => {
  const file = card("w", { kind: "file", path: "main.ts" });
  const draft = {
    original: { text: "base", modifiedAt: 1, revision: "a" },
    text: "edit",
  };
  const snapshot = drafts.updateDraft({}, file, () => draft);
  const updated = drafts.updateDraft(snapshot, file, (current) => ({
    ...current,
    text: "edited after confirm",
  }));
  assert.deepEqual(drafts.discardConfirmed(updated, snapshot, [file]), updated);
  assert.deepEqual(drafts.discardConfirmed(snapshot, snapshot, [file]), {});
});

test("host archive and kill effects only run for a still-manual, individually confirmed tab", async () => {
  const calls = [];
  const effects = {
    archive: async (id) => calls.push(["archive", id]),
    kill: async (id) => calls.push(["kill", id]),
  };
  for (const [action, target] of [
    ["archive", { kind: "agent", agentId: "session" }],
    ["kill", { kind: "terminal", terminalId: "shell" }],
  ]) {
    const source = { ...pane("x"), target };
    const follow = bindWorkspace(emptyBoard, {
      ...join,
      entries: [{ id: "x", sourceIds: ["first"], pane: source }],
    });
    const manual = actions.addMobilePanes(
      follow,
      [source],
      actions.mobileDestination(follow.groups[0]),
    );
    const request = (board, scope) =>
      actions.prepareMobileClose(
        board,
        board.groups[0],
        board.panes[0],
        scope,
        action,
      );
    const before = calls.length;
    for (const scope of ["single", "all", "detach", "removeOnly"]) {
      await actions.runMobileHostClose(follow, request(follow, scope), effects);
      if (scope !== "single")
        await actions.runMobileHostClose(
          manual,
          request(manual, scope),
          effects,
        );
    }
    const approval = request(manual, "single");
    await assert.rejects(actions.runMobileHostClose(follow, approval, effects));
    assert.equal(calls.length, before);
    await actions.runMobileHostClose(manual, approval, effects);
  }
  assert.deepEqual(calls, [
    ["archive", "session"],
    ["kill", "shell"],
  ]);
});

test("an empty split with only a native placeholder supports close-all", () => {
  const only = bindWorkspace(emptyBoard, {
    ...join,
    entries: [{ id: "virtual", sourceIds: ["v"], reason: "device" }],
  });
  const req = actions.prepareMobileClose(
    only,
    only.groups[0],
    undefined,
    "all",
    "kill",
  );
  const closed = actions.applyMobileClose(only, req, false);
  assert.equal(closed.groups[0].binding.entries[0].hidden, true);
  assert.equal(closed.panes.length, 0);
  assert.equal(req.intent, "remove");
});
