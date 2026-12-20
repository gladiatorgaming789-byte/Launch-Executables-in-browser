import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
const scriptStart=html.indexOf("<script"),scriptOpen=html.indexOf(">",scriptStart),scriptEnd=html.indexOf("</script>",scriptOpen);
assert.ok(scriptStart>=0&&scriptOpen>scriptStart&&scriptEnd>scriptOpen,"Application script missing.");
const source=html.slice(scriptOpen+1,scriptEnd);
new Function(source);
for(const opcode of ["case 0xe4:case 0xe5:","case 0x6c:case 0x6d:","wide>=0xe4&&wide<=0xe7","wide>=0x6c&&wide<=0x6f"])
  assert.ok(source.includes(opcode),"Missing x86 I/O decoder "+opcode);

function extractClass(startMarker,endMarker){
  const start=source.indexOf(startMarker),end=source.indexOf(endMarker,start);
  assert.ok(start>=0&&end>start,"Could not extract "+startMarker);
  return source.slice(start,end).trim();
}
const VirtualMemory=new Function("return ("+extractClass("class VirtualMemory {","\n  class VirtualCPU")+ ")")();
const VirtualVGA=new Function("VirtualMemory","return ("+extractClass("class VirtualVGA{","\n  // Firmware bootstrap")+ ")")(VirtualMemory);
const memory=new VirtualMemory(4);memory.map(0,memory.sizeBytes,"rwx");
const vga=new VirtualVGA(memory);
assert.equal(memory.devices.length,1,"VGA aperture is registered with physical memory.");
vga.setMode(19);
assert.equal(vga.width,320);assert.equal(vga.height,200);
assert.equal(vga.writePixel(319,199,0x2a),true);
assert.equal(vga.readPixel(319,199),0x2a);
assert.equal(vga.writePixel(320,199,1),false);
vga.writePixel(319,199,3,true);assert.equal(vga.readPixel(319,199),0x29);
memory.write(0xa0000,new Uint8Array([0x5a]));
assert.equal(vga.framebuffer[0],0x5a,"Guest CPU memory writes reach the packed framebuffer.");

assert.equal(vga.setVbeMode(0x101),true);
assert.equal(vga.width,640);assert.equal(vga.height,480);
assert.equal(vga.setBank(1),true);
memory.write(0xa0000,new Uint8Array([0x77]));
assert.equal(vga.framebuffer[65536],0x77,"Banked aperture writes target the selected 64 KiB window.");
assert.equal(vga.setBank(4),false);
assert.equal(vga.setVbeMode(0x999),false);
vga.setMode(18);
assert.equal(vga.width,640);assert.equal(vga.height,480);
assert.equal(vga.writePixel(639,479,0x0b),true);
assert.equal(vga.readPixel(639,479),0x0b);
assert.equal(vga.writePixel(640,479,1),false);
memory.write(0xa0000,new Uint8Array([0x80]));
assert.equal(vga.planes[0][0],0x80,"Planar VGA aperture routes writes into selected planes.");
assert.equal(vga.planes[1][0],0x80);
assert.equal(vga.planes[2][0],0x80);
assert.equal(vga.planes[3][0],0x80);
vga.writePort(0x3c4,2);vga.writePort(0x3c5,1);memory.write(0xa0001,new Uint8Array([0x40]));
assert.equal(vga.planes[0][1],0x40);assert.equal(vga.planes[1][1],0);
assert.equal(vga.planes[2][1],0);assert.equal(vga.planes[3][1],0);

// DAC register component sequencing and programmable font storage.
vga.writePort(0x3c8,7);[63,32,16].forEach(x=>vga.writePort(0x3c9,x));
vga.writePort(0x3c7,7);assert.deepEqual([vga.readPort(0x3c9),vga.readPort(0x3c9),vga.readPort(0x3c9)],[63,32,16]);
vga.loadFont(new Uint8Array([0x80,0x40,0x20,0x10]),4,65,1);
assert.equal(vga.fontData[65*32],0x80);
assert.equal(vga.fontData[68*32],0x10);
assert.throws(()=>vga.loadFont(new Uint8Array(10),4,254,4),/font data/i);

// Canvas output works for both graphics modes and text mode.
let lastImage=null;
const canvas={width:0,height:0,style:{},getContext(){return {createImageData(w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(img){lastImage=img;},fillRect(){},fillText(){}};}};
assert.equal(vga.renderToCanvas(canvas),true);assert.equal(canvas.width,640);assert.equal(canvas.height,480);
vga.setMode(3);memory.write(0xb8000,new Uint8Array([65,7]));
assert.equal(vga.renderToCanvas(canvas),true);assert.equal(canvas.width,640);assert.equal(canvas.height,400);

// Exercise CPU port helper methods, including protected-mode IOPL enforcement.
const method=sig=>{const start=source.indexOf(sig);assert.ok(start>=0,"Missing "+sig);const end=source.indexOf("\n    ",start);assert.ok(end>start,"Could not isolate "+sig);return source.slice(start,end).trim();};
const ioMethods=new Function("return ({"+[
 method("registerIoPort(port,handlers){"),method("_checkIoPrivilege(){"),
 method("_readIoPort(port,width=1){"),method("_writeIoPort(port,value,width=1){")
].join(",")+"})")();
const cpu=Object.assign({ioPorts:new Map(),protectedMode:false,cpl:0,registers:{FLAGS:2}},ioMethods);
let written=null;cpu.registerIoPort(0x456,{read:w=>w===4?0x12345678:0x5a,write:(v,w)=>written=[v,w]});
assert.equal(cpu._readIoPort(0x456,4),0x12345678);cpu._writeIoPort(0x456,0xabcdef01,4);
assert.deepEqual(written,[0xabcdef01,4]);cpu.protectedMode=true;cpu.cpl=3;cpu.registers.FLAGS=0;
assert.throws(()=>cpu._readIoPort(0x456,1),/IOPL privilege check/);

console.log("VGA regression tests passed: physical aperture, packed and planar modes, sequencer plane mask, DAC, font loading, canvas output and I/O privilege checks.");
