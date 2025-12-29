const std = @import("std");

// Telea 图像修复算法的 WebAssembly 构建脚本
//
// 使用方法:
//   zig build                           # Debug 模式构建
//   zig build -Doptimize=ReleaseSmall   # 发布模式构建（推荐，体积最小）
//   zig build -Doptimize=ReleaseFast    # 发布模式构建（性能优先）
//
// 构建产物:
//   zig-out/lib/telea.wasm              # 生成的 WebAssembly 库
//
// 导出函数:
//   - alloc(len: usize) -> [*]u8        # 分配内存
//   - dealloc(ptr: [*]u8, len: usize)   # 释放内存
//   - inpaint(width, height, img_ptr, mask_ptr, radius)  # 图像修复

pub fn build(b: *std.Build) void {
    // 设置优化模式，默认为 Debug
    const optimize = b.standardOptimizeOption(.{});

    // 获取 zig 编译器路径
    const zig_exe = b.graph.zig_exe;

    // 1. 创建输出目录
    const mkdir = b.addSystemCommand(&[_][]const u8{ "mkdir", "-p", "zig-out/lib" });

    // 2. 创建构建步骤，编译 WASM
    const build_wasm = b.addSystemCommand(&[_][]const u8{
        zig_exe,
        "build-exe",
        "telea.zig",
        "-target",
        "wasm32-freestanding",
        "-fno-entry",      // 禁用入口点（作为库使用）
        "-rdynamic",       // 导出所有 export 函数
        "-femit-bin=zig-out/lib/telea.wasm",
    });

    // 确保在构建前先创建目录
    build_wasm.step.dependOn(&mkdir.step);

    // 根据优化模式添加相应的编译参数
    switch (optimize) {
        .Debug => {},
        .ReleaseSafe, .ReleaseFast => {
            build_wasm.addArg("-O");
            build_wasm.addArg("ReleaseFast");
        },
        .ReleaseSmall => {
            build_wasm.addArg("-O");
            build_wasm.addArg("ReleaseSmall");
        },
    }

    // 设置工作目录为项目根目录
    build_wasm.setCwd(b.path("."));

    // 将构建步骤添加到默认安装步骤
    b.getInstallStep().dependOn(&build_wasm.step);
}
