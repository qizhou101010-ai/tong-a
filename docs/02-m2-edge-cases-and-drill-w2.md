# M2.5 边界单测设计清单与 W2 每日 5 问八股抽测

> 对应案卷：`projects/02-linux-cpp-dpi-gateway.md`（P0 主战，M2/M2.5）；Grok 评审第 2 条全文见案卷 `## Grok W1 架构评审与面试拷打题`。
> 任务来源：`AGENTS.md` 第 5 节「Muse 任务单 B2」。
> 工程锚点：`qizhou101010-ai/netguard-dpi` 提交 `71f8f9a`（M2 已落地，ASAN+UBSAN 与 TSan 双 CI 14/14 全绿）。
> 本文只写**测试设计与八股**，不改动工程实现。M2.5 代码由 Antigravity 按任务单 C2 落地；本文 §A.2 的接口名与建议值是**给 C2 的设计建议**，落地时以实际头文件为准。
> 不涉及已暂停的 `01` / `04` 案卷。

---

## A. M2.5 边界单测设计清单

### A.1 已落地事实（`71f8f9a`，写用例前先对齐）

下表每一行都直接对应 `71f8f9a` 头文件里的名字，用例断言只依赖这些已存在的可观测行为，不依赖未落地的内部函数。

| 已有构件 | 头文件与关键事实 | M2.5 用例怎么用它 |
|---|---|---|
| `PacketSlot` | `packet_slot.hpp`：定长 POD，`kMaxSlotBytes = 2048`；字段有 `l3_offset`、`copy_len`、`truncated`、`is_ipv4`、`is_ipv4_fragment`、`is_malformed`、`vlan_id` / `has_vlan`、`l4_proto`、`flow`（`FlowKey`）、`sym_hash` | 分片输入就是带 `is_ipv4_fragment = 1` 的 `PacketSlot`；重组输出是拼好的完整数据报对应的新 `PacketSlot`（或等价的 L3 缓冲），再走原有管线 |
| `SpscQueue<T>` | `spsc_queue.hpp`：严格 SPSC；`try_push` 满了返回 `false` 不阻塞；`head_` / `tail_` 各 `alignas(64)`；生产者 `release` 发布、消费者 `acquire` 观察 | 重组不改变队列契约：重组器在 worker 线程内同步跑，不跨线程、不另起队列 |
| `FlowTable` | `flow_table.hpp`：单线程独占；`FlowState`（`Embryonic` / `Established` / `TimeWait`）；分池默认值 `max_embryonic_flows = 1024`、`max_established_flows = 8192`、`max_embryonic_per_slash24 = 64`；`embryonic_timeout_us = 2s`、`established_timeout_us = 30s`、`time_wait_us = 10s`；`kWheelSlots = 128` 侵入式时间轮；`advance_clock(now_us)`（回退钳制并计数 `clock_regressions`）；`on_packet(slot)` 返回 `FlowEntry*` 或 `nullptr`；统一出口 `unlink_and_release()` | **核心断言点**：重组失败的包不准进 `on_packet`、不准占 embryonic 配额；重组成功的完整包才进流表；超时用同一个注入时钟 |
| `DpiEngine::decode_to_slot` | `engine.hpp`：把 `RawPacket` 解码成自包含的 `PacketSlot`，剥离 Ethernet + VLAN / QinQ；每 worker 一条 `free_queue` → `work_queue` 双 SPSC + 独占 `FlowTable`；`WorkerShard` 按 64B 对齐 | L2 剥离已落地，M2.5 接在它后面：剥离 → 分片判断 → 重组 → 对称键；QinQ 用例断言的是**剥离后对称键一致**，不是重写剥离逻辑 |

### A.2 M2.5 重组器设计约定（建议值，落地以 C2 为准）

- **归属**：重组器归 worker 线程独占，与 `FlowTable` 同线程、同生命周期；不引入跨线程共享，不另起锁。
- **管线顺序**：剥净 L2（Ethernet / 802.1Q / QinQ / MPLS / PPPoE）→ 判断是否分片 → 是则进重组器，拼成完整数据报后才算对称五元组 → `FlowTable::on_packet`。**非首片没有端口，极小首片也没有完整 L4 头，两者都不准直接算五元组。**
- **重组键**：`(地址族, src, dst, proto, frag_id)`，与 worker 对称键分开；IPv4 的 16 位 Identification 与 IPv6 的 32 位 ID 不混用。
- **四项硬顶**（建议值，配置化，超限不分配）：

| 硬顶 | 建议值 | 超限行为 |
|---|---|---|
| 单键片数 | 32 片 | 丢弃整条重组并计数 |
| 单键字节数 | 65535 字节（IPv4 数据报上限） | 丢弃整条重组并计数 |
| 未完成条目总数 | 1024 条 | 新分片键直接丢弃并计数，旧条目不受影响 |
| 单键超时 | 2s，与流表用同一个注入时钟 | 超时释放条目并计数，迟到的片按新键处理，不复活旧条目 |

