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
