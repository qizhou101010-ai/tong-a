# RK3588 RKNPU2 + RGA 零拷贝导读（面向 `rk3588-cpp-pipeline`）

> 任务单 B4（W4）· 对齐上游官方仓库实测头文件，不照抄博客二手结论。
> 本文是**源码与 API 调用链导读**，不是工程代码；所有函数签名、枚举值、标志位均以第 0 节所列版本为准。
> 凡是工程骨架尚未落地的采集项（如板上实测 FPS、P99），正文会明确标注“待 C5 落地”，不写成已有数据。

## 0. 对照版本与仓库状态（先读这节，再读 API）

| 项目 | 对照版本（2026-12-01 实测） | 说明 |
|---|---|---|
| `airockchip/rknn-toolkit2` | **v2.5.0**（Release，2026-10-20；上一版 v2.3.2，2025-04-09） | 头文件 `rknpu2/runtime/Linux/librknn_api/include/rknn_api.h`（815 行），本文全部 RKNPU2 签名、枚举、标志位均引自该文件 |
| `airockchip/rknn_model_zoo` | `main` 分支（2026-12-01） | C++ 示例底座：`examples/yolov5/cpp/rknpu2/yolov5.cc`（普通 `rknn_inputs_set` 路径）；RGA 头文件 `3rdparty/librga/include/im2d.h` → `im2d_buffer.h` / `im2d_single.h` |
| `qizhou101010-ai/rk3588-cpp-pipeline` | **仓库尚未创建**（2026-12-01 查为 404） | 按 AGENTS.md W4 排期，由 Antigravity 任务单 C5 在 Grok A4 合同回传后建库；本文先行写好，供 C5 落地骨架时直接对照 |
| 用户手头 RK3588 板子 | RKNN Runtime **2.3.2**、RKNPU 驱动 **0.8.5**（DeepCW-RK3588 现状，见 MEMORY） | **版本差警告**：本文按最新 v2.5.0 写 API，板上运行时的驱动/库仍是 2.3.2；C5 落地前必须先在板上核对 `rknn_query(RKNN_QUERY_SDK_VERSION)` 的 `api_version` / `drv_version`，确认板端支持本文用到的接口后再写代码——不要假设 v2.5.0 的新接口在 2.3.2 板子上一定存在 |

### 0.1 流水线全景：每个 API 坐在哪个位置

```
MPP 硬解 (NV12 DMA-Buf fd)
  │  imresize / imcvtcolor (RGA 硬件，零拷贝)
  ▼
RGA 输出 → DMA-Buf fd ── rknn_create_mem_from_fd ── rknn_set_io_mem (输入 tensor)
  │  rknn_mem_sync(TO_DEVICE)
  ▼
rknn_run (三核 NPU，frame_id 配对) ── rknn_outputs_get ── rknn_mem_sync(FROM_DEVICE)
  │
  ▼
CPU 后处理 (NMS / 跟踪 / OSD) → 保序输出 → RTSP 推流
```

- 解码、预处理、推理三段之间**不经过 CPU `memcpy`**：MPP 出来的 DMA-Buf fd 直接被 RGA 与 NPU 复用（第 3 节数拷贝）。
- 与 `02` 号项目（DPI 网关）的对应关系：这里的 **每 Worker 独立 `rknn_context`** = 02 里每 Worker 独占 `NdpiModule`；这里的 **DMA-Buf 池 + `rknn_tensor_mem` 生命期** = 02 里 `PacketSlot` 池 + `ndpi_flow_struct` 按需分配；这里的 **保序输出** = 02 里 SPSC + 滑窗聚合的“生产者侧定序”思想（第 7 节与 W4 Day 7 串联）。

---

## 1. `rknn_init` / `rknn_dup_context` / `rknn_destroy` 与三核绑定

### 1.1 `rknn_init`：一次建模，权重只加载一次

```c
int rknn_init(rknn_context* context, void* model, uint32_t size,
              uint32_t flag, rknn_init_extend* extend);
```

- `model` / `size`：`size > 0` 时 `model` 是模型内存指针；`size == 0` 时 `model` 是模型文件路径字符串。两种用法只能二选一，混用直接返回 `RKNN_ERR_MODEL_INVALID`（-6）。
- `flag`：见 1.4 标志位表；`0` 为默认（中优先级、同步模式、库内部分配内存）。
- `extend`：`rknn_init_extend*`，普通场景传 `NULL`。v2.5.0 的 `extend` 只承载加密模型密钥（`user_key`）、零拷贝模型缓冲（`model_buffer_fd` / `real_model_offset` / `real_model_size`），**没有 core_mask 字段**——核绑定不在 init 里做，见 1.3。
- 返回值：`RKNN_SUCC`（0）才算建好；其余见头文件错误码（-1 通用失败、-3 设备不可用、-4 内存分配失败、-5 参数非法、-6 模型非法、-7 context 非法、-10 设备不匹配、-13 目标平台不匹配）。

### 1.2 `rknn_dup_context`：权重共享，多线程的正确起点

```c
int rknn_dup_context(rknn_context* context_in, rknn_context* context_out);
```

