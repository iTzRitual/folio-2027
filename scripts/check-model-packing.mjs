import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import draco3d from "draco3dgltf";
import { MeshoptDecoder } from "meshoptimizer";
import { packWorkstation } from "./pack-workstation.mjs";

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "draco3d.decoder": await draco3d.createDecoderModule(), "meshopt.decoder": MeshoptDecoder,
});
const urls = await packWorkstation();
const compact = {};
function triangles(root) {
  return root.listMeshes().flatMap(mesh => mesh.listPrimitives())
    .reduce((sum, prim) => sum + prim.getIndices().getCount() / 3, 0);
}

for (const [key, url] of Object.entries(urls)) {
  const name = key.replace(/^compact\//, "");
  const original = readFileSync("public/glbs/" + name + ".glb");
  const encoded = readFileSync("public" + url);
  const source = (await io.readBinary(original)).getRoot();
  const result = (await io.readBinary(encoded)).getRoot();
  assert(encoded.length < original.length, key);
  assert.deepEqual(result.listNodes().map(node => node.getName()), source.listNodes().map(node => node.getName()), key);
  if (name === key) assert.equal(triangles(result), triangles(source), key);
  else {
    assert(triangles(result) < triangles(source), key);
    const keep = name === "controller" ? "krzyzaki" : name === "edifier-r1280dbs" ? "Graphite textured baffle" : null;
    if (keep) {
      const count = root => root.listNodes().find(node => node.getName() === keep).getMesh().listPrimitives()[0].getIndices().getCount();
      assert.equal(count(result), count(source), keep);
    }
    compact[name] = url;
  }
  console.log(key, encoded.length, "bytes", triangles(result), "triangles");
}
execFileSync(process.execPath, ["scripts/check-monitor.mjs", "scripts/check-hands.ts"], {
  stdio: "inherit", env: { ...process.env, FOLIO_MODELS: JSON.stringify(compact) },
});
