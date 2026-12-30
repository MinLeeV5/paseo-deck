import assert from "node:assert/strict";
import test from "node:test";
import {
  agentHtmlPath,
  onAgentHtmlLink,
} from "../plugin/client/agent-html-links.ts";

const path = "artifacts/ai-native-talk/AI-Native.html";
const surface = "paseo://app/h/host/plugin/paseo-deck/surface/";
const resolve = (href) => agentHtmlPath(href, "host", "/repo", "/repo");

test("GenUI file cards and links copied from the current Deck surface resolve to the same file", () => {
  assert.equal(resolve(path), path);
  assert.equal(resolve(surface + path), path);
  assert.equal(
    resolve(surface + "docs/%E6%BC%94%E7%A4%BA%20A.HTML"),
    "docs/演示 A.HTML",
  );
  assert.equal(resolve(surface + "docs/test%20%231.html"), "docs/test #1.html");
  assert.equal(resolve("/repo/" + path), path);
});

test("relative HTML paths follow the Agent working directory inside its workspace", () => {
  const nested = (href) => agentHtmlPath(href, "host", "/repo", "/repo/app");
  assert.equal(nested("./report.htm"), "app/report.htm");
  assert.equal(nested("/repo/docs/page.xhtml"), "docs/page.xhtml");
  assert.equal(
    agentHtmlPath("demo.html", "host", "C:\\repo", "C:\\repo\\app"),
    "app/demo.html",
  );
  assert.equal(agentHtmlPath(path, "host", "/repo", "/other"), null);
});

test("source references, external links and paths outside the workspace stay with Paseo", () => {
  for (const href of [
    path + ":12",
    path + "#L12",
    "report.html?line=4",
    "report.md",
    "file.pdf",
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
  const dispose = onAgentHtmlLink(region, resolve, (file) => opened.push(file));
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
  assert.deepEqual(click(path + ":42"), []);
  assert.deepEqual(click("https://example.org/page.html"), []);
  dispose();
  assert.deepEqual(click(path), []);
  assert.deepEqual(opened, [path]);
});
