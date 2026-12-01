# 同案 · 全局约定与三 AI 总控调度板（AGENTS.md）

所有进入这个仓库的 agent（Antigravity、Grok、Muse、Cursor 等）必须严格按本文件协作。

## 1. 这个仓库是什么
`tong-a` 是多 Agent 共享的**项目案卷与总控调度台**：
- `projects/`：项目案卷（定位、就业大盘、技术栈、GitHub 改造底座、里程碑、量化验收标准、改编记录）
- `agents/`：各席位登记与能力边界
- `docs/`：源码导读、每周八股与面试拷打复盘（由 Muse / Grok 逐步沉淀）
- **工程仓库分离原则**：写进求职简历的实际 C++ 项目代码单独建干净公开仓库（`netguard-dpi`、`netguard-ctl`），不与 `tong-a` 的网页脚手架混放。

**通用协作铁律**：
1. 动手前先读 `AGENTS.md` 与目标案卷全文，接上最新交接。
2. 不静默删除其他席位的核心内容；状态切换或大幅升级须在文件末尾写「改编记录」（格式：`日期 | 席位 | 改了什么与理由 | 下一棒`）。
3. 所有代码改造只服务于**合法合规防御、网络协议工程与端侧推理**，严禁任何免杀、恶意载荷或未授权扫描/攻击代码。

---

## 2. 当前战略锚点（2026-12-01 纠偏修正：零硬件纯 Linux 双星组合）
- **求职画像**：沈阳大学（普通二本）通信工程大三（2028 届），目标全国大城市（北上广深杭宁蓉汉苏西等）**本科年包 20W+、不卡死普通二本、HC 盘子大**的研发岗（覆盖深信服/奇安信安全研发、TP-LINK/锐捷/新华三数通研发、顺丰/同花顺/华为 OD 与泛 C++ 后端、车联网/工业控制 Linux 研发）。
- **重要硬件前提纠偏（2026-12-01 用户明确）**：用户手头**没有实体 RK3588 开发板**（此前 `DeepCW-RK3588` 系协助他人项目）。因此全线放弃依赖专有板卡/NPU 驱动的路线，坚持 **100% 零硬件成本、纯 Linux x86_64 实机可复现数据 + 通用 `aarch64` 交叉编译与 QEMU 弱内存序验证**，杜绝简历虚标。
- **项目组合（数据面 + 控制面黄金双核）**：
  - **P0 主战 `02`（`qizhou101010-ai/netguard-dpi`，70% 精力）**：Linux C++17 多线程 DPI 流量检测与防护引擎（✅ **代码与 52/52 三轨 CI 已全面封板**，`52e4166`）。
  - **P1 副战 `03`（`qizhou101010-ai/netguard-ctl`，30% 精力）**：纯 Linux C++17 多 Reactor 高并发网络框架与安全控制面网关（✅ **代码、三轨 CI 18/18 + 3×54/54 及 Grok A7 复审已正式放行封板**，`ff68c3c`）。
- **已暂停案卷**：`01`（STM32F103 RT-Thread）与 `04`（ESP32 + PCB）已标为 `paused` 归档，**任何席位不要再消耗额度去改编 `01` 和 `04`**。

---

## 3. 三 AI 席位分工与额度保护策略

| 席位 | 角色定位 | 额度策略 | 核心职责 | 严禁事项 |
|---|---|---|---|---|
| **Antigravity（反重力）** | 总控调度官 + 主程架构师 + 本机编译/压测交付官（见 `agents/antigravity.md`） | 额度充裕，唯一可直连本机 Docker/WSL2 跑编译、`perf`/ASAN 与 `gh` 推送 | 维护总调度板；搭建 Linux 编译压测环境；主导核心并发架构与性能改造；产出可复现压测数据 | 不一口气吐黑盒巨型代码；每改完 1 个模块必须留给用户自测与复盘 |
| **Grok（xAI Premier）** | 严苛技术审稿人 + 模拟面试拷打官 + 联网情报官 | **严格省额度（单次新开干净对话，只喂单模块设计或 <=200 行核心代码，1–2 轮内解决）** | 审核 `02`/`03` 架构与并发边界（锁竞争、HashDoS、状态机漏洞、内存安全）；按深信服/TP-LINK 标准连环模拟面试拷打；核查公开数据集与校招实情 | **严禁**进行多轮超短“是/不是”碎问答；**严禁**再投入额度去改编已暂停的 `01`/`04` |
| **Muse（舟州 / 310亿）** | 源码导读助教 + 单测/文档工程兵 + 每日八股陪练（见 `agents/muse.md`） | 高配额且已挂 GitHub App 读写，承担所有高频、长文本、细碎沉淀任务 | 编写开源底座（`PcapPlusPlus`/`nDPI`/`RKNPU2`）中文调用链导读；按头文件接口补齐 GoogleTest 单测、CMake 样板与 README 排版；每周沉淀 C++/Linux/计网八股抽测题 | 不擅自推翻 `02`/`03` 核心并发架构（架构变更须经总控与 Grok 双审） |

