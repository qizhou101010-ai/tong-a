# 项目总控交接快照（HANDOFF.md）

> **新对话窗口第一读物**：本文件是双项目代码全部封板后的单一事实源（Single Source of Truth）。新窗口启动后先读本文件与 `AGENTS.md`，即可 100% 承接初始目标、全部已完成成果与红线约束，无须翻找旧压缩上下文。

---

## 1. 初始目标与不可违背的硬约束

- **用户画像与求职目标**：沈阳大学（普通二本）通信工程大三（2028 届），目标全国大城市（北上广深杭宁蓉汉苏西等）**本科年包 20W+、不卡死普通二本、HC 盘子大**的研发岗——深信服/奇安信/绿盟（安全研发）、TP-LINK/锐捷/新华三（数通研发）、顺丰/同花顺/华为 OD 与泛 C++ 后端。
- **核心策略（方案 A，100% 零硬件纯 Linux 数据面 + 控制面双星组合）**：
  - 用户**没有实体 RK3588 开发板**（早期 `DeepCW-RK3588` 为协助他人项目）。全线坚持 **100% 零硬件成本、纯 Linux x86_64 实机可复现压测 + 通用 `aarch64` 交叉编译与 `qemu-aarch64` 弱内存序验证**，绝不虚标任何硬件或压测数字。
- **严禁事项**：
  1. **严禁触碰已暂停归档项目**：`01`（STM32F103）与 `04`（ESP32+PCB）永久保持 `paused`。
  2. **严禁剧透待手答面试题**：`docs/interview-pending-questions.md` 中的 Grok A2 原题 **Q2 / Q3 / Q4** 必须由用户亲手先写答案，再点评或发给 Grok 追问打分。
  3. **严禁伪造或越界宣传压测数据**：`netguard-ctl` 的 `path=lo`（loopback）跑分仅作调试冒烟，绝不写入 M3 `path=veth` 正式对比表；严格遵守 `02` M4 与 `03` M3 各自的公平压测红线。
  4. **三 AI 协作约定**：派给 Grok 的提示词一律开头加「只输出纯 Markdown 文本，禁止建文件、禁止建网页、禁止跑命令」；更新 `tong-a` 只追加记录不删其他席位内容。
  5. **本机操作规范（Windows PowerShell）**：`git push/pull` 用 4 次重试防 `schannel` TLS 断连；查 GitHub Actions 禁用 `gh run watch`，用 `gh run view <id> --json ... | ConvertFrom-Json`；等 CI 用 `schedule` 禁用 shell `sleep`；删除任何本地文件前先列清单征求用户确认；中文简洁沟通，引用文件用 `file:///` 正斜杠链接。

---

## 2. 已封板工程交付（双项目代码与三轨 CI 100% 封板）

