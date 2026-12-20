import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
const tag=html.indexOf("<script"),open=html.indexOf(">",tag),close=html.indexOf("</script>",open);
assert.ok(tag>=0&&open>tag&&close>open,"Application script was not found.");
const source=html.slice(open+1,close),start=source.indexOf("  class VirtualCompatibilityPolicy{");
assert.notEqual(start,-1,"Compatibility policy class is missing.");
const brace=source.indexOf("{",start);let depth=0,quote="",escaped=false,line=false,block=false,end=-1;
for(let i=brace;i<source.length;i++){const c=source[i],n=source[i+1];if(line){if(c==="\n")line=false;continue;}if(block){if(c==="*"&&n==="/"){block=false;i++;}continue;}if(quote){if(escaped)escaped=false;else if(c==="\\")escaped=true;else if(c===quote)quote="";continue;}if(c==="/"&&n==="/"){line=true;i++;continue;}if(c==="/"&&n==="*"){block=true;i++;continue;}if(c==="'"||c==='"'||c==="`"){quote=c;continue;}if(c==="{")depth++;else if(c==="}"&&--depth===0){end=i+1;break;}}
assert.ok(end>brace,"Policy class is not closed.");
const Policy=new Function(source.slice(start,end)+";return VirtualCompatibilityPolicy;")();
const policy=new Policy(),cpu={},error=Object.assign(new Error("optional feature unavailable"),{compatibilityCategory:"optional-device-feature"}),context={cs:0x1234,ip:0x5678,eip:0x5678,opcode:0x90};
policy.register("optional-device-feature",()=>({safe:true,resumeAt:0x5679,reason:"Documented optional no-op."}));
assert.equal(policy.tryRecover(cpu,error,context),null,"Strict mode must never recover.");
policy.enabled=true;const recovered=policy.tryRecover(cpu,error,context);assert.equal(recovered.resumeAt,0x5679);assert.equal(recovered.cs,0x1234);assert.equal(policy.snapshot().runRecoveryCount,1);
assert.equal(policy.tryRecover(cpu,new Error("unclassified"),context),null);
policy.register("unsafe-handler",()=>({safe:false,resumeAt:0x6000}));assert.equal(policy.tryRecover(cpu,Object.assign(new Error("unsafe"),{compatibilityCategory:"unsafe-handler"}),context),null);
policy.register("throwing-handler",()=>{throw new Error("handler crash");});assert.equal(policy.tryRecover(cpu,Object.assign(new Error("handler"),{compatibilityCategory:"throwing-handler"}),context),null);
policy.maxRecoveriesPerRun=1;policy.beginRun();assert.ok(policy.tryRecover(cpu,error,context));assert.equal(policy.tryRecover(cpu,error,context),null);
assert.throws(()=>policy.register("bad category",()=>({})),/Invalid compatibility category/);assert.throws(()=>policy.register("missing-handler",null),/must be a function/);