- **计数器命名建议**（与 `FlowTableStats` 风格一致，落地时进 `ReassemblyStats` 或并入 `FlowTableStats`，二选一）：`fragments_received`、`reassembled_ok`、`overlap_dropped`、`tiny_first_fragment_seen`、`reassembly_timeout_expired`、`reassembly_cap_exceeded`、`icmp_inner_hit`、`icmp_inner_miss`。
- **用例写法约定**：每条用例写成 `TEST_F` 形式，构造只用 `PacketSlot` + 注入时钟（不依赖真实 PCAP 文件，不依赖网络），断言只用三类可观测结果——（1）有没有交付完整包、（2）流表状态/计数器变没变、（3）计数器加没加。凡是本文写了具体函数名的地方都是建议名，翻译成 GoogleTest 时以 C2 落地的头文件为准。

### A.3 测试用例清单（16 条，均可直接翻译成 GoogleTest）

#### T01. IPv4 乱序三片重组成功，且恰好交付一次

- **用例名建议**：`TEST_F(ReassemblyTest, OutOfOrderThreeFragmentsReassemblesOnce)`
- **构造**：同一 `(src, dst, TCP, id=0x1234)` 的三片，payload 长度分别为 1480 / 1480 / 100 字节，偏移 0 / 1480 / 2960，到达顺序故意打乱为 1480 → 2960 → 0。
- **断言**：前两片到达时无交付；第三片到达后恰好交付一次；交付的完整数据报 payload 与原文逐字节一致；能从中取出正确的 TCP 源/目的端口；重组条目已从未完成表删除。

#### T02. 极小首片不足 L4 头：不等齐不建流，补齐后重组成功

- **用例名建议**：`TEST_F(ReassemblyTest, TinyFirstFragmentWaitsForRest)`
- **构造**：首片 payload 只有 8 字节（小于 TCP 头 20 字节），`MF=1`，偏移 0；随后补第二片（偏移 8，含剩余 TCP 头与数据）。
- **断言**：只有首片时不交付、不建 embryonic 流、不算五元组；补齐后重组成功并交付；`tiny_first_fragment_seen` 计数 +1。

#### T03. 极小首片 + 后续片丢失：2s 超时释放，不留僵尸条目

- **用例名建议**：`TEST_F(ReassemblyTest, TinyFirstFragmentTimesOut)`
- **构造**：同 T02 的 8 字节首片，之后不再来任何片；注入时钟向前推 2s（与流表同一个 `advance_clock` 语义）。
- **断言**：超时后未完成条目数减 1，`reassembly_timeout_expired` 计数 +1；超时后再来迟到的尾片，按新键处理，不复活旧条目、不拼出半截包。

#### T04. IPv4 重叠分片：重叠片丢弃，先到者胜，重组仍能完成

- **用例名建议**：`TEST_F(ReassemblyTest, OverlappingFragmentDroppedFirstWins)`
- **构造**：片 A（偏移 0，长度 1480）先到；片 B（偏移 1472，长度 1480，即与 A 重叠 8 字节，内容故意写不同）后到；再补尾片（偏移 2960）。
- **断言**：片 B 被丢弃，`overlap_dropped` 计数 +1；重组结果中重叠区的字节等于片 A 的内容（先到者胜，不覆盖）；重组仍能完成并交付。

#### T05. IPv6 重叠分片：按 RFC 5722 整条丢弃

- **用例名建议**：`TEST_F(ReassemblyTest, Ipv6OverlappingFragmentDiscardsWholeDatagram)`
- **构造**：IPv6 分片头（32 位 ID），两片存在任何字节重叠（哪怕只重叠 1 字节）。
- **断言**：整条重组丢弃，`overlap_dropped` 计数 +1；不交付、不建流；后续再来属于同一 ID 的片，不复活已丢弃的条目。

#### T06. 单键超片数硬顶：超限整条丢弃，不分配新内存

- **用例名建议**：`TEST_F(ReassemblyTest, PerKeyFragmentCountCapDropsWholeDatagram)`
- **构造**：同一重组键连续发 33 片小片（建议上限 32 片），每片 8 字节、偏移递增，均未结束（`MF=1`）。
- **断言**：第 33 片到达时整条丢弃，`reassembly_cap_exceeded` 计数 +1；未完成条目数不增；重组器内存占用不随片数继续增长（用 ASAN + 计数器双重验证）。

#### T07. 单键超字节硬顶：累计超 65535 字节即丢弃

- **用例名建议**：`TEST_F(ReassemblyTest, PerKeyByteCapDropsWholeDatagram)`
- **构造**：同一重组键发多片，累计 payload 超过 65535 字节（如 45 片 × 1480 字节），且始终未收到尾片。
- **断言**：累计超限的瞬间整条丢弃，`reassembly_cap_exceeded` 计数 +1；不交付、不建流。

#### T08. 未完成条目总数硬顶：表满时新键直接丢，旧条目不受影响

- **用例名建议**：`TEST_F(ReassemblyTest, PendingEntryCapDropsNewKeysOnly)`
- **构造**：用互不相同的 `(src, dst, proto, frag_id)` 填满 1024 条未完成条目（每条只发一片）；再发一个全新键的首片。
- **断言**：新键首片直接丢弃，`reassembly_cap_exceeded` 计数 +1；已有的 1024 条仍可正常收片、重组、超时释放，不被新键挤掉。

#### T09. 2s 超时：只发首片，超时释放；超时后尾片不再拼