- 语义：从已建好的父 context 复制出一个新 context，**新 context 与父 context 共享同一份模型权重，不再重复加载、解析模型文件**。这是官方推荐的多线程用法：主线程 `rknn_init` 一次，3 个 Worker 线程各 `dup` 一个 context。
- 与 `RKNN_FLAG_SHARE_WEIGHT_MEM`（0x20）的关系：该标志是在 `rknn_init` 时声明“与同结构网络共享权重”；`dup_context` 是更直接的共享方式——已有父 context 时优先用 `dup`，不要每个线程各自 `rknn_init`（每个 `init` 都重新加载一份权重，3 线程就是 3 份权重内存 + 3 倍启动时间）。
- `dup` 出的 context 是**独立的执行上下文**：各线程 `rknn_run` / `rknn_outputs_get` 互不干扰，不需要为每次推理加锁；但**同一个 context 不能两个线程同时用**（一个 context 同一时刻只能跑一帧），这是“每 Worker 独立 context”的硬性边界。
- 另两个共享类标志（了解即可，C5 落地时再核对板端支持）：`RKNN_FLAG_ENABLE_SRAM`（0x800，启用 SRAM 缓冲）与 `RKNN_FLAG_SHARE_SRAM`（0x1000，多 context 间共享 SRAM）。

### 1.3 三核绑定：`rknn_set_core_mask`（init 之后调）

```c
int rknn_set_core_mask(rknn_context context, rknn_core_mask core_mask);
int rknn_set_batch_core_num(rknn_context context, int core_num);  // 批处理核数，另议
```

| 掩码（v2.5.0 头文件原值） | 含义 |
|---|---|
| `RKNN_NPU_CORE_AUTO = 0` | 默认，驱动随机选核 |
| `RKNN_NPU_CORE_0 = 1` | 只跑 core 0 |
| `RKNN_NPU_CORE_1 = 2` | 只跑 core 1 |
| `RKNN_NPU_CORE_2 = 4` | 只跑 core 2 |
| `RKNN_NPU_CORE_0_1 = 0\|1` | core 0 + core 1 联合 |
| `RKNN_NPU_CORE_0_1_2` | 三核联合（大模型单帧加速用，不是三路并行） |
| `RKNN_NPU_CORE_ALL = 0xffff` | 驱动按平台自动选核 |

- **推荐绑定方式（03 项目）**：3 个 Worker 各 `dup` 一个 context，分别 `set_core_mask(RKNN_NPU_CORE_0 / _1 / _2)`——一核一路，互不抢核，延迟最可预测。`AUTO` 看似省事，实测会出现三路挤在同一核、另两核空闲的抖动，压测 FPS 上不去时先查这个。
- **不要混淆两种“多核”**：`CORE_0_1_2` 是把**一帧**拆到三核上跑（单帧延迟低，但一次只能跑一帧）；03 项目要的是**三帧并行**（三个 context 各绑一核），两者目标相反，面试与评审时说反了就是硬伤。
- 绑定时机：`dup` 完成之后、`rknn_run` 之前；每 context 只绑一次，不要每帧重复调。

### 1.4 `rknn_init` 标志位速查（v2.5.0，与零拷贝相关的高亮）

| 标志 | 值 | 用途 / 禁忌 |
|---|---|---|
| `RKNN_FLAG_PRIOR_HIGH / MEDIUM / LOW` | 0x0 / 0x1 / 0x2 | context 优先级；默认 HIGH（0） |
| `RKNN_FLAG_ASYNC_MASK` | 0x4 | 异步模式：`outputs_get` 直接取**上一帧**结果，单线程帧率上升但取不到当前帧；**多线程模式不要开**（头文件原话） |
| `RKNN_FLAG_COLLECT_PERF_MASK` | 0x8 | 开性能采集，`rknn_query(RKNN_QUERY_PERF_DETAIL)` 可取分层耗时，但会降帧率——压测轮与性能剖析轮分开 |
| `RKNN_FLAG_MEM_ALLOC_OUTSIDE` | 0x10 | 权重/内部/输入/输出内存全由外部（调用方）分配，配合 `rknn_set_weight_mem` / `rknn_set_internal_mem` 用 |
| `RKNN_FLAG_SHARE_WEIGHT_MEM` | 0x20 | 与同结构网络共享权重 |
| `RKNN_FLAG_FENCE_IN/OUT_OUTSIDE` | 0x40 / 0x80 | 外部传入 / 取出 fence fd（RGA ↔ NPU 跨硬件同步用，见 4.4） |
| `RKNN_FLAG_INTERNAL_ALLOC_OUTSIDE` | 0x200 | 内部内存外部化 |
| `RKNN_FLAG_DISABLE_FLUSH_INPUT_MEM_CACHE` | 0x4000 | 不刷输入缓存——**禁止与 `rknn_inputs_set` 联用**（头文件原话）；只在零拷贝路径且调用方自己保证 `mem_sync` 时用 |
| `RKNN_FLAG_DISABLE_FLUSH_OUTPUT_MEM_CACHE` | 0x8000 | 不刷输出缓存——**禁止与 `rknn_outputs_get` 联用**；且用 `output_mem->virt_addr` 前必须先 `rknn_mem_sync(FROM_DEVICE)`，否则读到脏缓存 |
| `RKNN_FLAG_MODEL_BUFFER_ZERO_COPY` | 0x10000 | 模型缓冲由 NPU 直接访问（配合 `rknn_init_extend.model_buffer_fd`） |

