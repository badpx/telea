# Telea WebAssembly 图像修复库

基于 **Telea 算法**（Fast Marching Method）的高性能图像修复库，使用 Zig 编译为 WebAssembly，可在 Web 浏览器和微信小程序中运行。

## ✨ 功能特性

- 🚀 **高性能**：使用 Zig 编译的 WebAssembly，性能优于纯 JavaScript 实现
- 🎨 **智能修复**：基于 Fast Marching Method (FMM) 的 Telea 图像修复算法
- 🌐 **跨平台**：支持现代浏览器和微信小程序
- 📦 **轻量级**：编译后的 WASM 文件仅 4.4KB（ReleaseSmall 模式）
- 🔧 **易集成**：提供简洁的 API，易于集成到现有项目

## 🛠 技术栈

- **核心语言**：Zig 0.15.2
- **编译目标**：WebAssembly (wasm32-freestanding)
- **算法实现**：Telea Inpainting Algorithm (FMM)
- **构建工具**：Zig Build System

## 📁 项目结构

```
Telea/
├── telea.zig                    # 核心算法实现
├── build.zig                    # Zig 构建脚本
├── index.html                   # Web 演示页面
├── zig-out/
│   └── lib/
│       └── telea.wasm           # 编译后的 WASM 文件
└── miniprogram/                 # 微信小程序示例
    ├── app.js
    ├── app.json
    ├── wasm/
    │   └── telea.wasm
    └── pages/
        └── inpaint/
            ├── inpaint.js       # 页面逻辑（新 Canvas 2D API）
            ├── inpaint.wxml     # 页面结构
            ├── inpaint.wxss     # 页面样式
            └── inpaint.json
```

## 🚀 快速开始

### 环境要求

- [Zig](https://ziglang.org/download/) >= 0.15.0
- 现代浏览器（支持 WebAssembly）
- 微信开发者工具（小程序开发）

### 构建 WASM

```bash
# Debug 模式（开发调试）
zig build

# Release 模式（生产环境推荐）
zig build -Doptimize=ReleaseSmall

# 快速模式（性能优先）
zig build -Doptimize=ReleaseFast
```

构建产物位于：`zig-out/lib/telea.wasm`

## 🌐 Web 集成

### 1. 引入 WASM 文件

将 `zig-out/lib/telea.wasm` 复制到你的 Web 项目中。

### 2. 加载 WASM 模块

```javascript
let wasmModule = null;
let wasmMemory = null;

async function loadWasm() {
  const response = await fetch('zig-out/lib/telea.wasm');
  const buffer = await response.arrayBuffer();

  const { instance } = await WebAssembly.instantiate(buffer, {
    env: {} // Zig freestanding 不需要 imports
  });

  wasmModule = instance.exports;
  wasmMemory = instance.exports.memory;

  console.log('WASM 加载成功');
}

loadWasm();
```

### 3. 调用修复函数

```javascript
function inpaintImage(imageData, maskData, radius = 5.0) {
  const width = imageData.width;
  const height = imageData.height;
  const numPixels = width * height;

  // 1. 分配 WASM 内存
  const imgPtr = wasmModule.alloc(numPixels * 4);  // RGBA
  const maskPtr = wasmModule.alloc(numPixels);     // 单通道

  // 2. 拷贝数据到 WASM
  const wasmHeap = new Uint8Array(wasmMemory.buffer);
  wasmHeap.set(new Uint8Array(imageData.data), imgPtr);
  wasmHeap.set(maskData, maskPtr);

  // 3. 执行修复算法
  wasmModule.inpaint(width, height, imgPtr, maskPtr, radius);

  // 4. 读取结果
  const resultHeap = new Uint8Array(wasmMemory.buffer);
  const resultBytes = resultHeap.slice(imgPtr, imgPtr + numPixels * 4);
  const result = new ImageData(
    new Uint8ClampedArray(resultBytes),
    width,
    height
  );

  // 5. 释放内存
  wasmModule.dealloc(imgPtr, numPixels * 4);
  wasmModule.dealloc(maskPtr, numPixels);

  return result;
}
```

### 4. 完整示例

参考 `index.html` 获取完整的 Web 集成示例。

启动本地服务器测试：

```bash
# Python 3
python3 -m http.server 8000

# Node.js
npx serve

# 访问 http://localhost:8000
```

## 📱 微信小程序集成

### 1. 准备 WASM 文件

```bash
# 构建 WASM
zig build -Doptimize=ReleaseSmall

# 复制到小程序目录
cp zig-out/lib/telea.wasm miniprogram/wasm/telea.wasm
```

### 2. 加载 WASM（使用新 Canvas 2D API）

```javascript
// pages/inpaint/inpaint.js
async loadWasm() {
  try {
    const result = await new Promise((resolve, reject) => {
      wx.request({
        url: '/wasm/telea.wasm',
        responseType: 'arraybuffer',
        success: (res) => resolve(res.data),
        fail: reject
      })
    });

    const { instance } = await WebAssembly.instantiate(result, {
      env: {}
    });

    this.setData({
      wasmModule: instance.exports,
      wasmMemory: instance.exports.memory
    });
  } catch (err) {
    console.error('WASM 加载失败:', err);
  }
}
```

### 3. 获取 Canvas 2D 上下文

```javascript
async getCanvasContext(selector) {
  return new Promise((resolve) => {
    const query = wx.createSelectorQuery().in(this);
    query
      .select(`#${selector}`)
      .fields({ node: true, size: true })
      .exec((res) => {
        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');

        // 处理设备像素比
        const dpr = wx.getSystemInfoSync().pixelRatio;
        canvas.width = res[0].width * dpr;
        canvas.height = res[0].height * dpr;
        ctx.scale(dpr, dpr);

        resolve({ canvas, ctx, width: canvas.width, height: canvas.height });
      });
  });
}
```

### 4. WXML 模板

```xml
<canvas
  type="2d"
  id="imgCanvas"
  class="canvas"
  style="width: {{canvasWidth}}px; height: {{canvasHeight}}px;"