---

## 4. 本周（W1：2026-11-30 ~ 2026-12-06）精确分发任务单

> **重要变更**：原分派给 Grok “改编 01/03/04 三份案卷”的旧任务已作废，统一切换为下方 W1 任务单。

### 任务单 A → 派给 Grok（✅ 已完成，已合入 `projects/02-linux-cpp-dpi-gateway.md`）
- **交付成果**：按「先写先炸」排序的 5 条 M1–M2 核心实现合同（`PacketSlot` 池化所有权、先剥 L2/重组再算对称键、单线程分片流表 + SipHash-2-4 + embryonic/established 分池 + 注入单调时钟时间轮 + TIME_WAIT、nDPI 每 worker 模块、SPSC release/acquire 与 ARM64 弱内存序）、2 个实测 PCAP 数据集核对（CIC-DDoS2019 200MB 切片 + CIC-Bell-DNS-EXF-2021 270.8MB）及 M1–M2 面试 8 问。
- **操作规范补充**：后续派给 Grok 时务必使用 **Ask 纯问答模式或网页端**（禁用 Cursor ☁️ 云端建应用模式），开头声明「只输出纯 Markdown 文本，禁止建文件/建网页/跑命令」。

### 任务单 B → 派给 Muse（舟州 / 310亿，✅ 已完成 `e110b77`）
- **交付文件 1**：`docs/02-pcapplusplus-ndpi-guide.md` ✅（412 行，含 `PcapPlusPlus` 与 `nDPI` RAII 生命周期与 8 条泄漏点清单；总控复核提示：M3 集成 `nDPI` 时需在 Docker/CI 固定发行版 tag，防止 `ndpi_init_detection_module` 在 4.x 与 `dev` 间签名差异）
- **交付文件 2**：`docs/weekly-drill-w1.md` ✅（223 行，W1 共 35 题，已结合 `02` 号项目场景编排）

### 任务单 C → Antigravity（反重力，✅ W1/M1 与 M2 核心并发流表均已完成双绿交付）
- **交付仓库**：独立公开简历仓库 `https://github.com/qizhou101010-ai/netguard-dpi`
- **M1 已完成**：骨架 + Ubuntu 24.04 ASAN/UBSAN CI 绿灯（Commit `395b6b2`，Run `46385454486`）。
- **M2 已完成**：严格按 Grok 合同第 1、3、5 条落地 `SipHash-2-4`、双 SPSC `PacketSlot` 池化所有权（`acquire/release` + 64B 对齐，移除每包冗余 `RawPacket` 拷贝）、单线程独占分片流表（`embryonic`/`established` 分池 + `/24` 限额零分配拒包 + `SYN+RST` 防占槽 + 注入单调时钟侵入式时间轮 + `TIME_WAIT`）以及 `--workers` 多线程 CLI（Commit `71f8f9a`）。Ubuntu 24.04 **ASAN+UBSAN 与 ThreadSanitizer 双并行 CI Run `46388959395` 14/14 全部一次绿灯通过**。

---

## 5. W2 当前执行任务单与闭环进度
- **Muse 任务单 B2（✅ 已完成 `c3abbb1`）**：已交付 `docs/02-m2-edge-cases-and-drill-w2.md`（16 条 M2.5 边界单测规格 `T01–T16` + 35 道 W2 八股题）。总控架构补充：`FragReassembler` 放在 **Reader 单线程（L2 剥离后、对称五元组哈希前）** 而非 Worker 内，这样非首片与极小首片才能汇入同一重组键且保持零锁。
- **Grok 任务单 A2（✅ Code Review 完成，🔄 模拟一面 Q2/Q3/Q4 待用户手答）**：已针对 `71f8f9a` 给出 5 条实网/压测先爆级代码挑刺（非 SYN 打满 `established_pool_` + 裸 ACK 误晋升、池满晋升误删流、空闲分片永不老化、Reader 每包堆解析与 2KB 重复拷贝、时间轮同秒全链扫描），并开出 Q2/Q3/Q4 待齐舟手写作答后追问打分。
- **Antigravity 任务单 C2（✅ M2.5 + A2 全部 5 项修复已完成双绿交付 `102d701`）**：
  - 一次性落地 Grok A2 全部 5 项修复 + M2.5 零堆偏移解析器（Ethernet/802.1Q/QinQ/MPLS/PPPoE/IPv4/IPv6/ICMP 差错内层五元组）+ Reader 侧单线程 `FragReassembler`（四项硬顶 + IPv4 丢重叠片先到者胜 + IPv6 RFC 5722 整条丢弃 + 极小首片保护 + 共享注入时钟）+ 全部 `T01–T16` 与 A2 回归单测。
  - Ubuntu 24.04 **ASAN+UBSAN（0.62s）与 ThreadSanitizer（0.65s）双并行 CI Run `46561849064` 35/35 一次全绿通过**。

