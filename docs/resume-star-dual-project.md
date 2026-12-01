# NetGuard 双星组合：简历 STAR 成品与投递策略

> **数据锚点**：全部量化数字均来自 2026-12-01 本地 Linux x86_64 实机压测（Ubuntu 22.04.5 LTS，Linux `5.15.0-194-generic`，`g++ 11.4.0`，VMware Workstation 17 VT-x 10 vCPU / 7.8 GiB RAM，Intel i7-13650HX 开启硬件 `vPMC`）及 GitHub Actions Ubuntu 24.04 三轨 CI 实测。
> **口径铁律**：绝不虚标实体 RK3588 开发板、绝不把 `path=lo` 冒烟当 `veth` 排名、绝不把合成可控降噪数据混写成 UNB 公开数据集成绩。

---

## 一、中文一页简历成品（直接复制使用）

### 项目一：NetGuard-DPI — Linux C++17 多线程深度包检测（DPI）与异常流量防护引擎（数据面）
- **仓库**：`github.com/qizhou101010-ai/netguard-dpi` ｜ **技术栈**：C++17 / Linux / PcapPlusPlus v24.09 / nDPI 4.14 / 无锁 SPSC / 侵入式时间轮 / SipHash-2-4 / ASAN & TSan / `perf` / ARM64 (`aarch64`) 交叉编译
- **背景与目标（S/T）**：针对传统单线程/全局锁 DPI 引擎在伪造源 SYN 洪泛、IP 分片绕过与高频日志风暴下易爆内存和丢包的问题，独立设计并实现一套面向离线高速回放与安全核验的多线程 DPI 引擎，与配套控制面 `netguard-ctl` 共享底层无锁队列与时间轮契约。
- **核心架构与工程实现（A）**：
  1. **零拷贝偏移解包与无锁分片流水线**：采用单 Reader + 定容 `PacketSlot` 对象池 + 64B 缓存行对齐 `acquire/release` 双 SPSC 队列架构；在 Reader 侧完成 Ethernet/802.1Q/QinQ/MPLS/PPPoE 零堆偏移剥离、带四项硬顶的 IPv4/IPv6（RFC 5722）分片重组及 ICMP 差错内层五元组只查路由，再以进程随机种子 **SipHash-2-4** 按对称五元组稳定分片至各 Worker 单线程独占流表，彻底消除热路径跨线程锁与 HashDoS 退化。
  2. **抗攻击分池流表与注入时钟时间轮**：将流表拆分为 `embryonic` / `established` / `udp` / `tunnel` 独立定容池并叠加 `/24`（IPv6 `/48`）半连接限额与 `TIME_WAIT` 隔离；引入侵入式 O(1) 升序早停时间轮与 60s 未来时间戳跳变钳制防线，`Established` 遇 `RST` 即刻回池，杜绝慢老化与池耗尽。
  3. **深度协议识别与零堆分配异常检测**：每 Worker 独占固定版 **`nDPI 4.14`** 实例（`flow_struct` 1176B 仅对带载荷流延迟分配、分类完成或 `<=16` 包立即 `ndpi_free_flow` 切快路径，SYN 洪泛 0 次 nDPI 分配）；手写预分配开放寻址 `FixedHashTable` 实现 SYN Flood、抗压缩指针环/23B 切片累计/应答高熵 DNS 隧道与纵横/隐蔽（FIN/NULL/XMAS）端口扫描检测，生产者侧滑窗聚合后经独立 SPSC 异步落盘 JSONL。
- **量化结果与验证（R）**：
  - **百万包实机吞吐与零丢包**：Release 模式 100 万包回放下，4 Worker 开启 `nDPI 4.14` 将单核 `1.19%–2.33%` 队满丢包降至 **0.000% 丢包**，热缓存实测 **`2.78 Mpps`（`1.65 Gbps`）**、**P99 = `1 µs`**、峰值 RSS **`122.8 MiB`**；硬件 `perf` 实测 **IPC = `2.30`**，并通过火焰图精准定位到单 Reader 场景下空闲 Worker `39.39%` 采样耗在 `AlertAggregator::flush_expired` 轮询（实际流表 + nDPI 仅占 `8.66%`）。
  - **降噪与洁净度门禁**：可控带标签对照测试中，启用 `--dns-allowlist`（CDN 白名单）与 `--syn-trusted-net`（NAT 出口 `/24` 策略）后，三类规则 Recall 均保持 **100%**，DNS 误报 `8→0`、SYN 误报 `1→0`（Precision 升至 **100%**）；**100 万包全量回放 + 52/52 单测** 在 ASAN+UBSAN 与 TSan 下均 **0 泄漏、0 越界、0 数据竞争**，并通过 `aarch64` 静态交叉编译 + `qemu-aarch64` 50 万条 SPSC 弱内存序零乱序验证。

