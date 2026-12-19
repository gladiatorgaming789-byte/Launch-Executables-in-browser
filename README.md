# LaunchBox — Launch Executables in Browser

## UI design rules for this branch

These rules define the visual direction for **`feature/ubuntu-linux-runtime`**. They apply to every screen and component added or modified on this branch, including the boot menu, firmware/BIOS setup, console, dialogs, virtual-hardware controls, status panels, and future runtime tools.

### Visual direction

The interface must look like a **classic PC firmware setup / BIOS utility**, with practical quality-of-life improvements for mouse and touch input. It must not look like Windows 11 or a modern Windows desktop.

- Use the existing branch UI as the source of truth. Before changing a component, inspect the current markup, styles, and neighboring controls and follow their established visual language.
- Prefer compact, information-dense layouts with clear hierarchy, similar to a traditional firmware configuration screen.
- Use the established restrained firmware palette: light and medium neutral gray surfaces, dark navy/blue text, and the branch's existing blue title bars, highlights, and selection states.
- Use thin, simple borders and mostly square corners. Panels and controls should have the crisp, beveled/raised or inset treatment already used by the firmware UI where appropriate.
- Keep typography consistent with the existing firmware interface: compact system/terminal-style fonts such as Tahoma and Lucida Console where the surrounding component uses them. Do not introduce a new typography system casually.
- Buttons, selects, inputs, tabs, lists, status indicators, and dialogs must look like parts of the same firmware interface. Reuse existing component styles and interaction patterns instead of inventing a separate visual system.
- Preserve the current layout conventions, spacing, sizing, focus indicators, selected/disabled states, and hover behavior. New controls should fit naturally beside existing controls.
- Keep the interface usable at narrow viewport sizes. Responsive changes may rearrange or stack controls, but must retain the same firmware visual language.

### Explicitly prohibited visual direction

Do not introduce Windows 11, Fluent Design, or contemporary desktop styling, including:

- Large rounded cards, pill-shaped buttons, or heavily rounded window corners.
- Acrylic, Mica, glassmorphism, translucent blur, or floating translucent surfaces.
- Windows 11-style Start menus, taskbars, settings pages, title bars, or window chrome.
- Modern dark dashboard cards, oversized spacing, oversized headings, or decorative gradients and shadows.
- Segoe UI as a blanket replacement for the branch's existing typography.
- A component that looks like it was copied from a different application or an earlier LaunchBox design.

### Implementation and review checklist

When adding or updating UI:

1. Inspect the active branch's existing component and CSS before writing new styles.
2. Reuse existing classes, tokens, colors, borders, and control patterns whenever possible. Avoid duplicate or competing style systems.
3. Search the affected markup and styles for leftover Windows 11/Fluent styling and remove it when it conflicts with these rules. Do not preserve old styling merely for backward visual consistency.
4. Check the complete component—not just its main panel—including nested buttons, inputs, badges, tooltips, menus, dialogs, and error states.
5. Verify dragging, resizing, focus, keyboard interaction, and responsive behavior where relevant; visual consistency must not break functionality.
6. Keep shared UI behavior and styling consistent across the BIOS menu, console, and other movable/resizable panels.
7. If a design decision is unclear, match the closest existing component in this branch rather than introducing a new look.

**Acceptance rule:** a newly added or modified component is not finished if any part of it still reads visually as Windows 11 or Fluent Design. It must blend into the current classic firmware interface.

## Operating-system ISO boot menu

The startup screen is now an ISO-focused firmware-style boot manager. The old application launcher entries are no longer shown.

- Use **Add operating system** to select one or more `.iso` files.
- Use **Import OperatingSystems folder** to select the local `OperatingSystems` directory. LaunchBox scans the selected directory and adds its ISO files, using their containing folder names as menu labels where possible.
- ISO images are saved in the browser's local IndexedDB storage, so they remain in the boot list after reopening the page in the same browser profile.
- Removing an entry removes only LaunchBox's stored copy; it does not delete the original ISO from the computer.
- The browser cannot silently scan a fixed local folder when an HTML file is opened with `file://`. The user must explicitly select the folder or ISO files through the browser's file picker.
- The boot-menu UI and ISO library are in place, but the virtual-machine engine is not connected yet. Selecting an ISO currently selects it; it does not boot the operating system yet.