## 6. W3 当前执行任务单（用户已指示：先把整个项目做完，面试手答题留到完工后集中练兵）
- **Antigravity 任务单 C3（✅ M3 已完成双绿交付 `76f6f6f`）**：
  - 在 Docker 与 CI 中固定官方发行版 **`ntop/nDPI 4.14`**（`--with-only-libndpi` + `actions/cache@v4` 缓存），严格按 Grok W1 第 4、5 条与 Muse 导读 3.6 节落地：
    - 每 Worker 独占 `NdpiModule`（冷路径初始化/退出互斥序列化保 TSan 洁净，热路径零锁；运行时获取 `ndpi_detection_get_sizeof_ndpi_flow_struct()`；`FlowTable` 声明顺序保证析构严格早于 `NdpiModule`）。
    - 延迟零浪费分配：`ndpi_flow_struct` 仅在有载荷的 `Established`/`UdpActive` 流按需分配（伪造 `Embryonic` SYN 洪泛 0 次 nDPI 分配），唯一释放点统一收敛在 `FlowTable::unlink_and_release()` 调 `ndpi_free_flow()`。
    - L3 精确切片 + `<=16` 包/额外剖析结束快路径截断 + TLS SNI / DNS / HTTP Host 定长数组拷贝。
    - 三类异常检测器 `AnomalyDetector`（单 `/24` 与分布式分片 SYN Flood、抗压缩指针环且不受 nDPI 79 字节截断限制的无损 DNS QNAME 熵值隧道检测、TCP SYN 端口扫描）+ 生产者侧按 `(rule_id, /24)` 滑窗聚合 `AlertAggregator`（仅发边沿事件与周期摘要，队满非阻塞丢弃计 `dropped_alerts`）+ 每 Worker 独立 `SpscQueue<AlertEvent>` 到解耦 `AlertSink` 异步写 JSONL。
  - Ubuntu 24.04 **ASAN+UBSAN（42/42，2.00s）与 ThreadSanitizer（42/42，2.92s）双并行 CI Run `46568897476` 一次全绿通过**。
- **Grok 任务单 A3（✅ 已完成审稿与全部 4 项收口）**：针对 `netguard-dpi` `76f6f6f` 确认 nDPI 生命周期、胚胎池满保活与 Worker→AlertSink 退出顺序已过关，并给出 4 条先爆级代码挑刺（①伪造源 SYN 下三张表 `unordered_map` 每包 O(n) 淘汰 + 聚合表未挡 SPSC + 池满错怪受害者 `/24` + SYN 重传计数 + IPv6 误用 `/32` 且 JSONL 缺 16B 地址；②短 TCP 带 FIN 载荷及半关闭响应未被 nDPI 看见 + `in_pkt_dir` 缺失 + 分类后未即时 `ndpi_free_flow` + 伪造短 `l3_total_len` 盲信；③DNS 裸长度误报 + 23B 切片绕过 + `QR=1` 应答盲区 + TCP DNS 跨段拼接缺失；④横向单端口扫网漏报 + 1-hit 背景桶挤出慢速扫描者 + 隐蔽扫描 FIN/NULL/XMAS 盲区 + 端口扫描按 `/24` 聚合互相压制）。
- **Muse 任务单 B3（✅ 已完成 `927b138`）**：已交付 `docs/02-m3-m4-benchmark-and-drill-w3.md`（M4 48 格压测矩阵规格、Recall/FPR 统计口径、FP-1/FP-2 两类误报降噪模板、`perf`/火焰图/`perf c2c` 命令清单、RK3588 ARM64 交叉编译验收清单及 W3 35 题八股；总控已在 W3 Day 1 Q2 加注 `nDPI 4.14` 单参数 API 勘误）。
- **Antigravity 任务单 C4（✅ A3 全收口 + M4 工程交付三轨全绿 `03f8ac5`）**：
  - 一次性收口 Grok A3 全部 4 项代码挑刺：新增预分配开放寻址 O(1) 时钟淘汰表 `FixedHashTable` 替换热路径 `unordered_map`；聚合表满时折叠进每规则分片溢出窗口（`peer_prefix=0`）保护 255 槽 SPSC 队列；池满只报分片级事件不冤枉受害者；IPv6 升级为真 6 字节 `/48` + 16B JSONL 格式化；短 TCP `FIN` 载荷与半关闭 `TimeWait` 响应继续送 nDPI、补全 `in_pkt_dir` 并在分类完成瞬间立即 `ndpi_free_flow()`（实测 `nDPI 4.14` `flow_struct_size = 1176B`）；DNS 移除裸长度误报并补齐后缀白名单、23B 切片 10s 累计、`QR=1` 应答解析与 64 槽定容 TCP DNS 跨段拼接；扫描检测补齐横向单端口扫多机、1-hit 优先淘汰、FIN/NULL/XMAS 隐蔽扫描及按源主机 IP 聚合。
  - 落地 M4 完整能力与压测工具链：每 Worker 零分配 `LatencyHistogram`（P50/P95/P99/Max 微秒）、严格有效处理口径 `engine_pps` / `engine_gbps` / `drop_rate_pct` 与 `--summary-json`、`--dns-allowlist` / `--syn-trusted-net`、零依赖 100 万包合成生成器 `scripts/generate_synth_pcap.py`、幂等 Recall/FPR 评估脚本 `scripts/eval_recall_fpr.py`、48 格矩阵脚本 `scripts/run_bench_matrix.sh`、`scripts/profile_perf.sh`、RK3588 `aarch64` 工具链文件与零依赖 ARM64 弱内存序压力测试 `tests/spsc_arm64_stress.cpp`。
  - GitHub Actions **三轨 CI（Run `46585756525`）全部一次绿灯**：`Ubuntu 24.04 (ASAN + UBSAN + M4 Smoke)` 49/49（2.79s）+ 20,000 包冒烟 **0 丢包**（`P50=1µs / P99=31µs`）、`Ubuntu 24.04 (ThreadSanitizer)` 49/49（2.19s）、`RK3588 ARM64 Cross-Compile & SPSC Stress`（`aarch64-linux-gnu-g++ -static` + `qemu-aarch64` 500,000 条消息 0 乱序 7.83 Mmsg/s）。
