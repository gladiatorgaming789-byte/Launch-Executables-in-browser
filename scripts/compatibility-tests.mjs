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

function extractClass(declaration){
  const begin=source.indexOf(declaration);
  assert.notEqual(begin,-1,"Missing class: "+declaration);
  const openBrace=source.indexOf("{",begin);
  let nesting=0,q="",escape=false,inLine=false,inBlock=false,finish=-1;
  for(let i=openBrace;i<source.length;i++){
    const ch=source[i],next=source[i+1];
    if(inLine){if(ch==="\\n")inLine=false;continue;}
    if(inBlock){if(ch==="*"&&next==="/"){inBlock=false;i++;}continue;}
    if(q){if(escape)escape=false;else if(ch==="\\\\")escape=true;else if(ch===q)q="";continue;}
    if(ch==="/"&&next==="/"){inLine=true;i++;continue;}
    if(ch==="/"&&next==="*"){inBlock=true;i++;continue;}
    if(ch==="'"||ch==='"'||ch==="\`"){q=ch;continue;}
    if(ch==="{")nesting++;
    else if(ch==="}"&&--nesting===0){finish=i+1;break;}
  }
  assert.ok(finish>openBrace,"Unclosed class: "+declaration);
  return source.slice(begin,finish);
}
const Memory=new Function(extractClass("class VirtualMemory")+";return VirtualMemory;")();
const RealModeCPU=new Function("VirtualMemory","VirtualCompatibilityPolicy",extractClass("class VirtualRealModeCPU")+";return VirtualRealModeCPU;")(Memory,Policy);
const BIOS=new Function("VirtualRealModeCPU",extractClass("class VirtualBIOS")+";return VirtualBIOS;")();
function makeCpu(bytes,enabled=true,ax=0){
  const memory=new Memory(1);
  const cpu=new RealModeCPU(0,memory);memory.write(0,Uint8Array.from(bytes));cpu.state="ready";cpu.registers.AX=ax;cpu.compatibilityPolicy.enabled=enabled;return cpu;
}
function installSystemServices(cpu){
  const bios=new BIOS({memory:cpu.memory,realModeCpus:[cpu]});
  bios.installSystemServices();return bios;
}

// The INT 15h A20 services are real implementations, not skipped operations.
const queryCpu=makeCpu([0xcd,0x15,0xf4],true,0x2402);
queryCpu.a20Enabled=true;installSystemServices(queryCpu);
const queryResult=await queryCpu.runAsync({maxInstructions:2});
assert.equal(queryResult.state,"halted");
assert.equal(queryCpu.registers.AX,1,"AX=2402h must return the current A20 state in AL.");
assert.equal(queryCpu.registers.FLAGS&1,0,"Successful A20 query must clear carry.");
assert.equal(queryCpu.compatibilityPolicy.snapshot().runRecoveryCount,0,"Implemented BIOS services must not count as recoveries.");

const enableCpu=makeCpu([0xcd,0x15,0xf4],true,0x2401);
installSystemServices(enableCpu);
await enableCpu.runAsync({maxInstructions:3});
assert.equal(enableCpu.a20Enabled,true,"AX=2401h must enable A20.");
assert.equal(enableCpu.registers.FLAGS&1,0);

const disableCpu=makeCpu([0xcd,0x15,0xf4],true,0x2404);
disableCpu.a20Enabled=true;installSystemServices(disableCpu);
await disableCpu.runAsync({maxInstructions:2});
assert.equal(disableCpu.a20Enabled,false,"AX=2404h must disable A20.");
assert.equal(disableCpu.registers.FLAGS&1,0);

// Adaptive mode converts only an unsupported optional BIOS call into the
// documented AH=86h / CF=1 result, then returns to the caller.
const adaptiveCpu=makeCpu([0xcd,0x15,0xf4],true,0x2499);
const adaptiveBios=installSystemServices(adaptiveCpu);
const adaptiveResult=await adaptiveCpu.runAsync({maxInstructions:3});
assert.equal(adaptiveResult.state,"halted");
assert.equal(adaptiveCpu.registers.AX,0x8699,"Unsupported INT 15h service must return AH=86h.");
assert.equal(adaptiveCpu.registers.FLAGS&1,1,"Unsupported INT 15h service must set carry.");
assert.equal(adaptiveCpu.compatibilityPolicy.snapshot().runRecoveryCount,1);
assert.equal(adaptiveCpu.compatibilityPolicy.snapshot().recentRecoveries[0].category,"bios-unsupported-int15");
assert.ok(adaptiveBios.log.some(line=>line.includes("ADAPTIVE COMPATIBILITY")));

// Strict mode preserves the unhandled interrupt's IVT transfer and leaves
// the interrupt frame for the guest's own handler.
const strictCpu=makeCpu([0xcd,0x15,0xf4],false,0x2499);
strictCpu.memory.write(0x15*4,Uint8Array.of(0x10,0x00,0x00,0x00));strictCpu.memory.write(0x10,Uint8Array.of(0xf4));
const strictBios=installSystemServices(strictCpu);
const strictResult=await strictCpu.runAsync({maxInstructions:3});
assert.equal(strictResult.state,"halted");
assert.equal(strictCpu.registers.IP,0x11,"Strict mode must execute the IVT target.");
assert.equal(strictCpu.registers.AX,0x2499,"Strict mode must not rewrite the caller's AX.");
assert.equal(strictCpu.compatibilityPolicy.snapshot().runRecoveryCount,0);
assert.ok(strictBios.log.some(line=>line.includes("strict mode transferred control")));

console.log("Compatibility tests passed: policy safety, BIOS INT 15h A20 services, adaptive unsupported-service response, and strict IVT behavior.");
