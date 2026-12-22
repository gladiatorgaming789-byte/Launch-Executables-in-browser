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
assert.equal(vga.textColumns(),80,"Default text mode exposes 80 columns.");
assert.equal(vga.characterWidth(),9,"Default VGA text mode uses nine-dot character cells.");
assert.equal(vga.width,720,"Default 80-column text mode includes the ninth character dot.");
assert.equal(vga.characterHeight(),16,"Default text mode uses 16 scanlines per character.");
assert.equal(vga.verticalDisplayEnd(),399,"Default text mode exposes 400 scanlines.");
assert.equal(vga.readStatus()&1,1,"Display is active at the start of the virtual frame.");
vga.advanceTiming(800);
assert.equal(vga.readPort(0x3da)&8,8,"Input status register reports vertical retrace.");
assert.equal(vga.readStatus()&1,0,"Display enable is inactive during retrace.");
vga.advanceTiming(100);
assert.equal(vga.readPort(0x3da)&8,0,"Retrace ends at its configured deterministic boundary.");
assert.equal(vga.readStatus()&1,1,"Display enable returns after retrace.");
vga.writePort(0x3d4,1);vga.writePort(0x3d5,99);
assert.equal(vga.textColumns(),100);assert.equal(vga.width,900,"CRTC horizontal display end updates nine-dot text geometry.");
vga.writePort(0x3d4,9);vga.writePort(0x3d5,7);
assert.equal(vga.characterHeight(),8);
vga.writePort(0x3d4,7);vga.writePort(0x3d5,vga.crtc[7]&~2);vga.writePort(0x3d4,0x12);vga.writePort(0x3d5,0x7f);
assert.equal(vga.verticalDisplayEnd(),127);assert.equal(vga.height,128,"CRTC vertical display end updates text geometry.");
vga.writePort(0x3d4,7);vga.writePort(0x3d5,(vga.crtc[7]&~0x40)|0x40);
assert.equal(vga.verticalDisplayEnd(),639,"CRTC overflow bit 6 supplies vertical display end bit 9.");
vga.setMode(18);vga.attr[0x12]=0x05;vga.planes.forEach(p=>p[0]=0xff);
assert.deepEqual(vga.color(15),vga.color(5),"Attribute plane enable masks planar color bits before palette lookup.");
vga.attr[0x12]=0x0f;vga.attr[0x13]=4;vga.planes.forEach(p=>p.fill(0));
vga.planes[0][0]=0x08;vga.planes[1][0]=0x00;vga.planes[2][0]=0x00;vga.planes[3][0]=0x00;
vga.dirty=true;vga.renderToCanvas({width:0,height:0,style:{},getContext(){return {createImageData(w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(){}};}});
assert.equal(vga.snapshot().horizontalPelPan,4,"Attribute controller exposes horizontal pel panning.");

assert.throws(()=>vga.advanceTiming(-1),/timing ticks/i,"Negative timing advances are rejected.");
assert.throws(()=>vga.advanceTiming(10000001),/timing ticks/i,"Unbounded timing advances are rejected.");
vga.setMode(18);
assert.equal(memory.devices.length,2,"VGA banked aperture and VBE linear framebuffer are registered.");
assert.equal(memory.read(VirtualVGA.LFB_BASE,4).every(x=>x===255),true,"Disabled LFB reads are inert.");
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
assert.equal(vga.setBank(256),false,"Bank selection must remain inside the 16 MiB framebuffer.");
assert.equal(vga.setVbeMode(0x999),false);
// The linear framebuffer is a mapped physical device outside installed RAM.
assert.equal(vga.setVbeMode(0x110,true),true);
assert.equal(vga.bpp,15);assert.equal(vga.pitch,1280);
memory.write(VirtualVGA.LFB_BASE,new Uint8Array([0x00,0x7c]));
assert.equal(vga.readPixel(0,0),0xff0000,"15-bit 5:5:5 pixels are decoded as RGB.");
assert.equal(vga.writePixel(1,0,0x00ff00),true);
assert.deepEqual(Array.from(memory.read(VirtualVGA.LFB_BASE+2,2)),[0xe0,0x03]);
assert.equal(vga.setVbeMode(0x111,true),true);
assert.equal(vga.bpp,16);assert.equal(vga.pitch,1280);
assert.equal(vga.writePixel(0,0,0x0000ff),true);
assert.deepEqual(Array.from(memory.read(VirtualVGA.LFB_BASE,2)),[0x1f,0x00]);
assert.equal(vga.readPixel(0,0),0x0000ff);
assert.equal(vga.setVbeMode(0x112,true),true);
assert.equal(vga.pitch,1920);
assert.equal(vga.writePixel(0,0,0x123456),true);
assert.deepEqual(Array.from(memory.read(VirtualVGA.LFB_BASE,3)),[0x56,0x34,0x12]);
assert.equal(vga.readPixel(0,0),0x123456);
assert.equal(vga.setVbeMode(0x113,true),true);
assert.equal(vga.pitch,2560);
assert.equal(vga.writePixel(0,0,0xa1b2c3),true);
assert.deepEqual(Array.from(memory.read(VirtualVGA.LFB_BASE,4)),[0xc3,0xb2,0xa1,0xff]);
assert.equal(vga.readPixel(0,0),0xa1b2c3);
assert.equal(vga.setVbeMode(0x113,false),true);
assert.equal(memory.read(VirtualVGA.LFB_BASE,4).every(x=>x===255),true,"LFB is inaccessible until enabled by VBE mode-set.");
assert.throws(()=>memory.read(VirtualVGA.LFB_BASE+VirtualVGA.LFB_SIZE,1),/bus hole|not backed/i,"Unmapped physical addresses must fail cleanly.");
assert.equal(vga.setVbeMode(0x999),false);
// VBE virtual scanlines and display-start panning.
assert.equal(vga.setVbeMode(0x101,true),true);
assert.equal(vga.setScanlinePixels(800),true);
assert.equal(vga.pitch,800);assert.equal(vga.virtualWidth,800);
assert.equal(vga.getMaxVirtualHeight(),Math.floor(VirtualVGA.LFB_SIZE/800));
assert.equal(vga.setDisplayStart(10,20),true);
assert.equal(vga.displayStartX,10);assert.equal(vga.displayStartY,20);
assert.equal(vga.setDisplayStart(200,20),false,"Display start must stay inside the virtual screen.");
assert.equal(vga.setScanlineBytes(639),false,"8-bit scanlines accept byte-aligned pixel widths.");
assert.equal(vga.setScanlineBytes(900),true);
assert.equal(vga.pitch,900);assert.equal(vga.virtualWidth,900);
assert.equal(vga.setDisplayStart(5,3),true);
assert.equal(vga.writePixel(0,0,0x7f),true);
assert.equal(vga.framebuffer[0],0x7f,"Pixel APIs address virtual framebuffer coordinates.");
assert.equal(vga.setDisplayStart(0,0),true);
let puts=0,lastPut=null;
const dirtyCanvas={width:0,height:0,style:{},getContext(){return {createImageData(w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(...args){puts++;lastPut=args;},fillText(){}};}};
assert.equal(vga.renderToCanvas(dirtyCanvas),true);
assert.equal(vga.renderToCanvas(dirtyCanvas),false,"Clean frames should not be redrawn.");
assert.equal(vga.writePixel(4,5,0x44),true);
assert.equal(vga.renderToCanvas(dirtyCanvas),true);
assert.equal(lastPut[3],4);assert.equal(lastPut[4],5);assert.equal(lastPut[5],1);assert.equal(lastPut[6],1,"Single-pixel changes should update a one-pixel dirty rectangle.");
assert.equal(vga.setDisplayStart(0,20),true);
memory.write(VirtualVGA.LFB_BASE+20*900+2,new Uint8Array([0x55]));
assert.equal(vga.dirty,true,"Writes inside the scrolled viewport invalidate the display.");
assert.equal(vga.dirtyRect.y,0,"Scrolled framebuffer writes map back to viewport coordinates.");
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

// VGA planar read/write modes, attribute mapping, and CRTC registers.
vga.setMode(18);
vga.planes[0][0]=0xaa;vga.planes[1][0]=0x55;vga.planes[2][0]=0xf0;vga.planes[3][0]=0x0f;
vga.gc[5]=0x08;vga.gc[7]=0x01;vga.gc[2]=0;
assert.equal(memory.read(0xa0000,1)[0],0x55,"Read mode 1 compares cared planes bit-by-bit.");
vga.gc[2]=1;
assert.equal(memory.read(0xa0000,1)[0],0xaa,"Read mode 1 honors color-compare bits.");
vga.gc[5]=0;vga.gc[3]=0;vga.gc[8]=0xff;vga.gc[1]=0;vga.seq[2]=15;
vga.planes.forEach(p=>p[1]=0x0f);memory.read(0xa0001,1);vga.writePlanar(1,0xf0);
assert.deepEqual(vga.planes.map(p=>p[1]),[0xf0,0xf0,0xf0,0xf0],"Write mode 0 writes rotated CPU data.");
vga.planes.forEach(p=>p[2]=0x3c);memory.read(0xa0002,1);vga.gc[5]=1;vga.writePlanar(2,0xff);
assert.deepEqual(vga.planes.map(p=>p[2]),[0x3c,0x3c,0x3c,0x3c],"Write mode 1 copies loaded latches.");
vga.gc[5]=2;vga.planes.forEach(p=>p[3]=0);memory.read(0xa0003,1);vga.writePlanar(3,5);
assert.deepEqual(vga.planes.map(p=>p[3]),[0xff,0,0xff,0],"Write mode 2 expands CPU color bits per plane.");
vga.gc[5]=3;vga.gc[0]=5;vga.gc[8]=0xff;vga.planes.forEach(p=>p[4]=0x33);memory.read(0xa0004,1);vga.writePlanar(4,0xc0);
assert.deepEqual(vga.planes.map(p=>p[4]),[0xf3,0x33,0xf3,0x33],"Write mode 3 combines set/reset with rotated CPU bit mask.");
vga.attr[0]=5;vga.attr[0x14]=0;vga.gc[5]=0;
assert.equal(vga.mapAttributeColor(0),5,"Planar pixels pass through the attribute palette.");
vga.attr[0]=0x2d;vga.attr[0x14]=0x0c;vga.attr[0x10]=0;
assert.equal(vga.mapAttributeColor(0),0xed,"EGA palette high bits combine with color-select bits.");
vga.attr[0x10]=0x80;
assert.equal(vga.mapAttributeColor(0),0xcd,"P54S routes all color-select bits into the DAC index.");
vga.attr[0x10]=0;
vga.writePort(0x3c0,0x20);assert.equal(vga.videoEnabled,true);
vga.writePort(0x3c0,0x00);vga.writePort(0x3c0,0x00);vga.writePort(0x3c0,0x01);assert.equal(vga.attr[0],1,"Attribute controller index/data flip-flop works.");
vga.crtc[0x11]=0x80;vga.crtc[0]=0x12;vga.writePort(0x3d4,0);vga.writePort(0x3d5,0x55);assert.equal(vga.crtc[0],0x12,"CRTC protection blocks writes to protected timing registers.");
vga.writePort(0x3d4,7);vga.writePort(0x3d5,0x10);assert.equal(vga.crtc[7]&0x10,0x10,"CRTC protection permits the overflow-register bit.");
vga.writePort(0x3d4,0x0c);vga.writePort(0x3d5,0x12);vga.writePort(0x3d4,0x0d);vga.writePort(0x3d5,0x34);
vga.writePort(0x3d4,0x13);vga.writePort(0x3d5,40);
assert.equal(vga.planarStartAddress(),0x1234);assert.equal(vga.planarLinePitch(),80,"CRTC start and offset registers control planar scanout.");
vga.setMode(3);assert.equal(vga.mapAttributeColor(7),7,"Text-mode colors bypass the graphics attribute palette.");
vga.setMode(19);assert.equal(vga.mapAttributeColor(0xab),0xab,"Mode 13h enables 256-color attribute output.");
vga.setVbeMode(0x101);assert.equal(vga.mapAttributeColor(0xab),0xab,"8-bit VBE modes enable direct indexed-color output.");

// VGA sequencer reset, chain-4, odd/even addressing, and memory-map selection.
vga.setMode(18);
vga.seq[2]=15;vga.seq[4]=6;vga.gc[5]=0;vga.gc[6]=5;
vga.planes.forEach(p=>p.fill(0));
vga.writePort(0x3c4,0);vga.writePort(0x3c5,1);
memory.write(0xa0000,new Uint8Array([0xff]));
assert.deepEqual(vga.planes.map(p=>p[0]),[0,0,0,0],"Sequencer reset suppresses planar writes.");
vga.writePort(0x3c5,3);
vga.seq[4]=0x0e;
memory.write(0xa0000,new Uint8Array([0x11,0x22,0x33,0x44]));
assert.deepEqual(vga.planes.map(p=>p[0]),[0x11,0x22,0x33,0x44],"Chain-4 maps consecutive bytes to consecutive planes.");
assert.deepEqual(Array.from(memory.read(0xa0000,4)),[0x11,0x22,0x33,0x44],"Chain-4 reads select the addressed plane.");
vga.seq[4]=0;vga.gc[5]=0x10;vga.gc[4]=0;
memory.write(0xa0000,new Uint8Array([0x51,0x62]));
assert.deepEqual(vga.planes.map(p=>p[0]),[0x51,0x62,0x51,0x62],"Odd/even addressing selects plane pairs by address parity.");
vga.gc[5]=0;vga.seq[4]=6;vga.gc[6]=0x0d;
memory.write(0xb8000,new Uint8Array([0x7b]));
assert.deepEqual(vga.planes.map(p=>p[0]),[0x7b,0x7b,0x7b,0x7b],"GC memory-map select 3 maps B8000-BFFFF to VGA planes.");
assert.equal(memory.read(0xa0000,1)[0],255,"Unselected graphics apertures are not aliases.");
vga.gc[6]=0x09;
memory.write(0xb0000,new Uint8Array([0x6c]));
assert.deepEqual(vga.planes.map(p=>p[0]),[0x6c,0x6c,0x6c,0x6c],"GC memory-map select 2 maps B0000-B7FFF to VGA planes.");


// DAC register component sequencing and programmable font storage.
vga.writePort(0x3c8,7);assert.equal(vga.readPort(0x3c7),3,"DAC reports write state.");[63,32,16].forEach(x=>vga.writePort(0x3c9,x));
vga.writePort(0x3c7,7);assert.equal(vga.readPort(0x3c7),0,"DAC reports read state.");assert.deepEqual([vga.readPort(0x3c9),vga.readPort(0x3c9),vga.readPort(0x3c9)],[63,32,16]);
vga.loadFont(new Uint8Array([0x80,0x40,0x20,0x10]),4,65,1,2);
assert.equal(vga.fontData[2*8192+65*32],0x80);
assert.equal(vga.fontData[2*8192+68*32],0x10);
assert.deepEqual(vga.characterMapSelection(),{a:0,b:0},"Default sequencer font-map selectors address map zero.");
vga.writePort(0x3c4,3);vga.writePort(0x3c5,0x1b);
assert.deepEqual(vga.characterMapSelection(),{a:2,b:7},"Sequencer character-map register selects independent A and B font maps.");
vga.writePort(0x3c4,1);vga.writePort(0x3c5,1);
assert.equal(vga.characterWidth(),8,"Sequencer clocking mode selects eight-dot character cells.");
assert.equal(vga.width,640,"Eight-dot mode updates text geometry without changing the CRTC column count.");
vga.writePort(0x3c5,0);
assert.equal(vga.characterWidth(),9);
assert.throws(()=>vga.loadFont(new Uint8Array(10),4,254,4),/font data/i);

// Canvas output works for both graphics modes and text mode.
let lastImage=null;
const canvas={width:0,height:0,style:{},getContext(){return {createImageData(w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(img){lastImage=img;},fillRect(){},fillText(){}};}};
assert.equal(vga.renderToCanvas(canvas),true);assert.equal(canvas.width,640);assert.equal(canvas.height,480);
vga.setMode(3);memory.write(0xb8000,new Uint8Array([65,7]));
assert.equal(vga.renderToCanvas(canvas),true);assert.equal(canvas.width,720);assert.equal(canvas.height,400);
vga.setMode(3);vga.timingTicks=0;vga.attr[0x13]=0;vga.attr[0x10]&=~8;vga.crtc[0x0c]=0;vga.crtc[0x0d]=0;vga.crtc[0x12]=0x8f;vga.crtc[7]=(vga.crtc[7]&~0x42)|2;vga.updateTextGeometry();
vga.attrPhase=false;vga.writePort(0x3c0,0x20);
memory.write(0xb8000,new Uint8Array([65,0x1f]));
vga.fontData[65*32]=0x80;
vga.crtc[0x0e]=0;vga.crtc[0x0f]=0;vga.crtc[0x0a]=0;vga.crtc[0x0b]=0;
vga.dirty=true;vga.dirtyRect={x:0,y:0,w:vga.width,h:vga.height};
assert.equal(vga.renderToCanvas(canvas),true);
assert.deepEqual(Array.from(lastImage.data.slice(0,3)),[0,0,170],"Enabled text cursor inverts the cursor scanline.");
vga.advanceTiming(16000);assert.equal(vga.renderToCanvas(canvas),true,"Cursor blink phase invalidates the text display.");
assert.deepEqual(Array.from(lastImage.data.slice(0,3)),[255,255,255],"Cursor blink hides the cursor during its off phase.");
vga.crtc[0x0a]=0x20;vga.dirty=true;vga.dirtyRect={x:0,y:0,w:vga.width,h:vga.height};
vga.renderToCanvas(canvas);
assert.deepEqual(Array.from(lastImage.data.slice(0,3)),[255,255,255],"Cursor disable bit hides the hardware cursor.");
vga.setMode(3);vga.timingTicks=0;vga.attr[0x10]|=8;vga.attr[0x13]=0;vga.crtc[0x0a]=0x20;vga.fontData[65*32]=0x80;
memory.write(0xb8000,new Uint8Array([65,0x8f]));vga.dirty=true;vga.dirtyRect={x:0,y:0,w:vga.width,h:vga.height};
vga.renderToCanvas(canvas);
assert.deepEqual(Array.from(lastImage.data.slice(0,3)),[255,255,255],"Text blink attribute displays the glyph during its on phase.");
vga.advanceTiming(16000);vga.renderToCanvas(canvas);
assert.deepEqual(Array.from(lastImage.data.slice(0,3)),[0,0,0],"Text blink attribute hides the glyph during its off phase.");
vga.setMode(18);vga.attr[0x13]=4;vga.attr[0x12]=15;vga.attr[1]=1;vga.attr[0x14]=0;vga.attr[0x10]=0;vga.planes.forEach(p=>p.fill(0));vga.planes[0][0]=0x08;
vga.dirty=true;vga.dirtyRect={x:0,y:0,w:vga.width,h:vga.height};vga.renderToCanvas(canvas);
assert.deepEqual(Array.from(lastImage.data.slice(0,3)),[0,0,170],"Horizontal pel panning shifts planar pixels into the viewport.");
vga.setMode(19);vga.attr[0x13]=1;vga.attr[0x12]=15;vga.attr[0x10]|=0x40;vga.framebuffer[0]=0;vga.framebuffer[1]=1;
vga.dirty=true;vga.dirtyRect={x:0,y:0,w:vga.width,h:vga.height};vga.renderToCanvas(canvas);
assert.deepEqual(Array.from(lastImage.data.slice(0,3)),[0,0,170],"Horizontal pel panning shifts Mode 13h indexed pixels.");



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
