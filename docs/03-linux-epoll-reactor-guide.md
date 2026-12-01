# Linux `epoll` 多 Reactor 导读（面向 `netguard-ctl`）

> 任务单 B5 · 对齐上游官方仓库实测源码，不照抄博客二手结论。
> 本文是**底层源码与系统调用导读**，不是工程代码；所有类名、函数签名、常量均以第 0 节所列版本为准。
> 凡是工程骨架尚未落地的采集项（如实测 QPS、P99），正文会明确标注“待 C5 落地”，不写成已有数据。

## 0. 对照版本、纠偏前提与仓库状态（先读这节，再读调用链）

| 项目 | 对照版本（2026-12-01 实测） | 说明 |
|---|---|---|
| `chenshuo/muduo` | `master` 分支（2026-12-01 拉取） | 文件：`muduo/net/EventLoop.{h,cc}`、`poller/EPollPoller.{h,cc}`、`Channel.{h,cc}`、`TcpConnection.cc`、`Acceptor.cc`、`TcpServer.cc`、`SocketsOps.cc`、`Buffer.cc`；本文全部类名与函数体均引自这些文件 |
| `qizhou101010-ai/netguard-ctl` | **仓库尚未创建**（2026-12-01 查为 404） | 按 AGENTS.md W4 排期，由 Antigravity 任务单 C5 在 Grok A5 合同回传后建库；本文先行写好，供 C5 落地骨架时直接对照 |
| `qizhou101010-ai/netguard-dpi` | `d99f940`（`02` 已封板，三轨 CI Run `46588783502` **52/52 全绿**） | `03` 复用其 `SpscQueue` release/acquire 契约与 O(1) 时间轮理念；`02` 的 `FlowTable` 析构顺序思想见 2.7 节 |
| 前提纠偏（`tong-a` `c43ab79`） | 用户手头**没有实体 RK3588 开发板**（`DeepCW-RK3588` 为协助他人项目） | `03` 已由 RK3588 视觉路线纠偏为**方案 A：100% 零硬件、纯 Linux C++17 多 Reactor 高并发网络服务与安全控制面**；B4 的 RK3588 导读与 W4 八股保留归档、无需删改，其中 ARM64 弱内存序、背压、`perf`/ASAN 排查等通用八股继续复用；本导读全部内容均可在任意 Linux PC / WSL2 / Ubuntu 24.04 容器上真机复现 |

### 0.1 架构总览：One-Loop-Per-Thread

```
                        TcpServer (主线程持有)
                             │
              ┌──────────────┴──────────────┐
     Acceptor (主 Reactor)        EventLoopThreadPool (Sub-Reactor, 2 的幂次)
     accept4 监听                 每个线程一个 EventLoop + 一个 EPollPoller
              │                            │
              └──── 新连接 ──► 轮询分发到某个 Sub-Reactor
                                        │
                              TcpConnection (归属该 Sub-Reactor)
                              Channel (fd 的事件分发器)
                              Buffer (readv/writev 零堆抖动缓冲)
```

- **One-Loop-Per-Thread**：一个线程只跑一个 `EventLoop`，一个 `EventLoop` 只拥有一个 `EPollPoller`（一个 `epoll` 实例）；连接一旦分发到某个 Sub-Reactor，其全部读写、状态变更、析构都在**该线程**内发生，热路径无跨线程锁。
- **主 Reactor 只干一件事**：`Acceptor` 在主 Reactor 上 `accept4`，拿到新 fd 后立刻按轮询交给 Sub-Reactor，之后不再碰这个连接。
- 与 `02` 号项目的对应关系：这里的 **每 Sub-Reactor 独占 `EventLoop`** = 02 里每 Worker 独占 `NdpiModule`；这里的 **`Channel::tie` + `shared_from_this`** = 02 里 `FlowTable::unlink_and_release()` 的“唯一释放点”思想；这里的 **时间轮踢空闲连接** = 02 里 O(1) 时间轮踢 `Embryonic` 半连接。

---

## 1. 五大核心类的线程归属与创建/析构顺序

### 1.1 `EventLoop`：一个线程一个循环，所有权检查的源头

- 构造：记录 `threadId_`（创建线程的 tid）；创建 `wakeupFd_`（`eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC)`）与 `wakeupChannel_` 并 `enableReading()`；构造时 `::signal(SIGPIPE, SIG_IGN)`（见 4.6 节）。
- `loop()`：`assertInLoopThread()` 后进入 `while (!quit_) { poller_->poll(...); doPendingFunctors(); }`；`quit()` 只能由本线程调，或跨线程调时内部先 `wakeup()`。
- `assertInLoopThread()`：凡是只能在归属线程做的事（`updateChannel`、`removeChannel`、`handleRead`、`handleWrite`、`sendInLoop`、`shutdownInLoop`），入口第一行就是它；**断言失败即程序员错误，不是运行时异常**——`02` 的 `NdpiModule` 热路径零锁也是同款“用线程归属代替锁”的设计。
- `runInLoop(Functor)`：本线程直接执行；跨线程则 `queueInLoop`。
- `queueInLoop(Functor)`：把任务推进 `pendingFunctors_`，当 `!isInLoopThread() || callingPendingFunctors_` 时调 `wakeup()`——第二个条件是关键（见 5.4 节 L4）。
- `wakeup()`：向 `wakeupFd_` 写 8 字节；`handleRead()` 读走 8 字节。`eventfd` 的计数器语义保证**多次 `wakeup` 只产生一次可读事件也不会丢通知**（见 4.5 节与 C05）。

