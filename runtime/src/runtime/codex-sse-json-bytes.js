import { Buffer as nodeBuffer } from "node:buffer";
import { isBoxedPrimitive, isModuleNamespaceObject, isProxy } from "node:util/types";
import { runInNewContext } from "node:vm";

const MAX_DEPTH = 512;
const MAX_PLAN_NODES = 65_536;
const MAX_JSON_BYTES = 536870888;
const QUOTE_CHUNK = 4096;
const declined = {};
let clean, ownKeys, getDescriptor, getPrototypeOf;
let json, nativeStringify, isRawJSON, arrayPrototype, objectPrototype;

function dataValue(owner, name) {
  const descriptor = getDescriptor(owner, name);
  return descriptor && getDescriptor(descriptor, "value")?.value;
}
function captureIntrinsics() {
  try {
    // The provider is lazy; an extension may already be observing JSON.
    // Loading the provider itself never depends on VM or Buffer support.
    const pristine = runInNewContext(`(() => {
      const re = /[\\u0000-\\u001f"\\\\\\ud800-\\udfff]/u;
      const exec = RegExp.prototype.exec;
      const apply = Reflect.apply;
      return { source: Function.prototype.toString, apply, ownKeys: Reflect.ownKeys,
        descriptor: Object.getOwnPropertyDescriptor, prototype: Object.getPrototypeOf,
        hasSpecial: text => apply(exec, re, [text]) !== null, raw: JSON.isRawJSON,
        quote: JSON.stringify, slice: String.prototype.slice, charCodeAt: String.prototype.charCodeAt,
        list: () => [], active: () => new WeakSet() };
    })()`);
    ({ ownKeys, descriptor: getDescriptor, prototype: getPrototypeOf } = pristine);
    arrayPrototype = getPrototypeOf([]);
    objectPrototype = getPrototypeOf({});
    json = dataValue(globalThis, "JSON");
    if (!json || isProxy(json)) return false;
    nativeStringify = dataValue(json, "stringify");
    isRawJSON = pristine.raw;
    clean = pristine;
    return true;
  } catch {
    // Optional encoding must not break stock dispatch on older runtimes or
    // when an extension disables VM evaluation. Do not retry on every request.
    return false;
  }
}
// Resolve only from the imported built-in, never mutable ambient reflection.
// A disabled VM leaves every call on the stock path; don't retry in dispatch.
captureIntrinsics();
function unsupported() {
  throw declined;
}
function addSize(a, b) {
  const size = a + b;
  if (!Number.isSafeInteger(size) || size > MAX_JSON_BYTES)
    unsupported();
  return size;
}
function native(owner, name) {
  if (!owner || isProxy(owner)) return false;
  const value = dataValue(owner, name);
  return typeof value === "function" && !isProxy(value) &&
    clean.apply(clean.source, value, []) === `function ${name}() { [native code] }`;
}
function checkGlobalPrototypes() {
  if (!clean || !nativeStringify || !native(json, "stringify") ||
    dataValue(globalThis, "JSON") !== json || dataValue(json, "stringify") !== nativeStringify)
    unsupported();
  // No observable helper calls before a conservative decline. These methods
  // are used either by the encoder or by the provider's next option reads.
  const constructors = ["Number", "String", "Array", "Object", "ArrayBuffer"];
  for (let i = 0; i < constructors.length; i++)
    if (!native(globalThis, constructors[i])) unsupported();
  if (!native(Number, "isSafeInteger") || !native(Number, "isFinite") ||
    !native(Object, "hasOwn") || !native(Object, "is") || !native(Array, "isArray") || !native(ArrayBuffer, "isView") ||
    !native(dataValue(globalThis, "Math"), "min") || !native(dataValue(globalThis, "Math"), "max") || !native(dataValue(globalThis, "Math"), "floor") ||
    !native(nodeBuffer, "allocUnsafe") || !native(nodeBuffer, "byteLength") || !native(nodeBuffer.prototype, "write"))
    unsupported();
  if (isProxy(arrayPrototype) || isProxy(objectPrototype) || getPrototypeOf(arrayPrototype) !== objectPrototype || getPrototypeOf(objectPrototype) !== null)
    unsupported();
}
function eachQuoteChunk(text, visit) {
  for (let start = 0;start < text.length; ) {
    let end = start + QUOTE_CHUNK;
    if (end >= text.length) end = text.length;
    else {
      const last = clean.apply(clean.charCodeAt, text, [end - 1]);
      const next = clean.apply(clean.charCodeAt, text, [end]);
      if (last >= 55296 && last <= 56319 && next >= 56320 && next <= 57343)
        end++;
    }
    visit(clean.quote(clean.apply(clean.slice, text, [start, end])));
    start = end;
  }
}
function stringPlan(text, budget) {
  // Code units are a lower bound; charge them before scanning or quoting.
  budget.bytes -= text.length + 2;
  if (budget.bytes < 0) unsupported();
  const simple = !clean.hasSpecial(text);
  let bytes = 2;
  if (simple) bytes = addSize(bytes, nodeBuffer.byteLength(text));
  else eachQuoteChunk(text, quoted => {
    bytes = addSize(bytes, nodeBuffer.byteLength(quoted) - 2);
    if (bytes - text.length - 2 > budget.bytes) unsupported();
  });
  budget.bytes -= bytes - text.length - 2;
  if (budget.bytes < 0) unsupported();
  return { kind: "string", text, simple, bytes };
}
function textPlan(text) {
  return { kind: "text", text, bytes: text.length };
}
function unsupportedPrototype(value, expected) {
  const prototype = getPrototypeOf(value);
  if (prototype !== expected || prototype !== null && isProxy(prototype))
    unsupported();
}
function checkToJSON(value, prototype) {
  if (getDescriptor(value, "toJSON") !== undefined)
    unsupported();
  if (prototype !== null && getDescriptor(prototype, "toJSON") !== undefined)
    unsupported();
}
function planValue(value, active, depth, arraySlot, budget) {
  // Shared references expand during serialization too. Count occurrences, not
  // just distinct objects, so a small DAG cannot allocate an unbounded plan.
  if (depth > MAX_DEPTH || --budget.nodes < 0)
    unsupported();
  if (value === null)
    return textPlan("null");
  switch (typeof value) {
    case "string":
      return stringPlan(value, budget);
    case "number":
      return textPlan(Number.isFinite(value) ? Object.is(value, -0) ? "0" : String(value) : "null");
    case "boolean":
      return textPlan(value ? "true" : "false");
    case "undefined":
    case "symbol":
      return arraySlot ? textPlan("null") : null;
    case "function":
    case "bigint":
      unsupported();
    case "object":
      break;
    default:
      unsupported();
  }
  if (isProxy(value) || isModuleNamespaceObject(value) || isBoxedPrimitive(value) || ArrayBuffer.isView(value))
    unsupported();
  if (isRawJSON?.(value))
    unsupported();
  if (active.has(value))
    unsupported();
  active.add(value);
  try {
    if (Array.isArray(value))
      return planArray(value, active, depth + 1, budget);
    return planObject(value, active, depth + 1, budget);
  } finally {
    active.delete(value);
  }
}
function planArray(value, active, depth, budget) {
  unsupportedPrototype(value, arrayPrototype);
  if (getPrototypeOf(arrayPrototype) !== objectPrototype || getPrototypeOf(objectPrototype) !== null)
    unsupported();
  if (isProxy(objectPrototype))
    unsupported();
  checkToJSON(value, arrayPrototype);
  if (getDescriptor(objectPrototype, "toJSON") !== undefined)
    unsupported();
  const lengthDescriptor = getDescriptor(value, "length");
  if (!lengthDescriptor || !Object.hasOwn(lengthDescriptor, "value") || !Number.isSafeInteger(lengthDescriptor.value) || lengthDescriptor.value < 0)
    unsupported();
  const length = lengthDescriptor.value;
  if (length > budget.nodes) unsupported();
  // Use privately owned prototype chains for plan storage; ambient indexed
  // setters must not run while observing ordinary payloads.
  const items = clean.list();
  let bytes = addSize(2, Math.max(0, length - 1));
  for (let index = 0;index < length; index++) {
    const descriptor = getDescriptor(value, String(index));
    if (!descriptor || !Object.hasOwn(descriptor, "value"))
      unsupported();
    const item = planValue(descriptor.value, active, depth, true, budget);
    if (!item)
      unsupported();
    items[items.length] = item;
    bytes = addSize(bytes, item.bytes);
  }
  return { kind: "array", items, bytes };
}
function planObject(value, active, depth, budget) {
  const prototype = getPrototypeOf(value);
  if (prototype !== objectPrototype && prototype !== null || prototype !== null && isProxy(prototype)) {
    unsupported();
  }
  checkToJSON(value, prototype);
  const entries = clean.list();
  let bytes = 2;
  let first = true;
  // JS reflection requires one list for this object. Decline immediately if
  // it exceeds the remaining budget; do not build any child plan from it.
  const keys = ownKeys(value);
  if ((budget.keys -= keys.length) < 0) unsupported();
  for (let index = 0;index < keys.length; index++) {
    const key = keys[index];
    const descriptor = getDescriptor(value, key);
    if (!descriptor)
      unsupported();
    if (typeof key === "symbol" || !descriptor.enumerable)
      continue;
    if (!Object.hasOwn(descriptor, "value"))
      unsupported();
    const child = planValue(descriptor.value, active, depth, false, budget);
    if (!child)
      continue;
    const keyPlan = stringPlan(key, budget);
    if (!first)
      bytes = addSize(bytes, 1);
    first = false;
    bytes = addSize(bytes, keyPlan.bytes);
    bytes = addSize(bytes, 1);
    bytes = addSize(bytes, child.bytes);
    entries[entries.length] = [keyPlan, child];
  }
  return { kind: "object", entries, bytes };
}
function writeString(out, offset, plan) {
  out[offset++] = 34;
  if (plan.simple) {
    offset += out.write(plan.text, offset);
  } else {
    eachQuoteChunk(plan.text, (quoted) => {
      const inner = clean.apply(clean.slice, quoted, [1, -1]);
      offset += out.write(inner, offset);
    });
  }
  out[offset++] = 34;
  return offset;
}
function writePlan(out, offset, plan) {
  switch (plan.kind) {
    case "text":
      return offset + out.write(plan.text, offset);
    case "string":
      return writeString(out, offset, plan);
    case "array":
      out[offset++] = 91;
      for (let index = 0;index < plan.items.length; index++) {
        if (index !== 0)
          out[offset++] = 44;
        offset = writePlan(out, offset, plan.items[index]);
      }
      out[offset++] = 93;
      return offset;
    case "object":
      out[offset++] = 123;
      for (let index = 0;index < plan.entries.length; index++) {
        if (index !== 0)
          out[offset++] = 44;
        offset = writePlan(out, offset, plan.entries[index][0]);
        out[offset++] = 58;
        offset = writePlan(out, offset, plan.entries[index][1]);
      }
      out[offset++] = 125;
      return offset;
  }
}
function planAndEncode(value) {
  checkGlobalPrototypes();
  const plan = planValue(value, clean.active(), 0, false, { nodes: MAX_PLAN_NODES, keys: MAX_PLAN_NODES, bytes: MAX_JSON_BYTES });
  if (!plan) unsupported();
  const bytes = nodeBuffer.allocUnsafe(plan.bytes);
  if (writePlan(bytes, 0, plan) !== plan.bytes) throw new Error("encoder length invariant violated");
  return { bytes, plan };
}