---

### 项目二：NetGuard-Ctl — 纯 Linux C++17 多 Reactor 高并发网络框架与安全控制面网关（控制面）
- **仓库**：`github.com/qizhou101010-ai/netguard-ctl` ｜ **技术栈**：C++17 / Linux 原生 `epoll` ET / `eventfd` / `timerfd` / `accept4` / `readv` / `sendmsg` / 双 `netns` + `veth` / `HdrHistogram` / ASAN & TSan / `perf`
- **背景与目标（S/T）**：零第三方网络库，基于原生 Linux 系统调用从零打造 One-Loop-Per-Thread 多 Reactor 网络框架，作为 `netguard-dpi` 的配套安全控制面网关，在同一端口承载内部二进制告警灌入与外部 HTTP/1.1 管理查询，并解决回调自毁 UAF、慢客户端 OOM、短连接服务端 `TIME_WAIT` 堆积与跨核写锁争用问题。
- **核心架构与工程实现（A）**：
  1. **多 Reactor 公平调度与生命周期安全**：设计 Main Reactor（`accept4` ET + `EMFILE` 退避恢复）+ 多 Sub-Reactor（6 步 `epoll` ET + `pending_ready_` 64KiB 量子读写防大流饿死，`eventfd`/`timerfd` 水平触发）；通过 `TcpConnection` 私有构造 + `Channel::tie(weak_ptr)` + `removed_` 独立标志解决对端半关闭排空与回调内关闭连接导致的 UAF，跨线程操作均按值捕获 `shared_from_this()`。
  2. **双协议状态机与抗慢速攻击防护**：单端口首 4 字节锁定协议（自定义 12B 定长头 `NG01` 二进制 RPC ≤256KiB 与手写增量 HTTP/1.1 Keep-Alive 状态机 + 16/8 流水线背压）；构建输出缓冲水位滞回 `[L, H]` 与硬顶 `C` 零分配拒收防慢客户端 OOM，结合 `timerfd` 单线程侵入式双时间轮（空闲 + 组包截止）拦截 Slowloris 攻击。
  3. **去锁分片环与无锁异步日志**：针对 `POST /api/v1/allowlist`、二进制 `type=3` 告警与 `GET /api/v1/alerts` 的共享锁瓶颈，设计每 I/O 线程独占的缓存行对齐预分配定容环 `ShardedFixedRing`（热路径 O(1) `memcpy` 零堆分配、快照排序与 JSON 拼接全移至锁外）；复用 `netguard-dpi` 同款 `SpscQueue` 实现每 Reactor 独立无锁异步日志与 6 步有序停机排空。
- **量化结果与验证（R）**：
  - **双 `netns` + `veth` 公平实机压测（10s 预热 + 30s 测量，11/11 全部 `VALID`，0 报错、`high_water = 0`）**：
    - 1000 并发 128B HTTP Keep-Alive 从单核 `R1` **`137.2k QPS`** 扩展至 4 I/O 核 `RN` **`788.3k QPS`（5.74×，40s 累计 3,194 万请求 0 错）**；`mpstat` 验证服务端 I/O 核 `99.8%` 满载、客户端 4 核 `72.8%–76.6% < 80%`，减一核抽测 `RN→RN-1` 实降 **`-55.3%`**（4KiB 实降 **`-30.5%`**）。
    - 1000 并发 `NG01` 二进制 RPC 达 **`727.0k QPS`**；4KiB `POST /api/v1/allowlist` 写分片定容环达 **`352.0k QPS`（~1.44 GB/s，40MiB 热路径写入实测 VmRSS 增量 `< 1 MiB`）**。
    - 异步日志对比：tmpfs 下 `Lasync` 达 **`599.8k QPS`**（较 `Lsync` `477.0k` 提升 **+25.7%**，保留 `L0` 吞吐 **90.6%**，30s 精确落盘 **2,318 万条 0 丢条**）；真实 ext4 磁盘下 `Lasync` 较 `Lsync` 提升 **+23.6%**（`504.8k` vs `408.5k QPS`，761 万条 0 丢条）。
    - 短连接抗 `TIME_WAIT`：4 客户端 IP + 客户端主动关闭 + `tcp_tw_reuse=0` 下，内核 `ss` 实测服务端 **`TIME_WAIT = 0`**（客户端 `32,768`），0 溢出、0 端口耗尽；`perf` 火焰图（4,565 采样）显示 CPU 集中在内核 TCP 收发主路径，用户态无锁竞争热点。
  - **质量与跨架构门禁**：18 组先炸边界单测（+ 3×复跑 54/54）在 ASAN+UBSAN 与 TSan CI 全部 0 泄漏/0 UAF/0 竞态，并通过 `aarch64` QEMU 50 万条 SPSC 零乱序验证。