### 1.2 `EPollPoller`：`epoll` 实例的唯一持有者

```cpp
epollfd_(::epoll_create1(EPOLL_CLOEXEC))   // EPOLL_CLOEXEC：exec 后不泄漏到子进程
events_(kInitEventListSize)                // kInitEventListSize = 16；poll 返回满了就翻倍
```

- `poll(timeoutMs, activeChannels)`：`epoll_wait`，把就绪的 `Channel*`（存在 `events_[i].data.ptr` 里）按 `revents` 填进 `activeChannels`；返回满了就把 `events_` 扩一倍。
- `updateChannel(Channel*)`：按 `Channel::index()` 三态分发——`kNew(-1)` / `kDeleted(2)` 时 `EPOLL_CTL_ADD`，`kAdded(1)` 且 `isNoneEvent()` 时 `EPOLL_CTL_DEL`（置 `kDeleted`），否则 `EPOLL_CTL_MOD`。
- `removeChannel(Channel*)`：断言 `index == kAdded || kDeleted`，`EPOLL_CTL_DEL` 后把 `index` 置 `kNew`。
- **关键纠偏：muduo 的 `EPollPoller` 默认是 LT（水平触发）模式**——`Channel` 的 `kReadEvent = POLLIN | POLLPRI`、`kWriteEvent = POLLOUT`，`updateChannel` 原样传给 `epoll_ctl`，**没有加 `EPOLLET`**。`netguard-ctl` 要用 ET 时，必须在 `Channel` 事件里显式加 `EPOLLET`，并把读写改成“循环到 `EAGAIN`”（见 4.1 节）；直接把 muduo 的 `handleRead`（单次 `readFd`）搬到 ET 下，就是 L5 的饿死 bug。

### 1.3 `Channel`：fd 的事件分发器，不拥有 fd

- 字段：`loop_`（归属）、`fd_`（只记录，不拥有）、`events_`（关心的事件）、`revents_`（就绪的事件）、`index_`（在 Poller 里的三态）、`tied_` / `tie_`（见第 2 节）。
- `enableReading()` / `enableWriting()` / `disableWriting()` / `disableAll()`：改 `events_` 后调 `update()` → `loop_->updateChannel(this)`（内部 `assertInLoopThread`）。
- `handleEvent(Timestamp)`：先 `tie_.lock()`（见第 2 节），成功才进 `handleEventWithGuard`；分发顺序是固定的（见 4.5 节）。
- `remove()`：`disableAll()` 后 `loop_->removeChannel(this)`；**`Channel` 析构前必须 `remove()`**，否则 `epoll` 实例里残留已关闭的 fd（见 5.2 节 L2）。

### 1.4 `Acceptor`：只在主 Reactor 上 `accept`

- 构造：`acceptSocket_(sockets::createNonblockingOrDie(family))`（`socket(SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC)`）、`setReuseAddr(true)`、`bindAddress`、`acceptChannel_` 绑定 `handleRead`。
- `listen()`：`acceptSocket_.listen()` 后 `acceptChannel_.enableReading()`。
- `handleRead()`：`acceptSocket_.accept(&peerAddr)` → `sockets::accept` → `::accept4(sockfd, addr, &addrlen, SOCK_NONBLOCK | SOCK_CLOEXEC)`；成功则调 `newConnectionCallback_(connfd, peerAddr)`，失败则按 `errno` 处理，其中 `EMFILE`（fd 耗尽）走 idleFd 兜底（见 4.2 节）。
- 注意：`Acceptor::handleRead` 注释里写着 `//FIXME loop until no more`——muduo 原版 LT 下一次 `handleRead` 只 `accept` 一个连接；**ET 下必须循环 `accept4` 到 `EAGAIN`**（见 4.2 节）。

### 1.5 `TcpConnection`：连接的状态机与生命期

状态：`kConnecting` → `kConnected` → `kDisconnecting` → `kDisconnected`。