- **Grok 任务单 A4 Part 1 & `02` 最终封板（✅ 已完成 `d99f940`，三轨 CI Run `46588783502` 52/52 全绿）**：
  - 一次性收口 Grok A4 对 `02` 的最后 3 条实网硬伤：① `FlowTable`/`FragReassembler`/`DpiEngine::publish_clock` 全链路增加 `max_clock_forward_jump_us`（默认 60s）未来时间戳跳跃防线，杜绝单个恶意未来包永久锁死时间轮；② `Established` 上收到 `RST` 立刻调 `unlink_and_release(EstablishedReset)` 回池（不再走 10s `TimeWait` 防池耗尽）；③ `FlowEntry::saw_reverse_syn_ack` 支持池满滞留的 `Embryonic` 流在后续 ACK/数据包上重试 `promote_embryonic` 恢复晋升；同时修正 `run_bench_matrix.sh` 非 root 时 CSV 标签为 `unpurged_cold` 并清理所有“RK3588 实体板”措辞。
  - `netguard-dpi` **代码与 CI 正式封板**（Run `46588783502`：`ASAN+UBSAN` 52/52 3.19s + M4 20k 包 0 丢包、`TSan` 52/52 3.44s、`ARM64 QEMU` 500k SPSC 0 乱序 7.06 Mmsg/s），后续仅需用户在 Linux/WSL2 上跑公开 PCAP 矩阵填 README 并集中刷面试题。