| 编号与定位 | 公开仓库 & 本地路径 | 封板 Commit | 终审与三轨 CI 证据 | 核心架构亮点 |
|---|---|---|---|---|
| **P0 主战 `02` (`netguard-dpi`)**（70% 精力） | `https://github.com/qizhou101010-ai/netguard-dpi`<br>`C:\Users\qizhou\.gemini\antigravity\scratch\netguard-dpi` | `52e4166`（最后功能收口 `d99f940`） | **Grok A4 复审收口封板**<br>CI Run `46589870682` & `46588783502` 全绿：<br>- ASAN+UBSAN **52/52** + 20k 包 **0 丢包**<br>- TSan **52/52**（0 race）<br>- `aarch64` 静态编译 + QEMU 500k SPSC 0 乱序 | `PacketSlot` 定容池 + 双 `SpscQueue` (`acquire/release`, 64B 对齐) + Reader 侧零堆偏移解析 & `FragReassembler` (四硬顶/RFC 5722/ICMP 内层查表) + `SipHash-2-4` 对称分片单线程流表（`embryonic`/`established`/`udp`/`tunnel` 分池、未来时间戳跳变 60s 防线、RST 立即回池、池满重试晋升）+ 侵入式时间轮 + 固定 tag `nDPI 4.14` + `FixedHashTable` O(1) 三类异常检测 + 生产者侧滑窗聚合 + `LatencyHistogram` + M4 48 格矩阵与 Recall/FPR 脚本 |
| **P1 副战 `03` (`netguard-ctl`)**（30% 精力） | `https://github.com/qizhou101010-ai/netguard-ctl`<br>`C:\Users\qizhou\.gemini\antigravity\scratch\netguard-ctl` | `ff68c3c` | **Grok A7 正式放行封板**<br>CI Run `46611006811` 全绿：<br>- ASAN+UBSAN **18/18** + 3×重复 **54/54**（严格 VmRSS & 40MiB 环零分配）<br>- TSan **18/18**（0 race）<br>- Release 冒烟（`path=lo` 仅冒烟）：4KiB POST `155.9k QPS`、短连接内核 `ss` 实测 `server TIME_WAIT = 0` vs `client TIME_WAIT = 1216`、1,584,747 条异步日志 0 丢条 + `aarch64` QEMU 500k SPSC 0 乱序 | 纯 C++17 One-Loop-Per-Thread 多 Reactor（6 步 `epoll` ET + `pending_ready_` 64KiB 量子读写、`eventfd`/`timerfd` LT）+ `Channel::tie(weak_ptr)` + `Buffer` 64KiB 栈缓冲慢路径 `readv` + 水位滞回 `[L,H]` 与零分配硬顶 `C` + `IntrusiveTimingWheel`（空闲/组包双超时）+ 复用 `02` `SpscQueue` 的 `AsyncLogger` (`L0`/`Lsync`/`Lasync`) + 4B 协议锁定（`NG01` 二进制 RPC & HTTP/1.1 Keep-Alive 状态机 + 16/8 流水线背压）+ `ShardedFixedRing` 每 I/O 线程预分配定容环（O(1) `memcpy` 零分配 + 锁外快照拼接）+ 自带闭环压测器 `ngctl_bench`（`HdrHistogram` + 计划时刻 + 客户端主动关闭）+ 双 `netns`/`veth` 矩阵脚本 `scripts/run_m3_bench_matrix.sh` |
| **协作总控 `tong-a`** | `https://github.com/qizhou101010-ai/tong-a`<br>`C:\Users\qizhou\.gemini\antigravity\scratch\tong-a` | 当前 `main` | 全流程留痕、案卷、导读与 W1–W4 八股 | 调度板 `AGENTS.md`、案卷 `projects/02-*` & `projects/03-*`、导读与 140 道八股 `docs/*` |

---

## 3. 关键文档索引（`C:\Users\qizhou\.gemini\antigravity\scratch\tong-a`）

- 总调度板：`AGENTS.md`
- `02` 案卷（含 Grok A1 5 条合同、公开数据集口径与面试 8 问）：`projects/02-linux-cpp-dpi-gateway.md`
- `03` 案卷（含方案 A 定位与 Grok A5 冻结合同摘要）：`projects/03-k230-rk3588-vision.md`
- **待手答原题（严禁剧透）**：`docs/interview-pending-questions.md`
- 源码导读与边界用例：
  - `docs/02-pcapplusplus-ndpi-guide.md`
  - `docs/02-m2-edge-cases-and-drill-w2.md`
  - `docs/02-m3-m4-benchmark-and-drill-w3.md`
  - `docs/03-linux-epoll-reactor-guide.md`
  - `docs/03-m1-m2-edge-cases.md`
  - `docs/03-rk3588-rknpu2-rga-guide.md`（历史归档）
- 四周八股 140 题：`docs/weekly-drill-w1.md`、`docs/02-m2-edge-cases-and-drill-w2.md`、`docs/02-m3-m4-benchmark-and-drill-w3.md`、`docs/weekly-drill-w4.md`

---

## 4. 下一阶段待办路线图（按优先级推进）

