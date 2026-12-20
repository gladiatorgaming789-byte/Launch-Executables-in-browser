import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const open = html.indexOf(">", html.indexOf("<script"));
const close = html.indexOf("</script>", open);
assert.ok(open >= 0 && close > open, "Application inline script was not found.");
const script = html.slice(open + 1, close);

function extractMethod(name) {
  const start = script.indexOf("    " + name + "(");
  assert.notEqual(start, -1, "Missing CPU method " + name);
  const brace = script.indexOf("{", start);
  let depth = 0, quote = "", escaped = false, line = false, block = false;
  for (let i = brace; i < script.length; i++) {
    const c = script[i], n = script[i + 1];
    if (line) { if (c === "\n") line = false; continue; }
    if (block) { if (c === "*" && n === "/") { block = false; i++; } continue; }
    if (quote) { if (escaped) escaped = false; else if (c === "\\") escaped = true; else if (c === quote) quote = ""; continue; }
    if (c === "/" && n === "/") { line = true; i++; continue; }
    if (c === "/" && n === "*") { block = true; i++; continue; }
    if (c === "'" || c === '"' || c === "`") { quote = c; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return script.slice(start, i + 1).trim();
  }
  throw new Error("Unclosed method " + name);
}

const names = ["_exceptionVectorForError", "_isContributoryException", "_isDoubleFaultPair", "_exceptionErrorCode", "_deliverCpuException"];
const methods = names.map(extractMethod).join("\n");
const Harness = new Function("return class ExceptionHarness {" +
  "constructor(failures={}){this.failures=failures;this.calls=[];this.registers={EIP:0x1111};this.state='ready';this.lastError=null;this.tripleFault=false;}" +
  "_deliverProtectedInterrupt(vector,_software,errorCode){this.calls.push({vector,errorCode});const failure=this.failures[vector];if(failure)throw failure;return {vector};}" +
  methods + "};")();

let h = new Harness({13:new Error("Page fault (#PF): handler page not present.")});
let result = h._deliverCpuException(13, 0, 0x1234);
assert.equal(result.vector, 8, "A contributory exception followed by a page fault must become #DF.");
assert.deepEqual(h.calls.map(x => x.vector), [13, 8]);

h = new Harness({14:new Error("General protection fault (#GP).")});
result = h._deliverCpuException(14, 5, 0x2345);
assert.equal(result.vector, 8, "A page fault followed by a contributory exception must become #DF.");

h = new Harness({13:new Error("Unsupported opcode (#UD).")});
result = h._deliverCpuException(13, 0, 0x3456);
assert.equal(result.vector, 6, "A non-double-fault delivery failure must deliver the newly raised exception.");
assert.deepEqual(h.calls.map(x => x.vector), [13, 6]);

h = new Harness({6:new Error("General protection fault (#GP).")});
result = h._deliverCpuException(6, null, 0x4567);
assert.equal(result.vector, 13, "A benign exception followed by #GP must deliver #GP, not #DF.");
assert.deepEqual(h.calls.map(x => x.vector), [6, 13]);

h = new Harness({13:new Error("Page fault (#PF): original handler unavailable."),8:new Error("Double-fault handler unavailable (#GP).")});
result = h._deliverCpuException(13, 0, 0x5678);
assert.equal(result, null);
assert.equal(h.state, "faulted");
assert.equal(h.tripleFault, true);

h = new Harness();
assert.equal(h._exceptionErrorCode({pageFault:{errorCode:0x15}},14),0x15);
assert.equal(h._exceptionErrorCode({selectorErrorCode:0x28},13),0x28);
assert.equal(h._exceptionErrorCode(new Error("Missing selector (#GP)."),13),0);
assert.equal(h._exceptionErrorCode(new Error("Invalid opcode (#UD)."),6),null);
assert.equal(h._isContributoryException(13),true);
assert.equal(h._isContributoryException(6),false);
assert.equal(h._isDoubleFaultPair(14,13),true);
assert.equal(h._isDoubleFaultPair(6,13),false);

console.log("Exception tests passed: double-fault classification, secondary exception delivery, triple-fault handling, and exception error-code selection.");