function extractMethod(declaration){
  const begin=source.indexOf(declaration);
  assert.notEqual(begin,-1,"Missing method: "+declaration);
  const openBrace=source.indexOf("{",begin);
  let nesting=0,q="",escape=false,inLine=false,inBlock=false,finish=-1;
  for(let i=openBrace;i<source.length;i++){
    const ch=source[i],next=source[i+1];
    if(inLine){if(ch==="\\n")inLine=false;continue;}
    if(inBlock){if(ch==="*"&&next==="/"){inBlock=false;i++;}continue;}
    if(q){if(escape)escape=false;else if(ch==="\\")escape=true;else if(ch===q)q="";continue;}
    if(ch==="/"&&next==="/"){inLine=true;i++;continue;}
    if(ch==="/"&&next==="*"){inBlock=true;i++;continue;}
    if(ch==="'"||ch==='"'||ch==="\`"){q=ch;continue;}
    if(ch==="{")nesting++;
    else if(ch==="}"&&--nesting===0){finish=i+1;break;}
  }
  assert.ok(finish>openBrace,"Unclosed method: "+declaration);
  return source.slice(begin,finish);
}
const installSystemServices=new Function("return ({"+extractMethod("    installSystemServices(){")+"})")().installSystemServices;
function makeBiosHarness(ax,enabled=true,a20=false,ivBytes=[0,0,0,0]){
  const stack=[],iv=new Uint8Array(0x60);iv.set(ivBytes,0x15*4);
  const cpu={
    registers:{AX:ax&0xffff,CS:0,IP:2,FLAGS:2},a20Enabled:a20,
    compatibilityPolicy:new Policy(),interruptHandlers:new Map(),
    registerInterrupt(vector,handler){this.interruptHandlers.set(vector,handler);},
    _push(value){stack.push(value&0xffff);},
    _pop(){if(!stack.length)throw new Error("Test interrupt stack underflow.");return stack.pop();}
  };
  cpu.compatibilityPolicy.enabled=enabled;
  const memory={read(address,length){if(address<0||address+length>iv.length)throw new RangeError("IVT read out of bounds.");return iv.slice(address,address+length);}};
  const bios={cpu,hw:{memory},log:[],note(message){this.log.push(String(message));}};
  installSystemServices.call(bios);
  return {cpu,bios,stack,handler:cpu.interruptHandlers.get(0x15)};
}
function invokeInt15(harness){
  const {cpu,handler}=harness;
  cpu._push(cpu.registers.FLAGS);cpu._push(cpu.registers.CS);cpu._push(cpu.registers.IP);
  handler(cpu);
}

// Implemented A20 services must work independently of compatibility mode.
const query=makeBiosHarness(0x2402,true,true);
invokeInt15(query);
assert.equal(query.cpu.registers.AX,1,"AX=2402h must return A20 state in AL.");
assert.equal(query.cpu.registers.FLAGS&1,0,"Successful A20 query must clear carry.");
assert.equal(query.stack.length,0,"Handled BIOS service must restore its interrupt frame.");
assert.equal(query.cpu.compatibilityPolicy.snapshot().runRecoveryCount,0);

const enable=makeBiosHarness(0x2401,true,false);
invokeInt15(enable);
assert.equal(enable.cpu.a20Enabled,true,"AX=2401h must enable A20.");
assert.equal(enable.cpu.registers.FLAGS&1,0);

const disable=makeBiosHarness(0x2404,true,true);
invokeInt15(disable);
assert.equal(disable.cpu.a20Enabled,false,"AX=2404h must disable A20.");
assert.equal(disable.cpu.registers.FLAGS&1,0);

// Adaptive mode maps only unsupported optional calls to an explicit BIOS
// failure return. It does not pretend the operation succeeded.
const adaptive=makeBiosHarness(0x2499,true,false);
invokeInt15(adaptive);
assert.equal(adaptive.cpu.registers.AX,0x8699,"Unsupported INT 15h must return AH=86h.");
assert.equal(adaptive.cpu.registers.FLAGS&1,1,"Unsupported INT 15h must set carry.");
assert.equal(adaptive.stack.length,0,"Adaptive BIOS fallback must return to the caller.");
assert.equal(adaptive.cpu.compatibilityPolicy.snapshot().runRecoveryCount,1);
assert.equal(adaptive.cpu.compatibilityPolicy.snapshot().recentRecoveries[0].category,"bios-unsupported-int15");
assert.ok(adaptive.bios.log.some(line=>line.includes("ADAPTIVE COMPATIBILITY")));

// Strict mode must still dispatch through the guest IVT and leave the frame
// on the stack for the guest's handler to consume.
const strict=makeBiosHarness(0x2499,false,false,[0x10,0,0,0]);
invokeInt15(strict);
assert.equal(strict.cpu.registers.IP,0x10,"Strict mode must transfer to the IVT handler.");
assert.equal(strict.cpu.registers.CS,0);
assert.equal(strict.cpu.registers.AX,0x2499,"Strict mode must not rewrite AX.");
assert.equal(strict.stack.length,3,"Strict IVT dispatch must preserve the interrupt frame.");
assert.equal(strict.cpu.compatibilityPolicy.snapshot().runRecoveryCount,0);
assert.ok(strict.bios.log.some(line=>line.includes("strict mode transferred control")));

console.log("Compatibility tests passed: policy safety, BIOS INT 15h A20 services, adaptive unsupported-service response, and strict IVT behavior.");
