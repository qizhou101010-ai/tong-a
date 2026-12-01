# `netguard-ctl` M1–M2 边界单测清单（C01–C14）

> 任务单 B5 · 供 Antigravity 直接翻译为 GoogleTest；每条给 `TEST_F` 建议名、构造手法与断言。
> 底座是 `docs/03-linux-epoll-reactor-guide.md`（muduo `master` 实测）与 `02` 号项目 `netguard-dpi d99f940` 已验证的 `SpscQueue` / 时间轮契约。
> 测试约定（全清单通用）：回环地址 `127.0.0.1` + 临时端口；服务端与客户端同进程双线程（服务端跑 `EventLoop`，客户端用阻塞 socket 发包）；时间轮用可注入的 fake 时钟（不要 `sleep` 真时间）；每个单测结束断言 fd 计数归零（`/proc/self/fd` 前后对比）与 `Buffer` 无泄漏；全套单测在 ASAN+UBSAN 与 TSan 下各跑一遍。

---

## C01. 回调内主动关闭连接防 UAF

- **建议 `TEST_F` 名**：`ReactorEdgeTest.CloseConnectionInsideOnMessage_NoUAF`
- **目标**：`onMessage` 回调里调 `conn->shutdown()`（或 `forceClose()`）后，`Channel::handleEvent` 返回时不再访问已析构的 `TcpConnection`（导读 2.1–2.2 节）。
- **构造手法**：
  1. 客户端连上后发一帧畸形请求（如空 body 的非法帧），触发服务端 `onMessage` 里的“非法请求立即关连接”分支。
  2. 回调里先 `conn->shutdown()`，再继续访问 `conn->name()`、`conn->peerAddress()` 等成员（模拟真实业务在关连接后继续记日志的写法）。
  3. 同一轮 `poll` 里再让该连接触发一次 `onWriteComplete`（写缓冲里预置一小段待发数据），验证第二个回调不踩悬空对象。
- **断言**：
  - 单测全程无 ASAN `heap-use-after-free`、无段错误。
  - 服务端连接表在回调返回后已 `erase` 该连接，`connections_.size()` 减 1。
  - 客户端收到 FIN（`read` 返回 0），且服务端 `closeCallback_` 恰好调一次（不多不少）。
- **注意点**：`shutdown()` 是优雅关（`SHUT_WR`，排空写缓冲），`forceClose()` 是立即关；两者都要测，`forceClose` 的 UAF 窗口更大。`tie()` 失效的反例不要写进正向单测，用 ASAN 的 `heap-use-after-free` 报告当反向证据即可。

## C02. 大包触发 `EAGAIN` 写缓冲与高水位回调

- **建议 `TEST_F` 名**：`ReactorEdgeTest.LargeWriteTriggersEagainAndHighWaterMark`
- **目标**：服务端向不读数据的客户端写大包时，`sendInLoop` 直接 `write` 写不完、剩余进 `outputBuffer_` 并 `enableWriting()`，穿越水位线时高水位回调恰好触发一次（导读 4.4 节）。
- **构造手法**：
  1. 客户端连上后不读（`shutdown(SHUT_RD)` 不行，要用“连上但不 `recv`”的慢读客户端；或把客户端接收缓冲设小 + 不读）。
  2. 服务端高水位设为 64KB（`setHighWaterMarkCallback(64 * 1024)`），一次性 `send` 1MB 响应。
  3. 客户端随后开始读，验证 `handleWrite` 把缓冲写空后 `disableWriting()` 且 `writeCompleteCallback_` 触发。
- **断言**：
  - 高水位回调恰好触发 1 次（穿越水位线时一次，不是每次 `send` 都触发）。
  - `outputBuffer_` 峰值 `>= 64KB` 且写完后归零；`channel_->isWriting()` 写空后为 `false`。
  - 客户端最终收到完整的 1MB 数据（字节对比一致），无截断、无重复。
- **注意点**：内核发送缓冲大小因系统而异，1MB 不一定触发 `EAGAIN`；单测里先把服务端 socket 发送缓冲调小（`setsockopt(SO_SNDBUF, 16KB)`）再写 1MB，保证走到 `EAGAIN` 分支。

## C03. 高水位硬顶踢除慢客户端