| 方法 | 线程 | 关键动作 |
|---|---|---|
| 构造 | Sub-Reactor | 建 `channel_`（fd）、`socket_`，设 `channel_` 的 read/write/close/error 回调 |
| `connectEstablished()` | Sub-Reactor | 断言 `kConnecting` → `kConnected`；`channel_->tie(shared_from_this())`；`channel_->enableReading()`；调 `connectionCallback_` |
| `handleRead(Timestamp)` | Sub-Reactor | `inputBuffer_.readFd(fd, &savedErrno)`；`n > 0` 调 `messageCallback_(shared_from_this(), &inputBuffer_, receiveTime)`；`n == 0` 调 `handleClose()`；`n < 0` 调 `handleError()` |
| `handleWrite()` | Sub-Reactor | 若 `isWriting()` 则 `write(fd, outputBuffer_.peek(), readableBytes())`；写空后 `disableWriting()` + `writeCompleteCallback_`（经 `queueInLoop`）+ 若 `kDisconnecting` 则 `shutdownInLoop()` |
| `handleClose()` | Sub-Reactor | 断言 `kConnected \|\| kDisconnecting` → `kDisconnected`；`channel_->disableAll()`；`TcpConnectionPtr guardThis(shared_from_this())`；调 `connectionCallback_(guardThis)`；**最后一行**调 `closeCallback_(guardThis)` |
| `handleError()` | Sub-Reactor | `getsockopt(SO_ERROR)` 取错并记日志，不直接关连接（关连接由 `handleClose` 统一走） |
| `connectDestroyed()` | Sub-Reactor | 若 `kConnected` 则置 `kDisconnected` + `disableAll()` + `connectionCallback_`；`channel_->remove()` |
| `send(...)` | 任意线程 | 本线程 → `sendInLoop`；跨线程 → `runInLoop(bind(sendInLoop, this, ...))`（muduo 原版这里传裸 `this`，源码自带 `// FIXME`，见 2.4 节） |
| `sendInLoop(...)` | Sub-Reactor | 直接 `write`；写不完的进 `outputBuffer_` 并 `enableWriting()`；跨越高水位时 `queueInLoop(highWaterMarkCallback_)`（见 4.4 节） |
| `shutdown()` | 任意线程 | `runInLoop(bind(shutdownInLoop, this))` |
| `shutdownInLoop()` | Sub-Reactor | `socket_->shutdownWrite()`（即 `shutdown(fd, SHUT_WR)`，见 4.5 节） |

### 1.6 `TcpServer`：连接表的唯一持有者

- `connections_`（`std::map<string, TcpConnectionPtr>`）只在主 Reactor 线程（`TcpServer` 所在线程）被增删；`newConnection` 在主线程建 `TcpConnection`（`shared_ptr`），按轮询选 Sub-Reactor，`runInLoop(bind(connectEstablished, conn))`。
- `removeConnection(conn)`：`loop_->runInLoop(bind(removeConnectionInLoop, this, conn))`；`removeConnectionInLoop` 里 `connections_.erase(name)`，再 `loop_->queueInLoop(bind(connectDestroyed, conn))`——**`erase` 之后 `conn` 的 `shared_ptr` 仍被 `queueInLoop` 的绑定参数持有，对象活到 `connectDestroyed` 在 Sub-Reactor 上跑完才析构**（与第 2 节的 `tie` 是同一条“延迟析构”链）。

### 1.7 精确创建/析构顺序（一张表）

```
建（启动）：
  EventLoopThread → EventLoop → EPollPoller(epoll_create1)
  → TcpServer → Acceptor(socket/bind/listen/enableReading)
用（新连接）：
  Acceptor::handleRead → accept4 → TcpServer::newConnection（主线程建 shared_ptr）
  → 轮询选 Sub-Reactor → runInLoop(connectEstablished)
  → tie(shared_from_this) → enableReading → connectionCallback_
拆（对端关闭 / 本端主动关）：
  handleRead n==0 → handleClose → disableAll → connectionCallback_
  → closeCallback_ → TcpServer::removeConnection → runInLoop(removeConnectionInLoop)
  → connections_.erase → queueInLoop(connectDestroyed)
  → connectDestroyed：disableAll → connectionCallback_ → channel_->remove()
  → 最后一个 shared_ptr 释放 → ~TcpConnection → ~Socket → close(fd)
```

- **顺序铁律**：`channel_->remove()`（从 `epoll` 摘除）必须在 `close(fd)` 之前；`TcpConnection` 析构必须在 `connectDestroyed` 之后；`EventLoop` 析构必须在所有 `Channel` `remove()` 之后。对应 `02` 号的“`FlowTable` 析构先于 `NdpiModule` 退出”，同一条“被依赖者后死”规则。

---

## 2. `Channel::tie(weak_ptr)` + `shared_from_this`：为什么能彻底解决回调内销毁连接的 UAF

### 2.1 UAF 场景：回调里关连接，对象在事件处理栈上自毁

```cpp
void onMessage(const TcpConnectionPtr& conn, Buffer* buf, Timestamp t) {
    if (isBadRequest(buf)) {
        conn->shutdown();   // 或 forceClose()：想关掉这个连接
    }
    // ……回调继续执行，访问 conn 的成员
}
```