- **用例名建议**：`TEST_F(ReassemblyTest, ReassemblyExpiresAfterTwoSeconds)`
- **构造**：发首片（偏移 0，`MF=1`）；注入时钟推到 `首片时间 + 2s`，触发超时扫描；随后发原尾片（偏移 1480，`MF=0`）。
- **断言**：超时扫描后条目释放，`reassembly_timeout_expired` 计数 +1；迟到的尾片因无对应条目被丢弃，不交付半截包。

#### T10. 超时边界：1.999s 的尾片有效，2.001s 的尾片已失效

- **用例名建议**：`TEST_F(ReassemblyTest, TimeoutBoundaryIsExact)`
- **构造**：两组对照。A 组：首片后 1.999s 发尾片；B 组：首片后 2.001s 发尾片（中间触发一次超时扫描）。
- **断言**：A 组重组成功并交付；B 组不交付，`reassembly_timeout_expired` 计数 +1。边界值用注入时钟精确控制，不依赖真实 sleep。

#### T11. ICMP Port Unreachable 内层命中已有流：只查不建

- **用例名建议**：`TEST_F(ReassemblyTest, IcmpErrorInnerTupleHitsExistingFlow)`
- **构造**：先发一条 UDP 包建立已有流（进 `FlowTable::on_packet`， embryonic 或 established 均可）；再发 ICMP Type 3 Code 3（Port Unreachable），外层是网关 → 本机，内层是该 UDP 流的五元组。
- **断言**：内层五元组查到已有流，`icmp_inner_hit` 计数 +1；流表总条目数不变，不新建任何流；外层网关五元组不建流。

#### T12. ICMP Port Unreachable 内层未命中：丢弃，不新建业务流

- **用例名建议**：`TEST_F(ReassemblyTest, IcmpErrorInnerTupleMissCreatesNoFlow)`
- **构造**：不预先建流，直接发 ICMP Type 3 Code 3，内层五元组指向一条不存在的流；同时记录发包前后 embryonic 池占用。
- **断言**：该包被丢弃，`icmp_inner_miss` 计数 +1；流表总条目数不变，embryonic 池占用不变；攻击者用伪造 ICMP 刷流表时，池不增长。

#### T13. QinQ 剥离：双层 VLAN 正反向包算出同一对称键

- **用例名建议**：`TEST_F(ReassemblyTest, QinQStrippedBeforeSymmetricHash)`
- **构造**：正向包带双层 802.1Q（外层 `0x88a8` / 内层 `0x8100`），内层 EtherType 为 IPv4；反向包不带 VLAN；两者是同一条 TCP 流的两个方向。
- **断言**：两包剥离后算出的对称键相同，落入同一 worker；`decode_to_slot` 已落地的剥离逻辑不被 M2.5 绕过；`vlan_id` 语义以 C2 落地为准，本用例不断言它的取值，只断言对称键一致。

#### T14. MPLS / PPPoE 剥离后分片进重组器；未知隧道只当 L3 流

- **用例名建议**：`TEST_F(ReassemblyTest, MplsStrippedThenFragmented)`
- **构造**：MPLS 标签栈（1–2 个标签）后接 IPv4 分片（首片 + 尾片）；另造一个无法剥离到 IP 的未知隧道包。
- **断言**：MPLS 包剥离后按分片进重组器，重组成功后正常交付；未知隧道包不解析内层、不算内层五元组，只作为一条 L3 流计数（与 Grok 第 2 条“未知隧道保持为一条 L3 流”一致）。

#### T15. 分片与流表联动：重组完成前不占 embryonic 配额

- **用例名建议**：`TEST_F(ReassemblyTest, FragmentsDoNotConsumeEmbryonicQuota)`
- **构造**：把 embryonic 池先填到只剩 1 个空位；再发一条新 TCP 流的 SYN 首片（分片，`MF=1`，只有 8 字节），不发尾片；随后发一条完整（未分片）的 SYN。
- **断言**：分片 SYN 不占 embryonic 配额，完整 SYN 仍能建流；`FlowTableStats.dropped_embryonic_pool_full` 不因分片 SYN 而增加；重组成功后，该流的 SYN 才进流表。

#### T16. 注入时钟回退：重组超时不倒拨，与流表同语义

- **用例名建议**：`TEST_F(ReassemblyTest, ClockRegressionDoesNotRewindReassembly)`
- **构造**：发首片后把注入时钟向后推 1s，再回退 50ms（模拟 PCAP 时间戳回退），再推 1.1s 触发超时扫描。
- **断言**：超时按“回退被钳制”的语义触发（与 `FlowTable::advance_clock` 一致），不重复触发、不跳过超时；`clock_regressions` 计数 +1；条目恰好释放一次。

### A.4 落地检查清单（C2 合入前逐项打勾）

- [ ] 16 条用例全部有 GoogleTest 翻译，T01–T16 在 `tests/` 里按名可查；无用例依赖真实 PCAP 文件或真实 sleep。
- [ ] 四项硬顶（片数 / 字节 / 条目 / 2s 超时）均为配置项，超限路径有计数器，计数器可在 `EngineSummary` 或 stats 接口读出。
- [ ] 重叠策略分版本写死：IPv4 先到者胜 + 丢重叠片；IPv6 按 RFC 5722 整条丢弃；两者各有单测（T04 / T05）。
- [ ] ICMP 差错全程只查不建：命中与未命中各有单测（T11 / T12），且 embryonic 池占用不变可断言。
- [ ] 重组器与流表共用注入时钟；PCAP 时间戳回退时钳制并计数（T16），离线回放不依赖墙钟。
- [ ] ASAN + UBSAN + TSan 下跑全部 16 条用例，0 泄漏、0 越界、0 数据竞争；重组超时释放路径走 `unlink_and_release()` 同款统一出口，不另写释放分支。

