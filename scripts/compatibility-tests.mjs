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
    if(ch==="'"||ch==='"'||ch==="`"){q=ch;continue;}
    if(ch==="{")nesting++;
    else if(ch==="}"&&--nesting===0){finish=i+1;break;}
  }
  assert.ok(finish>openBrace,"Unclosed class: "+declaration);
  return source.slice(begin,finish);
}
const Memory=new Function(extractClass("class VirtualMemory")+";return VirtualMemory;")();
const RealModeCPU=new Function("VirtualMemory","VirtualCompatibilityPolicy",extractClass("class VirtualRealModeCPU")+";return VirtualRealModeCPU;")(Memory,Policy);
function makeCpu(bytes,enabled=true,fpuAvailable=false){
  const memory=new Memory(1);memory.write(0,Uint8Array.from(bytes));
  const cpu=new RealModeCPU(0,memory);cpu.state="ready";cpu.compatibilityPolicy.enabled=enabled;cpu.fpuAvailable=fpuAvailable;return cpu;
}
// FWAIT is the first built-in fallback: with no x87 device configured, the
// instruction has no device work to wait for and can safely retire as a no-op.
const fwaitCpu=makeCpu([0x66,0x9b,0xf4],true,false);
const fwaitResult=await fwaitCpu.runAsync({maxInstructions:2});
assert.equal(fwaitResult.state,"halted","Compatible FWAIT should allow the following HLT to execute.");
assert.equal(fwaitResult.totalInstructions,2,"Recovered FWAIT and HLT should both retire.");
assert.equal(fwaitCpu.compatibilityPolicy.snapshot().runRecoveryCount,1);
assert.equal(fwaitResult.recentInstructions[0].compatibilityRecovery!==undefined,true,"Recovery must be visible in the instruction trace.");
assert.equal(fwaitCpu.registers.IP,3,"Prefixed FWAIT must resume after the actual opcode.");

const strictFwait=makeCpu([0x9b],false,false);
assert.throws(()=>strictFwait.step(),/Unsupported real-mode opcode 0x9b/,"Strict mode must retain the unsupported-opcode fault.");
assert.equal(strictFwait.state,"faulted");

const fpuPresent=makeCpu([0x9b],true,true);
assert.throws(()=>fpuPresent.step(),/Unsupported real-mode opcode 0x9b/,"The no-FPU fallback must not run when an FPU is present.");
assert.equal(fpuPresent.state,"faulted");

const protectedFwait=makeCpu([0x9b],true,false);
protectedFwait.protectedMode=true;
assert.throws(()=>protectedFwait.step(),/Unsupported real-mode opcode 0x9b/,"The real-mode-only fallback must not suppress protected-mode exceptions.");
assert.equal(protectedFwait.state,"faulted");

console.log("Compatibility tests passed: built-in no-FPU FWAIT fallback, strict default, allowlisted recovery, unsafe fallback rejection, handler isolation, and recovery limits.");
