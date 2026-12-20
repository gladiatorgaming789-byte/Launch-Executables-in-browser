import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
const scriptStart=html.indexOf("<script"),scriptOpen=html.indexOf(">",scriptStart),scriptEnd=html.indexOf("</script>",scriptOpen);
assert.ok(scriptStart>=0&&scriptOpen>scriptStart&&scriptEnd>scriptOpen,"Application script was not found.");
const source=html.slice(scriptOpen+1,scriptEnd);
for(const opcode of ["case 0xe4:case 0xe5:","case 0x6c:case 0x6d:","wide>=0xe4&&wide<=0xe7","wide>=0x6c&&wide<=0x6f"])
  assert.ok(source.includes(opcode),"Missing x86 I/O opcode decoder: "+opcode);

const classStart=source.indexOf("  class VirtualVGA{");
const classEnd=source.indexOf("\n  }\n  // Firmware bootstrap",classStart);
assert.ok(classStart>=0&&classEnd>classStart,"VirtualVGA class was not found.");
const classSource=source.slice(classStart,classEnd+4).trim();
class FakeMemory{
  constructor(sizeBytes=2*1024*1024){this.sizeBytes=sizeBytes;this.bytes=new Uint8Array(sizeBytes);}
  read(address,length){if(address<0||address+length>this.sizeBytes)throw new RangeError("out of bounds");return this.bytes.slice(address,address+length);}
  write(address,bytes){if(address<0||address+bytes.length>this.sizeBytes)throw new RangeError("out of bounds");this.bytes.set(bytes,address);}
}

const method=(signature)=>{const start=source.indexOf(signature);assert.ok(start>=0,"Missing CPU I/O method "+signature);const end=source.indexOf("\\n    ",start);assert.ok(end>start,"Could not isolate CPU I/O method "+signature);return source.slice(start,end).trim();};
const ioMethods=new Function("return ({"+[
  method("registerIoPort(port,handlers){"),
  method("_checkIoPrivilege(){"),
  method("_readIoPort(port,width=1){"),
  method("_writeIoPort(port,value,width=1){")
].join(",")+"})")();
let written=null,readWidth=0;
const ioCpu=Object.assign({ioPorts:new Map(),protectedMode:false,cpl:0,registers:{FLAGS:2}},ioMethods);
ioCpu.registerIoPort(0x456,{read:width=>{readWidth=width;return 0x12345678;},write:(value,width)=>{written={value,width};}});
assert.equal(ioCpu._readIoPort(0x456,4),0x12345678);
assert.equal(readWidth,4);
ioCpu._writeIoPort(0x456,0xabcdef01,4);
assert.deepEqual(written,{value:0xabcdef01,width:4});
ioCpu.protectedMode=true;ioCpu.cpl=3;ioCpu.registers.FLAGS=0;
assert.throws(()=>ioCpu._readIoPort(0x456,1),/IOPL privilege check/);
\nconst VirtualVGA=new Function("VirtualMemory","return ("+classSource+")")(FakeMemory);
const memory=new FakeMemory();
const vga=new VirtualVGA(memory);
assert.equal(vga.mode,3);
assert.equal(memory.read(0xb8000,4).length,4);
vga.setMode(0x13);
assert.equal(vga.mode,0x13);
assert.equal(vga.writePixel(319,199,0x2a),true);
assert.equal(vga.readPixel(319,199),0x2a);
assert.equal(vga.writePixel(320,199,1),false);
assert.equal(vga.writePixel(319,199,0x03,true),true);
assert.equal(vga.readPixel(319,199),0x29);
assert.equal(vga.writePixel(-1,0,1),false);

// DAC index and RGB components advance in the VGA-defined three-component order.
vga.writePort(0x3c8,7);
vga.writePort(0x3c9,63);vga.writePort(0x3c9,32);vga.writePort(0x3c9,16);
assert.deepEqual(vga.palette.slice(21,24),new Uint8Array([63,32,16]));
vga.writePort(0x3c7,7);
assert.equal(vga.readPort(0x3c9),63);
assert.equal(vga.readPort(0x3c9),32);
assert.equal(vga.readPort(0x3c9),16);

// The guest-facing I/O registration routes reads and writes to the VGA device.
const ports=new Map();
const fakeCpu={registerIoPort(port,handlers){ports.set(port,handlers);}};
vga.install(fakeCpu);
assert.ok(ports.has(0x3c9));
ports.get(0x3c8).write(8);
ports.get(0x3c9).write(11);ports.get(0x3c9).write(22);ports.get(0x3c9).write(33);
assert.deepEqual(Array.from(vga.palette.slice(24,27)),[11,22,33]);

// Rendering uses the framebuffer dimensions and emits opaque RGBA pixels.
let rendered=null;
const canvas={width:0,height:0,style:{},getContext(){return {
  createImageData(width,height){return {width,height,data:new Uint8ClampedArray(width*height*4)};},
  putImageData(image){rendered=image;},
  fillRect(){},fillText(){}
};}};
assert.equal(vga.renderToCanvas(canvas),true);
assert.equal(canvas.width,320);assert.equal(canvas.height,200);
assert.equal(rendered.data[(199*320+319)*4+3],255);

// Mode switching restores the text aperture and renderer.
vga.setMode(3);
assert.equal(vga.mode,3);
vga.writeTextBuffer("HELLO\\nWORLD");
assert.equal(memory.read(0xb8000,2)[0],"H".charCodeAt(0));
assert.equal(memory.read(0xb8000+80*2,2)[0],"W".charCodeAt(0));
vga.setDac(12,63,0,32);
assert.deepEqual(Array.from(vga.palette.slice(36,39)),[63,0,32]);
assert.equal(vga.renderToCanvas(canvas),true);
assert.equal(canvas.width,640);assert.equal(canvas.height,400);

console.log("VGA regression tests passed: mode switching, Mode 13h framebuffer, pixel bounds/XOR, DAC ports, I/O registration and canvas rendering.");
