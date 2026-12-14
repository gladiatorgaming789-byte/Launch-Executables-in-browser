# LaunchBox — Launch Executables in Browser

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
- Basic platform and architecture identification.
- A local WebAssembly runner using an isolated Web Worker.
- WASI Preview 1 support for command-line style modules that export `_start` or `main` and use the implemented console, clock, and random functions.
- Execution time limits and a Stop control to terminate a running worker.
- A minimal WASI host with no host filesystem, network, or DOM access.
- Content Security Policy blocks network connections and external resources.

## WebAssembly compatibility

The first runtime supports a deliberately small WASI Preview 1 surface:
- `fd_write` for standard output and standard error.
- `fd_read` as immediate end-of-file for standard input.
- Empty argument and environment lists.
- Clock and random number calls.
- Basic standard-stream metadata and close/sync calls.

It does **not** provide a virtual disk, general POSIX/Linux system calls, graphics, audio, sockets, threads, or arbitrary host imports. Many WebAssembly files—especially browser-oriented Emscripten modules—will therefore not run in this first version. Unsupported imports are reported instead of being silently replaced with fake behavior.

To run a module, import a `.wasm` file and select **Run** in the library, or open **WASM Runtime** and choose the file there. The runtime also includes a tiny **Run built-in demo** smoke test that prints a message through WASI stdout.

## Important: native executable limitations

A normal website—including one opened through `file://`—cannot execute arbitrary native programs from the host computer. This is an intentional browser security boundary.

That means:
- Windows `.exe` files do not run directly in the page.
- Linux ELF and AppImage programs do not run directly in the page.
- macOS Mach-O binaries and `.app` bundles do not run directly in the page.
- A Windows executable does not become a Linux or macOS executable simply because it is imported.

DOS emulation was investigated as the next runtime. Established DOSBox WebAssembly players such as js-dos explicitly require a hosted page and state that `file://` is unsupported. Their runtime loads additional worker and WebAssembly assets, which conflicts with LaunchBox's strict single-local-page/no-server requirement. DOS emulation is therefore not included rather than shipping a launcher that appears to work but fails when opened directly from disk.

## Project direction

The intended approach is a browser desktop plus carefully scoped runtimes for formats that can run safely inside the browser without host installation. WASI support can be expanded with a virtual filesystem and more Preview 1 calls. DOS emulation would require either relaxing the no-server constraint or engineering a specially embedded runtime that is verified to work from `file://`.

LaunchBox does **not** currently execute native Windows, Linux, macOS, or DOS binaries. It is not a Wine replacement or a universal operating-system emulator.

## Privacy and safety

Imported files are processed locally by the browser. When IndexedDB is available, file contents and metadata are stored in the browser profile on that device. The WASM runner executes code in a separate worker and exposes only its small WASI host interface. The site does not upload files or make network requests. Clearing browser site data can remove the saved library.