- **建议 `TEST_F` 名**：`ReactorEdgeTest.SlowClientKickedByHardCap`
- **目标**：慢客户端长期不读，`outputBuffer_` 超过硬顶（如 4MB）时服务端主动 `forceClose()` 踢除，RSS 有界（导读 L7）。
- **构造手法**：
  1. 客户端连上后永久不读；服务端硬顶设为 4MB，高水位设为 64KB。
  2. 服务端循环 `send` 1MB × 8 次（总量 8MB），每次间隔 10ms。
  3. 记录踢除时刻的 `outputBuffer_` 大小与进程 RSS。
- **断言**：
  - 踢除发生时 `outputBuffer_ <= 硬顶 + 单次 send 增量`（不允许无界涨到 8MB）。
  - 踢除后 `connections_.size()` 减 1，fd 计数归零，`closeCallback_` 触发。
  - RSS 峰值有界（与硬顶同量级），踢除后 RSS 回落（`Buffer` 释放）。
- **注意点**：硬顶值是 `netguard-ctl` 新增（muduo 原版没有），单测里把它写成可配置参数，不要写死；踢除前要记一条日志（含客户端 IP 与缓冲峰值），便于线上定位慢客户端。

## C04. 对端 `shutdown(SHUT_WR)` 半关闭仍完整排空响应

- **建议 `TEST_F` 名**：`ReactorEdgeTest.PeerHalfClose_DrainsFullResponse`
- **目标**：客户端发完请求后 `shutdown(SHUT_WR)`（半关闭），服务端仍能完整读完请求、完整发完响应，再关连接（导读 4.3、4.5 节）。
- **构造手法**：
  1. 客户端发一帧请求（如 `GET /api/v1/alerts`），随即 `shutdown(SHUT_WR)`，但保持读端打开等响应。
  2. 服务端 `handleRead` 读到请求后回 200 响应，读到 `n == 0`（FIN）后不立即 `close`，而是等响应写空（`writeCompleteCallback_`）再 `shutdown(SHUT_WR)`。
  3. 客户端读到完整响应后，`read` 返回 0。
- **断言**：
  - 客户端收到的响应字节与预期完全一致（无截断）。
  - 服务端 `EPOLLRDHUP` 触发后仍能读完请求数据（`read` 返回值 `> 0` 的部分不丢）。
  - 响应写空后服务端才关连接（`writeCompleteCallback_` 先于 `closeCallback_`）。
- **注意点**：半关闭的反模式是“收到 `RDHUP` 立即 `close`”，那样响应会被截断；单测要覆盖“请求分两段发、第二段与 `shutdown` 之间隔 10ms”的时序，确保先读完再关。

## C05. 跨线程 `runInLoop` / `queueInLoop` + `eventfd` 唤醒不丢不死锁

- **建议 `TEST_F` 名**：`ReactorEdgeTest.CrossThreadQueueInLoop_NoLostWakeup`
- **目标**：100 个外部线程并发向同一 `EventLoop` 投递任务，全部执行、无丢失、无死锁（导读 1.1、5.4 节 L4）。
- **构造手法**：
  1. 启动 100 个外部线程，每线程 `queueInLoop` 100 个任务（共 1 万个），每个任务对一个 `std::atomic<int>` 做 `fetch_add(1)`。
  2. 其中一半任务用 `runInLoop`（跨线程分支走 `queueInLoop`），另一半直接 `queueInLoop`。
  3. 主线程等计数到 10000 或超时 5 秒。
- **断言**：
  - 计数最终恰好为 10000（不多不少，`eventfd` 无丢通知）。
  - 5 秒内完成（无饿死）；`epoll_wait` 空转占比低（`perf` 抽查，非单测断言）。
  - TSan 全程 0 数据竞争（计数器用 `atomic`，任务队列只在 loop 线程与投递线程间用互斥保护）。
- **注意点**：`queueInLoop` 的唤醒条件是 `!isInLoopThread() || callingPendingFunctors_`，漏掉后半句时“在 `doPendingFunctors` 里再投递”的任务会饿死；单测要专门加一段“回调里再 `queueInLoop` 一个任务”的嵌套投递，验证它也被执行。

## C06. `doPendingFunctors` 中再投递不死锁

- **建议 `TEST_F` 名**：`ReactorEdgeTest.QueueInLoopInsidePendingFunctor_NoDeadlock`
- **目标**：在 `doPendingFunctors` 执行中的回调里再 `queueInLoop`，新任务在下一轮被执行，不死锁、不丢（导读 L4 的另一半）。
- **构造手法**：
  1. 外部线程投递任务 A；A 执行时再 `queueInLoop` 任务 B；B 执行时再 `queueInLoop` 任务 C；链长 100。
  2. 每步记时间戳，验证 B、C 依次执行且间隔在毫秒级。