### 1.5 精确释放顺序（与 02 号 `NdpiModule` 同款 RAII 思想）

```
建：  rknn_init(父) → dup ×3 (worker 0/1/2) → set_core_mask(各核)
      → query IO attr → create_mem / set_io_mem (每 worker 的输入/输出 tensor mem)
用：  各 worker 只碰自己的 context + 自己的 tensor mem
拆：  ① 所有 worker 停跑、确认无在途推理 (rknn_wait / outputs_get 已返回)
      ② 每 worker：rknn_destroy_mem(输入/输出 tensor mem)
      ③ 每 worker：rknn_destroy(dup 出的 context)     ← 先拆子 context
      ④ rknn_destroy(父 context)                     ← 再拆父 context
      ⑤ 释放模型缓冲 (mmap / 文件映射)、close DMA-Buf fd
```

- **顺序铁律**：子 context 先于父 context 销毁——dup 共享父的权重，父先死则子持有的权重指针悬空，后续 `destroy` 即 UAF。对应 02 号的“`FlowTable` 析构先于 `NdpiModule` 退出”，同一条“被依赖者后死”规则。
- **tensor mem 先于 context 销毁**：`set_io_mem` 把 mem 绑到 context 上，context 先死而 mem 还挂着，等于 02 里“模块先退出、流还没释放”。
- **模型缓冲最后释放**：传给 `rknn_init` 的模型内存（或 `MODEL_BUFFER_ZERO_COPY` 的 fd）在 context 存续期内一直被库引用，提前 `free`/`munmap` 会导致后续推理段错误——见清单 L8。
- 最小 RAII 骨架（C5 落地时照此写，不要裸调 API）：

```cpp
// 每个 Worker 一个对象，析构顺序即释放顺序；禁止拷贝，只允许移动
class NpuWorker {
    rknn_context ctx_ = 0;                 // dup 出的 context（子）
    rknn_tensor_mem* in_mem_ = nullptr;    // rknn_create_mem / from_fd
    rknn_tensor_mem* out_mem_ = nullptr;
    // 构造：dup → set_core_mask → query attr → create_mem → set_io_mem
    // 析构：destroy_mem(out) → destroy_mem(in) → rknn_destroy(ctx_)
};
class NpuEngine {
    rknn_context parent_ = 0;              // rknn_init 唯一一次
    std::array<NpuWorker, 3> workers_;     // 声明顺序：workers_ 在 parent_ 之后
    // C++ 逆序析构：workers_（子 context）先析构，parent_ 最后析构
};
```

---

## 2. 查询接口：`rknn_query`（先问清，再开跑）

```c
int rknn_query(rknn_context context, rknn_query_cmd cmd, void* info, uint32_t size);
```

| 查询命令 | 用途 |
|---|---|
| `RKNN_QUERY_IN_OUT_NUM` | 输入/输出 tensor 个数（`rknn_input_output_num`） |
| `RKNN_QUERY_INPUT_ATTR` / `RKNN_QUERY_OUTPUT_ATTR` | 每个 tensor 的属性（`rknn_tensor_attr`：`index` 需先填、名字、维度 `dims[]`、`fmt` NHWC/NCHW、`type`、`qnt_type`、`zp`/`scale`、尺寸） |
| `RKNN_QUERY_PERF_DETAIL` | 分层性能报告（需 `COLLECT_PERF_MASK`，`perf_data` 字符串由库持有、调用方不要 free） |
| `RKNN_QUERY_PERF_RUN` | 上次推理真实耗时（`run_duration`，微秒） |
| `RKNN_QUERY_SDK_VERSION` | `api_version` 与 `drv_version` 字符串——C5 板上核对版本的唯一可信来源 |
| `RKNN_QUERY_MEM_SIZE` | `total_weight_size` / `total_internal_size` / `total_dma_allocated_size` / SRAM 余量——烤机前先算内存账 |

- 查 attr 的顺序：先 `IN_OUT_NUM`，再按 `index` 逐个查 attr；`index` 字段是入参，不填就查不到（头文件注释原话：`need set before call rknn_query`）。
- `RKNN_QUERY_PERF_DETAIL` 与 `RKNN_QUERY_PERF_RUN` 是两回事：前者是逐算子分层报告（调优用），后者是单次推理总耗时（压测用）。

---

## 3. 零拷贝路径：`rknn_create_mem` / `rknn_set_io_mem` / `rknn_mem_sync`

### 3.1 普通路径（model_zoo `yolov5.cc` 的写法，先看懂它）

```c
rknn_input inputs[n];  inputs[i] = {.index = i, .buf = cpu_ptr, .size = ..., .type = ..., .fmt = ...};
rknn_inputs_set(ctx, n, inputs);   // (a) 把 CPU 缓冲拷进 NPU 输入缓冲
rknn_run(ctx, nullptr);
rknn_output outputs[m];
rknn_outputs_get(ctx, m, outputs, NULL);  // (b) 把 NPU 输出拷回 CPU 缓冲（阻塞等推理完成）
rknn_outputs_release(ctx, m, outputs);    // (c) 释放 outputs_get 分配的缓冲（is_prealloc=FALSE 时必调）
```

