# Linux C++ 高性能多线程 DPI 流量检测与防护引擎（Mini-IPS / 安全网关）

## 定位与优先级
- **优先级**：**P0 主战项目**（占未来 2 个月 70% 核心精力）
- **简历仓库规划**：本文件为 `tong-a` 案卷与总控设计稿；实际工程代码单独建干净公开仓库（暂定 `qizhou101010-ai/netguard-dpi`），避免简历仓库夹杂无关网页代码。

## 简介
基于 GitHub 成熟开源库（`PcapPlusPlus` + `nDPI`，进阶可选叠加 `libbpf/XDP`）进行深度二次开发，打造一套跑在 Linux（x86_64 Ubuntu 与手里现成的 **RK3588 ARM Linux** 双平台）上的多线程高性能深度包检测（DPI）与异常流量防护引擎：
- 抓包 / 离线 PCAP 高速回放与 L2–L4 协议解析
- 五元组对称哈希多线程分发 + 无锁分片流表（Flow Table）+ 时间轮/LRU 超时老化
- 应用层协议识别（TLS SNI / DNS / HTTP）+ TCP 状态机异常检测（SYN Flood、端口扫描、DNS 异常隧道）
- 内存池零频繁分配优化 + 异步告警降噪聚合 + 量化压测报告（PPS / Gbps / 丢包率 / P99 延迟 / `perf` 火焰图）

## 为什么做（就业与 20W+ 定位）
针对 **普通二本通信工程（2028 届）**、目标 **全国大城市本科年包 20W+ 且 HC 规模大** 的求职漏斗，**Linux C/C++ 网络与安全底层**是唯一能一个项目通吃四大高薪集群的最大公约数：
1. **数通 / 网络设备大厂 C/C++ 研发（HC 最大主力盘）**：TP-LINK 联洲（深/杭/蓉/宁/沪）、锐捷网络、新华三 H3C、网宿科技 —— 面试主打对称哈希分发、分片流表老化、协议栈与吞吐压测。
2. **头部安全厂商研发（网安高薪盘）**：深信服（深/长/宁/蓉/京）、奇安信、微步在线、山石网科、360、绿盟 —— 面试主打 TCP 状态机抗 SYN Flood、nDPI 深度协议识别、告警降噪闭环。
3. **软硬结合 / 车联网安全 / 嵌入式 Linux 研发**：汇川技术、诺瓦星云、大华/宇视、新能源车企及 Tier1 车联网安全与网关 —— 交叉编译跑在手头 RK3588 ARM Linux 上，主打低资源开销、ASAN/Valgrind 零内存泄漏与 Linux 系统编程。
4. **泛 C++ 后端与高薪兜底池**：顺丰科技、同花顺、中兴（内推）、华为 OD（20W–28W+ 保底）—— 主打现代 C++17、多线程并发优化、无锁队列、对象池与 `perf` 调优。

## 技术栈
- 语言与构建：Modern C++17 / CMake / Linux (Ubuntu 22.04/24.04 Docker 或 WSL2 + RK3588 ARM Linux)
- 开源底座：`PcapPlusPlus`、`nDPI`、（第 7 周可选进阶）`libbpf-bootstrap` (eBPF/XDP)
- 工程与质量：POSIX 线程 / 无锁环形队列（SPSC RingBuffer）/ 内存池 / GoogleTest
- 性能与安全验证：`perf`（火焰图）、`AddressSanitizer` / `ThreadSanitizer` / `Valgrind`、`tcpreplay`

## 前置知识
- C/C++ 基础：指针、RAII、智能指针、移动语义、内存对齐与缓存行（Cache Line）伪共享
- 网络协议：以太网 / IPv4 / TCP 状态机（三次握手、半连接、RST/FIN）/ UDP / DNS / TLS ClientHello（SNI）——直接复用已完成的 HCIA/HCIP-Security 实验功底
- Linux 系统编程：多线程互斥与无锁通信、信号处理、`epoll`、GDB 调试与 `perf` 剖析