- `TcpConnection` 由 `shared_ptr` 持有，`TcpServer::connections_` 是最后一个持有者；`shutdown()` / `forceClose()` 最终会 `erase` 连接表、析构 `TcpConnection`。
- 危险在于：此刻 `Channel::handleEvent` 还在栈上（`handleEventWithGuard` 正在执行 `readCallback_`，即 `onMessage`），`TcpConnection` 析构后，`handleEventWithGuard` 返回时继续访问 `channel_` / `this`，就是 UAF。
- 更隐蔽的变体：`onClose` 回调里调 `TcpServer` 的接口间接触发 `erase`；或两个回调（`onMessage` 与 `onWriteComplete`）在同一轮 `poll` 里先后触发，第一个关了连接，第二个的 `this` 已悬空。

### 2.2 `tie` 的机制：事件分发前先 `lock()`，锁不住就跳过

```cpp
// muduo/net/Channel.cc（实测源码）
void Channel::tie(const std::shared_ptr<void>& obj) {
    tie_ = obj;          // weak_ptr<void> tie_
    tied_ = true;
}
void Channel::handleEvent(Timestamp receiveTime) {
    std::shared_ptr<void> guard;
    if (tied_) {
        guard = tie_.lock();        // 提升为 shared_ptr，失败返回空
        if (guard) {
            handleEventWithGuard(receiveTime);
        }
        // lock 失败：对象已死，直接跳过，不进回调
    } else {
        handleEventWithGuard(receiveTime);
    }
}
```

- `TcpConnection::connectEstablished()` 里 `channel_->tie(shared_from_this())`：`Channel` 只持有 `TcpConnection` 的 `weak_ptr`，不延长生命期。
- `handleEvent` 入口先 `lock()`：成功则 `guard`（一个 `shared_ptr<void>`）在整个 `handleEventWithGuard` 期间持有对象，回调里再怎么 `erase`、再怎么 `shutdown`，对象都活到 `handleEvent` 返回；失败则说明对象已死，直接跳过本次事件，**不进回调、不碰 `this`**。
- `handleClose()` 里还有第二道保险：`TcpConnectionPtr guardThis(shared_from_this())`，保证 `connectionCallback_` 与 `closeCallback_` 执行期间对象活着。

### 2.3 为什么必须配合 `shared_from_this`

- `tie` 的入参是 `shared_ptr`，`TcpConnection` 继承 `std::enable_shared_from_this<TcpConnection>`，`shared_from_this()` 才能在对象已被 `shared_ptr` 管理的前提下拿到一个同源的 `shared_ptr`。
- 如果 `TcpConnection` 是栈对象或裸 `new` 出来的，`shared_from_this()` 会抛 `std::bad_weak_ptr`；如果回调里传的是裸 `this`，`tie` 的 `weak_ptr` 无从建立——**“裸指针 + 回调”是 UAF 的根因，`tie` 只是让“`shared_ptr` + 回调”变得安全**。
- `TcpServer::newConnection` 里 `TcpConnectionPtr conn(new TcpConnection(...))` 是唯一的创建点，之后所有传递（`connectionCallback_`、`messageCallback_`、`closeCallback_`、`removeConnection`）都传 `shared_ptr`，不传裸指针。

### 2.4 `tie` 的边界：它保什么、不保什么

- **保**：`Channel` 事件分发期间，`TcpConnection` 对象不被析构（`handleEvent` 栈上的 UAF）。
- **不保**：跨线程访问。`tie` 不加锁、不做线程同步；跨线程调 `send` / `shutdown` 必须走 `runInLoop` / `queueInLoop`（见 1.1 节与 L3）。
- **不保**：`TcpConnection` 析构后，`Channel` 本身还挂在 `epoll` 里——那是 `connectDestroyed` 里 `channel_->remove()` 的职责（见 1.7 节）。
- **muduo 原版的已知缺口**：`TcpConnection::send` 跨线程分支用 `bind(sendInLoop, this, ...)` 传裸 `this`，源码自带 `// FIXME`；`TcpServer::removeConnection` 里 `bind(&TcpServer::removeConnection, this, _1)` 也有 `// FIXME: unsafe`。`netguard-ctl` 落地时这两处要改成捕获 `shared_from_this()`，不要照抄 FIXME。

---

## 3. `Buffer`：`readv` 64KB 栈上 `extraBuf` 的零堆抖动设计

```cpp
// muduo/net/Buffer.cc（实测源码）
ssize_t Buffer::readFd(int fd, int* savedErrno) {
    char extrabuf[65536];                 // 栈上 64KB，不经过堆
    struct iovec vec[2];
    const size_t writable = writableBytes();
    vec[0].iov_base = begin() + writerIndex_;
    vec[0].iov_len = writable;
    vec[1].iov_base = extrabuf;
    vec[1].iov_len = sizeof extrabuf;
    // writable < 64KB 时用 2 个 iov；否则只用 1 个
    const int iovcnt = (writable < sizeof extrabuf) ? 2 : 1;
    const ssize_t n = sockets::readv(fd, vec, iovcnt);
    if (n < 0) { *savedErrno = errno; }
    else if (n <= writable) { writerIndex_ += n; }
    else { writerIndex_ = buffer_.size(); append(extrabuf, n - writable); }
    return n;
}
```