---

## B. W2 每日 5 问八股抽测（2026-12-07 ~ 2026-12-13）

> 用法与 W1 相同：每天 15 分钟，遮住要点口头答，答不出再看踩分点；答错的题号记下来，周末复盘重答。
> 每题踩分要点 3–5 句，答到要点即算过；面试官追问时会按要点逐句展开，不要只背关键词。

---

## Day 1 — 周一 12-07：`memory_order_acquire` / `release` 基础

### Q1. `release` 存储和 `acquire` 加载配对时，到底保证了什么？
踩分：
- 配对成功时构成 synchronizes-with：生产者 `release` 之前的所有写，对 `acquire` 读到该值之后的消费者全部可见。
- 它保证的是跨线程的可见性顺序，不是“写立刻到内存”，也不要把它说成内存屏障本身。
- `release` 只约束自己之前的写不被重排到它之后，`acquire` 只约束自己之后的读不被重排到它之前。
- 没有配对的 `release` / `acquire` 各自没有意义，单看一端背不出这条链就是没答到点上。

### Q2. 为什么 SPSC 里生产者写槽数据用普通写，发布 `head` 时用 `release` 就够了？
踩分：
- 普通写 + `release` 发布是标准模式：`head` 的 `release` 存储把之前所有普通写一起“发布”出去，消费者 `acquire` 读到新 `head` 就能看到完整的槽数据。
- 不需要把每个字段都写成原子变量，那样既慢又没必要，面试官要听的就是“数据用普通写、发布点用 `release`”这个分工。
- 反过来如果先发布 `head` 再写数据，消费者可能读到半截槽，这是典型的发布顺序错误。
- `71f8f9a` 的 `try_push` 就是这个顺序：先 `buffer_[h] = item`，再 `head_.store(next, release)`。

### Q3. `try_push` 里 `head_` 用 `relaxed` 加载、`tail_` 用 `acquire` 加载，为什么这样分是安全的？
踩分：
- `head_` 只由生产者自己写，自己读自己的 `head_` 不需要同步，`relaxed` 足够。
- `tail_` 是消费者写的，生产者读它是为了判断队列满不满，必须用 `acquire` 才能看到消费者 `release` 释放槽位之后的状态。
- 如果把 `tail_` 也读成 `relaxed`，生产者可能看不到已释放的槽位，队列会被误判为满，表现为无故丢包。
- 记住判断标准：读别人写的原子变量才需要 `acquire`，读自己写的用 `relaxed` 就够。

### Q4. `seq_cst` 和 `acq_rel` 的区别是什么？什么时候必须用 `seq_cst`？
踩分：
- `seq_cst` 是最强的内存序，所有 `seq_cst` 操作构成一个全局一致的顺序，代价是性能最差。
- `acq_rel` 只保证配对线程之间的 happens-before，不保证无关线程看到的操作顺序一致。
- 大多数生产者-消费者场景用 `acq_rel` 就够了，`seq_cst` 留给 Dekker / Peterson 这类需要全局顺序的互斥算法。
- 默认的 `std::atomic` 操作就是 `seq_cst`，面试时要能说出“默认最强、最慢，SPSC 里我们显式降到了 `acq_rel`”。

### Q5. `memory_order_consume` 是什么？为什么实际工程里基本不用它？
踩分：
- `consume` 是比 `acquire` 更弱的序，只保证对“依赖于该加载的值”的后续读可见，理论上更便宜。
- 但编译器很难正确实现依赖追踪，C++ 标准实际上不推荐使用它，大多数实现直接把它当 `acquire` 处理。
- 工程结论就是：需要同步就用 `acquire`，不要为了省一点性能去碰 `consume`。
- 面试时答出“知道它存在、知道它被弃用倾向、知道不用它”就够了，不要展开讲依赖链的细节。

---

## Day 2 — 周二 12-08：ARM64 弱内存序 vs x86 TSO

### Q6. x86 的 TSO 和 ARM64 的弱内存序，到底弱在哪几处？
踩分：
- x86 TSO 只允许 Store-Load 重排（写缓冲导致），Load-Load、Load-Store、Store-Store 都不允许重排。
- ARM64 是弱内存序：除了地址依赖和控制依赖保住的部分，Load-Load、Store-Store 也都可能重排，顺序基本靠显式屏障和 `acquire` / `release` 保证。
- 所以同一段代码在 x86 上“碰巧能跑”，在 ARM64 上可能读到旧值，这不是编译器 bug，是架构内存模型本身不同。
- 结论要落到工程上：跨平台代码不能依赖 x86 的强顺序，必须用 C++ 内存序显式写出同步关系。