- **W4 当前派单（`03` 方案 A 纠偏推进：`netguard-ctl` 纯 Linux C++17 多 Reactor 高并发控制面网关）**：
  - 说明：Muse B4（`5e647c7`）与 Grok A4 Part 2 已作为 RK3588 方案历史留痕归档，其中 `docs/weekly-drill-w4.md` 的 ARM64 弱内存序、背压、`perf`/ASAN/RSS 排查等通用八股仍可直接复习复用。
  - **Muse 任务单 B5（✅ 已完成 `b93e84a`）**：已交付 `docs/03-linux-epoll-reactor-guide.md`（对齐 `chenshuo/muduo` 源码核心调用链与 L1–L8 踩坑清单）与 `docs/03-m1-m2-edge-cases.md`（C01–C14 边界单测规格）。
  - **Grok 任务单 A5（✅ 已完成并登记 `5674fad`）**：给出 `netguard-ctl` M1–M2 C1→C5 冻结实现合同（6 步 `pending_ready_` ET 循环、5 组先炸测试 `NgCtl.C1–C5`）与 M3 公平压测口径（双 `netns` + `veth` + 自带闭环压测器 + `HdrHistogram` + 9 条一票作废红线）。
  - **Antigravity 任务单 C5（✅ M1–M3 全量工程交付且三轨 CI 全绿 `73825a9`）**：
    - 独立公开仓库 `https://github.com/qizhou101010-ai/netguard-ctl`（46 文件），完整实现 `EventLoop`（6 步 ET + `pending_ready_` 循环、`eventfd`/`timerfd` 水平触发）、`EPollPoller`、`Channel`（`tie(weak_ptr)` + 独立 `removed_` 防半关闭排空跳过）、`Buffer`（`readv` 64KiB 栈上 `extra_buf` 慢路径溢出）、`Acceptor`（`accept4` 循环 + `EMFILE` 退避）、`TcpConnection`（64KiB 量子读写、水位滞回 `[L,H]`、硬顶 `C` 零分配拒收、空闲/组包双 `WheelNode`）、`TcpServer`（R1/RN + `SO_REUSEPORT` + 有序停机）、`IntrusiveTimingWheel`、`AsyncLogger`（`L0`/`Lsync`/`Lasync` + 复用 `02` `SpscQueue`）、`BinaryCodec`（`NG01` 12B 头 ≤256KiB）、`HttpCodec`（增量状态机 + 400/413/431 + Keep-Alive/HEAD）、`ControlPlaneServer`（4B 协议锁定 + 16/8 流水线背压 + 4 条桩路由）、自带闭环压测器 `ngctl_bench`（`HdrHistogram` + 计划时刻防 coordinated omission + 多源 IP 短连接）、`scripts/run_m3_bench_matrix.sh`（双 `netns` + `veth` 公平矩阵与 9 条作废检查）与 `scripts/profile_perf.sh`。
    - GitHub Actions **三轨 CI（Run `46603644613`）全部 `success`**：
      - `Ubuntu 24.04 (ASAN + UBSAN)`：15/15 PASSED + `--gtest_repeat=3 --gtest_break_on_failure` 45/45 PASSED（~2.29s/轮，0 泄漏、0 UAF、0 UB，不降级任何 `ASAN_OPTIONS`）；
      - `Ubuntu 24.04 (ThreadSanitizer)`：15/15 PASSED（0 data race、0 死锁）；
      - `Release M3 Smoke & ARM64 Cross-Compile (QEMU)`：`-O2 -DNDEBUG` 构建 + loopback 调试冒烟（`path=lo` 仅调试不进 M3 排名：HTTP Keep-Alive 324k QPS P99=253µs、Binary `NG01` 400k QPS P99=261µs、2,177,087 条请求日志 SPSC 异步落盘 `high_water_total=0 / log_drop_total=0 / errors=0`）+ `aarch64` 交叉编译 + `qemu-aarch64` 500,000 条 SPSC 消息 0 乱序（9.48 Mmsg/s）。
  - **Grok 任务单 A6（✅ 已完成审稿，不放行 2 条阻断项 + 1 条 VmRSS 偏软提示）**：确认 Reactor 主路径（ET 量子、`pending_ready_`、`Channel::tie`、`eventfd`、时间轮、HTTP/二进制状态机）与 C1–C5 爆炸单测符合 A5 合同；指出 2 条压测/实网阻断项：① `ngctl_bench --mode short` 发 `Connection: close` 致服务端先发 FIN、`TIME_WAIT` 堆在 `ng_srv`，且 `run_m3_bench_matrix.sh` 未统计/校验 `ng_srv` `TIME_WAIT` 增量；② `POST /api/v1/allowlist`、二进制 `type=3` 告警灌入与 `GET /api/v1/alerts` 全堵在单把 `state_mutex_` 上且做 `vector::erase(begin)` + 锁内堆分配/整表拼接，且脚本未校验 `RN_minus1 < RN`（128B 与 4KiB）；另提示 C4/C5 `VmRSS` 断言带 `rss_after > rss_before` 放宽且未单独断言 `rss_after_16`。Q2/Q3/Q4 继续挂起。
  - **Antigravity 任务单 C6（✅ A6 全部收口并通过三轨 CI `ff68c3c`）**：
    - ① **短连接客户端主动关闭与脚本双侧红线**：保持 C5 `Connection: close` / HTTP/1.0 协议路径不变；`bench/ngctl_bench.cpp` 在 `--mode short` 改发 HTTP/1.1 `Connection: keep-alive`，读完响应后由客户端先 `shutdown(SHUT_WR)` 并等待服务端 `onHalfClose` 被动 FIN (`recv == 0`) 再复用槽位；`scripts/run_m3_bench_matrix.sh` 同时采集并校验 `ng_srv` / `ng_cli` `TIME_WAIT`（`srv_tw_delta > 16` 或 `srv_tw_after > 16` 自动判 `INVALID:srv_time_wait_nonzero`）、按 4-IP 端口上限自动限速 `< 0.8×` 并校验上限、新增 `RN_minus1_http_1k_4KiB` 并在矩阵结束后强制自动校验 `RN_minus1 < RN`（128B 与 4KiB 不降即标 `INVALID:core_removal_no_drop`）。
    - ② **按 I/O 线程分片的预分配固定环（`include/netguard_ctl/fixed_ring.hpp`）**：新建缓存行对齐的 `ShardedFixedRing` 与每分片 `ShardCounter` 替换 `state_mutex_` + `std::vector`；热路径写入只落本 Sub-Reactor 独占分片，O(1) 淘汰最旧槽 + 1–2 次连续 `memcpy` 零堆分配（0 跨核锁竞争）；`GET /api/v1/alerts` 逐分片在锁外预留缓冲、锁内零分配 `memcpy` 换出快照，排序与 JSON 拼接全在锁外完成。
    - ③ **VmRSS 严格断言与 3 组回归单测**：去掉 `test_c4`/`test_c5` 所有 `if (rss_after > rss_before)` 放宽并补齐 `rss_after_16 < rss_before + 8192` 独立断言；新增 `FixedRing_WraparoundOverwriteAndSnapshotOrder`（含 10,000×4KiB = 40MiB 热路径写入 `VmRSS < 1MiB` 零分配证明）、`Sharded4KiBPostAndAlertIngestConcurrentSnapshot`（4 Sub-Reactor 并发 4KiB POST + `type=3` 含 32KiB 告警 + `GET /api/v1/alerts`）与 `ShortConnClientActiveCloseLeavesServerPassive`。
    - GitHub Actions **三轨 CI（Run `46611006811`）全部 `success`**：
      - `Ubuntu 24.04 (ASAN + UBSAN)`：18/18 PASSED + `--gtest_repeat=3 --gtest_break_on_failure` 54/54 PASSED（~2.50s/轮，0 泄漏/0 UAF/0 UB）；
      - `Ubuntu 24.04 (ThreadSanitizer)`：18/18 PASSED（0 data race/0 死锁）；
      - `Release M3 Smoke & ARM64 Cross-Compile (QEMU)`：`bash -n` 语法通过；loopback 调试冒烟（`path=lo` 仅冒烟不进 M3 排名）：HTTP 128B `171,998 QPS`、HTTP 4KiB POST 分片环 `155,885 QPS`（`p99=326µs`）、Binary `NG01` `202,446 QPS`、短连接 `400 QPS` 内核 `ss` 实测 **`server TIME_WAIT (sport=:19080) = 0`、`client TIME_WAIT (dport=:19080) = 1216`**、异步日志 1,584,747 条 100% 精确落盘（`high_water_total=0 / log_drop_total=0`）+ `aarch64` `qemu-aarch64` 500k SPSC 0 乱序（19.11 Mmsg/s）。
  - **Grok 任务单 A7（✅ 已正式「放行封板」）**：复核 `73825a9..ff68c3c`（`1dbc9f4`、`ff68c3c` 共 8 文件），确认 Reactor 主路径与 C1–C5 未被改动，短连接客户端主动关闭与 `run_m3_bench_matrix.sh` 双侧 `TIME_WAIT`/0.8×上限/`RN_minus1` 校验、4KiB POST / `type=3` / `GET /api/v1/alerts` 的 `ShardedFixedRing` 与分片计数、以及收紧后的 VmRSS 断言和 Run `46611006811` 三轨 CI（含内核 `ss` 门禁）全部对齐，实网与双 netns 压测路径无先爆缺口，**正式放行封板**。双项目（`02` + `03`）至此全部完成代码封板，正式进入新窗口阶段：**本地 Linux/WSL2 实机跑数回填 README + 简历 STAR 撰写 + 集中模拟面试（含暂挂的 Grok A2 Q2/Q3/Q4，原题已落盘至 `docs/interview-pending-questions.md`，总交接入口见根目录 `HANDOFF.md`）**。