- `rknn_outputs_release` 的头文件原话：调用后 `outputs[x].buf`（`is_prealloc = FALSE` 时）也被释放——**每帧漏调一次就漏一块输出缓冲**，烤机 RSS 缓慢上涨的头号嫌疑人（见清单 L5 与 W4 Day 6）。
- 普通路径还要加上 CPU 预处理：OpenCV `resize` + `cvtColor` 各自读写一遍图像缓冲，1080p 下这两步的 CPU 占用经常比推理本身还高——这是 03 案卷要求用 RGA 替换它们的直接原因。

### 3.2 零拷贝路径（四步，一次绑定、每帧只同步）

```c
// 建（每 worker 一次）：
rknn_tensor_mem* in_mem  = rknn_create_mem(ctx, in_size);            // 库内部分配 DMA 内存
// —— 或复用外部 DMA-Buf：rknn_create_mem_from_fd(ctx, fd, virt_addr, size, offset)
rknn_set_io_mem(ctx, in_mem, &in_attr);                               // 把 mem 绑为输入 tensor
rknn_tensor_mem* out_mem = rknn_create_mem(ctx, out_size);
rknn_set_io_mem(ctx, out_mem, &out_attr);                             // 绑为输出 tensor

// 用（每帧）：
memcpy(in_mem->virt_addr, frame, in_size);                            // 只剩这一次 CPU 写（RGA 直写时连这一次都没有）
rknn_mem_sync(ctx, in_mem, RKNN_MEMORY_SYNC_TO_DEVICE);              // CPU 写完 → 设备可读
rknn_run(ctx, &run_ext);                                             // run_ext.frame_id 出参记帧号
rknn_outputs_get(ctx, n, outputs, &out_ext);                         // out_ext.frame_id 与 run 的 frame_id 配对
rknn_mem_sync(ctx, out_mem, RKNN_MEMORY_SYNC_FROM_DEVICE);           // 设备写完 → CPU 可读
// …CPU 读 out_mem->virt_addr 做 NMS…
rknn_outputs_release(ctx, n, outputs);

// 拆（见 1.5）：rknn_destroy_mem(out) → destroy_mem(in) → rknn_destroy(ctx)
```

| 内存创建函数 | 内存谁分配 | 适用场景 |
|---|---|---|
| `rknn_create_mem(ctx, size)` | 库内部分配 | 最常用：输入/输出 tensor 缓冲 |
| `rknn_create_mem2(ctx, size, alloc_flags)` | 库内部分配 + 标志 | 需指定缓存属性时（`RKNN_FLAG_MEMORY_CACHEABLE` 默认、`NON_CACHEABLE`、`TRY_ALLOC_SRAM`、`RKNN_MEM_FLAG_ALLOC_NO_CONTEXT` 无 context 时用） |
| `rknn_create_mem_from_fd(ctx, fd, virt_addr, size, offset)` | 外部分配（DMA-Buf） | **RGA/MPP 的 DMA-Buf fd 直接复用为 tensor mem，零拷贝核心** |
| `rknn_create_mem_from_phys(ctx, phys_addr, virt_addr, size)` | 外部分配（物理地址） | 已有物理连续内存时 |
| `rknn_create_mem_from_mb_blk(ctx, mb_blk, offset)` | 外部分配（MPP mb_blk） | MPP 解码块直通时 |

- `rknn_tensor_mem` 结构体字段（v2.5.0）：`virt_addr`（CPU 虚拟地址）、`phys_addr`、`fd`（DMA-Buf fd）、`offset`、`size`、`flags`、`priv_data`。
- `rknn_destroy_mem(ctx, mem)` 的所有权规则由 `flags` 决定（头文件枚举原话）：`RKNN_TENSOR_MEMORY_FLAGS_ALLOC_INSIDE = 1` 时 `destroy_mem` 会 `free(mem)` 本身；`FROM_FD = 2` / `FROM_PHYS = 3` 同理——**调用方不要再手动 `free(mem)`**，否则 double-free；见清单 L3。

### 3.3 到底省掉了哪几次拷贝（逐项数，面试必答）

以 1080p NV12 → 640×640 RGB → YOLO 推理、单帧为例：

