const std = @import("std");
const math = std.math;
const Order = math.Order;

// ----------------------------------------------------------------
// 核心数据结构
// ----------------------------------------------------------------

const INSIDE: u8 = 0; // 待修复区域 (Mask)
const BAND: u8 = 1;   // 边界区域
const KNOWN: u8 = 2;  // 已知区域

const INF: f32 = 1.0e6;

const Pixel = struct {
    x: i32,
    y: i32,
    t: f32, // 距离值
};

// 优先队列比较器 (最小堆：距离越小越优先)
fn comparePixels(context: void, a: Pixel, b: Pixel) Order {
    _ = context;
    if (a.t < b.t) return Order.lt;
    if (a.t > b.t) return Order.gt;
    return Order.eq;
}

// ----------------------------------------------------------------
// 算法实现
// ----------------------------------------------------------------

fn solveEikonal(x: i32, y: i32, width: i32, height: i32, flag_map: []u8, t_map: []f32) f32 {
    var min_t = INF;
    const dirs = [_][2]i32{ .{ 0, 1 }, .{ 0, -1 }, .{ 1, 0 }, .{ -1, 0 } };

    for (dirs) |d| {
        const nx = x + d[0];
        const ny = y + d[1];
        if (nx >= 0 and nx < width and ny >= 0 and ny < height) {
            const idx = @as(usize, @intCast(ny * width + nx));
            if (flag_map[idx] == KNOWN) {
                if (t_map[idx] < min_t) {
                    min_t = t_map[idx];
                }
            }
        }
    }

    if (min_t == INF) return INF;
    return min_t + 1.0; // 简化的一阶近似
}

fn inpaintPixel(x: i32, y: i32, width: i32, height: i32, radius: f32, img_data: [*]u8, flag_map: []u8) void {
    var sum_r: f32 = 0;
    var sum_g: f32 = 0;
    var sum_b: f32 = 0;
    var sum_a: f32 = 0;
    var sum_w: f32 = 0;

    const r_int = @as(i32, @intFromFloat(radius));
    
    // 遍历邻域
    var dy: i32 = -r_int;
    while (dy <= r_int) : (dy += 1) {
        var dx: i32 = -r_int;
        while (dx <= r_int) : (dx += 1) {
            const nx = x + dx;
            const ny = y + dy;

            if (nx < 0 or nx >= width or ny < 0 or ny >= height) continue;

            const n_idx = @as(usize, @intCast(ny * width + nx));
            if (flag_map[n_idx] != KNOWN) continue;

            // 计算权重 (距离反比)
            const dist = math.sqrt(@as(f32, @floatFromInt(dx * dx + dy * dy)));
            const w = 1.0 / (dist * dist + 1.0e-3);

            const pos = n_idx * 4;
            sum_r += @as(f32, @floatFromInt(img_data[pos + 0])) * w;
            sum_g += @as(f32, @floatFromInt(img_data[pos + 1])) * w;
            sum_b += @as(f32, @floatFromInt(img_data[pos + 2])) * w;
            sum_a += @as(f32, @floatFromInt(img_data[pos + 3])) * w;
            sum_w += w;
        }
    }

    if (sum_w > 0) {
        const idx = @as(usize, @intCast(y * width + x));
        const pos = idx * 4;
        img_data[pos + 0] = @as(u8, @intFromFloat(sum_r / sum_w));
        img_data[pos + 1] = @as(u8, @intFromFloat(sum_g / sum_w));
        img_data[pos + 2] = @as(u8, @intFromFloat(sum_b / sum_w));
        img_data[pos + 3] = @as(u8, @intFromFloat(sum_a / sum_w));
    }
}

// ----------------------------------------------------------------
// 导出函数 (WASM Interface)
// ----------------------------------------------------------------

// 1. 内存分配器 (供 JS 申请内存)
export fn alloc(len: usize) [*]u8 {
    const slice = std.heap.page_allocator.alloc(u8, len) catch @panic("OOM");
    return slice.ptr;
}

// 2. 内存释放器
export fn dealloc(ptr: [*]u8, len: usize) void {
    std.heap.page_allocator.free(ptr[0..len]);
}

// 3. 核心修复函数
export fn inpaint(width: i32, height: i32, img_ptr: [*]u8, mask_ptr: [*]u8, radius: f32) void {
    const size = @as(usize, @intCast(width * height));
    
    // 初始化 allocator
    var arena = std.heap.ArenaAllocator.init(std.heap.page_allocator);
    defer arena.deinit();
    const allocator = arena.allocator();

    // 申请辅助数组
    const flag_map = allocator.alloc(u8, size) catch @panic("OOM");
    const t_map = allocator.alloc(f32, size) catch @panic("OOM");
    
    // 将 Mask 转换为 flag_map
    for (0..size) |i| {
        if (mask_ptr[i] > 128) {
            flag_map[i] = INSIDE;
            t_map[i] = INF;
        } else {
            flag_map[i] = KNOWN;
            t_map[i] = 0.0;
        }
    }

    // 初始化优先队列
    var pq = std.PriorityQueue(Pixel, void, comparePixels).init(allocator, {});
    defer pq.deinit();

    // 寻找初始边界 (Band)
    var y: i32 = 0;
    while (y < height) : (y += 1) {
        var x: i32 = 0;
        while (x < width) : (x += 1) {
            const idx = @as(usize, @intCast(y * width + x));
            if (flag_map[idx] == INSIDE) {
                // 检查邻域是否有 KNOWN
                var is_boundary = false;
                const dirs = [_][2]i32{ .{ 0, 1 }, .{ 0, -1 }, .{ 1, 0 }, .{ -1, 0 } };
                for (dirs) |d| {
                    const nx = x + d[0];
                    const ny = y + d[1];
                    if (nx >= 0 and nx < width and ny >= 0 and ny < height) {
                        const n_idx = @as(usize, @intCast(ny * width + nx));
                        if (flag_map[n_idx] == KNOWN) {
                            is_boundary = true;
                            break;
                        }
                    }
                }

                if (is_boundary) {
                    flag_map[idx] = BAND;
                    t_map[idx] = solveEikonal(x, y, width, height, flag_map, t_map);
                    pq.add(.{ .x = x, .y = y, .t = t_map[idx] }) catch @panic("PQ Error");
                    inpaintPixel(x, y, width, height, radius, img_ptr, flag_map);
                }
            }
        }
    }

    // FMM 主循环
    while (pq.removeOrNull()) |p| {
        const idx = @as(usize, @intCast(p.y * width + p.x));
        
        // 标记为已知
        flag_map[idx] = KNOWN;

        // 向内传播
        const dirs = [_][2]i32{ .{ 0, 1 }, .{ 0, -1 }, .{ 1, 0 }, .{ -1, 0 } };
        for (dirs) |d| {
            const nx = p.x + d[0];
            const ny = p.y + d[1];

            if (nx >= 0 and nx < width and ny >= 0 and ny < height) {
                const n_idx = @as(usize, @intCast(ny * width + nx));
                if (flag_map[n_idx] == INSIDE) {
                    flag_map[n_idx] = BAND;
                    t_map[n_idx] = solveEikonal(nx, ny, width, height, flag_map, t_map);
                    inpaintPixel(nx, ny, width, height, radius, img_ptr, flag_map);
                    pq.add(.{ .x = nx, .y = ny, .t = t_map[n_idx] }) catch @panic("PQ Error");
                }
            }
        }
    }
}