---

## 7. 总控变更记录
- **2026-12-01 | Antigravity（总控，新窗口实机跑数与简历收官）**：在本机 VMware Workstation 17 VT-x Ubuntu 22.04.5 LTS（i7-13650HX 10 vCPU / 7.8 GiB RAM，开启硬件 `vPMC`，测后已恢复 `.vmx` 原配置 2 核 / 3792MB）完成双项目全量实机压测、火焰图采集、README 回填与简历 STAR 交付：① **`netguard-dpi` M4**：完成 100 万包 `1/2/4/8` Worker × `nDPI off/on` × 真实 `drop_caches` `cold/warm` 16 格矩阵（4 Worker nDPI 全开将单核 `2.33%` 丢包降至 **`0.000%`**，热缓存 **`2.78 Mpps` / `1.65 Gbps`**，P99 `1µs`，峰值 RSS `122.8 MiB`）、硬件 `perf`（**IPC `2.30`**，生成 `docs/bench/flame-oncpu.svg` 并定位到空闲 Worker `39.39%` 耗在 `AlertAggregator::flush_expired`）、**100 万包全量 ASAN+UBSAN（2.11s）与 TSan（6.30s）0 泄漏/0 越界/0 竞态实机门禁**、以及 4 核可控带标签 FP-1/FP-2 降噪对照（DNS FP `8→0`、SYN FP `1→0`，Recall 100%，如实标注 UNB `cicresearch.ca` 实测期间不可达未伪造公开集分数）；② **`netguard-ctl` M3**：完成官方 `ulimit -n 65536`、10s 预热 + 30s 测量双 `netns` + `veth` 11 格矩阵（**11/11 全部 `VALID`**，绝无 `path=lo`：`R1` `137.2k` → `RN` **`788.3k QPS` (5.74×)**，`RN-1` 实降 `-55.3%` / `-30.5%`，`mpstat` 确认服务端 I/O 99.8% 满载、客户端 4 核 `72.8%–76.6% < 80%`；Binary `NG01` **`727.0k QPS`**；4KiB 分片环 POST **`352.0k QPS`**；tmpfs `Lasync` **`599.8k QPS`** 较 `Lsync` +25.7% 且 2,318 万条 0 丢条；ext4 真实磁盘 `Lasync` 较 `Lsync` +23.6% 0 丢条；短连接 4-IP `ng_srv TIME_WAIT = 0` vs `ng_cli = 32,768`）与 `docs/bench/ngctl_perf.svg`（4,565 采样）；③ 双仓库 README 已回填并归档原始证据至 `docs/bench/`，同步在 `tong-a/docs/resume-star-dual-project.md` 完成中英文 STAR 简历与防穿帮口径，未触碰已暂停的 `01`/`04`，未剧透 `docs/interview-pending-questions.md` Q2/Q3/Q4。下一棒：**用户亲手手答 Q2/Q3/Q4 开启模拟一面（以及可选通过 UNB 官网表单下载公开 PCAP 后一键补跑 `eval_recall_fpr.py`）**。
- **2026-12-01 | Grok（A7 放行封板）& Antigravity（总控交接落盘）**：Grok A7 复核 `netguard-ctl` `73825a9..ff68c3c` 后正式**放行封板**，`02`（`netguard-dpi` `52e4166`）与 `03`（`netguard-ctl` `ff68c3c`）双项目代码与三轨 CI 全部封板；同步沉淀 `docs/interview-pending-questions.md`（原样抢救并保留 Grok A2 暂挂的 Q2/Q3/Q4 题干，零剧透）与根目录 `HANDOFF.md`（单页交接快照），切换至全新 0 压缩聊天窗口推进下一阶段：**本地 Linux/WSL2 实机压测回填 README + 简历 STAR 精修 + 模拟面试冲刺**。
- **2026-12-01 | Antigravity（总控）**：验收并一次性收口 Grok A6 对 `netguard-ctl` 的全部 2 条阻断项与 VmRSS 断言收紧（Commit `1dbc9f4` → `ff68c3c`，三轨 CI Run `46611006811` 全绿）：① `ngctl_bench --mode short` 改发 HTTP/1.1 `keep-alive` + 客户端主动 `shutdown(SHUT_WR)` 等对端被动 FIN，`run_m3_bench_matrix.sh` 补齐 `ng_srv`/`ng_cli` 双侧 `TIME_WAIT` 校验、4-IP 0.8× 上限校验、`RN_minus1_http_1k_4KiB` 及 128B/4KiB 抽核必降自动判废；② 新增 `ShardedFixedRing`（每 I/O 线程独立缓存行对齐预分配定容环，O(1) `memcpy` 零堆分配 + `GET /api/v1/alerts` 锁外排序拼接）与每分片 `ShardCounter` 彻底消除 `state_mutex_` 与 `erase(begin)`；③ 收紧 C4/C5 全部 `VmRSS` 断言（含 `rss_after_16`）并新增 3 组回归单测，CI 实测 ASAN 18/18 + 3×54/54、TSan 18/18、Release 4KiB POST 155.9k QPS 及内核 `ss` `server TIME_WAIT = 0` vs `client TIME_WAIT = 1216`。下一棒：**Grok（Ask 纯问答单轮）执行任务单 A7 复审 `netguard-ctl` `ff68c3c` 并确认封板**。
- **2026-12-01 | Antigravity（总控）**：完成 `03`（`qizhou101010-ai/netguard-ctl`）任务单 C5 M1–M3 全量工程交付并通过三轨 CI（Commit `73825a9`，Run `46603644613`：`Ubuntu 24.04 ASAN+UBSAN` 15/15 + 3x 复跑 45/45 零泄漏/零 UAF、`ThreadSanitizer` 15/15 零竞态、`Release M3 Smoke & ARM64 QEMU` loopback 调试冒烟 217.7 万条请求 SPSC 异步日志零丢条且 `high_water_total=0` + `aarch64` 500k SPSC 0 乱序）；同步沉淀了半关闭 `Channel::removed_`、`EventLoop::runInLoopSync` 与 `EventLoopThread::stopAndJoin` 退出竞态、`ControlPlaneServer` 流水线恢复读零冗余 `readv` 与 Linux loopback SWS 零窗口避坑等关键工程修复。下一棒：**Grok（Ask 纯问答单轮）执行任务单 A6 终审 `netguard-ctl` `73825a9`**。
- **2026-12-01 | Antigravity（总控）**：① 在 `netguard-dpi` 收口 Grok A4 Part 1 最后 3 条实网硬伤（未来时间戳跳变防护、Established `RST` 立即回池、池满滞留 `Embryonic` 后续包重试晋升）+ 3 条先炸回归单测（Commit `d99f940`，三轨 CI Run `46588783502` **52/52 一次全绿 + M4 20k 包 0 丢包**），并清理“RK3588 实体板”措辞，`02` 号项目代码正式封板；② 用户明确手里无 RK3588 开发板并拍板 **方案 A**，将 P1 副战 `03` 正式纠偏为 **零硬件、纯 Linux C++17 多 Reactor 高并发网络服务与安全控制面（`netguard-ctl`）**，保留 Muse B4 (`5e647c7`) 留痕，并派发 Grok 任务单 A5 与 Muse 任务单 B5。
- **2026-12-01 | Antigravity（总控）**：验收 Grok A3 4 项代码挑刺与 Muse B3（`927b138`），在 `netguard-dpi` 完成 **A3 全部收口 + M4 压测/延迟直方图/白名单/ARM64 SPSC 工具链**（Commit `15416c2` → 严格有效吞吐口径修正 `03f8ac5`），GitHub Actions **三轨 CI（Run `46585756525`：ASAN+UBSAN 49/49 2.79s + M4 20k 包 0 丢包冒烟、TSan 49/49 2.19s、RK3588 ARM64 静态交叉编译 + QEMU 50 万条 SPSC 消息 0 乱序 7.83 Mmsg/s）全部一次绿灯通过**；顺手勘误 `docs/02-m3-m4-benchmark-and-drill-w3.md` W3 Day 1 Q2 的 `nDPI 4.14` 单参数签名细节。下一步派发 **Grok 任务单 A4**（`02` M4 终审 + `03` RK3588 5 条先爆合同）与 **Muse 任务单 B4**（`RKNPU2`/`RGA` 导读 + W4 八股），随后启动 P1 副战 `03` (`rk3588-cpp-pipeline`)。
- **2026-12-01 | Antigravity（总控）**：按用户指示先推进完整工程交付（面试手答题留待项目完工后集中冲刺），在 `netguard-dpi` 完成 **M3（固定 tag `nDPI 4.14` + 每 Worker 独占模块与 `<=16` 包快路径 + 统一 `unlink_and_release()` 释放 + 三类异常检测 + 生产者侧滑窗聚合与每 Worker 独立 SPSC 异步 JSONL 落盘）**（Commit `76f6f6f`），GitHub Actions Ubuntu 24.04 **ASAN+UBSAN（2.00s）与 ThreadSanitizer（2.92s）双并行 CI Run `46568897476` 42/42 一次全绿通过**；已发布 Grok 任务单 A3（M3 代码审稿）与 Muse 任务单 B3（M4 压测规格与 W3 八股）。
- **2026-12-01 | Antigravity（总控）**：验收 Muse 任务单 B2（`c3abbb1`）与 Grok 任务单 A2 5 条代码级挑刺，在 `netguard-dpi` 完成 **M2.5 + A2 五项修复 + T01–T16 全套单测**（Commit `102d701`），GitHub Actions Ubuntu 24.04 **ASAN+UBSAN 与 ThreadSanitizer 双 Job（Run `46561849064`）35/35 一次全绿通过**；下一步等用户手答 Grok Q2/Q3/Q4 后切入 M3（固定 tag `nDPI` + 告警滑窗聚合）。
- **2026-11-30 | Antigravity（总控）**：完成 `netguard-dpi` M2 交付（Commit `71f8f9a`），GitHub Actions Ubuntu 24.04 **ASAN+UBSAN 与 ThreadSanitizer 双 Job（Run `46388959395`）14/14 全绿通过**；解锁 W2 三 AI 派单（Muse B2 / Grok A2 / Antigravity M2.5）。
- **2026-11-30 | Antigravity（总控）**：合入 Grok 任务单 A 完整评审至 `projects/02-linux-cpp-dpi-gateway.md`，W1 三项任务 3/3 全部闭环；正式转入 M2（SipHash-2-4 + 双 SPSC `PacketSlot` 池 + 单线程分片流表 + 时间轮 + ASAN/TSan 双 CI）编码阶段。
- **2026-11-30 | Antigravity（总控）**：登记任务单 B（Muse `e110b77`）与任务单 C（Antigravity `netguard-dpi` `395b6b2` + Ubuntu 24.04 ASAN CI Run `46385454486` 全绿）完成状态。当前 W1 进度：**2/3 完成，仅等 Grok 任务单 A 架构评审与 8 道面试题回传**。
- **2026-11-30 | Antigravity（总控）**：重写全局调度板，登记 `agents/antigravity.md`，新增 `02` 主战案卷，升级 `03` 为纯 C++ RK3588 副战案卷，归档 `01`/`04` 为 `paused`，并发布 W1 三 AI 精确分发任务单。下一棒：**Grok 执行任务单 A，Muse 执行任务单 B，Antigravity 待命启动 W1 环境与 M1 骨架**。