| # | 拷贝 | 普通路径 | 零拷贝路径 | 省没省 |
|---|---|---|---|---|
| 1 | MPP 解码输出 → CPU 预处理输入缓冲 | 有（`memcpy` 或 OpenCV 读） | 无：RGA 直接读 MPP 的 DMA-Buf fd | ✅ 省 |
| 2 | CPU `resize` / `cvtColor` 的中间读写 | 有（读一遍、写一遍，CPU 参与） | 无：RGA 硬件 `imresize` + `imcvtcolor`，数据不出 DMA-Buf | ✅ 省 |
| 3 | CPU 预处理结果 → NPU 输入缓冲（`rknn_inputs_set` 的内部拷贝） | 有 | 无：RGA 输出的 DMA-Buf fd 经 `create_mem_from_fd` 直接就是输入 tensor | ✅ 省 |
| 4 | NPU 输出 → CPU 后处理缓冲（`rknn_outputs_get` 的内部拷贝） | 有 | 无：输出 tensor 事先 `create_mem` + `set_io_mem` 绑好，CPU 直接读 `out_mem->virt_addr`（只需 `mem_sync`） | ✅ 省 |
| 5 | 帧在流水线级间传递时的队列拷贝 | 有（按值传图像缓冲时） | 无：各级只传 `fd` + 元数据（帧号、时间戳），缓冲本身不动 | ✅ 省（靠 SPSC 传 fd，不传像素） |

- 省掉的是 **4 次像素级拷贝 + 1 次级间拷贝**，不是“零拷贝 = 没有任何数据移动”：NPU 内部权重/中间 tensor 的搬运仍然存在，零拷贝省的是 **CPU 与 NPU/RGA 之间、流水线级之间**的重复搬运。
- 剩下的同步成本是 `rknn_mem_sync` 的 cache flush/invalidate（TO_DEVICE / FROM_DEVICE 各一次）——这是**缓存一致性操作**，不是 `memcpy`；量级上比整帧拷贝便宜一个数量级，但方向用反会读到脏数据（见 3.4 与清单 L6）。

### 3.4 `rknn_mem_sync` 方向表（方向错 = 静默读脏数据，不报错）

```c
int rknn_mem_sync(rknn_context context, rknn_tensor_mem* mem, rknn_mem_sync_mode mode);
// RKNN_MEMORY_SYNC_TO_DEVICE   = 0x1  // CPU 写完 → 设备读之前
// RKNN_MEMORY_SYNC_FROM_DEVICE = 0x2  // 设备写完 → CPU 读之前
// RKNN_MEMORY_SYNC_BIDIRECTIONAL = 0x1 | 0x2
```

| 场景 | 方向 | 漏调/调反的后果 |
|---|---|---|
| CPU 写完输入 tensor（`memcpy` 到 `in_mem->virt_addr`，或 RGA 写完后 CPU 要补写） | `TO_DEVICE` | NPU 读到缓存里还是旧数据，推理结果错但不报错 |
| RGA 写完输入 tensor（CPU 没碰过） | 不需要 CPU 侧 sync（RGA 与 NPU 都是设备侧；若 RGA 是异步 `sync=0`，等 fence 即可，见 4.4） | 误调无害但浪费一次 flush |
| NPU 写完输出 tensor，CPU 要读 `out_mem->virt_addr` 做 NMS | `FROM_DEVICE` | CPU 读到 stale 缓存，检出框是上一帧的 |
| 输出不给 CPU、直接给 RGA/GPU 继续用 | 不调（且可配 `RKNN_FLAG_DISABLE_FLUSH_OUTPUT_MEM_CACHE` 省掉库内 flush） | 误调只是浪费；但**开了该标志后又直接读 `virt_addr` 就是头文件明文禁止的行为** |

- 可缓存（cacheable）内存才需要 `mem_sync`；`NON_CACHEABLE` 内存不需要同步，但 CPU 访问慢——输入 tensor 每帧都要写时用 cacheable + 同步更划算，输出 tensor 若 CPU 每帧都读同样如此；C5 落地时按实测选。
- `RKNN_FLAG_DISABLE_FLUSH_INPUT_MEM_CACHE`（0x4000）与 `RKNN_FLAG_DISABLE_FLUSH_OUTPUT_MEM_CACHE`（0x8000）是“把同步责任完全交给调用方”的开关：开了就必须自己在正确位置调 `mem_sync`，且**禁止分别与 `inputs_set` / `outputs_get` 联用**（头文件原话，见 1.4）。

### 3.5 异步模式与 `frame_id` 配对（多线程不要开 ASYNC）

- `rknn_run_extend`：`frame_id`（出参，本次 run 的帧号）、`non_block`（0 阻塞 / 1 非阻塞）、`timeout_ms`（阻塞超时）、`fence_fd`（外部 fence）。
- `rknn_output_extend`：`frame_id`（出参，对应某次 `run` 的 `frame_id`）——`outputs_get` 拿到的结果属于哪一帧，**只看这个 `frame_id`，不看调用顺序**。
- `RKNN_FLAG_ASYNC_MASK`（0x4）：`outputs_get` 直接取**上一帧**结果，单线程帧率上升但取不到当前帧；头文件原话“多线程模式不需要开”。03 项目是多线程 + 保序输出，**不要开 ASYNC**，帧对齐靠 `frame_id` + 保序队列（W4 Day 3），不是靠异步标志。

---

## 4. RGA（`im2d` API）：硬件预处理与对齐、格式坑

头文件位置：`rknn_model_zoo/3rdparty/librga/include/im2d.h`（聚合头，实际声明在 `im2d_buffer.h` 与 `im2d_single.h`）。

### 4.1 包缓冲：`wrapbuffer_*` 与 `importbuffer_*` 是两套 API，别混用

