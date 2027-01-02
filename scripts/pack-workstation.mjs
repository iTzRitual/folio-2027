import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Logger, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { draco, simplifyPrimitive, textureCompress, weld } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";
import sharp from "sharp";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import { simplifyGrip } from "./pack-grip.mjs";

const full = ["controller", "crt-monitor", "edifier-r1280dbs", "g-pro-wireless", "music-cabinet", "skateboard-deck"];
const compact = ["controller", "edifier-r1280dbs", "g-pro-wireless", "music-cabinet", "skateboard-deck", "hands-e/paper", "hands-e/phone"];
const lossless = ["keyboard", "qck-hard", "turntable"];
const extension = "EXT_meshopt_compression";
const aligned = size => Math.ceil(size / 4) * 4;

function encode(bytes, view, accessors) {
  if (bytes.length < 256 || accessors.length !== 1 || view.extensions) return;
  const [accessor] = accessors;
  const { count } = accessor;
  const stride = bytes.length / count;
  const indices = view.target === 34963;
  if (accessor.sparse || accessor.byteOffset || view.byteStride || !Number.isInteger(stride)) return;
  if (indices ? stride !== 2 && stride !== 4 : stride % 4 || stride > 256) return;
  const mode = indices ? "INDICES" : "ATTRIBUTES";
  const packed = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode);
  if (packed.length + 180 >= bytes.length) return;
  const decoded = Buffer.alloc(bytes.length);
  MeshoptDecoder.decodeGltfBuffer(decoded, count, stride, packed, mode);
  assert(decoded.equals(bytes), "Mesh compression must preserve every attribute and index");
  return { packed, mode, count, stride };
}

function pack(source) {
  const end = source.readUInt32LE(12) + 20;
  const doc = JSON.parse(source.toString("utf8", 20, end));
  const binary = source.subarray(end + 8);
  assert(doc.buffers.length === 1 && !doc.buffers[0].uri);
  const chunks = [];
  let length = 0;
  let expanded = 0;

  for (const [index, view] of doc.bufferViews.entries()) {
    const start = view.byteOffset ?? 0;
    const bytes = binary.subarray(start, start + view.byteLength);
    const result = encode(bytes, view, doc.accessors.filter(a => a.bufferView === index));
    if (result) {
      const { mode, count, stride, packed } = result;
      view.extensions = { [extension]: {
        buffer: 0, byteOffset: length, byteLength: packed.length, byteStride: stride, count, mode,
      } };
      view.buffer = 1;
      view.byteOffset = expanded;
      expanded += aligned(bytes.length);
    } else {
      view.byteOffset = length;
    }
    const chunk = result?.packed ?? bytes;
    chunks.push(chunk, Buffer.alloc(aligned(chunk.length) - chunk.length));
    length += aligned(chunk.length);
  }

  if (!expanded) return source;
  (doc.extensionsUsed ??= []).push(extension);
  (doc.extensionsRequired ??= []).push(extension);
  doc.buffers = [{ byteLength: length }, { byteLength: expanded, extensions: { [extension]: { fallback: true } } }];
  const json = Buffer.from(JSON.stringify(doc));
  const header = Buffer.from(source.subarray(0, 20));
  header.writeUInt32LE(28 + aligned(json.length) + length, 8);
  header.writeUInt32LE(aligned(json.length), 12);
  const binHeader = Buffer.from(source.subarray(end, end + 8));
  binHeader.writeUInt32LE(length, 0);
  return Buffer.concat([header, json, Buffer.alloc(aligned(json.length) - json.length, 32), binHeader, ...chunks]);
}

function publish(urls, name, bytes, low = false) {
  const version = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  const file = name + ".glb";
  const folder = path.join("public/glbs/packed", version);
  mkdirSync(path.join(folder, path.dirname(file)), { recursive: true });
  writeFileSync(path.join(folder, file), bytes);
  urls[(low ? "compact/" : "") + name] = `/glbs/packed/${version}/${file}`;
}

export async function packWorkstation() {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).setLogger(new Logger(Logger.Verbosity.ERROR))
    .registerDependencies({
      "draco3d.encoder": await draco3d.createEncoderModule(),
      "meshopt.decoder": MeshoptDecoder,
      "meshopt.encoder": MeshoptEncoder,
    });
  const urls = {};
  for (const name of lossless) {
    publish(urls, name, pack(readFileSync(`public/glbs/${name}.glb`)));
  }
  for (const low of [false, true]) {
    for (const name of low ? compact : full) {
      const doc = await io.read(`public/glbs/${name}.glb`);
      if (name.startsWith("hands-e/")) {
        simplifyGrip(doc, name === "hands-e/paper");
        doc.createExtension(EXTMeshoptCompression).setRequired(true)
          .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
      } else {
        if (low) {
          await doc.transform(weld({ overwrite: false }));
          for (const mesh of doc.getRoot().listMeshes()) {
            if (mesh.getName() === "Front baffle" || mesh.listParents().some(node => node.getName() === "krzyzaki")) continue;
            for (const primitive of mesh.listPrimitives()) {
              simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio: .55, error: .0008, lockBorder: true });
            }
          }
          await doc.transform(textureCompress({
            encoder: sharp, targetFormat: "webp", quality: 90, resize: [1024, 1024], formats: /jpeg/,
          }));
        }
        await doc.transform(draco({ quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 14, encodeSpeed: 3, decodeSpeed: 6 }));
      }
      publish(urls, name, await io.writeBinary(doc), low);
    }
  }
  return urls;
}
