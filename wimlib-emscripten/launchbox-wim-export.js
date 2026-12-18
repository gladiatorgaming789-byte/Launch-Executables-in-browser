(function(root){
  "use strict";
  const MAX_RUNTIME_JS=32*1024*1024;
  const MAX_RUNTIME_WASM=256*1024*1024;
  let modulePromise=null;

  function textError(code,module){
    const n=Math.abs(Number(code)||0);
    try{
      const p=module._wimlib_get_error_string?module._wimlib_get_error_string(n):0;
      if(p)return module.UTF8ToString(p);
    }catch(_){}
    return "wimlib returned error code "+code+".";
  }

  async function loadModule(workspaceHandle){
    if(modulePromise)return modulePromise;
    modulePromise=(async()=>{
      if(!workspaceHandle||typeof workspaceHandle.getDirectoryHandle!=="function")
        throw new Error("Connect the LaunchBox workspace folder first.");
      let runtimeDir,manifest=null,manifestHandle=null;
      try{manifestHandle=await workspaceHandle.getFileHandle("wimlib-runtime.json");}
      catch(error){if(!error||error.name!=="NotFoundError")throw error;}
      if(manifestHandle){
        manifest=JSON.parse(await (await manifestHandle.getFile()).text());
        if(!manifest||manifest.version!==1||typeof manifest.directory!=="string"||
           !/^wimlib-runtime-[a-z0-9-]{8,80}$/.test(manifest.directory))
          throw new Error("The installed WIM runtime manifest is invalid. Reinstall the runtime files.");
        runtimeDir=await workspaceHandle.getDirectoryHandle(manifest.directory);
      }else runtimeDir=await workspaceHandle.getDirectoryHandle("wimlib-runtime");
      const jsHandle=await runtimeDir.getFileHandle("wimlib-runtime.js");
      const wasmHandle=await runtimeDir.getFileHandle("wimlib-runtime.wasm");
      const jsFile=await jsHandle.getFile(),wasmFile=await wasmHandle.getFile();
      if(!jsFile.size||jsFile.size>MAX_RUNTIME_JS)
        throw new Error("wimlib-runtime.js is empty or exceeds the 32 MiB safety limit.");
      if(!wasmFile.size||wasmFile.size>MAX_RUNTIME_WASM)
        throw new Error("wimlib-runtime.wasm is empty or exceeds the 256 MiB safety limit.");
      const wasmBinary=new Uint8Array(await wasmFile.arrayBuffer());
      const source=await jsFile.text();
      if(!source.includes("createLaunchBoxWimModule")||!source.includes("lb_wim_open_source")||
         !source.includes("lb_wim_export_selected"))
        throw new Error("The selected WIM runtime JavaScript is not the expected LaunchBox callback-API build.");
      const wasmHeader=new Uint8Array(await wasmFile.slice(0,8).arrayBuffer());
      if(wasmHeader.length!==8||wasmHeader[0]!==0||wasmHeader[1]!==97||
         wasmHeader[2]!==115||wasmHeader[3]!==109)
        throw new Error("The selected WIM runtime WebAssembly file has an invalid header.");
      if(manifest&&(manifest.jsSize!==jsFile.size||manifest.wasmSize!==wasmFile.size))
        throw new Error("The installed WIM runtime files do not match their manifest. Reinstall both files.");
      if(typeof root.createLaunchBoxWimModule!=="function"){
        const url=URL.createObjectURL(new Blob([source],{type:"text/javascript"}));
        try{
          await new Promise((resolve,reject)=>{
            const script=document.createElement("script");
            script.src=url;
            script.onload=()=>{script.remove();resolve();};
            script.onerror=()=>{script.remove();reject(new Error("Could not load the local WIM runtime JavaScript."));};
            (document.head||document.documentElement).appendChild(script);
          });
        }finally{URL.revokeObjectURL(url);}
      }
      if(typeof root.createLaunchBoxWimModule!=="function")
        throw new Error("The WIM runtime did not expose its module factory.");
      return await root.createLaunchBoxWimModule({
        wasmBinary,
        noInitialRun:true,
        printErr(message){console.error("[wimlib]",message);}
      });
    })().catch(error=>{modulePromise=null;throw error;});
    return modulePromise;
  }

  async function createSession(workspaceHandle,isoReader,entry){
    if(!root.LaunchBoxWimStorage||!root.installLaunchBoxWimIoAdapter)
      throw new Error("The browser WIM storage adapters are not loaded.");
    if(!entry||entry.directory||!/\.wim$/i.test(entry.name))
      throw new Error("Only standalone .wim files are currently supported. ESD and split-image support are not enabled.");
    const permission=await workspaceHandle.queryPermission({mode:"readwrite"});
    if(permission!=="granted")
      throw new Error("LaunchBox workspace read/write permission is required to load the WIM runtime and write the output.");
    const module=await loadModule(workspaceHandle);
    const source=root.LaunchBoxWimStorage.createIsoWimSource(isoReader,entry);
    const bridge=root.LaunchBoxWimStorage.createWimStorageBridge({
      source,
      maxTransfer:8*1024*1024
    });
    const io=root.installLaunchBoxWimIoAdapter(bridge);
    let sourceOpen=false,disposed=false;
    try{
      const openResult=await module._lb_wim_open_source(entry.size);
      if(openResult!==0)throw new Error("Could not open install.wim: "+textError(openResult,module));
      sourceOpen=true;
      if(typeof module._lb_wim_has_source!=="function"||module._lb_wim_has_source()!==1)
        throw new Error("wimlib reported a successful open but did not retain the source WIM handle. This is an internal runtime state error, not a write-lock error.");
      const count=module._lb_wim_get_image_count();
      if(!Number.isInteger(count)||count<0){
        if(count===-2147483647)
          throw new Error("The WIM source handle disappeared after opening. The runtime's source-handle state is inconsistent.");
        throw new Error("Could not read the WIM image count (wimlib status "+count+"): "+textError(count,module));
      }
      const images=[];
      for(let index=1;index<=count;index++){
        const readString=fn=>{
          const ptr=fn(index);
          return ptr?module.UTF8ToString(ptr):"";
        };
        images.push({
          index,
          name:readString(module._lb_wim_get_image_name),
          edition:readString(module._lb_wim_get_image_edition),
          description:readString(module._lb_wim_get_image_description),
          architecture:readString(module._lb_wim_get_image_architecture)
        });
      }
      async function closeSource(){
        if(sourceOpen){module._lb_wim_close_source();sourceOpen=false;}
      }
      return Object.freeze({
        images,
        module,
        bridge,
        async exportSelected(indices,outputHandle){
          if(disposed)throw new Error("This WIM export session is no longer active.");
          if(!Array.isArray(indices)||!indices.length)
            throw new Error("Select at least one supported Windows edition.");
          const sorted=indices.map(Number);
          if(sorted.some(x=>!Number.isInteger(x)||x<1||x>count)||
             new Set(sorted).size!==sorted.length)
            throw new Error("The selected image indexes are invalid or duplicated.");
          bridge.setOutputHandle(outputHandle);
          const pointer=module._malloc(sorted.length*4);
          if(!pointer)throw new Error("Not enough WebAssembly memory for the selected image list.");
          try{
            module.HEAPU32.set(sorted,pointer>>>2);
            const result=await module._lb_wim_export_selected(pointer,sorted.length);
            if(result!==0)throw new Error("WIM export failed: "+textError(result,module));
            await closeSource();
            disposed=true;
            return {size:bridge.outputSize};
          }finally{module._free(pointer);}
        },
        async abort(reason){
          if(disposed)return;
          disposed=true;
          await closeSource();
          if(io.state!=="closed")await io.abort(reason||new Error("WIM export cancelled."));
        },
        async close(){
          if(disposed)return;
          await closeSource();
          if(io.state!=="closed")await io.abort(new Error("WIM export session closed before output."));
          disposed=true;
        }
      });
    }catch(error){
      if(sourceOpen)try{module._lb_wim_close_source();}catch(_){}
      try{await io.abort(error);}catch(_){}
      throw error;
    }
  }

  root.LaunchBoxWimExport=Object.freeze({createSession,resetRuntime(){modulePromise=null;}});
})(typeof globalThis!=="undefined"?globalThis:self);
