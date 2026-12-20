import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
const tag=html.indexOf("<script"),open=html.indexOf(">",tag),close=html.indexOf("</script>",open);
assert.ok(tag>=0&&open>tag&&close>open,"Application script was not found.");
const source=html.slice(open+1,close);

function extractMethod(signature){
  const start=source.indexOf(signature);
  assert.notEqual(start,-1,"Missing method: "+signature);
  const brace=source.indexOf("{",start);
  let depth=0,quote="",escaped=false,line=false,block=false,end=-1;
  for(let i=brace;i<source.length;i++){
    const c=source[i],n=source[i+1];
    if(line){if(c==="\\n")line=false;continue;}
    if(block){if(c==="*"&&n==="/"){block=false;i++;}continue;}
    if(quote){if(escaped)escaped=false;else if(c==="\\\\")escaped=true;else if(c===quote)quote="";continue;}
    if(c==="/"&&n==="/"){line=true;i++;continue;}
    if(c==="/"&&n==="*"){block=true;i++;continue;}
    if(c==="\u0027"||c==='"'||c.charCodeAt(0)===96){quote=c;continue;}
    if(c==="{")depth++;
    else if(c==="}"&&--depth===0){end=i+1;break;}
  }
  assert.ok(end>brace,"Unclosed method: "+signature);
  return source.slice(start,end);
}

const read32=new Function("return ({"+extractMethod("    _read32(seg,off){")+"})._read32;")();
const write32=new Function("return ({"+extractMethod("    _write32(seg,off,value){")+"})._write32;")();

function harness(addressSizeOverride=false){
  const bytes=new Map();
  const cpu={addressSizeOverride,_read8(_segment,address){return bytes.get(address>>>0)||0;},_write8(_segment,address,value){bytes.set(address>>>0,value&255);}};
  return {cpu,bytes};
}

{
  const {cpu,bytes}=harness();
  [0x78,0x56,0x34,0x12].forEach((value,index)=>bytes.set(0x100+index,value));
  assert.equal(read32.call(cpu,"DS",0x100),0x12345678,"Dword reads must be little-endian and unsigned.");
  write32.call(cpu,"DS",0x104,0x89abcdef);
  assert.deepEqual([0,1,2,3].map(i=>bytes.get(0x104+i)),[0xef,0xcd,0xab,0x89]);
}
{
  const {cpu,bytes}=harness(false);
  bytes.set(0xffff,0x11);bytes.set(0,0x22);bytes.set(1,0x33);bytes.set(2,0x44);
  assert.equal(read32.call(cpu,"DS",0xffff),0x44332211,"16-bit address size must wrap each byte at 0xffff.");
  write32.call(cpu,"DS",0xffff,0xa1b2c3d4);
  assert.deepEqual([0xffff,0,1,2].map(address=>bytes.get(address)),[0xd4,0xc3,0xb2,0xa1]);
}
{
  const {cpu,bytes}=harness(true);
  bytes.set(0xffffffff,0x10);bytes.set(0,0x20);bytes.set(1,0x30);bytes.set(2,0x40);
  assert.equal(read32.call(cpu,"DS",0xffffffff),0x40302010,"32-bit address size must wrap at 0xffffffff.");
  write32.call(cpu,"DS",0xffffffff,0xdeadbeef);
  assert.deepEqual([0xffffffff,0,1,2].map(address=>bytes.get(address)),[0xef,0xbe,0xad,0xde]);
}

console.log("Real-mode dword memory tests passed: little-endian reads/writes and 16-/32-bit offset wrapping.");