## 参考与改造底座
- [seladb/PcapPlusPlus](https://github.com/seladb/PcapPlusPlus) — 现代 C++ 高性能抓包与协议解析框架
- [ntop/nDPI](https://github.com/ntop/nDPI) — 工业级 C 语言深度包检测（DPI）协议识别库
- [libbpf/libbpf-bootstrap](https://github.com/libbpf/libbpf-bootstrap) — （第 7 周进阶可选）C/eBPF CO-RE 脚手架，用于实现网卡层 XDP 黑名单高速丢包联动
- 测试数据：公开合法数据集（如 CIC-IDS2017 PCAP 切片）及本机合法自抓流量（严禁任何未授权抓包或攻击利用载荷）

## 核心二次改造模块（面试深挖骨架）
1. **M1 工程底座与解包管线**：Docker/Ubuntu 可复现编译环境 + CMake 集成 `PcapPlusPlus` + 离线 PCAP / 实时网卡抽象输入接口 + L2–L4 结构化解析与单测。
2. **M2 对称哈希分发与分片无锁流表（必考核心）**：
   - 按五元组对称哈希（保证 `src↔dst` 双向流量落入同一 Worker 线程，彻底消除流表跨线程锁竞争）
   - 每线程独立分片流表 + 时间轮/LRU 定时老化回收 + 流表容量硬上限与驱逐策略（防范伪造源 IP 的 SYN Flood / HashDoS 打爆内存）
3. **M3 深度协议识别与异常检测规则**：
   - 集成 `nDPI` 识别应用层协议，提取 TLS SNI、DNS 查询域名/熵值、HTTP Host/URI
   - 手写状态机检测规则：SYN Flood（半连接比例与速率异常）、端口扫描/网段扫探、异常高频 DNS 隧道特征
   - 告警异步管线（SPSC RingBuffer + 落盘线程）+ 同五元组/同规则滑动窗口降噪聚合（防止日志风暴拖垮检测吞吐）
4. **M4 性能优化闭环与 ARM 实机验证**：
   - 用 `perf` 抓取热点火焰图，将热路径 `new/malloc` 替换为固定块对象池，消除伪共享（`alignas(64)`）
   - 通过 `AddressSanitizer` + `ThreadSanitizer` 百万包级回归验证
   - 交叉编译部署至手里现成的 **RK3588 ARM Linux** 实机运行并记录对比指标
5. **M5 进阶亮点（第 7 周视进度二选一）**：
   - 方向①：基于 `libbpf-bootstrap` 加一段轻量 **eBPF/XDP** 内核层黑名单自动联动丢包
   - 方向②：实现配置文件热加载（`SIGHUP` / 原子指针无锁切换规则集）+ Prometheus 指标导出大盘

## 8 周落地里程碑与三 AI 分工
| 周次 | 里程碑任务 | 主责席位 | 协作席位 |
|---|---|---|---|
| **W1** | 案卷架构评审；Linux/Docker 编译环境就绪；建独立仓库 `netguard-dpi` 并跑通 M1 离线 PCAP 解析 Demo | Antigravity | Grok（架构挑刺 + 面试 8 问）；Muse（底座 API 导读 + W1 八股） |
| **W2** | 补全 M1 协议解析边界处理与 GoogleTest 单测；完成第 1 轮面试拷打 | Antigravity + 用户 | Muse（单测/文档）；Grok（代码边界审查） |
| **W3–W4** | 完成 M2（对称哈希分发 + 分片流表 + 老化驱逐）并跑通单线程 vs 多线程压测与 ASAN/TSan | Antigravity + 用户 | Muse（并发单测/压测脚本）；Grok（并发与 HashDoS 审稿 + 模拟一面） |
| **W5–W6** | 完成 M3（nDPI 集成 + TCP 状态机检测 + 异步降噪告警）与 M4（内存池 + `perf` 火焰图调优） | Antigravity + 用户 | Muse（数据集预处理/报告整理）；Grok（规则误报与性能极限拷打） |
| **W7** | 完成 RK3588 ARM 实机运行 + M5 进阶亮点（XDP 联动或规则热加载） | Antigravity + 用户 | Muse（README 图表与文档）；Grok（系统设计追问） |
| **W8** | 全量压测数据定稿、中英文 README 完工、按 TP-LINK / 深信服标准进行 2 轮全真模拟技术面 | Grok + 用户 | Antigravity（简历 STAR 条目精修）；Muse（高频 30 问错题本） |

## 验收标准（直接上简历的量化门槛）
1. **正确性与内存安全**：在公开 PCAP 切片（>= 100 万包）回放测试下，`AddressSanitizer` 与 `ThreadSanitizer` 均实现 **0 内存泄漏、0 越界、0 数据竞争**。
2. **量化性能闭环**：README 必须包含真实可复现的压测脚本与优化前后对比数据（单线程 vs 多线程、原始堆分配 vs 内存池优化后的 **PPS、Gbps 吞吐、丢包率、P99 处理延迟、CPU/内存峰值**）以及 `perf` 火焰图截图。
3. **检测准确率指标**：在公开带标签流量上输出明确的 **检出率（Recall）与误报率（FPR）**，并写出至少 2 个真实误报案例的排查与降噪方案。
4. **防穿帮面试验收**：脱稿讲完 20 分钟完整架构与调优故事，并通过 Grok 扮演深信服/TP-LINK 面试官的 10 问连环追问（对称哈希原理、流表防爆内存、Cache 伪共享、XDP 与内核协议栈位置、误报边界等）。

## 状态
active

## 改编记录
- **2026-11-30 | Antigravity（总控）**：新建 `02` 号主战案卷。理由：用户明确将目标锁定在全国大城市本科年包 20W+、不卡死普通二本且 HC 盘子大的岗位，同时希望在 GitHub 开源底座上用三 AI 订阅做深度二次改造；`02` 补齐原本缺失的编号，作为通吃数通研发/安全研发/车联网与嵌入式 Linux/C++ 后端的核心简历主项目。下一棒：**Grok（完成 W1 架构挑刺与面试 8 问）**、**Muse（产出 `PcapPlusPlus` + `nDPI` 源码导读）**、**Antigravity（启动 Docker Linux 编译环境与 M1 骨架）**。
- **2026-11-30 | Grok**：完成任务单 A。在文末写入 5 条按「先写先炸」排序的实现合同、2 个已核对体量的公开数据集及端口扫描缺口、M1–M2 面试 8 问。03 只做了速览：帧队列同样使用带 acquire/release 的单生产者队列，细节留到 03 启动后。下一棒：**Antigravity** 按第 1、5 条定 M1 的 `PacketSlot` 与 SPSC 接口，再生成 `netguard-dpi` 骨架；**Muse** 写 PcapPlusPlus / nDPI 导读时，释放点和「每 worker 一个检测模块」与第 4 条保持一致。
- **2026-11-30 | Antigravity（总控）**：在独立工程仓库 `qizhou101010-ai/netguard-dpi` 落地 M2（Commit `71f8f9a`），严格兑现 Grok 合同第 1、3、5 条（`PacketSlot` 定长 POD 池 + 双 SPSC `acquire/release` 移交 + 单线程独占分片流表 + 进程种子 SipHash-2-4 + `embryonic`/`established` 分池与 `/24` 零分配限额 + `SYN+RST` 防占槽 + 注入单调时钟侵入式时间轮 + `TIME_WAIT` + QinQ 剥离），并通过 Ubuntu 24.04 **ASAN+UBSAN 与 ThreadSanitizer 双并行 CI（Run `46388959395`，14/14 全绿）**。下一棒：**Muse** 执行任务单 B2 沉淀 W2 八股与 M2.5 分片/ICMP 边界用例；**Grok（Ask 模式单轮）** 执行任务单 A2 审阅核心代码并做 Q1–Q8 模拟一面；**Antigravity** 推进 M2.5（完整分片重组器 + ICMP 内层查找）与 M3（固定 tag `nDPI` 集成）。
- **2026-12-01 | Antigravity（总控）**：收口 Grok 任务单 A2 5 条代码级挑刺与 Muse 任务单 B2 16 条边界规格（`c3abbb1`），在 `qizhou101010-ai/netguard-dpi` 落地 **M2.5**（Commit `102d701`）：（1）`FlowTable` 新增独立 `udp_pool_`（含 `/24` 限额）与 `tunnel_pool_`，未重组分片/非差错 ICMP/中途非 SYN TCP 默认丢弃计数，且要求反向 `SYN-ACK` 才晋升 `Established`；（2）`established_pool_` 满时晋升失败保留 `Embryonic` 并重排 2s 超时不再误删流；（3）Reader 入队后 `release` 发布单调时钟，空闲 Worker 先 `acquire` 再判 `work_queue.empty()` 才推进时间轮，彻底解决空闲分片永不老化且避免假时钟回退；（4）零堆偏移解析器 `packet_parser` 剥除 Ethernet/802.1Q/QinQ/MPLS/PPPoE 并直写目标槽位仅拷贝 `copy_len` 字节；（5）时间轮改为尾插升序链表实现同秒 O(1) 早停；（6）Reader 侧单线程 `FragReassembler` 落地四项硬顶、IPv4 丢重叠片先到者胜、IPv6 按 RFC 5722 整条丢弃、极小首片保护与 ICMP 差错内层五元组只查不建。全部 35 条单测（含 `T01–T16` 与 A2 回归）在 Ubuntu 24.04 **ASAN+UBSAN 与 ThreadSanitizer 双 CI（Run `46561849064`）一次全绿通过**。下一棒：**用户**手答 Grok 模拟一面 Q2/Q3/Q4；**Antigravity** 切入 M3（固定版本 tag `nDPI` + 告警滑窗聚合）。
- **2026-12-01 | Antigravity（总控）**：在 `qizhou101010-ai/netguard-dpi` 落地 **M3**（Commit `76f6f6f`），严格兑现 Grok W1 第 4、5 条与 Muse 3.6 节泄漏防范规范：（1）Docker/CI 锁定 `ntop/nDPI 4.14`（`--with-only-libndpi` + CI 缓存），每 Worker 独占 `NdpiModule` 且 `FlowTable` 声明顺序保证先释全部流再退模块；（2）`ndpi_flow_struct` 仅在带载荷的 `Established`/`UdpActive` 流按需分配（伪造 `Embryonic` SYN 洪泛零 nDPI 分配），唯一释放点统一收敛在 `FlowTable::unlink_and_release()` 调 `ndpi_free_flow()`；（3）传入精确 L3 起点与钳制后 L3 长度及毫秒时间戳，`<=16` 包或 `extra_dissection_possible == 0` / `fail_with_unknown` 即置 `ndpi_classified` 切快路径，提取 TLS SNI / DNS / HTTP Host 进定长数组；（4）落地 `AnomalyDetector`（单 `/24` 与分布式 SYN Flood、抗压缩指针环的无损全长 DNS QNAME 熵值隧道检测、TCP SYN 端口扫描）、生产者侧按 `(rule_id, /24)` 滑窗聚合 `AlertAggregator`（边沿触发 + 周期摘要，队满非阻塞丢弃计 `dropped_alerts`）及每 Worker 独立 `SpscQueue<AlertEvent>` 到解耦 `AlertSink` 异步写 JSONL。全部 42 条单测在 Ubuntu 24.04 **ASAN+UBSAN（2.00s）与 ThreadSanitizer（2.92s）双 CI（Run `46568897476`）一次全绿通过**。下一棒：**Grok（Ask 模式单轮）**执行任务单 A3 严审 M3 代码漏洞；**Muse** 执行任务单 B3 产出 M4 压测/数据集核对规格与 W3 八股；**Antigravity** 收口 A3 后推进 M4（压测/`perf`/RK3588）并启动 `03` 副战项目。
- **2026-12-01 | Antigravity（总控）**：收口 Grok A3 全部 4 条实网/压测代码挑刺并对齐 Muse B3（`927b138`）压测规格，在 `qizhou101010-ai/netguard-dpi` 完成 **M4 全量代码与压测工具链交付**（Commit `15416c2` → 严格有效处理口径收紧 `03f8ac5`）：（1）新增预分配开放寻址 `FixedHashTable`（无墓碑后移删除 + O(1) 时钟指针淘汰）替换三张高频跟踪表与聚合表，表满时溢出告警折叠进每规则分片窗口（`peer_prefix=0`）保护 255 槽 SPSC 队列，池满不再错怪受害者 `/24`，忽略胚胎流 SYN 重传，IPv6 升级为真 6 字节 `/48` 与 16B JSONL 格式化；（2）短 TCP `FIN` 载荷与半关闭 `TimeWait` 响应继续送 nDPI、填充 `in_pkt_dir`、不盲信伪造短 `l3_total_len`、并在 `ndpi_classified` 置位瞬间立即 `ndpi_free_flow()`（`nDPI 4.14` 实测 `flow_struct_size = 1176B`）；（3）DNS 移除裸长度误报、补齐后缀白名单（FP-1）、23B 切片 10s 累计、`QR=1` TXT/NULL/CNAME 应答高熵检测与 64 槽定容 TCP DNS 跨段拼接；（4）端口扫描补齐单端口扫多机（横向扫描）、1-hit 优先淘汰防慢扫被挤出、FIN/NULL/XMAS 隐蔽扫描及按源主机 IP 聚合；（5）新增每 Worker 零分配 `LatencyHistogram`（P50/P95/P99/Max µs）、严格有效处理口径 `engine_pps` / `engine_gbps` / `drop_rate_pct` 与 `--summary-json`、`--dns-allowlist` / `--syn-trusted-net`（FP-2）、100 万包零依赖合成生成器 `scripts/generate_synth_pcap.py`、Recall/FPR 评估脚本 `scripts/eval_recall_fpr.py`、48 格矩阵脚本 `scripts/run_bench_matrix.sh`、`scripts/profile_perf.sh`、RK3588 `aarch64` 工具链文件与零依赖 ARM64 弱内存序压力测试 `tests/spsc_arm64_stress.cpp`。GitHub Actions **三轨 CI（Run `46585756525`）一次全绿**：`ASAN+UBSAN` 49/49（2.79s）+ 20k 包冒烟 0 丢包（`P50=1µs / P99=31µs`）、`TSan` 49/49（2.19s）、`RK3588 ARM64 Cross-Compile & SPSC Stress`（`aarch64-linux-gnu-g++ -static` + `qemu-aarch64` 500,000 条消息 0 乱序 7.83 Mmsg/s）。下一棒：**Grok** 执行 A4（`02` M4 终审 + `03` RK3588 5 条先爆合同）；**Muse** 执行 B4（`RKNPU2`/`RGA` 导读 + W4 八股）；用户可在实机 Linux / RK3588 一键跑完 100 万包 + 公开数据集压测矩阵并填回 README，同时由 **Antigravity** 推进 P1 副战 `03`。
- **2026-12-01 | Antigravity（总控）**：收口 Grok A4 Part 1 对 `02` 的最后 3 条阻塞项（Commit `d99f940`）：（1）`FlowTable` / `FragReassembler` / `DpiEngine::publish_clock` 全链条增加 `max_clock_forward_jump_us = 60s` 未来时间戳跳跃防线，杜绝单个恶意超前包永久拉高水位锁死时间轮老化；（2）`Established` 上收到 `RST` 立即调 `unlink_and_release(EstablishedReset)` 回池（仅 `FIN` 进入 `TimeWait`）；（3）`FlowEntry::saw_reverse_syn_ack` 支持池满滞留的 `Embryonic` 流在后续 ACK/数据包重试 `promote_embryonic` 恢复晋升与 nDPI 分类；同步补齐 3 条先炸回归单测、修正 `run_bench_matrix.sh` 非 root 标签为 `unpurged_cold`，并按用户明确“无实体 RK3588 板”的事实将跨平台口径统一更正为「Linux x86_64 实测 + 通用 ARM64 (`aarch64`) 静态交叉编译与 `qemu-aarch64` 弱内存序验证」。GitHub Actions **三轨 CI（Run `46588783502`）52/52 一次全绿**（ASAN+UBSAN 3.19s + 20k 包 0 丢包、TSan 3.44s、ARM64 QEMU 500k 消息 0 乱序 7.06 Mmsg/s）。**`02`（`netguard-dpi`）代码与 CI 正式封板**，后续仅剩 Linux/WSL2 跑公开 PCAP 压测矩阵填 README 与集中面试演练；工程重心切换至纠偏后的 P1 副战 `03`（`netguard-ctl`）。

## Grok W1 架构评审与面试拷打题

评审范围是 M1–M2 的实现合同。nDPI 只审生命周期，不审检测规则。5 条按编码和压测时的爆炸顺序排列。

### 1. 架构挑刺（5 条）

#### 1. 包缓冲跨线程

`PcapFileReaderDevice::getNextPacket` 会在下一次调用时覆盖同一个 `RawPacket` 的内部缓冲。Reader 把 `RawPacket*`、`Packet&` 或指向 payload 的 `string_view` 推进 worker 队列后，worker 读到的是后一个包，或者是已经 `close` 的设备。告警队列若再保存这个指针，落盘线程继续使用失效内存。

修正：

- Reader 独占 `RawPacket`。入队对象是定长 `PacketSlot`：PCAP 时间戳、caplen、wirelen、L3 偏移、一份有上界的字节拷贝（建议 2048，超出只记 `truncated`）。
- Slot 从**目标 worker 自己的定容池**取出，经该 worker 的 SPSC 移交所有权。Worker 归还之前，Reader 不得复用该槽。
- Reader 的 `close` 晚于全部槽归还。
- 单测用 ThreadSanitizer，并让 Reader 故意快于 worker。

#### 2. 分片、极小首片、VLAN 与 ICMP 先于对称哈希

非首片没有端口。首片被切到小于 L4 头时同样没有端口。镜像口一侧带 802.1Q、另一侧不带，按未剥离的字节哈希会把两个方向送进不同 worker。ICMP Port Unreachable 的外层五元组指向网关，内层才是原流。重叠分片和分片洪泛会把重组表打满。

修正：

- 固定顺序：剥净 Ethernet / 802.1Q / QinQ / MPLS / PPPoE，再进入 IPv4/IPv6。只要是分片（含极小首片）就进重组器；拼成完整数据报之后才算对称五元组。
- 重组键是 `(地址族, src, dst, proto, frag_id)`，与 worker 键分开。IPv4 的 16 位 Identification 和 IPv6 的 32 位 ID 不能混用。
- 重叠分片直接丢弃并计数（IPv6 按 RFC 5722）。每键的片数、字节数、未完成条目总数、超时（建议 2 秒，时钟与流表相同）都做成配置硬顶，超限不分配。
- ICMP 差错只拿内层五元组查找已有流；查不到就丢，不为 ICMP 新建业务流。
- 对称键把两端排成有序的 `(地址, 端口)`，并写入 L4 协议与地址族。Worker 数在启动时固定为 2 的幂。未知隧道保持为一条 L3 流，不把外层头当成内层五元组。

#### 3. 流表准入、哈希与时间轮

每个 worker 的表只有本线程在写。这里引入无锁哈希，换来的是 ABA 和安全回收，没有省掉任何跨线程锁。`std::hash` / `std::unordered_map` 可以被构造出大量碰撞；每条伪造 SYN 再分配一个 nDPI 流上下文，内存先被半连接耗尽。全局 LRU 会让新的 SYN 淘汰已经建立的长流。

时间轮若由另一个线程摘链，会和 worker 形成释放后使用。只在来包时推进，空闲 worker 上的流不会老化。离线回放改用墙钟后，超时跟着 `tcpreplay -t` 走，和报文里的时间无关。PCAP 时间戳回退时把轮倒拨，会重复触发或跳槽。FIN 之后立刻复用五元组，下一条连接会接上旧流的序列号。

修正：

- 每 worker 一张单线程拥有的普通哈希表。简历口径写成「分片后单线程拥有，无共享写」。
- 哈希使用进程启动时生成种子的 SipHash-2-4，或同等带密钥的短输入 MAC。
- 流对象只从定容池分配。池空就是建流失败，失败路径上没有隐式 `new`。
- embryonic（超时 1–3 秒，总配额小，并按源 /24 再限额）与 established 分池。embryonic 耗尽时丢弃新 SYN 并计数，不淘汰 established。
- 老化只在本 worker 循环里做。`now` 由调用方注入：离线用 PCAP 时间戳，在线用 `CLOCK_MONOTONIC`。时间回退时钳制并计数。
- Flow 用侵入式链表挂在轮槽上并保存槽号。超时、关闭、驱逐都走同一个 `unlink_and_release()`。
- TCP 先进入 TIME_WAIT（时长写成配置，回放建议 trace 时间 10 秒）再还池。期间同五元组仍属于旧流。

#### 4. nDPI 模块、流上下文与热路径

`ndpi_detection_module_struct` 不能跨线程使用。全局一个模块就是数据竞争。新版本的流上下文由库提供分配函数，按旧博客里的 `sizeof(struct ndpi_flow_struct)` 自行分配，尺寸一旦对不上就是越界。漏掉的 `ndpi_free_flow` 通常出现在建流失败、表满、超时和进程退出。对大象流每包都进检测，PPS 会先掉下去。

传入检测函数的指针必须是 L3 起点，长度必须是剩余 L3 长度，时间单位是毫秒。把含以太网头的 caplen 配给 L3 指针，AddressSanitizer 会报越界读。检测函数返回后，库不保证还能使用包内指针。

修正：

- 每个 worker 一个检测模块。`ndpi_finalize_initialization` 完成之前不收包。
- 用该版本头文件里的分配/释放函数。流上下文与 Flow 同生同灭，唯一释放点是 `unlink_and_release()`，其中调用 `ndpi_free_flow`。先打印分配尺寸，池槽按这个尺寸对齐。
- 调用时传入 L3 指针、L3 长度、毫秒时间戳。
- 最多处理 16 个包，或该版本的 extra-packet 回调归零后，置 `classified`。之后热路径只跑状态机。SNI 和 DNS 名拷进 Flow 内的定长数组。
- 检测调用栈里不入队、不写文件。

#### 5. SPSC 被当成多生产者队列

N 个 worker 写同一条 SPSC，索引会互相覆盖。队列满时阻塞 worker，磁盘速度会变成检测速度。先入队、再由落盘线程聚合，SYN 洪水会先把队列填满，聚合窗口看到的是被丢弃之后的样本。

手写队列若只用 `volatile` 或普通自增：x86 的 TSO 上经常能过，RK3588 的弱内存序上会撕裂。ThreadSanitizer 不能替代这块板上的同一组测试。head 与 tail 落在同一缓存行，会把两个核的缓存行打穿。

修正：

- Reader 到每个 worker 一条 SPSC，每个 worker 到落盘线程再各一条。每条队列只有一个生产者。
- 槽位是 POD。生产者用 `memory_order_release` 发布，消费者用 `memory_order_acquire` 观察。head 与 tail 分属不同缓存行。
- 队列满时丢弃新元素，只增加本 worker 的 `dropped_packets` 或 `dropped_alerts`。数据面不等待条件变量。
- 告警在入队前按 `(rule_id, 对端 /24)` 做滑动窗口，只发送边沿事件和周期摘要。
- 落盘线程只写文件和指标，不回调流表。
- x86 跑通之后，在 RK3588 上复跑同一 SPSC 测试。03 的帧队列沿用这组顺序约束。

### 2. 实测数据集与容器回放

官方页都要先填 UNB 的下载表单。第三方整包镜像不作为地面真值。两条合在一起覆盖 SYN Flood 与 DNS 异常。端口扫描没有落在 100MB–1GB、且标签干净的官方整包，缺口单独写明。

#### 切片 A：CIC-DDoS2019 测试日的单个 PCAP

- 页面：<https://www.unb.ca/cic/datasets/ddos-2019.html>
- 引用：Iman Sharafaldin, Arash Habibi Lashkari, Saqib Hakak, Ali A. Ghorbani, “Developing Realistic Distributed Denial of Service (DDoS) Attack Dataset and Taxonomy”, IEEE ICCST, 2019。许可允许镜像，使用和再分发都要带这篇引用。
- 日历以正文和文件名为准：训练日 2018-01-12（`PCAP-01-12`，含 DNS 反射与 SYN），测试日 2018-03-11（`PCAP-03-11`，含 SYN）。官网表格里的 First Day / Second Day 与这段正文不一致，对不上时以文件名和 CSV 类名为准。
- 原始流量被切成约 200MB 一个的 PCAP。测试日整包 `PCAP-03-11.zip` 为 2,000,948,331 字节（约 2.00GB），比 1GB 上限大约一倍；解压后只留一个 200MB 分片做 W1 回放。
- 这个分片可以用来打 SYN Flood 的建流与老化。论文里的测试日 PortScan，在 CSV 中对应 Portmap 反射（UDP/111），不计入端口扫描检出率。
- 训练日尾卷 `PCAP-01-12_0750-0818.zip` 为 462,715,773 字节（约 463MB）。它只是当天末尾，不假定其中含有 10:52–11:05 的 DNS 反射或 13:29–13:34 的 SYN。

#### 切片 B：CIC-Bell-DNS-EXF-2021 全量 PCAP

- 页面：<https://www.unb.ca/cic/datasets/dns-exf-2021.html>
- 引用：Samaneh Mahdavifar 等, “Lightweight Hybrid Detection of Data Exfiltration using DNS based on Machine Learning”, IEEE ICCNS, 2021。许可允许镜像，使用时带这篇引用。
- 官网给出的 PCAP 总量是 270.8MB，直接落在区间内。以页面 Table 2 为准：Heavy Attack 147.6MB，Heavy-Benign 90.3MB，Light Attack 20.7MB，Light-Benign 62.4MB。正文里有一处把 heavy/light 的兆字节数写反，制表时用 Table 2。
- 标签按时间戳区分 benign、light、heavy，攻击按 audio、compressed、exe、image、text、video 分类。它测的是高熵子域和 DNS 渗出。它不包含 SYN Flood，也不包含端口扫描，也不能代替训练日的 DNS 反射放大。

#### 端口扫描缺口

CIC-IDS2017 周五 `Friday-WorkingHours.pcap` 为 8.3GB，超出本周预算，W1 不下。官网周五下午在防火墙规则关闭后给出 nmap 的 `sS/sT/sF/sX/sN/...` 时间表，`sS` 从 14:51 开始；这才是端口扫描标签。磁盘允许后再按官网时间表切窗口。CSV 标签是流级的，回联键用规范化五元组加上时间窗。

#### 容器内离线压测

- 吞吐主路径用 PcapPlusPlus 直接读文件。`tcpreplay` 只做第二轮「在线网卡」实验。发送 PPS 与引擎处理 PPS、队列丢包、P99、RSS 分开列表。
- 文件魔数决定打开方式：经典 pcap 用 `PcapFileReaderDevice`，pcapng 用 `PcapNgFileReaderDevice`。
- Linux 容器里做网卡回放时加 `NET_ADMIN` 和 `NET_RAW`，用 veth 对或 host 网络。注入的包默认不进入本容器协议栈。Docker Desktop 的虚拟网卡没有物理线速，结果不写成交换机 Gbps。
- 回放前关闭目标接口的 rx/tx checksum、GRO、GSO、TSO。公开 PCAP 的校验和经常不正确，卸载打开时主机会把包丢掉。
- `tcpreplay -t` 会把包间隔压成 0。时钟只使用第 3 条定下的注入 `now`，超时用例才有定义。
- 数字取清空 page cache 后的一轮；热缓存轮单独列出。overlayfs 上的第一轮主要在读盘。
- `caplen < wirelen` 的包进入 `truncated` 计数，不放进漏报分母。没有回程的捕获，nDPI 会停在未知协议，这项单独统计。
- 容器不配默认路由。攻击 PCAP 只做文件读取，不向实验室上行接口回放。

### 3. M1–M2 面试 8 问

口径按 TP-LINK / 深信服 C++ 研发一面。每问先写失败模式，再写数据结构和顺序。只背出「对称哈希、无锁、时间轮」不得分。候选人转去讲检测规则、XDP 或 eBPF 时，拉回包所有权和流表。

**Q1.** 从 `getNextPacket` 到 worker 处理完，包字节的主人是谁？同一个 `RawPacket` 最早在哪次调用后失效？Slot 里保留哪几个字段？

踩分点：下一次 `getNextPacket` 覆盖缓冲；队列里是池化 `PacketSlot`（时间戳、caplen、wirelen、L3 偏移、有界拷贝）；截断单独计数；零拷贝只在解析和检测都于同一次读取内完成时成立。

**Q2.** 对称键的字节布局是什么？给出两对不同的五元组，使 `src^dst` 加 `sport^dport` 落入同一个 worker。运行中把 worker 从 4 改成 6，已有流去哪？

踩分点：两端按 `(地址, 端口)` 排序，键含协议和地址族；XOR 可交换，同时会撞车并损失熵；worker 数启动时固定为 2 的幂；IPv4 与 IPv6 不共用一个未标版本的键。

**Q3.** IPv4 非首片、只有 8 字节的首片、多一层 802.1Q 的反向包、ICMP Port Unreachable，分别由哪个键决定 worker？重组表哪四项满了就丢？

踩分点：先剥 L2，再重组，再算五元组；极小首片也进重组器；ICMP 用内层五元组且不新建流；重叠分片丢弃；片数、字节、条目数、超时都有硬顶。

**Q4.** 还有哪个线程会写这条 Flow？只剩 worker 自己在写时，无锁哈希省掉了什么、多付了什么？SPSC 的 head/tail 在 RK3588 上用哪种 memory order？

踩分点：单所有者用普通哈希表；无锁哈希额外引入 ABA 和回收；共享点是队列索引和计数器；release 发布、acquire 观察；`volatile` 或普通自增只在 x86 上碰巧通过；计数器按 64 字节对齐。

**Q5.** 表中已有大量 ESTABLISHED，攻击者每包更换伪造源地址发送 SYN。池满时淘汰谁？这里使用 `std::hash` 会怎样？

踩分点：embryonic 独立配额和短超时，满了丢新 SYN 并计数；不淘汰 established；使用带启动种子的 SipHash 或同等算法；对象来自定容池；源地址或 /24 另有半连接上限。

**Q6.** 离线与在线各用哪个时钟做时间轮的 `now`？PCAP 时间戳回退 50ms 时轮怎么处理？FIN 一到就把五元组还池，下一条 SYN 接上了什么？

踩分点：离线用 PCAP 时间戳，在线用 `CLOCK_MONOTONIC`，都由调用方注入；回退钳制并计数；侵入式链表 O(1) 摘除，三条回收路径同一个函数；TIME_WAIT 结束前五元组仍属于旧流；空闲 worker 也要推进时间轮。

**Q7.** 8 个 worker 共用一条告警队列，磁盘写满。`push` 可以阻塞吗？聚合放在入队前和放在落盘线程里，洪水下的差别是什么？

踩分点：SPSC 只能有一个生产者；满了丢新告警，数据面不阻塞；聚合在生产者侧，否则队列里已经是残缺样本；槽内是 POD；落盘线程不持有 `Flow*`；丢弃计数可以被读出，且热路径不加锁。

**Q8.** 简历草稿写着「tcpreplay 4.2 Mpps，8 线程比单线程快 7 倍，ASAN 全绿」。哪几次测量补上之后，这组数才成立？

踩分点：引擎 PPS、丢包、P99、RSS 与 tcpreplay 发送 PPS 分开；单线程基线使用同一 PCAP 和同一时钟；TSan 单独一轮；冷页缓存单独一轮；时间基写进报告；x86 通过后在 RK3588 复跑同一 SPSC 测试。
