# 待手答模拟面试题（严禁提前剧透答案）

> **Agent 铁律**：本文件保存用户尚未亲手回答的模拟面试原题。**在用户提交自己的手写答案之前，严禁输出参考答案、提示要点或剧透思路**；用户作答后，再由 Antigravity 点评或整合并发给 Grok 追问打分。

## 1. Grok 任务单 A2 模拟一面原题（案卷 `02`：`netguard-dpi`）

来源：Grok 任务单 A2（2026-12-01，基于 `netguard-dpi` M2/M2.5 并发流表与 SPSC 队列；注：Q4 原题写于纠偏前，提及 RK3588，现已统一为通用 ARM64 / `aarch64` 弱内存序语境，核心考点完全不变）。

> 手写作答。这一轮不给要点，答完再追问打分。

### Q2
`sym_hash = symmetric_flow_hash64(out_slot.flow, sip_key)`，`worker` 下标是 `sym_hash & worker_mask_`。请举两对不同的 IPv4 五元组：若改成 `src_ip ^ dst_ip`、`src_port ^ dst_port` 再取低位，会进同一个 worker，而 `FlowKey::canonical()` 加现在的 SipHash 不会。运行中把 `num_workers` 从 4 改成 6，已经在 `flow_map_` 里的 `FlowEntry` 去哪？`addr_family` 为什么必须留在键里？

### Q3
四个包都过了 `decode_to_slot`：非首片（`is_ipv4_fragment` 且 `src_port == 0`）、只有 8 字节的首片、多一层 802.1Q 的反向包（`vlan_id` 被写成最后一层）、ICMP Port Unreachable。各自最后用哪个键选 `target_worker`？重组表哪四项打满就必须丢，而且不准 `alloc_from_pool`？

### Q4
`try_push` 的顺序是 `head_.load(relaxed)`、`tail_.load(acquire)`、`buffer_[h] = item`、`head_.store(next, release)`。在 RK3588（ARM64 弱内存序）上，为什么这组顺序够用？把 `tail_` 改成 `relaxed`，先坏的是满队列判断，还是槽里的数据？除了 `worker_loop`，还有谁会写 `WorkerShard::flow_table` 里的 `FlowEntry`？这张表若换成无锁哈希，省掉了什么，多付了什么？

---

## 2. 配套刷题与面试资料索引（均已在 `tong-a` 落盘）

- **Grok A1 面试 8 问（含踩分点，答完 Q2–Q4 后再对照复盘）**：`projects/02-linux-cpp-dpi-gateway.md` 第 3 节
- **W1 八股 35 题**：`docs/weekly-drill-w1.md`
- **W2 八股 35 题**：`docs/02-m2-edge-cases-and-drill-w2.md`
- **W3 八股 35 题**：`docs/02-m3-m4-benchmark-and-drill-w3.md`
- **W4 八股 35 题（含双项目底层并发横向串联）**：`docs/weekly-drill-w4.md`
- **源码导读（面试深挖兜底）**：
  - `docs/02-pcapplusplus-ndpi-guide.md`
  - `docs/03-linux-epoll-reactor-guide.md`
  - `docs/03-m1-m2-edge-cases.md`