---

## 二、English Resume Bullets (Optional / International Tech Roles)

**NetGuard-DPI — High-Performance Multi-Threaded Linux C++17 DPI & Anomaly Detection Engine** (`github.com/qizhou101010-ai/netguard-dpi`)
- Architected a zero-heap-alloc packet pipeline using a fixed `PacketSlot` pool, cache-line-aligned `acquire/release` SPSC rings, and process-seeded **SipHash-2-4** symmetric 5-tuple sharding to single-thread-owned flow tables (eliminating hot-path locks and HashDoS degradation).
- Implemented pre-dispatch L2–L4 offset parsing (VLAN/QinQ/MPLS/PPPoE), bounded IPv4/IPv6 (RFC 5722) fragment reassembly, partitioned `embryonic`/`established`/`udp`/`tunnel` pools with `/24` (`/48`) caps, an O(1) intrusive timing wheel with 60s forward-clock-jump protection, and per-worker pinned **nDPI 4.14** fast-path classification (`<=16` pkts, lazy alloc, 0 nDPI allocs under SYN floods).
- Built O(1) open-addressing anomaly detectors (SYN Flood, entropy + 23B-sliced + QR=1 DNS tunneling, vertical/horizontal/stealth-FIN port scans) with producer-side sliding-window aggregation and async JSONL sinking; validated **2.78 Mpps (1.65 Gbps), 0.000% drop, P99 = 1 µs, IPC = 2.30** at 4 workers on 1M packets (plus **1M-packet ASAN+UBSAN & TSan 0-leak/0-race pass**, FP-1/FP-2 allowlists cutting controlled FPR from 30.8%/5.9% to 0.0%, and `aarch64` QEMU 500k SPSC verification).

**NetGuard-Ctl — Pure Linux C++17 Multi-Reactor Network Framework & Security Control-Plane Gateway** (`github.com/qizhou101010-ai/netguard-ctl`)
- Engineered a zero-dependency One-Loop-Per-Thread multi-Reactor server over native Linux `epoll` (ET), `eventfd`, `timerfd`, and `accept4`, enforcing 64 KiB quantum fairness (`pending_ready_`), UAF-free destruction via `Channel::tie(weak_ptr)`, hysteretic output watermarks `[L,H]` + hard cap `C`, and dual intrusive timing wheels against Slowloris.
- Designed a single-port 4-byte protocol switcher supporting `NG01` binary RPC and an incremental HTTP/1.1 Keep-Alive state machine with 16/8 pipeline backpressure, per-I/O-thread cache-line-aligned `ShardedFixedRing`s (zero hot-path allocations), and SPSC async logging shared with `netguard-dpi`.
- Benchmarked over isolated dual-`netns` `veth` (`-O2 -DNDEBUG`, 10s warmup + 30s measure, 11/11 `VALID`): scaled HTTP 128B Keep-Alive **5.74×** from 137.2k (1 loop) to **788.3k QPS** (4 I/O loops, core-removal sanity **-55.3%**), **727.0k QPS** binary RPC, **352.0k QPS** (~1.44 GB/s) zero-lock 4KiB POSTs, **+25.7% / +23.6%** async logging throughput gain over sync (23.18M logs, 0 drops), and **0 server-side `TIME_WAIT`** under 4-IP short connections; verified 18/18 (3×54) ASAN+UBSAN & TSan clean.