### Q7. `volatile` 为什么不能替代 `atomic`？它到底保证了什么？
踩分：
- `volatile` 只保证“每次访问都真的读写内存、不被编译器优化掉”，不保证原子性，也不保证多线程可见性顺序。
- 两个线程用 `volatile` 读写同一个计数器，仍然可能丢更新，也仍然可能看到重排后的旧值。
- 只有 `std::atomic` 加上正确的 `memory_order` 才能给出跨线程的 happens-before 保证。
- 面试官听到“用 `volatile` 做线程同步”会直接判错，这句话本身就是踩分点。

### Q8. 为什么 x86 上全绿的 SPSC 测试，搬到 RK3588 上可能撕裂？
踩分：
- x86 的 TSO 会帮你兜底大部分重排，缺了 `acquire` / `release` 也常常看不出来。
- ARM64 上生产者写槽数据和发布 `head` 之间没有顺序保证，消费者可能先看到新 `head`、再读到没写完的槽数据。
- 所以 `71f8f9a` 的 SPSC 显式写了 `release` 发布和 `acquire` 观察，这组顺序约束在 ARM64 上是必需的，在 x86 上只是“顺便正确”。
- 测试结论也要分开说：x86 全绿不等于 ARM64 全绿，同一组 SPSC 测试要在 RK3588 上复跑。

### Q9. ARM64 上允许 Store-Store 重排，举一个会因此出错的具体场景。
踩分：
- 生产者先写 `slot.payload_len` 再写 `slot.ready = 1`，没有 `release` 的话，消费者可能先看到 `ready = 1`、再读到旧的 `payload_len`。
- 更隐蔽的是两个独立标志位的发布顺序颠倒：消费者按标志 A 判断数据就绪，实际上数据是按标志 B 发布的，两个标志之间没有顺序。
- 修正方法只有一个：在发布点用 `release` 存储，消费点用 `acquire` 加载，不要靠“代码顺序就是执行顺序”这种假设。
- 能举出这个例子，说明你理解弱内存序不是抽象概念，而是具体哪两行代码会翻车。

### Q10. ThreadSanitizer 能替代 ARM64 实机测试吗？为什么不能？
踩分：
- TSan 能发现数据竞争，但它发现不了“代码没有数据竞争、但内存序写弱了”的问题。
- 内存序错误表现为时序相关的可见性问题，TSan 的 happens-before 分析覆盖不到弱内存序下的重排。
- 所以 Grok 合同第 5 条明确要求：x86 跑通之后，在 RK3588 上复跑同一 SPSC 测试，实机才是最终裁判。
- 面试回答要分清两类工具：TSan 管数据竞争，ARM64 实机管内存序，两者缺一不可。

---

## Day 3 — 周三 12-09：64B Cache Line 与伪共享

### Q11. 什么是伪共享？64B 这个数字从哪里来？
踩分：
- 伪共享是两个线程各写各的变量，但两个变量落在同一个缓存行里，互相使对方的缓存行失效。
- x86-64 和 ARM64 的缓存行都是 64 字节，所以隔离单位是 64B，不是对齐到 4 字节或 8 字节就够了。
- 结果上看是“没共享变量却互相拖慢”，`perf` 里表现为缓存行 bouncing 和大量的跨核失效。
- 诊断方法是看 `perf c2c` 或缓存未命中，而不是看锁竞争，锁竞争为零也可能是伪共享。

### Q12. `SpscQueue` 里 `head_` 和 `tail_` 为什么各占一个 `alignas(64)`？
踩分：
- `head_` 只由生产者写，`tail_` 只由消费者写，两个线程各写各的索引，放在同一缓存行就是典型的伪共享。
- 各 `alignas(64)` 之后，两个索引落在不同的缓存行，生产者和消费者不再互相失效对方的缓存行。
- `71f8f9a` 的 `spsc_queue.hpp` 就是这么写的，这是可以直接指着代码讲的点。
- 如果只对齐其中一个，另一个仍可能和邻居变量同行，隔离就不彻底。

### Q13. `WorkerShard` 里除了队列索引，还有哪些字段需要 64B 隔离？
踩分：
- `stop_requested`、`reader_dropped_packets`、`worker_processed_packets` 在 `engine.hpp` 里都各占了 `alignas(64)`，因为它们分属 Reader 和 Worker 两个线程写。
- 原则是：不同线程写的东西不要同行，同一线程写的东西可以同行，隔离粒度按“谁写”划分，不按“类型”划分。
- `slot_pool` 本身是整块数组，worker 独占访问，不需要逐元素对齐，过度对齐只会浪费内存。
- 能说出“按写者划分隔离域”是加分项，说明你不是在死记哪几行加了 `alignas`。

### Q14. 计数器用全局原子变量和按 worker 分开计数，性能差在哪？
踩分：
- 全局原子计数器是所有 worker 一起写的共享点，每次写都抢同一个缓存行，核越多越慢。
- 按 worker 分开计数后，热路径上每个 worker 只写自己的计数器，互不干扰，汇总时再一次性加总。
- `FlowTableStats` 和 `WorkerSummary` 都是这个思路：热路径写本线程的，读汇总时才跨线程。
- 面试要落到数字上：全局原子计数在 8 线程下可能成为瓶颈，分 worker 计数基本不随线程数变慢。