- **断言**：
  - 链上 100 个任务全部执行，顺序严格 A → B → C → …。
  - 全程无死锁（5 秒超时即失败）；`callingPendingFunctors_` 标志在每轮结束时复位。
- **注意点**：死锁的典型写法是 `queueInLoop` 里拿同一把互斥锁去等 `doPendingFunctors` 完成；单测失败时先查锁的持有顺序，再查唤醒条件。

## C07. 空闲连接时间轮精确踢除

- **建议 `TEST_F` 名**：`ReactorEdgeTest.IdleConnectionKickedByTimingWheel`
- **目标**：空闲超过阈值（如 10 秒）的连接被时间轮精确踢除，误差在 1 个滴答内；踢除时 fd 归还（导读 0.1 节、03 案卷 M2）。
- **构造手法**：
  1. 用 fake 时钟驱动时间轮（滴答 1 秒，轮长 10 秒）；客户端连上后发一帧请求、收完响应后静默。
  2. fake 时钟前进 9 秒：连接应仍在；前进到 10 秒：连接应被踢除。
  3. 再建 3 个连接，分别在 3 秒、6 秒、9 秒时发一帧心跳，验证它们按“最后活跃时间 + 10 秒”各自踢除。
- **断言**：
  - 9 秒时连接仍在（`connections_.size()` 不变）；10 秒时连接被踢（减 1，`closeCallback_` 触发）。
  - 3 个心跳连接的踢除时刻分别为心跳后 10 秒（误差 ±1 滴答），不是统一在建连后 10 秒。
  - 踢除后 fd 计数归零，无泄漏。
- **注意点**：不要用真实 `sleep(10)` 写单测（CI 会超时）；fake 时钟要能注入到时间轮与 `timerfd` 的回调里。时间轮的 O(1) 淘汰与 `02` 的 `FixedHashTable` 时钟淘汰是同一思想，单测里断言“踢除操作本身是 O(1)”不现实，断言“踢除时刻精确”即可。

## C08. 活跃连接续期（有流量不踢）

- **建议 `TEST_F` 名**：`ReactorEdgeTest.ActiveConnectionNotKicked`
- **目标**：持续有流量的连接不被时间轮误删（C07 的反向单测）。
- **构造手法**：
  1. fake 时钟滴答 1 秒；客户端每 5 秒发一帧心跳，持续 30 秒。
  2. 期间服务端正常回响应；30 秒结束时连接应仍在。
- **断言**：
  - 30 秒后 `connections_.size()` 不变，`closeCallback_` 未触发。
  - 每次心跳后时间轮里该连接的到期时间都被推迟（可通过“再静默 10 秒才被踢”验证：30 秒后停发心跳，第 40 秒连接被踢）。
- **注意点**：续期的实现方式有两种——收到数据时把连接移到轮尾，或更新到期时间戳；单测只断言行为（不踢 + 静默后按时踢），不锁定实现，留给 C5 选。

## C09. 二进制协议 1 字节碎片拆包

- **建议 `TEST_F` 名**：`ReactorEdgeTest.BinaryFrame_OneByteFragments`
- **目标**：定长头（4 字节长度前缀）二进制帧被拆成 1 字节一片发来时，服务端仍能完整重组一帧，不误判、不丢字节（导读 4.3 节的“循环读干净、一次性解析”）。
- **构造手法**：
  1. 客户端把一帧（如 100 字节 body + 4 字节头）拆成 104 个 1 字节 `send`，每片间隔 1ms。
  2. 服务端 `Buffer` 收到后按“头 4 字节读长度 → 等 body 齐 → 交业务层”解析。
  3. 再发 3 帧，验证 3 帧依次完整到达业务层。
- **断言**：
  - 业务层恰好收到 3 帧，每帧 body 字节与发送方一致。
  - 解析中途不触发“长度非法”或“超长帧”误判；`Buffer` 的 `readableBytes()` 在帧不齐时只增不减（不丢字节）。
- **注意点**：1 字节碎片是 TCP 半包的极端情况；真实网络里 Nagle 与分段会让碎片更不规则，单测用 1 字节是“最坏情况覆盖”，不是“真实情况模拟”。

## C10. 多帧粘包 + 超长恶意帧拒收

