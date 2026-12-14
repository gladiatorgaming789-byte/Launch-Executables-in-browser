# LaunchBox — Launch Executables in Browser

LaunchBox is a self-contained local website that provides a desktop-style interface for importing, organizing, and inspecting executable files.

## Run it

1. Download or clone this repository.
2. Open `index.html` directly in a modern browser.
3. Import files using **My Library**, the file picker, or drag and drop.

There is no local server, companion executable, browser extension, account, or installation step. The site uses no external libraries or network services.

## What works today

- Desktop-style interface with a taskbar, Start menu, and app windows.
- Import multiple local files or drag and drop them into the desktop.
- Local executable library backed by IndexedDB when the browser allows it.
- File signature inspection for Windows PE/MZ, Linux ELF, macOS Mach-O, and WebAssembly.
- Basic platform and architecture identification.
- Compatibility Center explaining what can and cannot run in a browser.
- File details, local removal, and a temporary in-memory fallback when persistent browser storage is unavailable.
- Content Security Policy blocks network connections and external resources.

## Important: browser execution limitations

A normal website—including one opened directly from `file://`—cannot execute arbitrary native programs from the host computer. This is an intentional browser security boundary.

That means:
- Windows `.exe` files do not run directly in the page.
- Linux ELF and AppImage programs do not run directly in the page.
- macOS Mach-O programs and `.app` bundles do not run directly in the page.
- A Windows executable does not become a Linux or macOS executable just because it is loaded into this website.

WebAssembly is a browser-supported execution format, but individual modules may depend on WASI, system libraries, graphics, or other imports. Detecting a WebAssembly file does not guarantee that it can run.

## Project direction

The intended approach is a browser desktop plus carefully scoped, bundled runtimes for formats that can realistically be supported without installing host software. DOS emulation and compatible WebAssembly applications are possible targets. Broad support for modern Windows, Linux, and macOS applications would require substantial operating-system and CPU emulation and cannot be promised as universal.

LaunchBox currently provides the desktop, local library, and compatibility-inspection foundation. It does **not** yet execute imported native programs or include a DOS/Windows/Linux/macOS emulator.

## Privacy

Imported files are processed locally by the browser. When IndexedDB is available, the file contents and metadata are stored in the browser profile on that device. The site does not upload files or make network requests. Clearing the browser's site data can remove the saved library.