### Q15. `alignas(64)` 有什么代价？什么时候不应该滥用？
踩分：
- 代价是内存膨胀：一个 8 字节的变量对齐到 64B，数组里每个元素都多占 56 字节，缓存利用率反而下降。
- 只对“多线程各写各的、且在热路径上频繁写”的变量对齐，冷数据和只读数据不需要。
- 小对象数组如果每个元素都 `alignas(64)`，遍历时的缓存行利用率会变差，得不偿失。
- 判断标准是“这个变量是不是跨核写的热点”，是就对齐，不是就别动。

---

## Day 4 — 周四 12-10：SipHash-2-4 与 HashDoS

### Q16. HashDoS 攻击是怎么打垮一张哈希表的？
踩分：
- 攻击者先离线算出大量在目标哈希函数下碰撞到同一个桶的 key，再集中发这些 key 的请求。
- 哈希表退化成链表，查找从 O(1) 变成 O(n)，CPU 被哈希碰撞拖满，正常请求也跟着超时。
- 关键是哈希函数可预测：`std::hash` 对字符串和整数是确定性的，攻击者不需要知道服务端任何秘密就能预先算好碰撞。
- 防御思路不是“把表做大”，而是让攻击者算不出碰撞，也就是用带密钥的哈希。

### Q17. SipHash-2-4 的“2”和“4”分别指什么？为什么短输入用它正合适？
踩分：
- SipHash 是带 128 位密钥的哈希，2 是每处理一个 8 字节消息块做的压缩轮数，4 是最后做终结化（finalization）的轮数。
- 2-4 这个参数组合是为短输入优化的：五元组这类几十字节的 key，轮数少、速度快，同时抗碰撞强度足够。
- 它本来就是为哈希表防 HashDoS 设计的，Python、Rust 的默认哈希表用的都是 SipHash 家族。
- 面试要能说出“2 是压缩轮、4 是终结轮”，而不是只背“SipHash 很安全”。

### Q18. 为什么流表键不能用 `std::hash`？`std::unordered_map` 本身有问题吗？
踩分：
- `std::hash` 是确定性的、无密钥的，攻击者可以离线构造碰撞 key，`std::unordered_map` 的桶一撞就退化。
- 问题不在 `unordered_map` 这个容器，而在哈希函数本身；换了带密钥的哈希函数，同一个容器就安全了。
- `71f8f9a` 的做法是保留 `unordered_map` 做容器，但把哈希换成进程种子 SipHash-2-4（`SymmetricFlowHash`），这正是“换函数不换容器”的正确姿势。
- 反过来，容器换成红黑树能防退化，但平均性能和内存都不如哈希表，不是首选。

### Q19. 进程启动时生成的 SipHash 种子，为什么不能写死成常量？
踩分：
- 写死的种子等于没有种子，攻击者拿到二进制或读一次代码就能离线算碰撞，防御直接失效。
- 进程启动时从系统熵源生成随机种子，每个进程的哈希函数都不一样，攻击者没法提前算好通用碰撞。
- 种子只需要在进程内一致，重启后换一个完全没问题，流表本来就是内存态、重启即清空。
- 这一点在 `71f8f9a` 里对应 `process_siphash_key()`，面试时能点出这个函数名就是读过代码的证据。

### Q20. 对称哈希为什么会损失熵？SipHash 是怎么补回来的？
踩分：
- 对称键把两端按 `(地址, 端口)` 排序，源和目的互换后键相同，这一步本身就丢了一半的方向信息。
- 如果再用异或（`src ^ dst`）压缩，五元组的不同组合更容易撞到同一个值，熵损失更大。
- 正确做法是把排好序的完整五元组（地址 + 端口 + 协议 + 地址族）原样喂给 SipHash，让密钥哈希自己处理分布。
- 结论是：对称性靠“排序”保证，分布性靠“SipHash”保证，两件事不要用同一个异或操作混着做。

---

## Day 5 — 周五 12-11：IP 分片重组攻击

### Q21. 极小首片是怎么绕过防火墙和 DPI 检测的？
踩分：
- 首片只有 8 字节，TCP/UDP 头都不完整，检测设备看不到源目的端口，也就匹配不上任何端口规则。
- 如果设备选择“看不到端口就放行”，攻击流量直接穿过；如果选择“看不到就丢弃”，正常分片也会被误杀。
- 正确做法是极小首片也进重组器，等拼出完整 L4 头再做规则匹配，不在信息不全时下放行结论。
- 这正是 Grok 第 2 条要求“只要是分片（含极小首片）就进重组器”的原因。

### Q22. 重叠分片为什么会让 IDS 和主机看到不同的内容？（Ptacek / Newsham 攻击）
踩分：
- 攻击者发两片重叠的分片，IDS 按一种策略重组（比如后到者胜），主机按另一种策略重组（先到者胜），两者拼出的 payload 不一样。
- IDS 看到的是无害内容、放行，主机拼出来的是攻击载荷，检测就被绕过了。
- 防御的关键是策略确定且与主机一致，外加“重叠直接丢弃”这种不留歧义的策略。
- 面试要能说出攻击名字（Ptacek / Newsham）和本质：检测器与终端对同一批分片的解释不一致。

### Q23. IPv6 重叠分片和 IPv4 的处理为什么不一样？RFC 5722 说了什么？
踩分：
- RFC 5722 明确规定：IPv6 重叠分片必须丢弃整个数据报，不允许用“先到者胜”或“后到者胜”去猜。
- IPv4 没有同等强制规定，工程上常用“丢弃重叠片、保留先到数据”，但必须写死策略并计数。
- 区别的原因是 IPv6 想彻底消除重叠带来的解释歧义，宁可丢包也不留绕过空间。
- M2.5 的 T04 / T05 就是按这个区别各写了一条单测，面试时能对照说出来就是读过用例清单的证据。