/>
```

### 5. 完整示例

参考 `miniprogram/` 目录获取完整的小程序集成示例。

**要求**：
- 微信小程序基础库版本 >= 2.9.0
- 使用新版 Canvas 2D API

## 📖 API 文档

### WASM 导出函数

#### `alloc(len: usize) -> [*]u8`

分配指定长度的内存。

**参数**：
- `len`: 要分配的字节数

**返回**：
- 内存指针

**示例**：
```javascript
const ptr = wasmModule.alloc(1024); // 分配 1KB
```

---

#### `dealloc(ptr: [*]u8, len: usize)`

释放之前分配的内存。

**参数**：
- `ptr`: 内存指针
- `len`: 内存长度（必须与 alloc 时相同）

**示例**：
```javascript
wasmModule.dealloc(ptr, 1024);
```

---

#### `inpaint(width: i32, height: i32, img_ptr: [*]u8, mask_ptr: [*]u8, radius: f32)`

执行图像修复算法。

**参数**：
- `width`: 图像宽度（像素）
- `height`: 图像高度（像素）
- `img_ptr`: 图像数据指针（RGBA 格式，4 字节/像素）
- `mask_ptr`: 蒙版数据指针（单通道，1 字节/像素，255=需修复，0=保持）
- `radius`: 修复半径（推荐值：3.0 - 10.0）

**说明**：
- 函数会就地修改 `img_ptr` 指向的图像数据
- Mask 中值为 255 的区域将被修复
- `radius` 越大，修复范围越广，但计算时间越长

**示例**：
```javascript
wasmModule.inpaint(800, 600, imgPtr, maskPtr, 5.0);
```

## ⚡ 性能优化

### 1. 使用 ReleaseSmall 模式

```bash
zig build -Doptimize=ReleaseSmall
```

- 体积最小：4.4KB
- 适合网络传输

### 2. 使用 ReleaseFast 模式

```bash
zig build -Doptimize=ReleaseFast
```

- 性能最优
- 体积稍大

### 3. 图像尺寸限制

建议将图像限制在 800×800 以内，避免计算时间过长：

```javascript
const maxDim = 800;
if (width > maxDim || height > maxDim) {
  const scale = maxDim / Math.max(width, height);
  width = Math.floor(width * scale);
  height = Math.floor(height * scale);
}
```

### 4. 内存管理

始终记得释放 WASM 内存，避免内存泄漏：

```javascript
try {
  const ptr = wasmModule.alloc(size);
  // ... 使用内存 ...
} finally {
  wasmModule.dealloc(ptr, size); // 确保释放
}
```

## 🎯 算法原理

本项目实现了 **Alexandru Telea** 在 2004 年提出的快速修复算法：

> Telea, A. (2004). "An Image Inpainting Technique Based on the Fast Marching Method".
> Journal of Graphics Tools, 9(1), 23-34.

### 核心思想

1. **Fast Marching Method (FMM)**：
   - 使用优先队列从已知区域向待修复区域传播
   - 根据距离场 (Distance Field) 确定修复顺序

2. **像素值估计**：
   - 基于邻域加权平均
   - 权重与距离成反比

3. **时间复杂度**：O(N log N)，其中 N 为图像像素数

## 🔧 常见问题

### Q1: WASM 加载失败？

**A**: 确保：
1. 已运行 `zig build` 构建 WASM
2. 使用 HTTP 服务器访问（不能直接打开 file:// 协议）
3. 检查浏览器控制台的错误信息

### Q2: 修复效果不理想？

**A**: 尝试调整参数：
- 增大 `radius` 参数（5.0 → 10.0）
- 确保 Mask 正确标记了需要修复的区域
- 对于大面积修复，可能需要多次迭代

### Q3: 微信小程序中 Canvas 显示异常？

**A**: 确保：
1. 使用新版 Canvas 2D API (`type="2d"`)
2. 正确处理设备像素比（DPR）
3. 基础库版本 >= 2.9.0

### Q4: 内存溢出？

**A**:
1. 限制图像尺寸（推荐 ≤ 800×800）
2. 及时调用 `dealloc` 释放内存
3. 避免同时处理多张大图

## 📄 许可证

MIT License

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

## 📚 参考资料

- [Zig Language](https://ziglang.org/)
- [WebAssembly](https://webassembly.org/)
- [Telea Inpainting Algorithm](https://doi.org/10.1080/10867651.2004.10487596)
- [微信小程序 Canvas 2D](https://developers.weixin.qq.com/miniprogram/dev/component/canvas.html)

## 🔗 相关链接

- [Zig 文档](https://ziglang.org/documentation/master/)
- [WebAssembly MDN](https://developer.mozilla.org/en-US/docs/WebAssembly)
- [微信小程序开发文档](https://developers.weixin.qq.com/miniprogram/dev/framework/)

---

**Made with ❤️ using Zig and WebAssembly**
