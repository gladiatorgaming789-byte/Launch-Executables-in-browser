import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const script = html.match(/<script\\b[^>]*>([\\s\\S]*?)<\\/script\\s*>/i)?.[1];
assert.ok(script, "Application inline script was not found.");

function extractMethod(name) {
  const start = script.indexOf("    " + name + "(");
  assert.notEqual(start, -1, "Missing CPU method " + name);
  const open = script.indexOf("{", start);
  let depth = 0, quote = "", escaped = false, lineComment = false, blockComment = false;
  for (let i = open; i < script.length; i++) {
    const c = script[i], next = script[i + 1];
    if (lineComment) { if (c === "\\n") lineComment = false; continue; }
    if (blockComment) { if (c === "*" && next === "/") { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (c === "\\\\") escaped = true;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === "/" && next === "/") { lineComment = true; i++; continue; }
    if (c === "/" && next === "*") { blockComment = true; i++; continue; }
    if (c === "'" || c === '"' || c === "`") { quote = c; continue; }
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
const methods = methodNames.map(extractMethod).join("\\n");
const Harness = new Function("return class PagingHarness {" + `
  constructor() {
    this.bytes = new Uint8Array(8 * 1024 * 1024);
    this.memory = {
      check: (address, length) => {
        if (!Number.isSafeInteger(address) || !Number.isSafeInteger(length) ||
            address < 0 || length < 0 || address + length > this.bytes.length) {
          throw new RangeError("Physical memory access out of range.");
        }
      },
      read: (address, length) => {
        this.memory.check(address, length);
        return this.bytes.slice(address, address + length);
      },
      write: (address, data) => {
        this.memory.check(address, data.length);
        this.bytes.set(data, address);
      }
    };
    this.controlRegisters = { CR0: 0x80000001, CR2: 0, CR3: 0x1000, CR4: 0 };
    this.cpl = 0;
    this.a20Enabled = true;
    this.tlb = new Map();
    this.tlbHits = 0;
    this.tlbMisses = 0;
  }
  write32(address, value) {
    const n = value >>> 0;
    this.bytes[address] = n & 255;
    this.bytes[address + 1] = (n >>> 8) & 255;
    this.bytes[address + 2] = (n >>> 16) & 255;
    this.bytes[address + 3] = (n >>> 24) & 255;
  }
  read32(address) {
    return (this.bytes[address] | (this.bytes[address + 1] << 8) |
      (this.bytes[address + 2] << 16) | (this.bytes[address + 3] << 24)) >>> 0;
  }
  write64(address, value) {
    const n = BigInt(value);
    for (let i = 0; i < 8; i++) this.bytes[address + i] = Number((n >> BigInt(i * 8)) & 255n);
  }
` + methods + "} ")();
function expectPageFault(fn, expectedCode, expectedAddress) {
  let fault;
  try { fn(); } catch (error) { fault = error; }
  assert.ok(fault?.pageFault, "Expected a structured page fault.");
  assert.equal(fault.pageFault.errorCode, expectedCode, "Incorrect page-fault error code.");
  assert.equal(fault.pageFault.linear, expectedAddress >>> 0, "Incorrect faulting linear address.");
  assert.equal(h.controlRegisters.CR2, expectedAddress >>> 0, "CR2 did not capture the faulting address.");
  return fault;
}

let h = new Harness();
expectPageFault(() => h._pageFault(0x12345000, "execute", false, "not present"), 16, 0x12345000);
h = new Harness();
h.cpl = 3;
h.write32(0x1004, 0x2003); // PDE 1, supervisor-only.
h.write32(0x200c, 0x5003); // PTE 3, supervisor-only.
expectPageFault(() => h._translateLinear(0x00403000, "execute"), 21, 0x00403000);
assert.ok(h.read32(0x1004) & 0x20, "PDE accessed bit was not set before protection fault.");
assert.ok(h.read32(0x200c) & 0x20, "PTE accessed bit was not set before protection fault.");

h = new Harness();
h.cpl = 3;
h.write32(0x1004, 0x2003);
expectPageFault(() => h._translateLinear(0x00403000, "write"), 6, 0x00403000);

h = new Harness();
h.controlRegisters.CR4 = 0x20; // PAE, deliberately without CR4.PSE.
h.write64(0x1000, 0x2001n);
h.write64(0x2000, 0x400087n); // Present, writable, user, 2 MiB page at 4 MiB.
assert.equal(h._translateLinear(0x001abcde, "read"), 0x005abcden);
assert.ok(h.read32(0x2000) & 0x20, "PAE large-page PDE accessed bit missing.");

h = new Harness();
h.controlRegisters.CR4 = 0x20;
h.cpl = 3;
h.write64(0x1000, 0x2001n);
h.write64(0x2000, 0x3003n); // Supervisor-only PDE.
h.write64(0x3000 + 8, 0x5003n);
expectPageFault(() => h._translateLinear(0x1000, "read"), 5, 0x1000);
assert.ok(h.read32(0x2000) & 0x20, "PAE PDE accessed bit missing on protection fault.");
assert.ok(h.read32(0x3008) & 0x20, "PAE PTE accessed bit missing on protection fault.");

h = new Harness();
h.controlRegisters.CR4 = 0x20;
h.write64(0x1000, 0x2001n);
h.write64(0x2000, 0x3007n);
h.write64(0x3000 + 5 * 8, 0x5007n);
assert.equal(h._translateLinear(0x5123), 0x5123);
assert.equal(h._translateLinear(0x5123), 0x5123);
assert.equal(h.tlbHits, 1);

console.log("Paging tests passed: #PF error codes/CR2, instruction-fetch faults, accessed-bit timing, PAE 4 KiB/2 MiB translation, and TLB caching.");
