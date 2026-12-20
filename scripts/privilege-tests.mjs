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
    if (c === "'" || c === '"' || c === "`") { quote = c; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return script.slice(start, i + 1).trim();
  }
  throw new Error("Unclosed method " + name);
}

const method = extractMethod("_iretProtected32");
const flags = { IF: 0x200, TF: 0x100 };
const Harness = new Function("VirtualRealModeCPU", "return class PrivilegeHarness {" +
  "constructor(){this.cpl=0;this.registers={EAX:1,ECX:2,EDX:3,EBX:4,ESP:0x800,EBP:6,ESI:7,EDI:8,EIP:0x1111,IP:0x2222,CS:8,SS:16,DS:16,ES:16,FS:0,GS:0,FLAGS:0x202};" +
  "this.segmentCache={CS:{selector:8,base:0x1000},SS:{selector:16,base:0x2000},DS:{selector:16,base:0x2000}};this.stack=new Map;}" +
  "_stackPointer(){return this.registers.ESP>>>0;}" +
  "_read32(_seg,off){return this.stack.get(off>>>0)??0;}" +
  "_read16(_seg,off){return this.stack.get(off>>>0)??0;}" +
  "_readProtectedDescriptor(selector){return {system:false,type:0xa,dpl:selector&3,present:true,limit:0xffffffff};}" +
  "_loadSegment(selector,name){this.segmentCache[name]={selector,base:0xdead0000};if(name==='SS'&&this.failStack)throw new Error('Invalid return stack segment (#SS).');this.registers[name]=selector;}" +
  "_setStackPointer(value){this.registers.ESP=value>>>0;}" + method + "};"
)( { FLAGS: flags } );

function makeFrame(cpu, { eip = 0x12345678, cs = 0x1b, eflags = 0x202, esp = 0x900, ss = 0x23 } = {}) {
  cpu.stack.set(0x800, eip >>> 0);
  cpu.stack.set(0x804, cs & 0xffff);
  cpu.stack.set(0x808, eflags >>> 0);
  cpu.stack.set(0x80c, esp >>> 0);
  cpu.stack.set(0x810, ss & 0xffff);
}

let cpu = new Harness();
makeFrame(cpu);
cpu.failStack = true;
const beforeRegisters = { ...cpu.registers };
const beforeCaches = structuredClone(cpu.segmentCache);
assert.throws(() => cpu._iretProtected32(), /Invalid return stack segment/);
assert.deepEqual(cpu.registers, beforeRegisters, "Failed outer-privilege IRET must restore every register.");
assert.deepEqual(cpu.segmentCache, beforeCaches, "Failed outer-privilege IRET must restore segment caches.");
assert.equal(cpu.cpl, 0, "Failed outer-privilege IRET must restore CPL.");

cpu = new Harness();
makeFrame(cpu);
cpu._iretProtected32();
assert.equal(cpu.cpl, 3, "Successful outer-privilege IRET must restore the target CPL.");
assert.equal(cpu.registers.EIP, 0x12345678, "IRET must restore the target EIP.");
assert.equal(cpu.registers.CS, 0x1b, "IRET must load the target code selector.");
assert.equal(cpu.registers.SS, 0x23, "IRET must load the outer stack selector.");
assert.equal(cpu.registers.ESP, 0x900, "IRET must restore the outer stack pointer.");

console.log("Privilege tests passed: failed outer-ring IRET rolls back registers, segment caches, and CPL; successful outer-ring IRET restores the target context.");