The repository intentionally excludes large local OS images under `OperatingSystems/Windows` and `OperatingSystems/ReactOS`. Keep those files locally and use **Import OperatingSystems folder** in LaunchBox.

LaunchBox is a self-contained local browser desktop for importing, organizing, inspecting, and running a limited class of WebAssembly programs.

## Run it

1. Download or clone this repository.
2. Open `index.html` directly in a modern browser.
3. Import files using **My Library**, the file picker, or drag and drop.

There is no local server, companion executable, browser extension, account, or installation step. The page uses no external libraries or network services.

## What works

- Desktop-style interface with a taskbar, Start menu, and app windows.
- Import multiple local files or drag and drop them into the desktop.
- Local executable library backed by IndexedDB when the browser allows it.
- File signature inspection for Windows PE/MZ, Linux ELF, macOS Mach-O, and WebAssembly.
- Windows PE inspection: PE32/PE32+ bitness, CPU architecture, GUI/console subsystem, DLL-vs-EXE classification, entry point, image base, section names, build timestamp, .NET/CLR marker, and imported DLL names when the import table is valid.
- Bounds-checked PE parsing that reports malformed/truncated headers instead of reading outside the imported file.
- PE32 loader preflight: validates the initial x86 backend's target architecture/subsystem, image/header sizes, section alignment and raw ranges, virtual-section overlap, executable entry-point placement, and a bounded image-size ceiling. It reports why a file is not yet eligible for the first loader milestone; passing preflight does not mean the EXE can run.
- A local WebAssembly runner using an isolated Web Worker.
- A restricted WASI Preview 1 command-line environment.
- A persistent virtual `/work` filesystem for WASI programs.
- An in-app filesystem test suite covering preopens, directory creation, file I/O, seeking, metadata, directory listing, path traversal protection, deletion, and IndexedDB persistence round-trips.
- Import files into `/work`, export them, or remove them through the runtime UI.
- Program-created and modified virtual files are saved back to IndexedDB when the module exits normally.
- Execution time limits and a Stop control to terminate a running worker.
- Content Security Policy blocks network connections and external resources.

## WASI compatibility

The runtime implements a deliberately limited subset of WASI Preview 1:

- Standard output and standard error through `fd_write`.
- Standard input as immediate end-of-file through `fd_read`.
- Configurable command-line arguments and environment variables through `args_sizes_get`, `args_get`, `environ_sizes_get`, and `environ_get`. The module filename is supplied as `argv[0]`.
- Descriptor base/inheriting rights are reported by `fd_fdstat_get` and enforced for reads, writes, seeks, metadata, directory enumeration, and path operations. Child descriptors cannot request rights their parent directory did not grant.
- Clock and random number calls.
- Standard stream and file descriptor metadata.
- File read/write, seek, tell, close, sync, and basic file stat operations.
- A preopened `/work` directory with basic open, create, read, write, list, unlink, and directory operations.

### Virtual filesystem boundaries

The virtual filesystem is not your computer's real filesystem. WASI modules can see only the preopened `/work` directory. They cannot browse arbitrary host folders, access your home directory, or make network requests.

The current virtual disk has a 128 MB total data limit and a 64 MB per-file limit. Path traversal outside `/work` is rejected. Symlinks, hard links, file permission changes, timestamps, advanced POSIX calls, graphics, audio, sockets, threads, and arbitrary host imports are not supported. A module that expects those features will not run correctly; unsupported imports are reported rather than silently faked.

Changes are saved when the program exits or fails in a way that returns control to the worker. If you manually stop a program or it reaches its execution timeout, its in-progress virtual disk changes are discarded. IndexedDB availability and persistence behavior can vary by browser, especially for pages opened using `file://`.

