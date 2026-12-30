import assert from "node:assert/strict";
import test from "node:test";
import {
  agentFileTarget,
  onAgentFileLink,
} from "../plugin/client/agent-file-links.ts";

const path = "artifacts/ai-native-talk/AI-Native.html";
const markdown = "easiclass-ai-grader-client/docs/native-devices.md";
const surface = "paseo://app/h/host/plugin/paseo-deck/surface/";
const resolve = (href) => agentFileTarget(href, "host", "/repo", "/repo");

test("GenUI file cards and links copied from the current Deck surface resolve to the same file", () => {
  assert.deepEqual(resolve(path), { path });
  assert.deepEqual(resolve(surface + path), { path });
  assert.deepEqual(resolve(surface + "docs/%E6%BC%94%E7%A4%BA%20A.HTML"), {
    path: "docs/演示 A.HTML",
  });
  assert.deepEqual(resolve(surface + "docs/test%20%231.html"), {
    path: "docs/test #1.html",
  });
  assert.deepEqual(resolve("/repo/" + path), { path });
  assert.deepEqual(resolve("README.md"), { path: "README.md" });
  assert.deepEqual(resolve("docs/report.pdf"), { path: "docs/report.pdf" });
});

test("file cards keep their line reference for the Deck file tab", () => {
  assert.deepEqual(resolve(`${markdown}:61`), {
    path: markdown,
    lineStart: 61,
  });
  assert.deepEqual(resolve(surface + markdown + "%3A61"), {
    path: markdown,
    lineStart: 61,
  });
  assert.deepEqual(resolve(`/repo/${markdown}:61`), {
    path: markdown,
    lineStart: 61,
  });
  assert.deepEqual(resolve(`${markdown}:61:9`), {
    path: markdown,
    lineStart: 61,
  });
  assert.deepEqual(resolve(`${markdown}:61-70`), {
    path: markdown,
    lineStart: 61,
    lineEnd: 70,
  });
  assert.deepEqual(resolve(`${path}:12`), { path, lineStart: 12 });
});

test("relative paths follow the Agent working directory inside its workspace", () => {
  const nested = (href) => agentFileTarget(href, "host", "/repo", "/repo/app");
  assert.deepEqual(nested("./report.htm"), { path: "app/report.htm" });
  assert.deepEqual(nested("/repo/docs/page.xhtml"), {
    path: "docs/page.xhtml",
  });
  assert.deepEqual(
    agentFileTarget("demo.html", "host", "C:\\repo", "C:\\repo\\app"),
    { path: "app/demo.html" },
  );
  assert.deepEqual(nested(`${markdown}:61`), {
    path: `app/${markdown}`,
    lineStart: 61,
  });
  assert.equal(agentFileTarget(path, "host", "/repo", "/other"), null);
});

test("external links, hash references and paths outside the workspace stay with Paseo", () => {
  for (const href of [
    path + "#L12",
    markdown + ":0",
    markdown + ":12-8",
    "report.html?line=4",
    "https://example.org/report.html",
    " https://example.org/report.html",
    "//example.org/report.html",
    "file:///tmp/page.html",
    "data:text/html,page.html",
    "javascript:report.html",
    "../page.html",
    "/repo-other/page.html",
    "C:\\other\\page.html",
    surface + "%2e%2e%2fpage.html",
    surface + "bad%ZZ.html",
    surface.replace("/host/", "/other/") + path,
    surface.replace("paseo-deck", "other") + path,
  ])
    assert.equal(resolve(href), null, href);
});

test("capture a plain click on a nested card once and release the handler with its pane", () => {
  let listener;
  const region = {
    addEventListener(type, handle, capture) {
      assert.equal(type, "click");
      assert.equal(capture, true);
      listener = handle;
    },
    removeEventListener(type, handle, capture) {
      assert.equal(type, "click");
      assert.equal(capture, true);
      assert.equal(listener, handle);
      listener = undefined;
    },
  };
  const opened = [];
  const dispose = onAgentFileLink(region, resolve, (target) =>
    opened.push(target),
  );
  function click(href, props = {}) {
    const events = [];
    listener?.({
      target: { closest: () => href && { getAttribute: () => href } },
      button: 0,
      preventDefault: () => events.push("prevent"),
      stopPropagation: () => events.push("stop"),
      ...props,
    });
    return events;
  }
  assert.deepEqual(click(path), ["prevent", "stop"]);
  assert.deepEqual(click(`${markdown}:61`), ["prevent", "stop"]);
  for (const props of [
    { button: 1 },
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { defaultPrevented: true },
  ]) {
    assert.deepEqual(click(path, props), []);
  }
  assert.deepEqual(click(null), []);
  assert.deepEqual(click(markdown + ":0"), []);
  assert.deepEqual(click(markdown + "#L12"), []);
  assert.deepEqual(click("https://example.org/page.html"), []);
  dispose();
  assert.deepEqual(click(path), []);
  assert.deepEqual(opened, [{ path }, { path: markdown, lineStart: 61 }]);
});