### Q24. 分片洪泛想打满重组表，四项硬顶分别挡在哪一层？
踩分：
- 单键片数顶挡“一条流被切成无数片”，单键字节顶挡“一条流无限变大”，两者都是针对单键的放大攻击。
- 未完成条目总数顶挡“开无数条半截流”，超时 2s 挡“占着条目不释放的慢速攻击”，两者针对的是全表资源。
- 四项缺一不可：只有限单键不限总数，攻击者换键就能打满；只限总数不限单键，一条超大流就能吃掉整表预算。
- 超限行为要统一成“丢弃并计数”，不要在超限路径上再分配内存，否则硬顶本身成了新的分配点。

### Q25. IPv4 分片 ID 只有 16 位，攻击者复用 ID 会造成什么后果？怎么防？
踩分：
- 16 位 ID 只有 65536 个值，高速流量下会快速回绕，攻击者可以故意用相同的 ID 往一条正在重组的流里插片。
- 后果是正常流被污染：要么重组出错误的数据报，要么因重叠被整条丢弃，正常业务跟着丢包。
- 防御靠重组键里同时包含 `(src, dst, proto, ID)` 四项，单靠 ID 一个字段做键是错的。
- 再加一层是超时 2s：旧条目及时释放，复用 ID 的旧片到不了新条目，这也是 T09 / T10 超时用例存在的意义。

---

## Day 6 — 周六 12-12：SYN Flood 分池限额与时间轮

### Q26. embryonic 和 established 分池，为什么能保住已经建立的长流？
踩分：
- 攻击者发的是 SYN，只能进 embryonic 池，established 池的容量完全不受影响。
- 池满时丢的是新的 SYN，不是去淘汰已经建立的流，长连接的业务不会因为一次洪水被整体切断。
- 如果只有一个池做全局 LRU，新 SYN 会把 established 的长流挤出去，攻击者用很小的流量就能放大破坏。
- `71f8f9a` 的默认值是 embryonic 1024、established 8192，两池容量本身就是不对称的，这就是设计意图。

### Q27. embryonic 限额为什么按源 /24 网段限，而不是按单个源 IP 限？
踩分：
- 按单 IP 限，攻击者换一个 IP 就绕过去了，限额形同虚设。
- 按 /24 限，一个网段内所有伪造 IP 共享 64 个名额，攻击者要换网段才能继续，成本高得多。
- 正常用户一般不会在同一 /24 内并发建大量半连接，64 这个值对正常业务基本没有影响。
- 误伤边界也要能说出来：NAT 出口后大量用户共享一个 /24 时，限额会误伤正常用户，这是分池方案已知的代价。

### Q28. embryonic 池满时，为什么选择丢弃新 SYN，而不是淘汰最老的半连接？
踩分：
- 淘汰最老半连接等于帮攻击者清表：攻击者持续发 SYN，老半连接永远建不起来，正常用户也跟着建不起来。
- 丢弃新 SYN 并计数，至少保住了池里已有的半连接有机会完成握手，正常用户的重试还有成功的可能。
- 计数器本身也是告警信号：`dropped_embryonic_pool_full` 持续增长就是正在被 SYN Flood 的证据。
- 这条策略在 `FlowTableStats` 里有对应的计数字段，面试时能点出字段名就说明读过头文件。

### Q29. 128 槽时间轮 + 侵入式链表，为什么摘除一个流是 O(1) 的？
踩分：
- 每个 `FlowEntry` 自己带 `wheel_prev` / `wheel_next` 指针和 `wheel_slot` 槽号，挂在轮上不需要额外分配节点。
- 超时、关闭、驱逐都走同一个 `unlink_and_release()`，摘链时直接改前后指针，不需要遍历链表找这个流。
- 128 个槽是按超时精度和内存折中的，槽数越多、超时越精确，但轮本身占的内存也越大。
- 对比全局 LRU 链表：时间轮按过期时间分桶，推进时只扫到期的槽，不用每次扫描全表。

### Q30. 时间轮的 `now` 为什么要注入？离线和在线分别用什么时钟？
踩分：
- 离线回放用 PCAP 时间戳，在线用 `CLOCK_MONOTONIC`，两者都由调用方注入，时间轮本身不决定时钟来源。
- 如果离线回放用了墙钟，`tcpreplay -t` 把包间隔压成 0 后，超时会跟着墙钟走，和报文里的时间完全对不上。
- 注入时钟还能让测试用假时间精确控制边界，比如 T10 的 1.999s / 2.001s 对照，真实 sleep 写不出这种精度。
- 时间戳回退时要钳制并计数（`clock_regressions`），不能把轮倒拨，否则会重复触发或跳过超时。

---

## Day 7 — 周日 12-13：综合串联与面试口径

