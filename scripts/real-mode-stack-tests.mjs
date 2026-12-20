import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
const scriptStart=html.indexOf("<script"),scriptOpen=html.indexOf(">",scriptStart),scriptEnd=html.indexOf("</script>",scriptOpen);
assert.ok(scriptStart>=0&&scriptOpen>scriptStart&&scriptEnd>scriptOpen);
const source=html.slice(scriptOpen+1,scriptEnd);
new Function(source);

function method(signature){
  const start=source.indexOf(signature);
  assert.notEqual(start,-1,"Missing method "+signature);
  const end=source.indexOf("\n    }",start);
  assert.ok(end>start,"Could not locate end of "+signature);
  return source.slice(start,end+6);
}
const push32=new Function("return ({"+method("    _push32(value){")+"})._push32;")();
const pop32=new Function("return ({"+method("    _pop32(){")+"})._pop32;")();

function cpu(stack32=false,sp=0x1000){
  const mem=new Map();
  const c={protectedMode:stack32,segmentCache:{SS:{default32:stack32}},registers:{SP:sp&0xffff,ESP:sp>>>0},
    _stack32(){return !!(this.protectedMode&&this.segmentCache.SS.default32);},
    _stackPointer(){return this._stack32()?this.registers.ESP>>>0:this.registers.SP&0xffff;},
    _setStackPointer(v){if(this._stack32())this.registers.ESP=v>>>0;else this.registers.SP=v&0xffff;},
    _write8(_s,a,v){mem.set(a>>>0,v&255);},
    _read8(_s,a){return mem.get(a>>>0)||0;}
  };
  return {c,mem};
}
for(const mode of [false,true]){
  const {c,mem}=cpu(mode,0x1000);
  push32.call(c,0x89abcdef);
  const expectedSp=mode?0xffc:0xffc;
  assert.equal(c._stackPointer(),expectedSp);
  assert.deepEqual([0,1,2,3].map(i=>mem.get(0xffc+i)),[0xef,0xcd,0xab,0x89]);
  assert.equal(pop32.call(c),0x89abcdef);
  assert.equal(c._stackPointer(),0x1000);
}
{
  const {c,mem}=cpu(false,1);
  push32.call(c,0x12345678);
  assert.equal(c.registers.SP,0xfffd,"16-bit stack pointer must wrap on 32-bit push.");
  assert.deepEqual([0xfffd,0xfffe,0xffff,0].map(a=>mem.get(a)),[0x78,0x56,0x34,0x12]);
  assert.equal(pop32.call(c),0x12345678);
  assert.equal(c.registers.SP,1);
}
{
  const {c,mem}=cpu(true,1);
  push32.call(c,0x10203040);
  assert.equal(c.registers.ESP,0xfffffffd,"32-bit stack pointer must wrap on 32-bit push.");
  assert.deepEqual([0xfffffffd,0xfffffffe,0xffffffff,0].map(a=>mem.get(a)),[0x40,0x30,0x20,0x10]);
  assert.equal(pop32.call(c),0x10203040);
  assert.equal(c.registers.ESP,1);
}
console.log("Real-mode dword stack tests passed: push/pop, 16-/32-bit stack addressing and wraparound.");
