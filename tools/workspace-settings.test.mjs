import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { promisify } from "node:util";

const run = promisify(execFile);
const resources =
  process.env.PASEO_DECK_APP_RESOURCES ??
  "/Applications/Paseo.app/Contents/Resources";
const executable =
  process.env.PASEO_DECK_NODE ??
  resolve(
    resources,
    "../Frameworks/Paseo Helper.app/Contents/MacOS/Paseo Helper",
  );
const verify = `
import assert from "node:assert/strict"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerDeckBoard } from "./plugin/server/board-sync.ts"
import { emptyBoard } from "./plugin/shared/model.ts"
const [resources, directory] = process.argv.slice(1)
const path = join(resources, "app.asar/node_modules/@getpaseo/server/dist/server/server/plugins/settings/index.js")
const { PluginSettingsStore } = await import(pathToFileURL(path).href)
function boot() {
  const store = new PluginSettingsStore(directory, () => {})
  const records = new Map()
  const read = registerDeckBoard({
    registerSettings(def) {
      const record = store.register(def)
      records.set(def.id, record)
      return record.settings
    },
    handle() {}
  })
  return { read, write: records.get("board").write.handle }
}
const host = boot()
const initial = await host.read()
assert.equal(initial.status, "ready")
assert.deepEqual(await host.read(), initial)
const binding = { id: "bind-1", workspaceId: "w", name: "订单", deviceId: "desk", epoch: 1, entries: [] }
const target={kind:"draft",draftId:"PRIVATE",setup:{draft:"PRIVATE"}}
binding.entries.push({id:"e",sourceIds:["s"],hidden:false,paneId:"t",target})
const board = { ...emptyBoard, version: 3,panes:[{id:"t",workspaceId:"w",workspaceName:"订单",serverId:"h",title:"PRIVATE",target,deviceId:"desk",followedBy:"bind-1"}], groups: [{ ...emptyBoard.groups[0],tabIds:["t"],activeTabId:"t", binding }] }
const values = { sequence: 1, board, desktopLayout: true }
const saved = await host.write({ revision: initial.revision, values })
assert.equal(saved.status, "saved")
assert.equal(JSON.stringify(saved).includes("PRIVATE"),false)
const cold = boot()
const early = await cold.write({revision:saved.revision, values:{}})
assert.equal(early.status,"invalid")
assert.deepEqual((await cold.read()).values,saved.values)
const restarted = boot()
const baseline = await restarted.read()
assert.equal(baseline.values.board.groups[0].binding.workspaceId, "w")
for (const bad of [{}, { sequence: 2 }, { ...values, board: null },
  { ...values, board: { ...emptyBoard, version: 2 } }]) {
  assert.equal((await restarted.write({ revision: baseline.revision, values: bad })).status, "invalid")
  assert.deepEqual(await restarted.read(), baseline)
}

import { readFile,writeFile } from "node:fs/promises"
const file=join(directory,"board.json")
const seed={sequence:2,desktopLayout:true,board:{...emptyBoard,version:2,ratio:0.67}}
await writeFile(file,JSON.stringify({version:1,values:seed}))
const migrated=await boot().read()
assert.equal(migrated.values.board.version,3)
assert.equal(migrated.values.board.ratio,0.67)
assert.equal(migrated.values.sequence,2)
assert.deepEqual(await boot().read(),migrated)
await writeFile(join(directory,"mobile-deck.json"),JSON.stringify({version:1,values:{cards:[{title:"a",projectName:"p",projectId:"p",workspaceName:"w",workspaceId:"w",target:{kind:"agent",agentId:"a"}}]}}))
await writeFile(file,JSON.stringify({version:1,values:{...seed,board:null}}))
assert.equal((await boot().read()).values.board.panes[0].target.agentId,"a")
const broken=JSON.stringify({version:1,values:{...seed,board:{version:2}}})
await writeFile(file,broken)
const bad=boot()
const result=await bad.read()
assert.equal(result.status,"invalid")
assert.equal((await bad.write({revision:result.revision,values})).status,"invalid")
assert.equal(await readFile(file,"utf8"),broken)
`;
test("installed settings store migrates legacy layouts and protects bound boards", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "deck-board-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await run(
    executable,
    ["--input-type=module", "-e", verify, resources, directory],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, timeout: 30000 },
  );
});