- **为什么用栈上 `extraBuf`**：海量空闲连接各持一个 `Buffer` 时，若每个 `Buffer` 都按最大包预分配堆内存，内存随连接数线性爆炸；`readv` 的第二块 iov 指向栈上 64KB，只在“本次读到的数据超过 `Buffer` 剩余可写空间”时才用，用完 `append` 进堆，**一次 `readFd` 最多读 `writable + 64KB`，且单次最多 128KB - 1 字节**。
- **为什么 `writable >= 64KB` 时只用 1 个 iov**：`Buffer` 剩余空间已够大，再挂 `extraBuf` 是浪费；`iovcnt` 的条件分支就是这条优化。
- **ET 下的含义**：单次 `readFd` 最多读 128KB - 1 字节，大包必须循环调 `readFd` 到 `EAGAIN`（见 4.3 节），不能调一次就认为读完了。

---

## 4. `epoll` ET 模式完整调用链

### 4.1 ET vs LT：先把这条刻在脑子里

| 维度 | LT（muduo 默认） | ET（`netguard-ctl` 选用） |
|---|---|---|
| 通知语义 | 只要 fd 可读/可写，`epoll_wait` 每次都返回 | 仅在状态**变化**（不可读→可读）时通知一次 |
| 读写法 | 读/写一次即可，下次 `poll` 还会通知 | 必须循环读/写到 `EAGAIN`，否则剩余数据再无通知 |
| 通知次数 | 多，空转多 | 少，CPU 占用低 |
| 风险 | 低 | 高：一次没读干净，连接饿死（L5） |
| 适用 | 连接数少、逻辑简单 | 高并发、长连接、压测 QPS 场景 |

- muduo 的 `EPollPoller` 不设 `EPOLLET`，`netguard-ctl` 的 `Channel` 要在 `enableReading()` / `enableWriting()` 的事件掩码里显式加 `EPOLLET`，并把 4.2–4.4 节的循环逻辑写全；**只加 `EPOLLET`、不改读写循环，是最常见的 ET 迁移事故**。

### 4.2 `accept` 链：`accept4` 循环到 `EAGAIN` + `EMFILE` 兜底

```
Acceptor::handleRead (主 Reactor)
  loop:
    connfd = accept4(listenfd, &peer, &len, SOCK_NONBLOCK | SOCK_CLOEXEC)
    if connfd >= 0: newConnectionCallback_(connfd, peer); continue
    if errno == EAGAIN / EWOULDBLOCK: break            // 队列已空，ET 下必须等下次通知
    if errno == EINTR: continue
    if errno == EMFILE: idleFd 兜底（见下）；continue
    else: LOG_SYSERR; break
```

- `SOCK_NONBLOCK | SOCK_CLOEXEC` 一步到位：新 fd 直接是非阻塞 + close-on-exec，不用再调 `fcntl`（两次系统调用变一次，还避免了 `fcntl` 之前的竞态窗口）。
- `EMFILE`（进程 fd 耗尽）兜底（muduo 原版 `Acceptor::handleRead` 实测）：预先 `open("/dev/null", O_RDONLY | O_CLOEXEC)` 占一个 `idleFd_`；`EMFILE` 时 `close(idleFd_)` 腾出一个 fd 槽 → `accept` 掉队首连接 → 立即 `close` 它 → 重新 `open("/dev/null")` 恢复 `idleFd_`。**没有这一步，fd 耗尽时 `Acceptor` 会在 ET 下忙循环（`epoll_wait` 反复返回可读、`accept4` 反复 `EMFILE`），CPU 打满且新连接一个也进不来**。
- `Acceptor` 上的 `EPOLLET` 同样要求循环 `accept`：LT 下一次 `handleRead` 只 `accept` 一个也无妨（下次 `poll` 还会通知），ET 下只 `accept` 一个就等于把监听队列里剩下的连接晾在那。

### 4.3 读链：`readv` 循环到 `EAGAIN`

```
TcpConnection::handleRead (Sub-Reactor, ET)
  loop:
    n = inputBuffer_.readFd(fd, &savedErrno)   // readv，最多 128KB-1/次
    if n > 0: 记下已读；continue               // ET 下必须继续读，直到 EAGAIN
    if n == 0: handleClose(); return          // 对端正常关闭（FIN）
    if n < 0:
      if savedErrno == EAGAIN: break          // 读干净了，等下次通知
      if savedErrno == EINTR: continue
      else: handleError(); return
  // 读完一轮后，一次性调 messageCallback_(shared_from_this(), &inputBuffer_, t)
```

