import assert from "node:assert/strict";
import test from "node:test";
import {
  appendMobileCards,
  isWorkspaceRelativePath,
  mobileCardKey,
  mobileDeckSettings,
  mobilePageUrl,
} from "../plugin/shared/mobile-deck.ts";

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
