"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
async function main(){
 const [runtimePath,fixturePath]=process.argv.slice(2);
 assert.ok(runtimePath&&fixturePath,"usage: node browser_runtime_open_test.js runtime.js fixture.wim");
 const createModule=require(path.resolve(runtimePath));
 assert.equal(typeof createModule,"function","runtime must export its modularized factory");
 let sourceBytes=new Uint8Array(fs.readFileSync(path.resolve(fixturePath)));
 let readCalls=0,asyncReads=0;
 globalThis.LaunchBoxWimIO={async readAt(offset,length){
  readCalls++;
  await new Promise(resolve=>setImmediate(resolve));
  asyncReads++;
  if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||offset<0||length<0||offset+length>sourceBytes.byteLength)
   throw new RangeError(`read outside WIM: offset=${offset}, length=${length}, size=${sourceBytes.byteLength}`);
  return sourceBytes.slice(offset,offset+length);
 }};
 const module=await createModule({noInitialRun:true,printErr(message){process.stderr.write(`[wimlib] ${message}\n`);}});
 async function open(label){
  const result=await module._lb_wim_open_source(sourceBytes.byteLength);
  assert.equal(result,0,`${label}: open failed with wimlib status ${result}`);
  assert.equal(module._lb_wim_has_source(),1,`${label}: successful open did not publish source handle`);
  assert.equal(module._lb_wim_get_image_count(),1,`${label}: image count unavailable after Asyncify resume`);
  const ptr=module._lb_wim_get_image_name(1);
  assert.ok(ptr,`${label}: image name pointer missing`);
  assert.equal(module.UTF8ToString(ptr),"Callback round-trip fixture");
 }
 await open("first asynchronous open");
 await open("repeated open");
 assert.equal(module._lb_wim_close_source(),0);
 assert.equal(module._lb_wim_has_source(),0);
 assert.equal(module._lb_wim_get_image_count(),-2147483647);
 sourceBytes=new Uint8Array(64);
 const invalid=await module._lb_wim_open_source(sourceBytes.byteLength);
 assert.notEqual(invalid,0,"invalid WIM must fail");
 assert.equal(module._lb_wim_has_source(),0,"failed open retained stale source handle");
 sourceBytes=new Uint8Array(fs.readFileSync(path.resolve(fixturePath)));
 await open("open after failed open");
 assert.ok(readCalls>=3,"expected multiple random-access reads");
 assert.equal(asyncReads,readCalls,"all callback reads must cross an actual Promise suspension");
 assert.equal(module._lb_wim_close_source(),0);
 assert.equal(module._lb_wim_has_source(),0);
 console.log(`PASS: compiled Emscripten WIM runtime open/handle/metadata/close; ${readCalls} genuinely asynchronous reads`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