### 阶段 1：本地 Linux / WSL2 实机压测与 README 量化回填（✅ 实机跑数、火焰图与 README 回填已完工）
1. **`02` (`netguard-dpi`) M4 实机跑数（✅ 已完成并回填 `netguard-dpi/README.md` + `docs/bench/`）**：
   - 在 VMware VT-x Ubuntu 22.04.5 LTS（10 vCPU / 7.8 GiB RAM，开启硬件 `vPMC`，测后已恢复 `.vmx`）完成 100 万包 `1/2/4/8` Worker × `nDPI off/on` × 真实 `drop_caches` `cold/warm` 16 格矩阵（4 Worker nDPI 全开 **`2.78 Mpps` / `1.65 Gbps`、0 丢包、P99 = `1µs`、RSS `122.8 MiB`**）、硬件 `perf`（**IPC `2.30`** + `flame-oncpu.svg`）、**100 万包全量 ASAN+UBSAN / TSan 0 泄漏 0 竞态验证**，以及可控带标签 FP-1/FP-2 降噪对照（DNS FP `8→0`、SYN FP `1→0`）。
   - **可选补充项**：因 UNB 官方服务器 `cicresearch.ca` 在自动化期间不可达，按红线未伪造也未使用未校验第三方镜像；待用户通过 UNB 官网表单下载 `CIC-DDoS2019`（200MB 分片）与 `CIC-Bell-DNS-EXF-2021`（270.8MB）后，用 `scripts/eval_recall_fpr.py` 一键补跑即可。
2. **`03` (`netguard-ctl`) M3 双 `netns` + `veth` 公平实机跑数（✅ 已完成 11/11 `VALID` 并回填 `netguard-ctl/README.md` + `docs/bench/`）**：
   - 以 Release `-O2 -DNDEBUG`（`ulimit -n 65536`、10s 预热 + 30s 测量）跑完官方 11 格双 `netns` + `veth` 公平矩阵（**11/11 全部 `VALID`**，绝无 `path=lo`）：`R1` `137.2k` → `RN` **`788.3k QPS`（5.74×）**、`RN-1` 实降 `-55.3%` / `-30.5%`、`mpstat` 确认客户端 4 核 `72.8%–76.6% < 80%`、Binary `NG01` **`727.0k QPS`**、4KiB 分片环 POST **`352.0k QPS`**、tmpfs `Lasync` **`599.8k QPS`（+25.7% vs `Lsync`，2,318 万条 0 丢条）**、ext4 真实磁盘 `Lasync` +23.6% 0 丢条、4-IP 短连接 **`ng_srv TIME_WAIT = 0`**，并生成 `docs/bench/ngctl_perf.svg`。

### 阶段 2：简历 STAR 条目与双项目联合叙事（✅ 已完工）
- 已基于全部真实实测数据沉淀中英文简历 STAR 成品、分赛道投递策略与 5 条防穿帮自检清单：`docs/resume-star-dual-project.md`。

### 阶段 3：集中面试冲刺（🔄 唯一剩余主线：先手答 Q2 / Q3 / Q4）
1. 用户先手写作答 `docs/interview-pending-questions.md` 中的 **Grok A2 Q2 / Q3 / Q4**（严禁提前剧透），点评后打包发给 Grok 做一面追问打分。
2. 串联 `docs/weekly-drill-w1..w4.md` 与双项目真实排坑史（含本次实机 `perf` 发现 `AlertAggregator::flush_expired` 39.39% 空转热点、`Channel::removed_` 半关闭排空、`ShardedFixedRing` 去锁化、未来时间戳 60s 钳制等）完成 2 轮深信服 / TP-LINK 标准全真模拟技术面。

---

## 5. 可选本机清理备注
- 旧会话临时调试目录 `C:\Users\qizhou\.gemini\antigravity\brain\f81a7377-b6e1-4457-b9e9-318c4c32ac3a\scratch\` 遗留若干旧 CI 日志（`asan_job.log` 等），不影响任何 Git 仓库；如需清理须先列清单获用户确认。