- **为什么 `messageCallback_` 只在循环结束后调一次**：muduo 原版 `handleRead` 是读一次、回调一次；ET 下若每读一次就回调一次，业务层会看到同一个包被拆成多次回调（半包）；`netguard-ctl` 的做法是循环读干净、再一次性把 `Buffer` 交给协议解析（粘包/半包在解析层处理，见 `03-m1-m2-edge-cases.md` C09/C10）。
- `n == 0` 是对端 `close()` / `shutdown(SHUT_WR)` 后的 FIN：`read` 返回 0，`handleClose()` 走 1.7 节的拆除链；**不要把 `n == 0` 当成错误**。
- `EPOLLRDHUP` 的配合：对端半关闭（`shutdown(SHUT_WR)`）时，`epoll` 同时报 `EPOLLIN | EPOLLRDHUP`；`Channel::handleEventWithGuard` 里 `POLLIN | POLLPRI | POLLRDHUP` 都进 `readCallback_`，所以读链会先读完对端已发的数据、`read` 返回 0 后再 `handleClose`——**半关闭后仍能完整排空对端已发数据**（见 C04）。

### 4.4 写链：`write` 遇 `EAGAIN` 注册 `EPOLLOUT`，写完取消

```
TcpConnection::sendInLoop (Sub-Reactor)
  if outputBuffer_ 为空:
    n = ::write(fd, data, len)                 // 先直接写，不经过缓冲
    if n == len: 写完，（若有 writeCompleteCallback_ 则 queueInLoop 调之）；return
    if n > 0: 剩余部分进 outputBuffer_；channel_->enableWriting()；return
    if n < 0 && errno == EAGAIN: 全部进 outputBuffer_；channel_->enableWriting()；return
    if n < 0 && errno == EINTR: 重试一次
    else: handleError(); return
  else:
    追加到 outputBuffer_；检查高水位（见下）；return

TcpConnection::handleWrite (Sub-Reactor, EPOLLOUT 就绪)
  loop:
    n = ::write(fd, outputBuffer_.peek(), readableBytes())
    if n > 0: outputBuffer_.retrieve(n)；若写空：channel_->disableWriting()
              + queueInLoop(writeCompleteCallback_) + 若 kDisconnecting 则 shutdownInLoop()；return
    if n < 0 && errno == EAGAIN: return         // 内核发送缓冲满，等下次 EPOLLOUT
    if n < 0 && errno == EINTR: continue
    else: handleError(); return
```

- **高水位回调**（muduo 原版 `sendInLoop` 实测）：`oldLen + remaining >= highWaterMark_ && oldLen < highWaterMark_` 时才 `queueInLoop(highWaterMarkCallback_)`——**只在“穿越水位线”的那一次回调**，而不是每次 `send` 都回调；业务层据此做背压（降速、限流、踢慢客户端）。
- **硬顶**（`netguard-ctl` 新增，muduo 原版没有）：`outputBuffer_` 超过硬顶（如 64MB）时直接 `forceClose()` 踢除慢客户端——只回调不踢除，慢客户端能把内存吃光（见 L7 与 C03）。
- **`disableWriting()` 的时机**：写空的瞬间立即取消 `EPOLLOUT`，否则 `epoll` 会因 fd 持续可写而反复通知，空转烧 CPU。

### 4.5 事件分发顺序与 `EPOLLRDHUP` / `EPOLLERR` 处理（muduo `Channel::handleEventWithGuard` 实测）

```cpp
if ((revents_ & POLLHUP) && !(revents_ & POLLIN)) { if (closeCallback_) closeCallback_(); }
if (revents_ & POLLNVAL) { LOG_WARN; }
if (revents_ & (POLLERR | POLLNVAL)) { if (errorCallback_) errorCallback_(); }
if (revents_ & (POLLIN | POLLPRI | POLLRDHUP)) { if (readCallback_) readCallback_(receiveTime); }
if (revents_ & POLLOUT) { if (writeCallback_) writeCallback_(); }
```

- 顺序是刻意的：`HUP`（无数据可读时）先关；`ERR` 先报；`IN/RDHUP` 再读；`OUT` 最后写。`EPOLLERR` 不经过 `read`/`write` 拿数据，要用 `getsockopt(SO_ERROR)` 取错误码（`TcpConnection::handleError`）。
- `EPOLLRDHUP` 只在 `EPOLLIN` 掩码里注册了 `EPOLLRDHUP` 时才上报；`netguard-ctl` 的 `Channel` 读事件要含 `EPOLLIN | EPOLLRDHUP`，否则对端半关闭时收不到 `RDHUP`，只能靠 `read` 返回 0 才发现。
- `EPOLLERR` / `EPOLLHUP` 即使没有注册也会上报——`epoll` 的这个特性不要依赖也不要忽略：`handleError` 必须存在，哪怕只是记日志。

### 4.6 屏蔽 `SIGPIPE`