Many WebAssembly files—especially browser-oriented Emscripten modules—will therefore not run in this first version. The runtime expects a command-line WASI Preview 1 module that exports `_start` or `main`.

To run a module, import a `.wasm` file and select **Run** in the library, or open **WASM Runtime** and choose the file there. In the runtime, set optional command-line arguments (one per line) and environment variables (`KEY=VALUE`, one per line) before running. The selected module filename is passed as `argv[0]`. The runtime includes a **Run built-in demo** smoke test that prints a message through WASI stdout. Use **Run filesystem tests** in the runtime to execute the built-in host compatibility checks. The eleven WASI host tests run against a fresh temporary virtual disk. A separate IndexedDB probe writes and verifies one temporary record, then deletes it. Neither part alters the files saved in your `/work` directory.

## Important: native executable limitations

A normal website—including one opened through `file://`—cannot execute arbitrary native programs from the host computer. This is an intentional browser security boundary.

That means:
- Windows `.exe` files do not run directly in the page.
- Linux ELF and AppImage programs do not run directly in the page.
- macOS Mach-O binaries and `.app` bundles do not run directly in the page.
- A Windows executable does not become a Linux or macOS executable simply because it is imported.

DOS emulation was investigated as a runtime target. Established DOSBox WebAssembly players such as js-dos explicitly require a hosted page and state that `file://` is unsupported. Their runtime loads additional worker and WebAssembly assets, which conflicts with LaunchBox's strict single-local-page/no-server requirement. DOS emulation is therefore not included rather than shipping a launcher that appears to work but fails when opened directly from disk.

## Windows EXE compatibility direction

Windows EXE support is now the primary development priority. The first compatibility target will be ordinary x86 PE32 Win32 applications, with console programs as the earliest execution milestone and simple GUI programs after that. PE32+ / x64 support is a later milestone, not an assumed capability.

The preferred architecture to investigate is **user-mode x86 execution plus a Windows API compatibility layer**. This avoids emulating an entire PC and avoids requiring a Windows disk image. The API layer would implement only the Win32 functions that supported applications actually need, and unsupported calls must fail clearly rather than being silently faked.

Research indicates three useful reference approaches:

- A WebAssembly-native x86/Win32 implementation such as [Berrry Wine](https://github.com/vgrichina/berrry-wine) demonstrates that a browser can execute selected unmodified legacy Windows programs without booting a Windows image. Its MIT license is attractive, but its substantial emulator/API implementation and legacy Windows target mean it is a reference and feasibility candidate—not an integration already adopted by LaunchBox.
- [Boxedwine](https://github.com/danoon2/Boxedwine) with Wine demonstrates a more conventional CPU-emulator-plus-Wine architecture. Existing browser ports rely on a sizable runtime/root filesystem and commonly require a local HTTP server or separately fetched assets, which conflicts with LaunchBox's strict single-local-page, no-server, no-network design.
- [SpecterCore](https://github.com/SnowLeopard-io/SpecterCore) demonstrates a direct PE loader, x86-to-WebAssembly JIT, and high-level Win32 API interception. It is an interesting architectural reference, but its early development status means it is not yet a proven drop-in runtime.

LaunchBox's immediate step is to inspect PE files accurately before attempting execution. The File Details view now reports architecture, PE32/PE32+ format, subsystem, DLL status, entry point, image base, sections, timestamp, .NET marker, and imported DLL names where available. This metadata will guide compatibility decisions and help explain why a particular executable is not yet supported.

### x86 CPU interpreter foundation

LaunchBox now includes an early 32-bit x86 interpreter development harness, accessible from **Compatibility Center → Run x86 CPU self-tests**. It runs in a disposable Web Worker and currently exercises:

- 32-bit general-purpose registers and immediate/register MOV operations.
- Basic ADD, SUB, XOR, CMP, INC, and DEC operations.
- Carry, zero, sign, and signed-overflow flag handling for the implemented arithmetic subset.
- Register PUSH/POP, CALL/RET, and stack boundary checks.
- Short and near relative jumps, plus JZ/JNZ conditional branches.
- Explicit unsupported-opcode errors and a per-run instruction budget.

The built-in suite currently contains thirty-three focused checks. It is a CPU-engine development harness, not a general EXE runner: the interpreter is connected to PE loading for restricted entry-point smoke tests, but does not yet implement interrupts, exceptions, floating-point/SIMD, privilege behavior, or Win32 APIs. The worker also contains an initial PE32 image mapper: it copies validated headers and section raw data into a zero-initialized guest image, checks section placement, applies `IMAGE_REL_BASED_HIGHLOW` base relocations when rebasing, and describes a reserved 1 MiB guest stack with initial EIP/ESP values. Its synthetic fixture tests cover header/section mapping, zero-fill, a relocation patch, missing relocation data, unsupported relocation types, and stack layout. The x86 interpreter now has an experimental sparse guest-memory mode with read/write/execute permissions, 32-bit ModR/M and SIB memory addressing, stack-backed memory operands, a bounded instruction loop, and a PE entry-point smoke-test button in File Details. The smoke test can execute a small supported instruction subset from a mapped PE32 image and reports a controlled return through its test sentinel. It does not initialize the Windows process environment, resolve imports, provide Win32 APIs, load DLLs, or run general Windows software. Most real EXEs will stop on unsupported instructions or missing operating-system services. This remains an execution-engine development milestone, not usable general-purpose EXE support. The current instruction subset is intentionally small. No imported Windows program is executed by this feature.

The non-negotiable product constraint remains: one downloadable local website, opened directly from `file://`, with no server, companion executable, browser extension, installation, or runtime network fetch. Any eventual emulator must be bundled or embedded in a way that genuinely works under that constraint. Third-party code and assets will require license and provenance review before adoption.

LaunchBox does **not yet execute native Windows, Linux, macOS, or DOS binaries**. PE inspection is not execution, and compatibility will be introduced in explicitly tested stages rather than advertised as universal Windows support.

## Privacy and safety

Imported files are processed locally by the browser. When IndexedDB is available, the library and virtual disk are stored in the browser profile on that device. WASM modules execute in a separate worker with no DOM or network access, and the only filesystem they receive is LaunchBox's virtual `/work` disk. The site does not upload files or make network requests. Clearing browser site data can remove the saved library and virtual disk.


### Experimental PE32 entry-point smoke test

Eligible imported PE32 files now expose **Test entry-point execution** beside the mapping test. LaunchBox maps PE headers and sections into sparse guest memory, applies section read/write/execute permissions, reserves a separate guest stack, and begins at the mapped entry point. The experimental CPU supports a limited set of 32-bit instructions, including selected register and memory MOV operations, immediate stores, arithmetic, branches, calls/returns, and stack operations. ModR/M and SIB addressing are supported for the implemented memory forms. Execution is isolated in a disposable Worker with a five-second wall-clock timeout and a 200,000-instruction budget. A test-only return sentinel provides a controlled stopping point.

This is not a Windows process environment: there is no DLL loading, TEB/PEB, CRT startup, full Windows process initialization, exception/interrupt handling, or broad Win32 API coverage. Only the small documented API allowlist is callable. An ordinary EXE will generally not get far until those services and a much broader instruction set are implemented. The feature validates the CPU/loader connection with deliberately simple images; it does not promise that arbitrary imported EXEs run. Built-in synthetic tests include a PE entry point that returns a known value, sparse-memory permission checks, and stack memory operands.


### PE32 import-table parsing

The PE32 mapper now validates and parses the import directory before exposing a mapped image. It checks descriptor-array bounds and termination, DLL-name strings, lookup/IAT table bounds and termination, import-by-name records, ordinal encodings, and configured descriptor/symbol safety limits. Parsed metadata includes each DLL, imported symbol or ordinal, hint, lookup-table RVA, and IAT slot RVA. Bound-import descriptors that lack an original lookup table are rejected rather than guessed. The mapping test reports the imported symbol and DLL counts.

This milestone parses imports and is followed by an initial import resolver: supported imports from `KERNEL32.dll` and `KERNELBASE.dll` are patched to isolated guest-call thunks, while unsupported imports receive explicit failure thunks. The resolver exposes `ExitProcess`, `GetLastError`, `GetStdHandle`, `WriteFile`, `GetProcessHeap`, `HeapAlloc`, and `HeapFree`. `WriteFile` accepts only LaunchBox's synthetic standard-output/error handles, synchronous calls, and writes up to 1 MiB per call / 1 MiB total output. It does not access the host filesystem or call host operating-system APIs. Ordinal imports and unknown DLLs/functions remain unsupported.


### Initial Win32 API compatibility layer

The PE32 guest now resolves a small allowlist of imports from `KERNEL32.dll` and `KERNELBASE.dll` into synthetic guest-call thunks and patches their IAT slots. The implemented stdcall APIs are:

- `ExitProcess` — ends the guest run and records its exit code.
- `GetLastError` — returns the guest's isolated last-error value.
- `GetStdHandle` — returns synthetic stdin/stdout/stderr handle values.
- `WriteFile` — captures synchronous writes to the synthetic stdout/stderr handles. Writes are limited to 1 MiB per call and 1 MiB total output; no host files or operating-system handles are exposed.

The CPU now supports indirect `CALL r/m32` and `JMP r/m32` for IAT dispatch. The resolver reports supported and unsupported imports; unsupported DLLs, names, and ordinals are represented by failure thunks and produce a descriptive guest error if called. This is not Wine or a complete Windows loader. LaunchBox now has an initial user-supplied PE32 DLL loader, synthetic TEB/PEB and loader-list structures, a minimal static TLS block and callback path, and a limited FS-segment base for TEB access. DLL initialization is restricted to the supported guest environment; forwarded exports, full loader notifications, dynamic TLS management, activation contexts, exception dispatch, and many normal Windows APIs are not implemented. An EXE that imports unsupported functions or executes unsupported instructions will still stop. The built-in suite currently has 62 checks covering the CPU, PE loader, process structures, DLL loading, APIs, and initial SSE support.


### Guest process heap and initial heap APIs

The restricted PE guest now reserves a separate 16 MiB read/write heap at a synthetic guest address. Its allocator uses 16-byte aligned first-fit blocks, tracks exact live allocation pointers, reuses freed blocks, coalesces adjacent free blocks, and supports optional zero-initialization. Invalid pointers and double frees are rejected; allocation requests are bounded by the fixed heap capacity. The File Details execution result reports heap usage.

The Win32 API allowlist additionally includes:

- `GetProcessHeap` — returns LaunchBox's synthetic process-heap handle.
- `HeapAlloc` — supports ordinary allocations and `HEAP_ZERO_MEMORY` (flag `0x8`); other flags are rejected.
- `HeapFree` — supports the synthetic heap and zero flags; invalid pointers and double frees return failure.

These are guest-only allocations. They do not allocate host process memory or expose browser memory. There is no `HeapReAlloc`, multiple heaps, heap locking, debug heap behavior, or Windows exception behavior. The allocator is a compatibility foundation, not a claim that general Win32 applications are now supported.


### Initial Windows guest process parameters

The PE32 guest now constructs a small, isolated process-parameter block in guest memory before entry-point execution. It contains the executable filename, a Windows-style quoted command line, and a sorted double-NUL-terminated environment block. The File Details execution card accepts optional arguments (one per line) and environment variables (`KEY=VALUE`, one per line). These values are supplied only to the guest; LaunchBox never copies the host computer's environment into the emulated process. Inputs are bounded to 128 arguments and 128 environment entries, with per-value and total process-block limits.

The initial process API allowlist additionally includes:

- `GetCommandLineA/W` — returns guest-owned ANSI/UTF-16 command-line strings.
- `GetEnvironmentStringsA/W` and `FreeEnvironmentStringsA/W` — exposes the guest-only environment block; freeing its process-owned block is a validated no-op.
- `GetModuleHandleA/W` — recognizes the current executable module only.
- `GetModuleFileNameA/W` — copies the current executable filename into a guest buffer.

The guest also initializes bounded 32-bit `STARTUPINFOA` and `STARTUPINFOW` templates with synthetic standard handles. `GetStartupInfoA/W` copies the appropriate structure to guest memory. Additional process APIs include `GetEnvironmentVariableA/W`, `GetCurrentProcess`, `GetCurrentThread`, `GetCurrentProcessId`, `GetCurrentThreadId`, and a fixed compatibility value from `GetVersion`. Process and thread handles/IDs are synthetic guest identifiers, not host handles.

This remains a deliberately incomplete Windows process environment. The guest receives synthetic PEB/TEB and loader-list structures, a minimal process-parameter block, a static TLS template for the main executable, and an initial FS-segment base. The loader list is not a complete Windows loader implementation, and the runtime does not yet provide the many APIs, exception mechanisms, synchronization primitives, graphics APIs, or dynamic-linking behaviors a normal CRT/application may expect. The ANSI APIs use a simplified UTF-8 byte encoding rather than reproducing every Windows system code page. The argument/environment fields make supported guest programs configurable; they do not make ordinary Windows applications generally runnable.


### Startup API scope

The startup-info structures are intentionally minimal: only the size, standard-handle flag, and synthetic stdin/stdout/stderr handles are initialized; all other fields remain zero. The environment-variable lookup functions support read-only lookup of the explicitly supplied guest environment. They do not mutate the environment. Process/thread pseudo-handles and IDs are stable only within the synthetic guest model. These APIs are useful foundations for later CRT work, but they do not constitute Windows process startup or make normal compiled applications compatible.


### Synthetic Windows loader structures

The PE32 guest now constructs a deliberately minimal x86 loader environment for the main executable: a synthetic TEB with its self pointer and PEB pointer, a PEB with image-base and loader-data pointers, and a `PEB_LDR_DATA` in-load-order circular list containing one `LDR_DATA_TABLE_ENTRY` for the executable. The loader entry includes the mapped image base, entry point, image size, and UTF-16 full/base module-name descriptors. These structures are guest memory only and are initialized before the entry point runs.

This is a structural foundation, not a complete NT process environment. The main executable and imported user-supplied DLLs can be represented in the guest loader list, and the CPU has an initial FS-segment base pointing at the synthetic TEB. Static TLS is initialized for the main executable and its callbacks can run; per-DLL TLS templates/callbacks, dynamic TLS allocation semantics, loader synchronization, activation contexts, and a complete RTL_USER_PROCESS_PARAMETERS are still absent. A focused self-test checks TEB/PEB pointers, loader-list links, image metadata, module names, and FS-based access.


### Initial SSE/XMM instruction support

The 32-bit guest CPU now has eight 128-bit XMM registers (XMM0-XMM7) and bounds-/permission-checked 16-byte guest-memory transfers. The first SSE/SSE2 subset includes:

- XORPS and XORPD: bitwise XOR of an XMM destination with an XMM or 128-bit memory source.
- MOVUPS / MOVUPD: unaligned 128-bit loads and stores.
- MOVAPS / MOVAPD: aligned 128-bit loads and stores, with 16-byte memory alignment enforced.
- PXOR: 128-bit packed-integer XOR (requires the 66 prefix).
- MOVDQA: aligned 128-bit load/store (requires the 66 prefix).

The 66 prefix is recognized for these supported two-byte opcodes. Unsupported 66-prefixed forms fail explicitly rather than being incorrectly executed as 32-bit instructions. Vector accesses cannot cross an unmapped region or bypass guest-memory permissions. The isolated CPU self-test currently contains 62 checks, including register and memory forms, alignment, prefix validation, and vector-memory bounds.

This is only the first SIMD foundation. Scalar SSE operations, floating-point arithmetic, conversions, comparisons, shuffles, MXCSR behavior, exception flags, MMX, x87, additional SSE2/SSE3/SSSE3/SSE4 instructions, and x86-64 execution are not implemented. The presence of XMM registers does not imply general application compatibility.