// A compressor wrapper can mutate its input before failing. Render from the
// private plan of captured primitives, not the failed buffer or the payload.
function renderPlan(plan) {
  switch (plan.kind) {
    case "text": return plan.text;
    case "string": {
      if (plan.simple) return '"' + plan.text + '"';
      let out = '"';
      eachQuoteChunk(plan.text, quoted => { out += clean.apply(clean.slice, quoted, [1, -1]); });
      return out + '"';
    }
    case "array": {
      let out = "[";
      for (let i = 0; i < plan.items.length; i++) out += (i ? "," : "") + renderPlan(plan.items[i]);
      return out + "]";
    }
    case "object": {
      let out = "{";
      for (let i = 0; i < plan.entries.length; i++) {
        const entry = plan.entries[i];
        out += (i ? "," : "") + renderPlan(entry[0]) + ":" + renderPlan(entry[1]);
      }
      return out + "}";
    }
  }
}
export function encodeSseJson(value) {
  try {
    return planAndEncode(value).bytes;
  } catch (error) {
    if (error !== declined) throw error;
    const unsupportedGraph = new Error("unsupported JSON graph");
    unsupportedGraph.name = "EncodeSseJsonUnsupported";
    throw unsupportedGraph;
  }
}
export function tryEncodeExplicitSseJson(value, options) {
  try {
    if (!clean || !options || isProxy(options) || isModuleNamespaceObject(options) ||
      dataValue(options, "transport") !== "sse") return;
    const prototype = getPrototypeOf(options);
    if (prototype !== null && (prototype !== objectPrototype || getPrototypeOf(prototype) !== null)) return;
    // Stock serializes before these reads. Do not select the fast path if an
    // intervening getter can mutate transport or payload before dispatch.
    const names = ["timeoutMs", "websocketConnectTimeoutMs"];
    for (let i = 0; i < names.length; i++) {
      const descriptor = getDescriptor(options, names[i]) ?? (prototype && getDescriptor(prototype, names[i]));
      if (!descriptor) continue;
      const data = getDescriptor(descriptor, "value");
      if (!data || data.value !== undefined && typeof data.value !== "number") return;
    }
  } catch {
    // Reflection failure is not a request error. Stock owns the first read.
    return;
  }
  try {
    const { bytes, plan } = planAndEncode(value);
    return { bytes, uncompressed: () => renderPlan(plan) };
  } catch (error) {
    if (error === declined) return;
    throw error;
  }
}