- `EventLoop` 构造时 `::signal(SIGPIPE, SIG_IGN)`（muduo `EventLoop.cc` 实测，第 50 行）；进程级忽略，一次设置、全进程生效。
- 原理：对已关闭的 fd `write` 时，内核默认发 `SIGPIPE`，默认动作是杀死进程；忽略后 `write` 返回 `EPIPE`，由 `handleError` / `handleClose` 正常走拆除链。
- 替代方案是每次 `write` / `send` 带 `MSG_NOSIGNAL`；`netguard-ctl` 用进程级忽略（与 muduo 一致），不要两种混用、也不要只在某个线程设（信号是进程级的，线程级设置没有意义）。
- 面试追问点：`SIGPIPE` 只在 `write` 已关闭的 TCP fd 时产生，`read` 不会；`UDP` 没有 `SIGPIPE`。

---

## 5. Linux `epoll` 多 Reactor 8 条典型 UAF / 死锁 / 内存与 fd 泄漏清单

> 风格与 `docs/02-pcapplusplus-ndpi-guide.md` 第 3.6 节的 8 个 nDPI 泄漏点一致：每条 = 现象 → 原因 → 修复 → 检测手段。
> C5 落地时把 L1–L8 逐条写成单测/烤机检查项（对应 `docs/03-m1-m2-edge-cases.md` 的 C01–C14）。

| # | 泄漏 / 踩内存 / 死锁点 | 现象 | 原因 | 修复 | 检测 |
|---|---|---|---|---|---|
| L1 | 回调内销毁连接的 UAF（不用 `tie`、回调里传裸指针） | `onMessage`/`onClose` 里关连接后，`Channel::handleEventWithGuard` 返回时访问已析构的 `TcpConnection`，偶发段错误 | `TcpConnection` 由 `shared_ptr` 持有，回调内 `erase` 连接表即析构对象，而事件分发栈还在对象上 | `connectEstablished` 里 `channel_->tie(shared_from_this())`；`handleEvent` 先 `tie_.lock()`，失败跳过；`handleClose` 里 `guardThis`；回调一律传 `shared_ptr` 不传裸 `this` | ASAN 堆 UAF（`heap-use-after-free`）；单测 C01（回调内 `shutdown` + 继续访问连接成员） |
| L2 | `Channel` 未 `remove()` 就析构 / `close(fd)` 在 `remove()` 之前 | `epoll_wait` 返回已关闭 fd 的事件（`EBADF`），或 fd 被新连接复用后旧 `Channel` 误操作新连接 | `epoll` 实例里残留已关闭 fd 的注册；`close` 后 fd 号被内核重分给新连接，`epoll` 仍以为它是旧连接 | 拆除链固定顺序：`disableAll()` → `closeCallback_` → `removeConnectionInLoop` `erase` → `queueInLoop(connectDestroyed)` → `channel_->remove()` → 析构 → `close(fd)`；`~TcpConnection` 断言 `channel_` 已 `remove` | `strace -e epoll_ctl,close` 对照；`epoll_wait` 返回 `EBADF` 即漏 `remove` |
| L3 | 跨线程直接调 `send` / `shutdown`，不走 `runInLoop` | 两个线程同时写 `outputBuffer_`，数据竞争、乱序、偶发段错误；TSan 报 `data race` | `TcpConnection` 的状态与缓冲只归属 Sub-Reactor 线程，跨线程直接访问即违反线程归属 | 跨线程一律 `runInLoop(bind(..., shared_from_this()))`；`send` 的裸 `this` FIXME 改成 `shared_from_this()` 捕获；`assertInLoopThread` 守住每个入口 | TSan 全绿是门槛；单测 C05/C06（多线程并发 `send` + `shutdown`） |
| L4 | `queueInLoop` 丢唤醒 / `wakeupFd` 读不干净 | 跨线程投递的任务迟迟不执行（饿死），或 `epoll_wait` 空转（CPU 100%，无事件） | 只在 `!isInLoopThread()` 时 `wakeup`，忘了 `callingPendingFunctors_` 时也要 `wakeup`（muduo 原版条件是两者取或）；`wakeupFd` 一次只读 8 字节，多次 `wakeup` 的计数没读完 | 照抄 muduo 条件：`if (!isInLoopThread() \|\| callingPendingFunctors_) wakeup()`；`handleRead` 读走全部 8 字节；`eventfd` 用 `EFD_NONBLOCK \| EFD_CLOEXEC` | 压测：100 线程并发 `queueInLoop` 1 万次，任务全部执行、无超时；`perf` 看 `epoll_wait` 空转占比 |
| L5 | ET 下读/写不循环到 `EAGAIN`（拿 LT 代码跑 ET） | 大包只读一半就停、连接饿死、QPS 掉一半；`accept` 只接一个、监听队列积压 | ET 只在状态变化时通知一次，剩余数据再无通知；muduo 原版 `handleRead` 单次 `readFd` 是 LT 写法 | 读链、写链、`accept` 链全部循环到 `EAGAIN`（见 4.2–4.4 节）；`readFd` 单次上限 128KB - 1，大包必须多轮 | 单测 C09/C10（1 字节碎片 + 大包）；压测对比 LT/ET 的 QPS 与 CPU 占用 |
| L6 | `accept` 不处理 `EMFILE` / `accept` 不循环 | fd 耗尽时 `Acceptor` 忙循环、CPU 打满、新连接一个也进不来；或监听队列积压、客户端建连超时 | 没有 idleFd 兜底；ET 下一次 `handleRead` 只 `accept` 一个 | idleFd 兜底（见 4.2 节）；ET 下 `accept4` 循环到 `EAGAIN`；同时设进程 fd 上限（`ulimit -n`）与监控告警 | 压测：把 `ulimit -n` 调小到 1024，打满连接后看 CPU 与新连接建连成功率 |
| L7 | `outputBuffer_` 无高水位硬顶，慢客户端 OOM | 单个慢客户端不读数据，服务端 `outputBuffer_` 无限涨，RSS 随时间线性上涨直至 OOM | 只有高水位回调、没有硬顶踢除；`send` 只管追加、不管总量 | 高水位回调（穿越水位线时一次）+ 硬顶（如 64MB）`forceClose()` 踢除；踢除前记日志、打点计数 | 单测 C02/C03（大包 + 慢读客户端）；烤机 RSS 曲线：单慢客户端场景下 RSS 有界 |
| L8 | fd 复用竞态：旧 `Channel` 的 `closeCallback_` 操作了新连接 | 新连接刚建就被莫名关闭，或旧连接的 `EPOLLOUT` 写到了新连接的 fd 上 | `close(fd)` 后 fd 号被内核立即重分，旧 `Channel` 若未 `remove()`，其待处理事件会作用到新 fd 上 | 与 L2 同根：`remove()` 先于 `close()`；`TcpConnection` 析构时断言 `channel_` 已摘除；`Channel` 持 fd 只记数值、不拥有 | ASAN + 长时间随机建连/断连压测（fd 复用高频场景）；`strace` 核对 `epoll_ctl DEL` 与 `close` 的顺序 |

