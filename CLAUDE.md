# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a **Telea image inpainting library** compiled to WebAssembly using Zig. It implements the Fast Marching Method (FMM) based Telea algorithm for intelligent image repair/inpainting. The library is designed for integration into web browsers and WeChat Mini Programs.

**Core Implementation**: Single-file Zig implementation (`telea.zig`) with ~200 lines of code implementing the complete algorithm.

## Build Commands

```bash
# Development build (debug mode, larger binary)
zig build

# Production build (recommended - 4.4KB output)
zig build -Doptimize=ReleaseSmall

# Performance-optimized build (larger but faster)
zig build -Doptimize=ReleaseFast

# Update miniprogram WASM after building
cp zig-out/lib/telea.wasm miniprogram/wasm/telea.wasm
```

**Build output**: `zig-out/lib/telea.wasm`

## Architecture

### WebAssembly Memory Model

The WASM module uses **manual memory management** with three exported functions:

1. **`alloc(len: usize) -> [*]u8`**: Allocates memory using `std.heap.page_allocator`
2. **`dealloc(ptr: [*]u8, len: usize)`**: Frees previously allocated memory
3. **`inpaint(width: i32, height: i32, img_ptr: [*]u8, mask_ptr: [*]u8, radius: f32)`**: Core algorithm

**Critical**: The JavaScript caller MUST:
- Allocate memory via `alloc()` before passing data
- Copy data into WASM memory space using typed arrays
- Call `inpaint()` with pointers (not direct data)
- Retrieve results from WASM memory after execution
- Call `dealloc()` to prevent memory leaks
- Re-acquire memory buffer reference after `inpaint()` (memory can grow)

### Algorithm Implementation (telea.zig)

**Three-state pixel classification**:
- `INSIDE (0)`: Pixels to be inpainted (from mask)
- `BAND (1)`: Border pixels being processed
- `KNOWN (2)`: Original/completed pixels

**Core data structures**:
- `flag_map[]`: Pixel state tracking
- `t_map[]`: Distance field for FMM
- `PriorityQueue<Pixel>`: Min-heap ordered by distance

**Algorithm flow**:
1. Initialize flag_map from mask (255 = INSIDE, 0 = KNOWN)
2. Find initial BAND pixels (INSIDE pixels adjacent to KNOWN)
3. FMM main loop: process pixels in distance order
4. For each pixel: compute inpainted color via weighted neighbor average
5. Propagate to adjacent INSIDE pixels

### Build System (build.zig)

**Non-standard approach**: Uses `addSystemCommand` instead of native Zig build API due to compatibility with Zig 0.15.2 API changes.

The build process:
1. Creates output directory via `mkdir -p zig-out/lib`
2. Invokes `zig build-exe` with flags:
   - `-target wasm32-freestanding`: WebAssembly without OS
   - `-fno-entry`: No main function (library mode)
   - `-rdynamic`: Export all `export` functions
   - `-O ReleaseSmall` or `-O ReleaseFast`: Optimization level

This is a **workaround** for API instability - future Zig versions may allow direct use of `addExecutable()` or `addSharedLibrary()`.

### WeChat Mini Program Integration

**Canvas API version**: Uses **new Canvas 2D API** (type="2d"), not the legacy canvas-id API.

**Key differences from Web**:
- Canvas nodes accessed via `wx.createSelectorQuery().select('#id').fields({ node: true })`
- Must handle Device Pixel Ratio (DPR) manually
- `canvas.width/height` set to `displaySize * dpr`
- `ctx.scale(dpr, dpr)` for coordinate scaling
- Image loading via `canvas.createImage()`, not direct paths
- WASM loaded via `wx.request({ responseType: 'arraybuffer' })`

**Minimum requirements**:
- WeChat Mini Program base library >= 2.9.0
- Set in `project.config.json` as `"libVersion": "2.19.0"`

### Integration Patterns

**Web (index.html)**:
- Direct `fetch()` + `WebAssembly.instantiate()`
- Standard Canvas 2D API
- Dual-canvas overlay (image + mask)

**Mini Program (miniprogram/pages/inpaint/inpaint.js)**:
- `wx.request()` for WASM loading
- Canvas node acquisition via SelectorQuery
- DPR-aware rendering
- Async initialization flow: setData → sleep → getCanvasContext

## Common Workflows

### Adding New WASM Functions

1. Add function to `telea.zig` with `export` keyword
2. Rebuild with `zig build -Doptimize=ReleaseSmall`
3. Update JavaScript integration code to call new function
4. Update `miniprogram/wasm/telea.wasm` if needed

### Modifying Algorithm Parameters

The `radius` parameter in `inpaint()` controls:
- Neighbor search radius for color estimation
- Recommended range: 3.0 - 10.0
- Larger = better quality but slower

To change:
1. Modify in `telea.zig` if changing default behavior
2. Or adjust at call site in JavaScript (easier)

### Testing Locally

**Web version**:
```bash
# Requires HTTP server (not file://)
python3 -m http.server 8000
# OR
npx serve

# Open http://localhost:8000
```

**Mini Program**:
1. Build WASM: `zig build -Doptimize=ReleaseSmall`
2. Copy to miniprogram: `cp zig-out/lib/telea.wasm miniprogram/wasm/telea.wasm`
3. Open `miniprogram/` folder in WeChat DevTools
4. Use AppID "touristappid" for testing

## Critical Implementation Details

### Memory Buffer Invalidation

After calling `inpaint()`, the WASM memory may grow, causing the old ArrayBuffer to become **detached**. You must:
1. Re-acquire the buffer from `wasmMemory.buffer`
2. Use `slice()` not `subarray()` to copy data

```javascript
// WRONG - buffer may be detached
const heap = new Uint8Array(wasmMemory.buffer);
wasmModule.inpaint(...);
const result = heap.slice(...); // May fail if heap is detached!

// ALSO WRONG - subarray creates reference to potentially detached buffer
wasmModule.inpaint(...);
const heap = new Uint8Array(wasmMemory.buffer);
const result = heap.subarray(...); // Still fails!

// CORRECT - re-acquire AND use slice()
wasmModule.inpaint(...);
const heap = new Uint8Array(wasmMemory.buffer); // Re-acquire
const result = heap.slice(ptr, ptr + len); // Creates independent copy
```

**Why `slice()` not `subarray()`**: `slice()` creates a new ArrayBuffer copy, while `subarray()` creates a view referencing the original buffer. If the original is detached, `subarray()` fails with "Cannot perform Construct on a detached ArrayBuffer".

### Image Size Limits

Recommended maximum: 800×800 pixels
- Larger images work but increase computation time
- Consider downscaling in production use

### Mask Format

- Single channel: 255 = inpaint this pixel, 0 = keep original
- JavaScript must extract alpha channel from Canvas RGBA data
- See `runInpaint()` in both index.html and inpaint.js for examples

## File Locations

- **Core algorithm**: `telea.zig` (single file, ~200 LOC)
- **Build script**: `build.zig` (custom system command approach)
- **Web demo**: `index.html` (complete standalone example)
- **Mini Program**: `miniprogram/pages/inpaint/*` (production-ready implementation)
- **WASM output**: `zig-out/lib/telea.wasm` (build artifact)
- **Mini Program WASM**: `miniprogram/wasm/telea.wasm` (must be manually copied after build)

## Algorithm Reference

Based on: Telea, A. (2004). "An Image Inpainting Technique Based on the Fast Marching Method". Journal of Graphics Tools, 9(1), 23-34.

Time complexity: O(N log N) where N = number of pixels to inpaint