```c
// 套 A：wrap（轻量包装，不产生新句柄；rga_buffer_t 是值类型，用完不用释放）
rga_buffer_t wrapbuffer_virtualaddr_t(void* vir_addr, int width, int height,
                                      int wstride, int hstride, int format);
rga_buffer_t wrapbuffer_fd_t(int fd, int width, int height,
                             int wstride, int hstride, int format);
// 宏简化版：wrapbuffer_virtualaddr(va, w, h, fmt[, wstride, hstride])
//           wrapbuffer_fd(fd, w, h, fmt[, wstride, hstride])
//           不传 wstride/hstride 时默认 wstride=width、hstride=height

// 套 B：import（产生 rga_buffer_handle_t 句柄，必须配对释放）
rga_buffer_handle_t importbuffer_fd(int fd, int width, int height, int format);
rga_buffer_handle_t importbuffer_virtualaddr(void* va, int width, int height, int format);
IM_STATUS releasebuffer_handle(rga_buffer_handle_t handle);   // 漏调即泄漏（清单 L7）
```

- 03 项目推荐**套 A（`wrapbuffer_fd`）**：MPP 解码出的 DMA-Buf fd 直接包成 `rga_buffer_t`，RGA 读完即走，不产生需要跟踪的句柄。
- 套 B 的 `importbuffer_*` 每次调用都向 RGA 驱动注册一个句柄，循环里每帧 import、不 `releasebuffer_handle`，句柄数随帧数线性增长——烤机 12 小时必爆。
- `wrapbuffer_*` 返回的 `rga_buffer_t` 本身不需要释放，但它**不拥有**底层的 fd/虚拟地址：RGA 异步（`sync=0`）时，调用方必须保证 fd/缓冲活到 RGA 做完（等 fence 或等同步返回），提前 `close(fd)` / 释放缓冲 = 踩内存（清单 L7）。

### 4.2 `imresize` / `imcvtcolor` 签名与默认值

```c
IM_STATUS imresize(const rga_buffer_t src, rga_buffer_t dst,
                   double fx = 0, double fy = 0,
                   int interpolation = 0 /* INTER_LINEAR 默认线性插值 */,
                   int sync = 1, int* release_fence_fd = NULL);
IM_STATUS imcvtcolor(rga_buffer_t src, rga_buffer_t dst,
                     int sfmt, int dfmt,
                     int mode = IM_COLOR_SPACE_DEFAULT,
                     int sync = 1, int* release_fence_fd = NULL);
```

- `imresize` 的缩放由 **目标 `dst` 的宽高**决定（`fx`/`fy` 为 0 时按 dst 尺寸缩放）；想保持长宽比要自己算 letterbox（目标尺寸内等比缩放 + 填充），直接 `imresize` 到 640×640 会把 16:9 拉成正方形——检测框纵横比全错，这是新手最常见的“精度掉点”假问题（实际是预处理错，不是量化错，见 W4 Day 5）。
- `imcvtcolor` 的 `sfmt` / `dfmt` 必须与 `src` / `dst` 包装时用的 `format` 一致；`sfmt` 写错不报错，只会出颜色错乱的图（BGR 当 RGB 用，红蓝通道互换，模型照样出框但置信度掉）。
- 返回值 `IM_STATUS`：0 成功，非 0 必须处理——RGA 超限（尺寸/缩放比超出硬件能力）返回错误，**不会静默裁剪**；忽略返回值等于把失败的帧当成功帧送进 NPU。

### 4.3 16 字节 stride 对齐（本项目铁律）

- `wstride` / `hstride` 是**像素单位**的步长：`wstride` = 每行像素数（含行尾填充），`hstride` = 总行数（含底部填充）。
- 规则：**字节步长 `wstride × 每像素字节数` 必须是 16 的倍数**。例如 RGB888（3 字节/像素）：`wstride` 取 16 的倍数不一定够，要看字节数——640 宽 RGB888：640×3 = 1920 字节，1920 / 16 = 120，整除，OK；641 宽则 1923 字节，需补到 1936（`wstride` 向上取整到满足字节对齐的像素数）。
- NV12（YUV420SP）：Y 平面按 `wstride`，UV 平面按 `wstride/2`；只对齐 Y 平面、忘了 UV 平面，UV 会错行，画面出现横纹。
- 违反对齐的后果：RGA 返回错误（好情况）或静默错行/花屏（坏情况）——与 02 号的“伪造短 `l3_total_len` 盲信”同类，都是“长度/步长参数错，硬件不帮你兜底”。
- 计算方式统一收敛到一个函数 `align_up(x, 16)`，不要在每个调用点手写取整；`wrapbuffer_*` 不传 `wstride` 时默认等于 `width`——宽不是 16 字节对齐时，**必须显式传对齐后的 `wstride`**，不能依赖默认值。

### 4.4 格式坑与同步坑（四条）