---

## 6. 给 C5 的落地检查清单（骨架合入即逐项打勾）

1. **先写 RAII 与线程归属**：`EventLoop` / `Channel` / `TcpConnection` / `TcpServer` 四个类先写，`assertInLoopThread` 守住每个入口；裸 `this` 跨线程传递全部改成 `shared_from_this()`（muduo 的两处 FIXME 不要照抄）。
2. **LT 先跑通、ET 再切换**：先按 muduo 原版 LT 跑通 M1 单测，再加 `EPOLLET` + 循环读写切 ET，对比两份压测数据（QPS、CPU 占用）留档——ET 的收益要拿数字证明，不要凭感觉。
3. **Mock/真机双后端**：本地回环（loopback）单测跑 ASAN/TSan；`wrk` / 自定义二进制压测器跑 QPS/P99；`aarch64` 交叉编译 + QEMU 跑弱内存序复核（复用 `02` 的 SPSC 契约）。
4. **fd 与 RSS 双账本**：烤机时同时监控 `/proc/<pid>/fd` 数与 RSS 曲线；fd 涨是 L2/L6/L8，RSS 涨是 L7，两个账本分开看。
5. **L1–L8 每条对应单测**：`docs/03-m1-m2-edge-cases.md` 的 C01–C14 就是验收表，C5 落地时逐条翻译为 GoogleTest，ASAN+UBSAN 与 TSan 双并行 CI 全绿才算 M1–M2 完成。

---

## 交接记录

- **2026-12-01 | Muse（舟州）**：新建本文档，完成 AGENTS.md W4 排期「Muse 任务单 B5」第 1 项。内容：对齐 `chenshuo/muduo` `master` 分支实测源码（`EventLoop` / `EPollPoller` / `Channel` / `TcpConnection` / `Acceptor` / `TcpServer` / `Buffer` / `SocketsOps`），覆盖五大核心类的线程归属（`assertInLoopThread`）与精确创建/析构顺序、`Channel::tie(weak_ptr)` + `shared_from_this` 防回调内销毁 UAF 的完整论证（含 muduo 原版两处 FIXME 的纠正）、`epoll` ET 模式完整调用链（`accept4` 循环 + `EMFILE` idleFd 兜底、`readv` 64KB 栈上 `extraBuf` 循环到 `EAGAIN`、写遇 `EAGAIN` 注册 `EPOLLOUT` / 写完取消、高水位穿越回调 + 硬顶踢除、`EPOLLRDHUP` / `EPOLLERR` 分发顺序、进程级屏蔽 `SIGPIPE`）、Linux `epoll` 多 Reactor L1–L8 典型 UAF / 死锁 / 内存与 fd 泄漏清单。已注明：`netguard-ctl` 仓库截至 2026-12-01 尚未创建（C5 待建库）；`03` 已按 `c43ab79` 纠偏为零硬件纯 Linux 路线（用户无 RK3588 实体板），B4 RK3588 导读与 W4 八股保留归档。下一棒：**Antigravity 按任务单 C5（待 Grok A5 合同回传）建库落地 `netguard-ctl` 工程骨架与三轨 CI；Grok 按任务单 A5 开 03 号 M1–M2 5 条「先写先炸」实现合同**。
