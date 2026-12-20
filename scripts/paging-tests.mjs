import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const scriptStart = html.indexOf("<script");
const scriptOpen = html.indexOf(">", scriptStart);
const scriptEnd = html.indexOf("</script>", scriptOpen);
assert.ok(scriptStart >= 0 && scriptOpen >= 0 && scriptEnd > scriptOpen, "Application inline script was not found.");
const script = html.slice(scriptOpen + 1, scriptEnd);

function extractMethod(name) {
  const start = script.indexOf("    " + name + "(");
  assert.notEqual(start, -1, "Missing CPU method " + name);
  const open = script.indexOf("{", start);
  let depth = 0, quote = "", escaped = false, lineComment = false, blockComment = false;
  for (let i = open; i < script.length; i++) {
    const c = script[i], next = script[i + 1];
    if (lineComment) { if (c === "\n") lineComment = false; continue; }
    if (blockComment) { if (c === "*" && next === "/") { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === "/" && next === "/") { lineComment = true; i++; continue; }
    if (c === "/" && next === "*") { blockComment = true; i++; continue; }
    if (c === "'" || c === '"' || c === "\`") { quote = c; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return script.slice(start, i + 1).trim();
  }
  throw new Error("Unclosed method " + name);
}

const methodNames = [
  "_pagingEnabled", "_physicalBusAddress", "_pageFault", "_readPhysical32",
  "_writePhysical32", "_flushTlb", "_invalidateTlbPage", "_cacheTlbEntry",
  "_checkTlbPermissions", "_markTlbDirty", "_readPhysical64", "_writePhysical64",
  "_translateLinear"
];
const methods = methodNames.map(extractMethod).join(String.fromCharCode(10));
const constructor = "constructor(){this.bytes=new Uint8Array(8*1024*1024);this.memory={check:(a,n)=>{if(!Number.isSafeInteger(a)||!Number.isSafeInteger(n)||a<0||n<0||a+n>this.bytes.length)throw new RangeError('Physical memory access out of range.')},read:(a,n)=>{this.memory.check(a,n);return this.bytes.slice(a,a+n)},write:(a,d)=>{this.memory.check(a,d.length);this.bytes.set(d,a)}};this.controlRegisters={CR0:0x80000001,CR2:0,CR3:0x1000,CR4:0};this.cpl=0;this.a20Enabled=true;this.tlb=new Map;this.tlbHits=0;this.tlbMisses=0;}write32(a,v){const n=v>>>0;this.bytes[a]=n&255;this.bytes[a+1]=(n>>>8)&255;this.bytes[a+2]=(n>>>16)&255;this.bytes[a+3]=(n>>>24)&255;}read32(a){return (this.bytes[a]|(this.bytes[a+1]<<8)|(this.bytes[a+2]<<16)|(this.bytes[a+3]<<24))>>>0;}write64(a,v){const n=BigInt(v);for(let i=0;i<8;i++)this.bytes[a+i]=Number((n>>BigInt(i*8))&255n);}";
const Harness = new Function("return class PagingHarness {" + constructor + methods + "}")();
function expectPageFault(cpu, fn, expectedCode, expectedAddress) {
  let fault;
  try { fn(); } catch (error) { fault = error; }
  assert.ok(fault?.pageFault, "Expected a structured page fault.");
  assert.equal(fault.pageFault.errorCode, expectedCode, "Incorrect page-fault error code.");
  assert.equal(fault.pageFault.linear, expectedAddress >>> 0, "Incorrect faulting linear address.");
  assert.equal(cpu.controlRegisters.CR2, expectedAddress >>> 0, "CR2 did not capture the faulting address.");
}

let h = new Harness();
expectPageFault(h, () => h._pageFault(0x12345000, "execute", false, "not present"), 16, 0x12345000);

h = new Harness();
h.cpl = 3;
h.write32(0x1004, 0x2003);
h.write32(0x200c, 0x5003);
expectPageFault(h, () => h._translateLinear(0x00403000, "execute"), 21, 0x00403000);
assert.ok(h.read32(0x1004) & 0x20, "Legacy PDE accessed bit missing after protection fault.");
assert.ok(h.read32(0x200c) & 0x20, "Legacy PTE accessed bit missing after protection fault.");

h = new Harness();
h.cpl = 3;
h.write32(0x1004, 0x2003);
expectPageFault(h, () => h._translateLinear(0x00403000, "write"), 6, 0x00403000);

h = new Harness();
h.controlRegisters.CR4 = 0x20;
h.write64(0x1000, 0x2001n);
h.write64(0x2000, 0x400087n);
assert.equal(h._translateLinear(0x001abcde, "read"), 0x005abcde);
assert.ok(h.read32(0x2000) & 0x20, "PAE large-page PDE accessed bit missing.");

h = new Harness();
h.controlRegisters.CR4 = 0x20;
h.cpl = 3;
h.write64(0x1000, 0x2001n);
h.write64(0x2000, 0x3003n);
h.write64(0x3008, 0x5003n);
expectPageFault(h, () => h._translateLinear(0x1000, "read"), 5, 0x1000);
assert.ok(h.read32(0x2000) & 0x20, "PAE PDE accessed bit missing after protection fault.");
assert.ok(h.read32(0x3008) & 0x20, "PAE PTE accessed bit missing after protection fault.");

h = new Harness();
h.controlRegisters.CR4 = 0x20;
h.write64(0x1000, 0x2001n);
h.write64(0x2000, 0x3007n);
h.write64(0x3028, 0x5007n);
assert.equal(h._translateLinear(0x5123), 0x5123);
assert.equal(h._translateLinear(0x5123), 0x5123);
assert.equal(h.tlbHits, 1);

console.log("Paging tests passed: #PF error codes/CR2, instruction-fetch faults, accessed-bit timing, PAE 4 KiB/2 MiB translation, and TLB caching.");