- **建议 `TEST_F` 名**：`ReactorEdgeTest.BinaryFrame_StickyPacketsAndOversizeReject`
- **目标**：多帧粘在一个 TCP 段里到达时逐帧拆出；长度字段声称超长（如 1GB）的恶意帧被拒收且连接被踢，不分配 1GB 缓冲（03 案卷 M2）。
- **构造手法**：
  1. 粘包：客户端一次 `send` 发 5 帧（每帧 10 字节 body），验证服务端业务层收到 5 帧、顺序与内容一致。
  2. 恶意帧：客户端发 4 字节头、长度字段填 `0x40000000`（1GB），body 只发 10 字节就停。
  3. 再发一帧“长度字段为 0”的空帧，验证也被拒收。
- **断言**：
  - 粘包场景：5 帧全部到达，顺序正确，无合并、无拆错。
  - 恶意帧场景：服务端在读到头后立即判定超长（上限如 1MB，可配置），关连接、记日志，**不为该帧分配 1GB 缓冲**（断言分配峰值 `<= 上限 + 头`）。
  - 空帧场景：同样拒收关连接；`closeCallback_` 触发恰好 1 次。
- **注意点**：超长判定的上限要可配置（单测里设小一点如 64KB，便于触发）；判定点在“读到头、未读 body”时，不要等 body 读满才判定。

## C11. HTTP/1.1 Keep-Alive 连续请求

- **建议 `TEST_F` 名**：`ReactorEdgeTest.HttpKeepAlive_ConsecutiveRequests`
- **目标**：同一连接上连续发 10 个 HTTP/1.1 请求（`Connection: keep-alive`），服务端逐个回响应、连接不关闭（03 案卷 M2 控制面）。
- **构造手法**：
  1. 客户端连上后发 `GET /healthz HTTP/1.1\r\nHost: x\r\nConnection: keep-alive\r\n\r\n`，读完响应（按 `Content-Length` 定界）后立即发下一个。
  2. 10 个请求轮流访问 `/healthz`、`/api/v1/alerts`、`/metrics`，每个响应校验状态行与 `Content-Length`。
  3. 最后一个请求带 `Connection: close`，验证服务端回完响应后关连接。
- **断言**：
  - 前 9 个请求都在同一连接上完成（客户端 fd 不变，服务端 `connections_.size()` 始终为 1）。
  - 每个响应状态行正确、`Content-Length` 与实际 body 长度一致、无粘连（响应之间不串）。
  - 第 10 个请求后服务端关连接（客户端 `read` 返回 0）。
- **注意点**：Keep-Alive 的难点是“响应定界”——必须按 `Content-Length` 读够 body 才能解析下一请求；用 `Transfer-Encoding: chunked` 的响应要另写单测，本条只覆盖定长响应。

## C12. 残缺头超时关闭

- **建议 `TEST_F` 名**：`ReactorEdgeTest.HttpIncompleteHeader_TimeoutClose`
- **目标**：客户端只发半个 HTTP 请求头（如 `GET /healthz HTTP/1.1\r\nHost:` 后不再发），服务端在超时（如 5 秒）后关闭连接，不永久占着连接（Slowloris 防护，03 案卷 M2）。
- **构造手法**：
  1. 客户端发半个头后静默；fake 时钟前进 4 秒：连接应仍在；前进到 5 秒：连接应被关闭。
  2. 对照组：客户端发完整头，服务端立即回响应、不关闭。
- **断言**：
  - 4 秒时连接仍在；5 秒时连接被关闭（`closeCallback_` 触发，fd 归还）。
  - 关闭前服务端未回任何响应（残缺头不回 400，只关连接——或按实现回 408，单测里二选一、写明选了哪个）。
  - 对照组完整头正常回响应，连接保持。
- **注意点**：残缺头超时与 C07 空闲踢除是同一条时间轮、不同超时值（请求头超时 5 秒 < 空闲超时 10 秒）；单测要断言“残缺头在 5 秒被关”，而不是等 10 秒空闲踢除，否则测不到这条分支。

## C13. 优雅停机：`stop()` 排空在途写缓冲

- **建议 `TEST_F` 名**：`ReactorEdgeTest.GracefulStop_DrainsPendingWrites`
- **目标**：`stop()` 被调时，已入 `outputBuffer_` 的在途数据全部写完、再关连接，不丢尾部数据（导读 1.5、4.4 节）。
- **构造手法**：
  1. 建 10 个连接，每个连接服务端 `outputBuffer_` 里各压 1MB 待发数据（客户端慢读）。
  2. 主线程调 `stop()`，随后客户端开始读，直到读完或超时 5 秒。
  3. 记录每个连接实际收到的数据量与 `stop()` 返回耗时。
