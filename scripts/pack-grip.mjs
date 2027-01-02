import assert from "node:assert/strict";
import { MeshoptSimplifier } from "meshoptimizer";

const landmarks = [
  22624, 20833, 18929, 18686, 11302, 11334, 7257, 7434, 252, 228, 18899,
  23950, 23910, 23870, 23830, 26510, 26470, 26430, 26390,
  18279, 9680, 14674, 20242, 21591, 21041, 17386, 13756, 19945, 15745, 18707, 19146,
  13209, 6967, 12939, 10341, 11369, 13855, 5126, 4145, 6846, 8146, 7521, 8615,
  1733, 1994, 983, 1070, 408, 667,
];

export function simplifyGrip(doc, paper) {
  const grip = doc.getRoot().listNodes().find(node => node.getName() === "Grip");
  const [primitive] = grip.getMesh().listPrimitives();
  const indices = primitive.getIndices();
  const position = primitive.getAttribute("POSITION");
  const locked = new Uint8Array(position.getCount());
  if (paper) {
    for (const index of landmarks) locked[index] = 1;
    locked.fill(1, 22000, 22700);
    locked.fill(1, 11000, 11350);
  }
  const [faces] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(indices.getArray()), position.getArray(), 3,
    primitive.getAttribute("NORMAL").getArray(), 3, [.002, .002, .002], locked,
    Math.floor(indices.getCount() * .5 / 3) * 3, .0012, ["LockBorder"],
  );
  const [map, count] = MeshoptSimplifier.compactMesh(faces);
  assert(count < 65535 && count < position.getCount());
  indices.setArray(new Uint16Array(faces));
  for (const part of [primitive, ...primitive.listTargets()]) {
    for (const attr of part.listAttributes()) {
      const input = attr.getArray();
      const stride = attr.getElementSize();
      const output = new input.constructor(count * stride);
      for (let i = 0; i < map.length; i++) {
        if (map[i] >= count) continue;
        for (let j = 0; j < stride; j++) output[map[i] * stride + j] = input[i * stride + j];
      }
      attr.setArray(output);
    }
  }
  if (paper) {
    for (const index of landmarks) assert(map[index] < count, "Missing hand landmark " + index);
    grip.setExtras({ ...grip.getExtras(), landmarks: Object.fromEntries(landmarks.map(i => [i, map[i]])) });
  }
}