### Q31. 从 `getNextPacket` 到 `FlowTable::on_packet`，包字节的所有权经历了哪几次转移？
踩分：
- Reader 独占 `RawPacket`，解码时把有界字节拷进目标 worker 自己的 `PacketSlot` 池，`RawPacket` 随即可以被下一次读取覆盖。
- Slot 的所有权经 `free_queue` → `work_queue` → `free_queue` 两条 SPSC 在 Reader 和 worker 之间移交，同一时间只有一个持有者。
- worker 处理完把槽还回 `free_queue`，Reader 才能复用；Reader 的 `close` 晚于全部槽归还。
- 这条链上任何一步保存 `RawPacket*` 或 `string_view` 都是错的，TSan 测试里故意让 Reader 快于 worker 就是为了抓这个。

### Q32. TIME_WAIT 10s 内，同五元组的新 SYN 来了，该怎么处理？
踩分：
- 同五元组在 TIME_WAIT 期间仍属于旧流，新 SYN 不能直接建一条新流接管，否则会接上旧流的序列号。
- 正确做法是把新 SYN 挡在 TIME_WAIT 外，等 10s 走完、旧流还池后再建新流，或者按配置拒绝并计数。
- `71f8f9a` 的 `FlowState::TimeWait` 和 `time_wait_us = 10s` 就是干这个的，FIN 一到就还池是错误做法。
- 面试追问时要能说出后果：序列号接错会导致新连接收到旧连接的重传报文，表现为间歇性建连失败。

### Q33. 告警 SPSC 满了，为什么宁可丢告警也不阻塞数据面？
踩分：
- 告警队列满通常发生在 SYN Flood 期间，阻塞 worker 等队列有空，等于让磁盘速度决定检测速度，检测面先被拖垮。
- 正确策略是满了就丢新告警、只加 `dropped_alerts` 计数，数据面继续跑，丢告警是可观测、可恢复的，阻塞是不可恢复的。
- 聚合要放在入队之前做，否则队列里已经是洪水冲剩下的残缺样本，落盘线程再聚合也救不回来。
- 落盘线程只写文件和指标，不回调流表、不持有 `Flow*`，这是为了不让慢路径反向拖住快路径。

### Q34. 串讲一次：重叠分片 + SYN Flood 组合攻击下，M2.5 和流表分别在哪一层挡住？
踩分：
- 第一层是 M2.5 重组器：重叠分片在重组阶段就被丢弃并计数，不拼出有歧义的数据报，也不占用流表。
- 第二层是分片硬顶：分片洪泛先撞上单键片数 / 字节 / 条目 / 2s 超时四项硬顶，超限丢弃不分配。
- 第三层是流表分池：即便有 SYN 漏网进入流表，也只进 embryonic 池，established 池和 /24 限额保住长流。
- 能按“重组 → 硬顶 → 分池”三层顺序讲下来，说明你理解防御是分层纵深，不是一道墙。

### Q35. 简历上怎么写 M2，才不会被面试官一句话戳穿？
踩分：
- 正确口径是“分片后单线程拥有、无共享写”，不要写“无锁哈希表”，因为单线程普通哈希表根本不需要无锁。
- 要写出具体数字和机制：SipHash-2-4 进程种子、embryonic / established 分池、/24 限额、侵入式时间轮、TIME_WAIT。
- 每写一个机制都要准备好对应的单测和压测证据，比如 16 条 M2.5 用例和 ASAN / TSan 双 CI 全绿。
- 面试官戳穿简历只有一种方式：让你讲一个机制的失败模式，讲不出失败模式的机制等于没做过。

---

## 自评与错题

- 每天答完在题号后打勾：✓ 一次答对 / △ 看了要点才答对 / ✗ 完全不会。
- ✗ 的题第二天重答，△ 的题周末重答；连续两天 ✗ 的题记到错题本，对照 `docs/02-pcapplusplus-ndpi-guide.md` 与 `docs/02-m2-edge-cases-and-drill-w2.md` 相关章节重读。
- W2 错题是 W3 自测表的出题依据：`memory_order`、`伪共享`、`SipHash`、`分片重组`、`SYN Flood 分池`五个主题里错得最多的两个，W3 各加 5 道追问题。

---

## 交接记录

- **2026-12-01 | Muse（舟州）**：新建本文档，完成 AGENTS.md 第 5 节「Muse 任务单 B2」。内容：（1）M2.5 边界单测设计清单 16 条（T01–T16，覆盖乱序重组、极小首片、IPv4/IPv6 重叠丢弃、单键片数/字节/条目/2s 超时四项硬顶、ICMP 内层命中与未命中、QinQ/MPLS 剥离、时钟回退），每条给出建议 `TEST_F` 名、构造与断言，对齐 `netguard-dpi 71f8f9a` 的 `PacketSlot` / `SpscQueue` / `FlowTable` / `DpiEngine` 头文件；（2）W2（2026-12-07 ~ 2026-12-13）每日 5 问、共 35 题，聚焦 `memory_order_acquire/release` 与 ARM64 弱内存序、64B 伪共享、SipHash-2-4 与 HashDoS、IP 分片重组攻击、SYN Flood 分池限额与时间轮，每题附 3–5 句深信服/TP-LINK 面试踩分要点。下一棒：**Antigravity 按任务单 C2 落地 M2.5，把本文 T01–T16 翻译成 `tests/` 里的 GoogleTest；Grok 按任务单 A2 审 `spsc_queue.hpp` 与 `flow_table.cpp` 并做 Q1–Q8 模拟一面**。