1. **NV12 vs YV12 vs I420**：三者都是 YUV420，但 UV 排列不同（NV12 是 UV 交错、YV12/I420 是 U/V 分离平面）；MPP 解码出的是 NV12，`wrapbuffer_fd` 的 `format` 必须填 NV12 对应的枚举，填成 I420 会导致 UV 平面解析错位。
2. **RGB 与 BGR**：OpenCV 默认 BGR，模型训练常用 RGB；`imcvtcolor` 的 `sfmt`/`dfmt` 写反，画面红蓝互换，模型 mAP 掉点但不报错——排查重心先看预处理颜色顺序，再怀疑量化（W4 Day 5 Q3）。
3. **letterbox vs 拉伸**：`imresize` 到正方形是拉伸；等比缩放 + 灰边填充才是 letterbox；两者检测框反算回原图的公式不同，混用则框位置系统性偏移。
4. **异步与 fence**：`sync=0` 时 `imresize`/`imcvtcolor` 立即返回，RGA 在后台做；`release_fence_fd` 出参是 fence fd，调用方必须 `wait` 该 fence（或传给 NPU 的 `fence_fd` 做跨硬件同步，配合 `RKNN_FLAG_FENCE_IN_OUTSIDE`）后再让 NPU 读这块缓冲；不等 fence 就 `rknn_run`，NPU 读到的是还没写完的半帧。fence fd 用完要 `close`，否则 fd 泄漏（清单 L7 的一部分）。

---

## 5. DMA-Buf / RKNN 内存 8 条典型泄漏与踩内存清单

> 风格与 `docs/02-pcapplusplus-ndpi-guide.md` 第 3.6 节的 8 个 nDPI 泄漏点一致：每条 = 现象 → 原因 → 修复 → 检测手段。
> C5 落地时把 L1–L8 逐条写成单测/烤机检查项，ASAN 抓不到 DMA-Buf 泄漏（那是驱动侧 fd，不是堆内存），要靠 `/proc/<pid>/fd` 计数与 RSS 曲线。

| # | 泄漏 / 踩内存点 | 现象 | 原因 | 修复 | 检测 |
|---|---|---|---|---|---|
| L1 | `rknn_init` 成功后任何失败路径漏 `rknn_destroy` | 进程退出前 NPU 驱动残留 context，板上后续推理报设备忙 | 提前 `return` 时只释放了模型缓冲，忘了 `destroy` | RAII：`NpuEngine` 析构必调 `destroy`；`init` 成功即交接给 RAII 对象，裸指针不跨函数 | 板上 `dmesg` / 驱动节点残留；重跑进程报 `RKNN_ERR_DEVICE_UNAVAILABLE` |
| L2 | `dup` 出的 context 漏 `destroy`，或父 context 先于子 context 销毁 | 每路 Worker 泄漏一份 context；父先死时子 `destroy` 段错误（UAF，共享权重已释放） | `dup` 数量与 `destroy` 数量没配对；销毁顺序写反 | 每 `dup` 配一次 `destroy`；按 1.5 顺序：子先死、父后死；用 `NpuEngine` 的声明顺序（workers 在 parent 之后）靠 C++ 逆序析构保证 | 统计 `init`/`dup`/`destroy` 调用次数三者相等；TSan + 退出时 ASAN |
| L3 | `rknn_create_mem` / `from_fd` 的 mem 漏 `rknn_destroy_mem`，或手动 `free(mem)` 后又调 `destroy_mem` | 每帧/每路泄漏 tensor 缓冲；或 double-free 崩溃 | 不知道 `destroy_mem` 是否 `free(mem)` 本身 | 只看 `flags`：`ALLOC_INSIDE`/`FROM_FD`/`FROM_PHYS` 时 `destroy_mem` 会 `free(mem)`，调用方**不要再手动 free**；`destroy_mem` 必须调 | `RKNN_QUERY_MEM_SIZE` 的 `total_dma_allocated_size` 随时间上涨即漏 |
| L4 | `create_mem_from_fd` 的 DMA-Buf fd 提前 `close`，或 `destroy_mem` 后不 `close` | 前者：NPU 还在用的 DMA-Buf 被释放，推理随机崩溃；后者：fd 数随帧数上涨 | 误以为 `destroy_mem` 会 `close(fd)`（它不会）或以为 fd 可以随用随关 | 顺序：`destroy_mem` → 再 `close(fd)`；fd 的生命期覆盖整个 tensor mem 生命期 | `/proc/<pid>/fd` 计数随帧数上涨即漏；`ls -l /proc/<pid>/fd` 看 `dmabuf` |
| L5 | 每帧漏 `rknn_outputs_release` | RSS 每帧涨一块输出缓冲，烤机几小时 OOM | `outputs_get` 后只读结果忘了释放；误以为 `set_io_mem` 绑定的输出不需要 release | `outputs_get` 与 `outputs_release` 写成固定配对（同一函数内成对出现）；`is_prealloc=FALSE` 时必调 | RSS 曲线斜率 > 0 且与帧数成正比；`RKNN_QUERY_MEM_SIZE` 对照 |
| L6 | `rknn_mem_sync` 方向用反或漏调 | 推理结果错（上一帧的框）、时好时坏，不报错 | CPU 写输入后没 `TO_DEVICE`；CPU 读输出前没 `FROM_DEVICE`；开了 `DISABLE_FLUSH_*` 标志后又直接读 `virt_addr` | 按 3.4 方向表：写输入→`TO_DEVICE`，读输出→`FROM_DEVICE`；`DISABLE_FLUSH_*` 与 `inputs_set`/`outputs_get` 禁联用（头文件原话） | 帧号错位复现：固定输入帧，对比有/无 `mem_sync` 的输出是否一致 |
| L7 | RGA `importbuffer_*` 句柄漏 `releasebuffer_handle`；异步 RGA 缓冲提前释放；fence fd 漏 `close` | 句柄/fd 数随帧数上涨；`sync=0` 时 RGA 写一半缓冲被释放，花屏/段错误 | 句柄与缓冲的生命期没人管；fence 当成一次性值 | `importbuffer` 与 `releasebuffer_handle` 成对；优先用 `wrapbuffer_fd`（无句柄）；异步时等 fence 再释放缓冲，fence 用完 `close` | `/proc/<pid>/fd` 计数；RGA 驱动句柄计数；烤机 12h fd 数不涨 |
| L8 | 模型缓冲（传给 `rknn_init` 的指针 / `MODEL_BUFFER_ZERO_COPY` 的 fd）生命期短于 context；在途推理的 tensor mem 被复用/释放 | 推理中段错误；换模型后旧 context 偶发崩溃 | `init` 后立即 `free`/`munmap` 模型文件；帧缓冲池复用时没等 NPU 做完 | 模型缓冲与 context 同生同灭（放进 `NpuEngine` 同一个对象里）；帧缓冲复用前确认 `outputs_get` 已返回（`frame_id` 配对） | ASAN 堆 UAF；板上复现：短生命期模型缓冲 + 连续推理即崩 |