---

## 三、分赛道投递微调建议（同一份底座，按岗位换高光顺序）

| 目标大厂赛道 | 简历排位与强调重点 | 面试高频深挖点（提前备好） |
|---|---|---|
| **安全研发**（深信服 / 奇安信 / 绿盟 / 山石 / 微步） | **`02` 放第一、`03` 放第二**；重点突出 `nDPI 4.14` 生命周期防泄漏、分池抗伪造源 SYN Flood、DNS 23B 切片与应答隧道检测、FP-1/FP-2 降噪闭环，以及 `02→03` 告警上报联动 | 分片重叠 RFC 5722、对称哈希 vs XOR 碰撞、`embryonic` 池满保活、nDPI 16 包快路径、`FixedHashTable` O(1) 时钟淘汰 |
| **数通研发**（TP-LINK / 锐捷 / 新华三 / 网宿） | **`02` 与 `03` 并重**；突出 L2/VLAN/QinQ/MPLS/PPPoE 零堆偏移解析、SipHash-2-4 对称分片、侵入式时间轮、双 `netns`+`veth` 核组隔离压测、短连接 `TIME_WAIT` 归属与 `aarch64` 弱内存序验证 | 为什么非首片/极小首片要先重组再哈希、64B 缓存行伪共享、`epoll` ET 量子防饿死、为什么短连接 `TIME_WAIT` 不能落在服务端 |
| **泛 C++ 后端**（顺丰 / 同花顺 / 华为 OD） | **`03` 可提至第一、`02` 紧随其后**；突出零依赖手写 `muduo` 风格多 Reactor、**788k QPS / 5.74× 扩展**、`Channel::tie(weak_ptr)` 防 UAF、`ShardedFixedRing` 去锁化、SPSC 异步日志 **+25.7%** 与 `perf` 火焰图定位实录 | `enable_shared_from_this` + `tie()` 时序、`eventfd` 为什么不能省略唤醒、高水位滞回 `[L,H]` 防抖动、Little's Law 解释饱和 P99、`perf` 发现 39.4% `flush_expired` 热点 |

---

## 四、面试防穿帮自检清单（必背 5 条边界口径）

1. **压测机器与虚拟化诚实口径**：实机环境为个人主机 **i7-13650HX 上的 VMware Workstation 17 VT-x（Ubuntu 22.04.5 LTS，10 vCPU / 7.8 GiB RAM，开启硬件 vPMC）**，绝不宣称“物理裸机万兆网卡实测”。
2. **`netguard-ctl` 绝不提 `path=lo` 跑分**：简历和口述中的所有 788k / 727k / 352k / 599.8k QPS 均为 **双 `netns` + `veth` 10s+30s 实测**；并主动解释为何 1000 并发饱和跑次的 P99 为 `2.73ms`（Little's Law：`1000 / 788k ≈ 1.27ms` 排队时延，而非轻载单请求时延）。
3. **`netguard-dpi` 为什么 4→8 核没有线性翻倍**：直接把 `perf` 火焰图当加分项讲——离线场景是单 Reader 读 86B 小包（~3–4 Mpps 天花板），4 核已经把 SPSC 队满丢包从 `2.33%` 干到 **`0.000%`**；`perf` 实测暴露出空闲 Worker 在空转时 `39.39%` 采样花在 `AlertAggregator::flush_expired` 扫表，而流表 + nDPI 本身仅占 `8.66%`，这直接指明了下一步工程优化方向（100ms 节流刷新 + 线上多队列 `AF_XDP`）。
4. **数据集诚实口径**：FP-1/FP-2 的 100% Recall / 0% FPR 明确标注为 **确定性合成带标签流量验证**；UNB 官网 `cicresearch.ca` 实测期间不可达，按工程原则不用未校验第三方镜像充当真值，等通过 UNB 官网表单拉回 `CIC-DDoS2019`（200MB 分片）与 `CIC-Bell-DNS-EXF-2021`（270.8MB）后直接执行 `scripts/eval_recall_fpr.py` 即可出数。
5. **ARM64 口径**：绝不虚标手头有 RK3588 实体开发板，规范表述为 **通用 `aarch64-linux-gnu-g++` 静态交叉编译 + `qemu-aarch64` 50 万条 `acquire/release` SPSC 弱内存序零乱序验证**。
