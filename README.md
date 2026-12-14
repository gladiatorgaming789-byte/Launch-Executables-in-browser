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

## Project direction

The intended approach is a browser desktop plus carefully scoped runtimes for formats that can run safely inside the browser without host installation. WASI support can be expanded with additional Preview 1 calls and compatibility tests. DOS emulation would require either relaxing the no-server constraint or engineering a specially embedded runtime that is verified to work from `file://`.

LaunchBox does **not** currently execute native Windows, Linux, macOS, or DOS binaries. It is not a Wine replacement or a universal operating-system emulator.

## Privacy and safety

Imported files are processed locally by the browser. When IndexedDB is available, the library and virtual disk are stored in the browser profile on that device. WASM modules execute in a separate worker with no DOM or network access, and the only filesystem they receive is LaunchBox's virtual `/work` disk. The site does not upload files or make network requests. Clearing browser site data can remove the saved library and virtual disk.