---

## 6. 给 C5 的落地检查清单（骨架合入即逐项打勾）

1. **版本核对先行**：板上跑 `rknn_query(RKNN_QUERY_SDK_VERSION)`，记录 `api_version` / `drv_version`；若板端是 2.3.2，先确认 v2.5.0 新增接口（`create_mem2` 等）在板端是否存在，不存在则降级到 2.3.2 已验证的接口子集，**不要在板上编译时才发现符号缺失**。
2. **Mock/真机双后端**：x86_64 Ubuntu 下用 Mock 后端（桩 `rknn_*`，只验证流水线、保序队列、零拷贝池契约）跑 ASAN/TSan；ARM64 交叉编译 + 真机跑 RKNPU2/RGA——与 02 号三轨 CI（ASAN+UBSAN / TSan / ARM64 交叉 + QEMU）同款结构。
3. **RAII 先行**：`NpuEngine` / `NpuWorker` / `DmaBufPool` 三个 RAII 类先写，裸 `rknn_*` 调用不许出现在业务代码里；L1–L8 每条对应一个单测（建/拆配对计数、`fd` 计数、`total_dma_allocated_size` 前后对比）。
4. **帧号贯穿全程**：`frame_id` 从 MPP 解码开始编号，经 RGA、NPU（`run_ext.frame_id` ↔ `out_ext.frame_id`）、后处理、保序输出全程携带；保序队列按 `frame_id` 排序输出，乱序帧不直接丢，先看 W4 Day 3 的滑窗策略。
5. **基线先测再优化**：先用 model_zoo `yolov5.cc` 的普通路径（`inputs_set` + CPU 预处理）在板上跑通，记录基线 FPS/CPU 占用；再切零拷贝 + RGA，对比表格按 03 案卷验收标准出（FPS、单帧延迟、CPU 占用、内存占用四列）。

---

## 交接记录

- **2026-12-01 | Muse（舟州）**：新建本文档，完成 AGENTS.md W4 排期「Muse 任务单 B4」第 1 项。内容：对齐瑞芯微官方 `airockchip/rknn-toolkit2` **v2.5.0**（2026-10-20 发布，头文件 `rknn_api.h` 815 行实测）与 `airockchip/rknn_model_zoo` `main` 分支（`yolov5.cc` 普通路径 + `3rdparty/librga` `im2d` 头文件实测），覆盖 `rknn_init` / `rknn_dup_context`（权重共享）/ 三核 `RKNN_NPU_CORE_0/1/2` 绑定与精确释放顺序、零拷贝四步（`rknn_create_mem` / `from_fd` / `rknn_set_io_mem` / `rknn_mem_sync`）与普通 `rknn_inputs_set` 的 5 项拷贝对照、RGA `wrapbuffer_fd` / `wrapbuffer_virtualaddr` / `imresize` / `imcvtcolor` 与 16 字节 stride 对齐及 4 条格式坑、DMA-Buf / RKNN 内存 L1–L8 泄漏与踩内存清单。已注明：`rk3588-cpp-pipeline` 仓库截至 2026-12-01 尚未创建（C5 待建库），且用户板上运行环境仍为 RKNN Runtime 2.3.2 / 驱动 0.8.5，C5 落地前须先在板上核对 `RKNN_QUERY_SDK_VERSION`。下一棒：**Antigravity 按任务单 C5（待 Grok A4 合同回传）建库落地 03 号工程骨架与 Mock/真机双后端；Grok 按任务单 A4 开 03 号 5 条「先写先炸」实现合同**。