- **断言**：
  - 每个连接收到的数据量等于服务端已 `send` 的总量（无丢尾部数据）。
  - `stop()` 在全部写空后返回（耗时与数据量正相关，不立即返回）。
  - 全部连接 `closeCallback_` 各触发 1 次，无重复、无遗漏。
- **注意点**：优雅停机的反模式是“`stop()` 立即 `close` 所有 fd”，那样尾部数据全丢；单测要加超时上限（如 5 秒），防止慢客户端把 `stop()` 拖死——超时后未写完的连接按硬顶踢除（与 C03 同款策略）。

## C14. 优雅停机：归还全部 fd 与 SPSC 日志零丢

- **建议 `TEST_F` 名**：`ReactorEdgeTest.GracefulStop_AllFdsReturnedAndLogsDrained`
- **目标**：`stop()` 完成后，全部连接 fd 已归还、后台 SPSC 日志队列已排空，日志零丢（导读 0.1 节、03 案卷 M2）。
- **构造手法**：
  1. 建 100 个连接，每个连接产生若干条日志（如建连、收包、关连各 1 条，共 300 条），日志经每 Reactor 独占 `SpscQueue<LogSlot>` 送后台写盘线程。
  2. 调 `stop()`，等写盘线程把队列排空（轮询队列深度到 0 或超时 5 秒）。
  3. 对比日志文件行数与预期条数，并统计 `/proc/self/fd` 数。
- **断言**：
  - 日志文件行数恰好为 300（不多不少，零丢、零重复）。
  - `stop()` 返回后 fd 计数回到基线（建连前的值），无泄漏。
  - `SpscQueue` 的 `dropped_logs_queue_full` 计数为 0（队满丢日志是可观测项，优雅停机场景下应为 0）。
- **注意点**：日志零丢的前提是 `stop()` 的顺序——先停 `Acceptor`（不再收新连接）、再等各 Reactor 写空、最后停写盘线程；顺序反了（先停写盘）就会丢尾部日志。单测失败时先查停机顺序，再查队列容量。

---

## 单测组织建议（给 C5）

- **分组**：C01–C06 归 M1（Reactor 底座 + 生命周期 + 跨线程），C07–C14 归 M2（协议 + 时间轮 + 优雅停机）；每组一个 `TEST_F` fixture（`ReactorEdgeTest`），共享回环服务端搭建与 fake 时钟注入。
- **CI 门槛**：Ubuntu 24.04 ASAN+UBSAN 与 TSan 双并行全绿；`--gtest_repeat=10` 跑 10 遍无偶发失败（ET 时序类单测最容易 flaky，`sleep` 改 fake 时钟是关键）。
- **与 `02` 的复用点**：时间轮滴答结构、`SpscQueue` 队满计数、`LatencyHistogram`（P50/P99）三处直接复用 `netguard-dpi` 的已验证实现，不要重写；单测里断言的是行为（踢除时刻、零丢），不是复用代码的内部细节。

---

## 交接记录

- **2026-12-01 | Muse（舟州）**：新建本文档，完成 AGENTS.md W4 排期「Muse 任务单 B5」第 2 项。内容：`netguard-ctl` M1–M2 边界单测清单 C01–C14，每条给 `TEST_F` 建议名、构造手法与断言，覆盖回调内关连接防 UAF、大包 `EAGAIN` 写缓冲 + 高水位回调 + 硬顶踢除慢客户端、对端 `shutdown(SHUT_WR)` 半关闭排空响应、跨线程 `runInLoop`/`queueInLoop` + `eventfd` 唤醒不丢不死锁、空闲连接时间轮精确踢除与活跃续期、二进制协议 1 字节碎片拆包 + 多帧粘包 + 超长恶意帧拒收、HTTP/1.1 Keep-Alive 连续请求与残缺头超时关闭、优雅停机（`stop()` 排空在途写缓冲、归还全部 fd、SPSC 日志零丢）。下一棒：**Antigravity 按任务单 C5（待 Grok A5 合同回传）建库落地 `netguard-ctl` 工程骨架，把 C01–C14 逐条翻译为 GoogleTest 并跑通三轨 CI；Grok 按任务单 A5 开 03 号 M1–M2 5 条「先写先炸」实现合同**。
