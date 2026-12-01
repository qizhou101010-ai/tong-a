# M4 压测、数据集回联与 RK3588 验证操作规格 + W3 每日 5 问八股抽测

> 对应案卷：`projects/02-linux-cpp-dpi-gateway.md`（P0 主战，M3/M4）；Grok W1 数据集与压测口径见案卷 `## Grok W1 架构评审与面试拷打题` 第 2 节。
> 任务来源：`AGENTS.md` 第 6 节「Muse 任务单 B3」。
> 工程锚点：`qizhou101010-ai/netguard-dpi` 提交 `76f6f6f`（M3 已落地：固定 `nDPI 4.14` + 每 Worker 独占模块与 `<=16` 包快路径 + 三类异常检测 + 生产者侧滑窗聚合 + 每 Worker 独立 SPSC 异步 JSONL 落盘；ASAN+UBSAN 与 TSan 双 CI 42/42 全绿，Run `46568897476`）。
> 本文是**操作规格与八股**，不是工程代码。所有命令、字段名、阈值均以 `76f6f6f` 的头文件与 `main.cpp` 为准；凡是 M4 脚手架尚未落地的采集项（如 P99 直方图），正文会明确标注“待 W4 落地”，不写成已有功能。
> 不涉及已暂停的 `01` / `04` 案卷。

---

## A. M4 压测、数据集回联与 RK3588 验证操作规格

### A.1 口径总纲：先对齐 Grok W1 的数据集与压测口径，再测

#### A.1.1 两个公开数据集（只用这两个，不另找）

| 数据集 | 体量与切片口径 | 覆盖什么 | 不覆盖什么 |
|---|---|---|---|
| **CIC-DDoS2019 测试日** | 测试日整包 `PCAP-03-11.zip` 为 2,000,948,331 字节（约 2.00GB）；原始流量被切成约 200MB 一个的 PCAP，**解压后只留一个 200MB 分片做回放** | SYN Flood 的建流与老化 | 端口扫描：论文里的测试日 PortScan 在 CSV 中对应 Portmap 反射（UDP/111），**不计入端口扫描检出率** |
| **CIC-Bell-DNS-EXF-2021 全量** | 官网总量 **270.8MB，直接全量用**；按官网 Table 2：Heavy Attack 147.6MB、Heavy-Benign 90.3MB、Light Attack 20.7MB、Light-Benign 62.4MB（正文里有一处把 heavy/light 的兆字节数写反，制表时以 Table 2 为准） | 高熵子域与 DNS 渗出；标签按时间戳区分 benign / light / heavy，攻击按 audio、compressed、exe、image、text、video 分类 | 不包含 SYN Flood，也不包含端口扫描，不能代替训练日的 DNS 反射放大 |

引用（使用与再分发时带上）：DDoS2019 — Iman Sharafaldin 等，“Developing Realistic Distributed Denial of Service (DDoS) Attack Dataset and Taxonomy”，IEEE ICCST 2019；DNS-EXF-2021 — Samaneh Mahdavifar 等，“Lightweight Hybrid Detection of Data Exfiltration using DNS based on Machine Learning”，IEEE ICCNS 2021。两处官网都要先填 UNB 的下载表单，第三方整包镜像不作为地面真值。

**端口扫描缺口（单独写明，不遮掩）**：CIC-IDS2017 周五 `Friday-WorkingHours.pcap` 为 8.3GB，超出本周预算，W1/W3 不下。官网周五下午在防火墙规则关闭后给出 nmap 的 `sS/sT/sF/sX/sN/...` 时间表，`sS` 从 14:51 开始；磁盘允许后再按官网时间表切窗口。CSV 标签是流级的，回联键用规范化五元组加上时间窗。

#### A.1.2 压测口径禁令（违反任何一条，数据作废重测）

1. **禁止把 `tcpreplay` 发送 PPS 混写成引擎 PPS。** 引擎 PPS 只有一个定义：`main.cpp` 里 `total_read_packets / steady_clock` 计得的 `run_pcap_file` 耗时。`tcpreplay` 只做第二轮「在线网卡」实验，发送 PPS 与引擎处理 PPS、队列丢包、P99、RSS **分开列表**。
2. **冷页缓存与热缓存分开测。** 数字取清空 page cache 后的一轮；热缓存轮单独列出。overlayfs 上的第一轮主要在读盘，不要把读盘时间算进引擎处理时间。
3. **`caplen < wirelen` 的包进入 `truncated` 计数，不放进漏报分母。** 没有回程的捕获，nDPI 会停在未知协议，这项单独统计，不算检出失败。
4. **容器内离线压测用 PcapPlusPlus 直接读文件。** Linux 容器里做网卡回放时加 `NET_ADMIN` 和 `NET_RAW`，用 veth 对或 host 网络；注入的包默认不进入本容器协议栈；Docker Desktop 的虚拟网卡没有物理线速，结果不写成交换机 Gbps。
5. **回放前关闭目标接口的 rx/tx checksum、GRO、GSO、TSO。** 公开 PCAP 的校验和经常不正确，卸载打开时主机会把包丢掉。
6. **`tcpreplay -t` 会把包间隔压成 0。** 时钟只使用注入的 `now`（离线用 PCAP 时间戳，在线用 `CLOCK_MONOTONIC`），超时用例才有定义。
7. **容器不配默认路由。** 攻击 PCAP 只做文件读取，不向实验室上行接口回放。

#### A.1.3 固定版本（M4 脚手架与 README 必须写死，不写“最新版”）

- **nDPI 4.14**：`docker/Dockerfile.dev` 以 `ARG NDPI_VERSION=4.14` 固定官方发行版 tarball，`./autogen.sh --prefix=/usr/local --with-only-libndpi`，CI 用 `actions/cache@v4` 缓存。M3 导读里提过的风险仍有效：`ndpi_init_detection_module` 在 4.x 与 `dev` 间签名有差异，换 tag 必须重跑全部单测。
- **PcapPlusPlus 与编译器版本以仓库 `docker/Dockerfile.dev` / CI 为准**，README 里写镜像 tag，不写“本机版本”。
- **CLI 口径以 `76f6f6f` 的 `src/main.cpp` 为准**：`--pcap <path>`、`--workers N`（2 的幂，默认 4）、`--slots M`（默认 512）、`--alert-jsonl PATH`、`--ndpi-max-pkts K`（默认 16）、`--no-ndpi`、`--sample K`（单线程诊断模式）。

### A.2 自动化压测 / 验收矩阵

#### A.2.1 矩阵维度

| 维度 | 取值 | 说明 |
|---|---|---|
| 线程数 | 1 / 2 / 4 / 8（`--workers`，2 的幂） | 单线程是基线，扩展比按同 PCAP、同机器、同缓存状态算 |
| nDPI | 开启（默认，`--ndpi-max-pkts 16`）/ 关闭（`--no-ndpi`） | 两档都要测，才能把“检测成本”从“解包成本”里剥离出来 |
| 数据集 | 合成大流量 PCAP（见 A.2.2）/ CIC-DDoS2019 200MB 切片 / CIC-Bell-DNS-EXF-2021 270.8MB 全量 | 合成测吞吐上限，公开数据集测检出率，两者不互相代替 |
| 缓存状态 | 冷（清空 page cache 后第一轮）/ 热（紧接着第二轮） | 两轮分开记录，不取平均 |

矩阵共 `4 × 2 × 3 × 2 = 48` 格。W4 落地时先跑满“合成 × 4 线程 × 2 档 nDPI × 冷/热”8 格出基线，再补公开数据集的格子；不要为凑满 48 格拖延基线交付。

#### A.2.2 合成大流量 PCAP 基准（吞吐上限用，不测检出率）

- **生成方式**：本机合法自抓流量为底本，用仓库内脚本循环拼接并变速生成，规模 **≥ 100 万包**（与案卷验收标准“公开 PCAP 切片 ≥ 100 万包回放”对齐）；生成命令、种子、底本来源写进脚本注释，保证可复现。
- **内容要求**：TCP / UDP / ICMP 混合，含少量分片与 VLAN 帧，覆盖 M1–M2.5 的解析路径；不含攻击标签，不用于算 Recall/FPR。
- **禁止**：用攻击 PCAP 向实验室上行接口回放；用 `tcpreplay -t` 压间隔后的发送速率当引擎吞吐。

#### A.2.3 每格必记的指标（命令与来源）

```bash
# 单格示例：4 线程、nDPI 开启、冷缓存、DDoS2019 200MB 切片
echo 3 | sudo tee /proc/sys/vm/drop_caches          # 冷缓存轮才做，需 root；热缓存轮不做
/usr/bin/time -v ./build/netguard_dpi \
  --pcap /data/cic-ddos2019-200mb.pcap \
  --workers 4 --alert-jsonl /tmp/run-ddos-w4-ndpi.jsonl \
  2> /tmp/run-ddos-w4-ndpi.time
# 引擎自带汇总（stdout）给出：Read / Dispatched、Processed / Drop、Non-IP / Trunc、
# Frags / Reasm OK、nDPI Protocols（TLS/DNS/HTTP/fastpath_skips）、Alerts Pipeline、
# Elapsed (ms) 与 pps；/usr/bin/time -v 给出 RSS 峰值与 wall time
```

| 指标 | 来源 | 口径 |
|---|---|---|
| 引擎 PPS | `main.cpp` 汇总 `Elapsed (ms)` 与 `pps` | `total_read_packets / elapsed`，elapsed 是 `steady_clock` 计得的 `run_pcap_file` 耗时 |
| Gbps | 脚本换算，不用引擎输出 | PCAP 内全部包的 `wirelen` 之和 × 8 / elapsed；wirelen 总和用 `capinfos` 或脚本读 PCAP 头取，不要用文件字节数代替 |
| 丢包数 / 丢包率 | 汇总 `Processed / Drop` + 每 worker `drop` | `total_dropped / total_read_packets`；另记 Reader 侧 SPSC 满丢弃（`reader_dropped_packets`）与告警侧 `dropped_alerts`，三者分开列 |
| P99 处理延迟 | **待 W4 落地**：worker 循环内加延迟直方图（从 Slot 出队到处理完的耗时） | 当前 `76f6f6f` 的 `main.cpp` 不输出 P99，**不要编造**；M4 脚手架落地前，README 里 P99 一栏写“待采集”，不填数字 |
| CPU / 内存峰值 | `/usr/bin/time -v` 的 Maximum RSS 与 Percent CPU | 与 PPS 同格记录；ASAN 构建的 RSS 与耗时不作为性能基线（插桩失真），性能轮用 Release 构建 |
| 正确性门 | ASAN + UBSAN 与 TSan 各一轮 | 百万包回放后 **0 内存泄漏、0 越界、0 数据竞争**（案卷验收标准第 1 条）；卫生轮与性能轮分开跑，不混用同一轮数据 |

#### A.2.4 验收门槛（直接对应案卷验收标准，README 数据以此为准）

1. **正确性与内存安全**：公开 PCAP 切片（≥ 100 万包）回放下，ASAN 与 TSan 均 0 泄漏、0 越界、0 数据竞争。
2. **量化性能闭环**：README 必须包含真实可复现的压测脚本与优化前后对比数据（单线程 vs 多线程、原始堆分配 vs 内存池优化后的 **PPS、Gbps 吞吐、丢包率、P99 处理延迟、CPU/内存峰值**）以及 `perf` 火焰图截图。
3. **检测准确率指标**：在公开带标签流量上输出明确的 **检出率（Recall）与误报率（FPR）**，并写出至少 2 个真实误报案例的排查与降噪方案（见 A.4）。
4. **防穿帮面试验收**：脱稿讲完 20 分钟完整架构与调优故事，并通过 Grok 扮演深信服/TP-LINK 面试官的 10 问连环追问。

### A.3 Recall / FPR 统计脚本：输入输出格式（对齐 `--alert-jsonl`）

#### A.3.1 输入 1：告警 JSONL（`76f6f6f` 的 `src/alert_sink.cpp` 实际写出的字段）

每行一个 JSON 对象，字段与类型如下（`alert.hpp` 的 `AlertEvent` + `alert_sink.cpp` 的 `fprintf` 格式串逐字段核对过）：

| 字段 | 类型 | 含义与来源 |
|---|---|---|
| `ts_us` | 整数（微秒） | 告警的注入时钟时间戳；回联时与 PCAP 时间戳对齐 |
| `worker` | 整数 | 产生告警的 worker id |
| `rule` | 字符串 | `SYN_FLOOD` / `DNS_TUNNELING` / `PORT_SCAN` / `UNKNOWN`（`alert_rule_name()` 的返回值） |
| `kind` | 字符串 | `EDGE`（边沿事件）/ `SUMMARY`（周期摘要）；统计 TP 时只计 `EDGE`，`SUMMARY` 不重复计 |
| `severity` | 字符串 | `LOW` / `MEDIUM` / `HIGH` |
| `peer_slash24` | 字符串 | `"a.b.c.0/24"`，聚合键的对端 /24 |
| `src_ip` / `dst_ip` | 字符串 | 点分十进制 |
| `src_port` / `dst_port` / `l4_proto` | 整数 | 五元组剩余部分 |
| `ndpi_master` / `ndpi_app` | 整数 | 告警时刻流的 nDPI 协议号（0 表示未识别） |
| `suppressed` | 整数 | 本窗口内被聚合压掉的同类告警数 |
| `window_total` | 整数 | 本窗口内同类告警总数 |
| `metric` | 浮点（3 位小数） | 触发规则的度量值（如 SYN 速率、熵值，依 `rule` 而定） |
| `detail` | 字符串（JSON 转义，最长 128 字符） | 补充信息；**可能被截断**，回联主键不依赖它 |

示例行（字段齐全，值仅为格式示例）：

```json
{"ts_us": 1700000000000000, "worker": 2, "rule": "SYN_FLOOD", "kind": "EDGE", "severity": "HIGH", "peer_slash24": "10.0.5.0/24", "src_ip": "10.0.5.23", "dst_ip": "192.168.1.10", "src_port": 48213, "dst_port": 80, "l4_proto": 6, "ndpi_master": 0, "ndpi_app": 0, "suppressed": 0, "window_total": 1, "metric": 87.000, "detail": "syn_flood /24 threshold exceeded"}
```

#### A.3.2 输入 2：数据集标签

- **CIC-DDoS2019**：官方 CSV 流级标签；回联键 = **规范化五元组 + 时间窗**（与 Grok W1 口径一致）；只用测试日 `PCAP-03-11` 对应时段的标签；Portmap 反射（UDP/111）不计入端口扫描检出率。
- **CIC-Bell-DNS-EXF-2021**：标签按时间戳区分 benign / light / heavy；攻击按 audio、compressed、exe、image、text、video 分类；回联键 = **五元组 + 时间窗**，不依赖 `detail` 里的 QNAME 全文。

#### A.3.3 输出格式（统计脚本的标准输出，JSON + CSV 各一份）

```json
{
  "dataset": "CIC-Bell-DNS-EXF-2021",
  "pcap": "dns-exf-2021.pcap",
  "engine": {"workers": 4, "ndpi": "4.14", "max_pkts": 16, "commit": "76f6f6f"},
  "cache": "cold",
  "rules": {
    "DNS_TUNNELING": {"tp": 0, "fp": 0, "fn": 0, "tn": 0,
                      "recall": 0.0, "fpr": 0.0, "precision": 0.0},
    "SYN_FLOOD": {"tp": 0, "fp": 0, "fn": 0, "tn": 0,
                  "recall": 0.0, "fpr": 0.0, "precision": 0.0}
  },
  "excluded": {"truncated_packets": 0, "ndpi_unknown_no_return_path": 0},
  "alerts": {"edge_lines": 0, "summary_lines": 0, "dropped_alerts_queue_full": 0}
}
```

口径（写进脚本注释，面试被问时直接背这四条）：

1. **TP / FP / FN 按 `EDGE` 行计，`SUMMARY` 行不重复计**；同一 `(rule, peer_slash24, 时间窗)` 内多条 `EDGE` 只计一次 TP（用 `window_total` / `suppressed` 去重）。
2. **分母排除项单独列**：`truncated` 包不进漏报分母；无回程导致 nDPI 停在未知的流不进分母，记入 `excluded.ndpi_unknown_no_return_path`。
3. **回联窗口**：SYN_FLOOD 按 `peer_slash24` + 1s 窗口（与 `AnomalyConfig.syn_window_us` 一致）；DNS_TUNNELING 按五元组 + 查询时间窗；PORT_SCAN 按源 IP + 5s 窗口（与 `port_scan_window_us` 一致）+ 去重端口数 ≥ 20。
4. **同一份 JSONL 只算一次**：统计脚本幂等，重跑同一输入必须输出同一结果；输入文件哈希写进输出 `meta` 备查。

### A.4 两类典型误报：排查与白名单 / 调参模板

> 两类误报的阈值均以 `76f6f6f` 的 `anomaly_detector.hpp`（`AnomalyConfig`）为准；调参只改配置，不改规则代码；每次调参必须重跑 A.3 的两数据集并记录 Recall/FPR 前后对比，禁止“只调阈值不重测”。

#### FP-1：CDN 长随机域名触发 DNS 熵值误报

- **触发机制**：DNS 隧道检测看子域长度与香农熵（`dns_min_subdomain_len = 24`，`dns_entropy_threshold = 3.6`，`dns_max_qname_len = 100`，`dns_max_label_len = 45`）。CDN 边缘节点常发长随机子域（如 `a1b2c3d4e5.edge.cdn.example.com`），子域长度与熵值双双越线，`DNS_TUNNELING` 的 `EDGE` 行随之产生。
- **排查步骤**：① 取 JSONL 里 `rule == "DNS_TUNNELING"` 的行，按 `peer_slash24` 聚合看是否集中在少数域名后缀；② 用 `detail` / 抓包还原 QNAME，算子域长度与熵值（`compute_shannon_entropy` 的定义：对子域字符分布算比特/字符）；③ 查该后缀是否属于已知 CDN / 云厂商（结合 `ndpi_app` 与目的 IP 归属）；④ 确认该域名在 benign 时段同样高频出现，即为误报而非隧道。
- **处置模板（白名单优先，调参其次）**：

```yaml
# dns_allowlist.yaml（建议格式，落地以 C2/W4 的配置加载方式为准）
allowlisted_suffixes:
  - ".cdn.example.com"        # 已核实的 CDN 后缀
  - ".cloudfront.net"
  # 每条写清：核实人、核实日期、样本数、放行范围（仅 DNS_TUNNELING 规则，其他规则不受影响）
```

- **调参对照（调参前先跑基线，调参后重跑 DNS-EXF-2021 全量）**：

| 方案 | 改动 | 预期效果 | 必须重测的指标 |
|---|---|---|---|
| 白名单（首选） | 后缀白名单 | 误报清零，Recall 不变 | DNS_TUNNELING 的 FP 数、Recall |
| 熵阈值上调 | `dns_entropy_threshold` 3.6 → 3.8 | 误报下降，轻量隧道可能漏报 | Recall（尤其 light 档）与 FPR |
| 最小子域长度上调 | `dns_min_subdomain_len` 24 → 32 | 短随机子域不再触发 | Recall（短载荷隧道档）与 FPR |

#### FP-2：NAT 出口办公网触发 /24 SYN 限额误报

- **触发机制**：SYN Flood 检测按源 `/24` 在 1s 窗口内计数（`syn_flood_per_slash24_threshold = 50` SYNs/s，`syn_window_us = 1'000'000`；另有全局阈值 `syn_flood_global_threshold = 200` SYNs/s 每 worker 分片）。办公网 NAT 出口多用户共享一个公网 /24，午间并发建连很容易超过 50/s，`SYN_FLOOD` 的 `EDGE` 行随之产生。
- **排查步骤**：① 取 JSONL 里 `rule == "SYN_FLOOD"` 的行，看 `peer_slash24` 是否集中在已知的办公出口网段；② 统计该 /24 内去重后的源 IP 数与目的端口分布：多源、多目的端口、且大量转为 established 的是 NAT 误报，单源、单目的端口、半连接比例畸高的才是真洪水；③ 对照 `FlowTableStats.dropped_embryonic_pool_full`：误报时段该计数不一定增长（池没满，只是速率越线）。
- **处置模板（分档限额 + 受信名单）**：

```yaml
# syn_rate_policy.yaml（建议格式，落地以 C2/W4 的配置加载方式为准）
trusted_egress_slash24:
  - "203.0.113.0/24"          # 已核实的办公 NAT 出口
per_slash24_threshold:
  default: 50                 # 未知网段保持原阈值
  trusted_egress: 200         # 受信出口放宽，但全局阈值 200/s 不动
# 每条写清：核实人、核实日期、去重源 IP 数、established 转化率
```

- **调参对照**：

| 方案 | 改动 | 预期效果 | 必须重测的指标 |
|---|---|---|---|
| 受信出口白名单（首选） | 该 /24 进受信名单 | 误报清零，Recall 不变 | SYN_FLOOD 的 FP 数、Recall |
| 分档限额 | 受信网段 50 → 200/s | 误报下降，慢速洪水可能漏报 | Recall（DDoS2019 切片）与 FPR |
| 叠加 established 转化率 | 速率越线且转化率低才告警 | 误报下降，需新增统计口径 | 转化率口径写进统计脚本，不口头约定 |

#### 通用误报登记模板（每起误报一登记，附在压测报告后）

| 字段 | 填写内容 |
|---|---|
| 规则 / 首次时间 / 样本数 | 如 `DNS_TUNNELING` / 首次 `ts_us` / EDGE 行数 |
| 判定 | 误报 / 真实攻击 / 待定（待定不进白名单） |
| 证据 | JSONL 行号、QNAME 或 /24 内去重源 IP 数、熵值/速率实测值 |
| 处置 | 白名单 / 调参（改动前后阈值）/ 不处置 |
| 复测 | 调参后重跑数据集，Recall / FPR 前后对比数字 |

### A.5 `perf` / FlameGraph 火焰图抓取命令清单

```bash
# 0. 前置：Release 构建（不要用 ASAN 构建做定量），保留符号
#    CMake: -DCMAKE_BUILD_TYPE=Release；若用 -O2，另加 -fno-omit-frame-pointer
#    或用 --call-graph dwarf（见下），二选一，不要两个都不做
#    容器内跑 perf 需 --privileged 或 --cap-add SYS_ADMIN / PERFMON，并确认
#    /proc/sys/kernel/perf_event_paranoid 允许当前用户采样

# 1. on-CPU 火焰图：采样 CPU 上正在执行的代码（热点定位用这个）
sudo perf record -F 99 -a -g --call-graph dwarf -- \
  ./build/netguard_dpi --pcap /data/cic-ddos2019-200mb.pcap --workers 4
sudo perf script | ./FlameGraph/stackcollapse-perf.pl | ./FlameGraph/flamegraph.pl \
  > flame-oncpu.svg

# 2. off-CPU 火焰图：采样“在等什么”（阻塞、磁盘、锁等待定位用这个）
#    需要内核支持 sched:sched_switch 跟踪点；先确认 perf list 里有该事件
sudo perf record -e sched:sched_switch -a -g --call-graph dwarf -- \
  ./build/netguard_dpi --pcap /data/cic-ddos2019-200mb.pcap --workers 4
sudo perf script | ./FlameGraph/stackcollapse-perf.pl | ./FlameGraph/flamegraph.pl \
  > flame-offcpu.svg

# 3. 缓存未命中与伪共享定位（配合 W3 Day 6）
sudo perf stat -e cache-misses,cache-references,L1-dcache-load-misses,LLC-load-misses,LLC-store-misses \
  ./build/netguard_dpi --pcap /data/cic-ddos2019-200mb.pcap --workers 4
sudo perf c2c record -a -- ./build/netguard_dpi --pcap /data/cic-ddos2019-200mb.pcap --workers 4
sudo perf c2c report --stdio   # 看共享缓存行的读写者，定位伪共享的变量

# 4. 单进程 / 单线程采样（火焰图太宽时先收窄）
sudo perf record -F 99 -p <pid> -g --call-graph dwarf -- sleep 30
sudo perf record -F 99 -t <tid> -g --call-graph dwarf -- sleep 30

# 5. FlameGraph 脚本来源（克隆一次即可）
git clone --depth 1 https://github.com/brendangregg/FlameGraph.git
```

读法要点（展开见 W3 Day 6）：火焰图宽度 = 采样命中占比，塔越宽越热；平顶的塔多为递归或自旋；on-CPU 宽塔是计算热点，off-CPU 宽塔是等待；`perf c2c` 里同一缓存行被两个核反复写就是伪共享的直接证据。

### A.6 RK3588 ARM64 交叉编译与 `test_spsc_queue` 复跑最小检查清单

> 目标板：手头 Toybrick TB-RK3588SD（Debian 11 ARM64）。本节只写最小闭环，不写板上完整部署。

```bash
# 1. 交叉工具链（x86 构建机）
sudo apt-get install -y g++-aarch64-linux-gnu gcc-aarch64-linux-gnu
aarch64-linux-gnu-g++ --version   # 记录版本号，写进报告

# 2. 交叉编译 nDPI 4.14（与 Dockerfile.dev 的 x86 流程对应，只改 --host）
#    ./autogen.sh --prefix=/usr/aarch64-linux-gnu --host=aarch64-linux-gnu --with-only-libndpi
#    注意：不要把 x86 编出来的 libndpi.a 传到板上链接，链接时报错先查 file 命令的架构

# 3. 交叉编译 netguard-dpi（含 GoogleTest 单测）
#    CMake 工具链文件指定 CMAKE_SYSTEM_PROCESSOR=aarch64、
#    CMAKE_C_COMPILER / CMAKE_CXX_COMPILER 为 aarch64-linux-gnu-gcc/g++，
#    并指向交叉编译出的 libndpi 与 libpcap；构建产物用 file 确认是 ARM aarch64

# 4. 传板并跑测试
scp build/netguard_tests user@rk3588:/home/user/
ssh user@rk3588 'cd /home/user && ./netguard_tests --gtest_filter="SpscQueue.*"'

# 5. 弱内存序专项：同一组测试在 x86 与 RK3588 上各跑多轮对照
#    ./netguard_tests --gtest_filter="SpscQueue.*" --gtest_repeat=20 --gtest_break_on_failure
#    另加人工延迟/压力循环（如 EngineConfig.artificial_worker_delay_us 的思路）放大窗口
```

检查清单（逐项打勾，任何一项不通过即不通过）：

- [ ] 交叉编译通过，产物 `file` 确认为 `ARM aarch64`，无 x86 库混入。
- [ ] 板上 `test_spsc_queue` 全绿；同一组测试在 x86 与 RK3588 上各跑 ≥ 20 轮对照，零失败。
- [ ] TSan 在 ARM64 板上也跑一遍 `test_spsc_queue`（TSan 管数据竞争，**不能替代**实机内存序测试，两者都要）。
- [ ] 记录板上内核版本（`uname -a`）、CPU 型号（`/proc/cpuinfo`）、编译器版本，写进压测报告。
- [ ] 任何一次撕裂、段错误、计数对不上即判定不通过，不以“多跑几次就过了”放行。
- [ ] 性能数据只在板上实测后写进 README，不把 x86 的 PPS 平移到 ARM64。

---

## B. W3 每日 5 问八股抽测（2026-12-14 ~ 2026-12-20）

> 用法与 W1/W2 相同：每天 15 分钟，遮住要点口头答，答不出再看踩分点；答错的题号记下来，周末复盘重答。
> 每题踩分要点 3–5 句，答到要点即算过；面试官追问时会按要点逐句展开，不要只背关键词。

---

## Day 1 — 周一 12-14：nDPI 生命周期（初始化与退出）

### Q1. `ndpi_init_detection_module` 之后，为什么必须调 `ndpi_finalize_initialization` 才能收包？
踩分：
- `init` 只建了模块骨架，`finalize` 才完成协议 dissector 的加载与初始化，两步缺一不可。
- 漏调 `finalize` 时识别不工作、且不报错，是最难查的静默失败，单测里要断言它返回 0。
- `76f6f6f` 的 `NdpiModule` 构造时做完这两步，`is_finalized()` 为假时不收包。
- 面试要能说出“初始化是两阶段的”，而不是把两个函数当成一个。

### Q2. nDPI 4.14 里 `ndpi_init_detection_module` 的两个参数分别是什么？
踩分：
- 第一个是全局上下文指针，单模块场景传 `NULL` 即可，上游 `ndpiReader` 就是这么用的。
- 第二个是许可证类型，决定加载哪些 dissector，学习项目沿用 `NDPI_LICENSE_NOT_FOR_PROFIT_LGPL` 这个默认值。
- 多次调用可以建多个独立模块，但多次调用不能并行，这是 02 号项目每 worker 一个模块的依据之一。
- 版本差异要说清楚：4.x 与 `dev` 的签名可能不同，换 tag 必须对照头文件重核，不能背旧博客的签名。

> **【总控勘误 | 2026-12-01 Antigravity 实测 `ntop/nDPI 4.14` 头文件】**：在已固定的官方 tag **`4.14`** 源码（`src/include/ndpi_api.h`）及 `netguard-dpi` `76f6f6f`/`03f8ac5` 中，`ndpi_init_detection_module(struct ndpi_global_context *g_ctx)` 实际为**单参数**（传 `nullptr`/`NULL`），第二个许可证枚举参数是在 **`6.0` / `dev`** 分支才引入的签名变化。面试答本题时请直接按实测回答：「4.14 为单参数 `g_ctx`；6.0/dev 新增了 license 参数，因此项目在 Docker 与 CI 中锁定 `4.14` tag 并在运行时调用 `ndpi_detection_get_sizeof_ndpi_flow_struct()`（x86_64 实测 `1176B`）」。

### Q3. 为什么每个 worker 要独占一个 nDPI 模块，而不是全局一个加锁共享？
踩分：
- `ndpi_detection_module_struct` 不是线程安全的共享对象，全局一个模块就是数据竞争。
- 加一把大锁包住每次检测调用，功能是对的，但压测 PPS 会直接掉一个量级，面试必问。
- 正确做法是每个 worker 在自己线程里建一个模块，与分片流表的单线程独占天然匹配。
- `76f6f6f` 的 `NdpiModule` 注释写明：单 worker 独占，热路径零锁，只有冷路径初始化/退出用互斥序列化。

### Q4. 冷路径初始化/退出为什么要用互斥序列化？热路径为什么零锁？
踩分：
- nDPI 内部有一次性初始化（如 libgcrypt 的 one-time init），多 worker 同时建模块会撞上，冷路径用互斥串行化能让 TSan 保持洁净。
- 热路径是每包的 `inspect_packet`，这时每个 worker 只碰自己的模块，不需要任何锁。
- 冷热分开是关键设计：启动慢一点没关系，热路径多一次加锁就是全程多一次开销。
- 面试要能分清“初始化时串行”与“运行时并行”是两回事，不要说成“全程加锁”或“全程无锁”。

### Q5. 程序退出时，流、流表、检测模块的释放顺序是什么？反了会怎样？
踩分：
- 顺序是：先释放全部流（`ndpi_free_flow`），再退出模块（`ndpi_exit_detection_module`），`76f6f6f` 的退出顺序还包括 worker 先排空并 flush、AlertSink 后排空加入。
- 先退出模块再释放流是 UAF，模块已死，流里还挂着模块的资源。
- `engine.hpp` 用声明顺序保证这一点：`ndpi_module` 声明在 `flow_table` 之前，C++ 逆序析构时 `FlowTable` 先析构。
- 能说出“靠声明顺序保证析构顺序”是读过 `engine.hpp` 注释的证据，比背口诀更有说服力。

---

## Day 2 — 周二 12-15：`ndpi_free_flow` 与 16 包快路径

### Q6. `ndpi_free_flow` 和 `ndpi_free_flow_data` 到底有什么区别？用错会怎样？
踩分：
- `ndpi_free_flow` 释放 flow 内部动态成员**加**结构体本身，一次到位；`ndpi_free_flow_data` 只释放内部成员，结构体本身不动。
- 只 `free(flow)` 而不调这两个函数，内部缓冲（TLS 指纹、DNS 域名等）一定泄漏。
- 两个都调是 double-free，两者只能二选一；最小实现只用 `ndpi_free_flow`。
- `76f6f6f` 的 `NdpiModule::free_flow` 就是统一调 `ndpi_free_flow`，唯一释放点收敛在 `FlowTable::unlink_and_release()`。

### Q7. 为什么流上下文的分配尺寸要用 `ndpi_detection_get_sizeof_ndpi_flow_struct()`，而不是 `sizeof(struct ndpi_flow_struct)`？
踩分：
- `ndpi_flow_struct` 的布局随版本变，`sizeof` 是编译时看到的头文件版本，不一定等于库实际用的尺寸。
- 用库提供的 getter 拿运行时尺寸，尺寸对不上就是越界写，ASAN 会报堆溢出。
- `76f6f6f` 的 `NdpiModule::flow_struct_size()` 与 `alloc_flow()` 就是这个用法，`main.cpp` 还会把尺寸打出来。
- 面试要能说出“结构体不透明、版本相关”，而不是只背“不要用 sizeof”。

### Q8. `<=16` 包快路径是什么意思？为什么是 16 包？
踩分：
- 每个流最多喂 16 个包给 nDPI（`--ndpi-max-pkts` 默认 16），识别完成或 16 包喂满后置 `classified`，之后热路径只跑状态机，不再进检测。
- 目的是不让大象流每包都进检测，检测是冷路径的活，热路径只做便宜的状态机判断。
- 16 这个值是可配置的（`FlowTableConfig.ndpi_max_packets_per_flow`），不是协议规定的数字。
- `NdpiInspectResult` 里 `extra_dissection_possible` 与 `gave_up` 就是快路径的判断依据，喂满后 `failed_with_unknown` 也要能讲清楚。

### Q9. 为什么 embryonic 的 SYN 洪泛在 M3 里是 0 次 nDPI 分配？
踩分：
- nDPI 流上下文只在有载荷的 `Established` / `UdpActive` 流上按需分配，伪造的 embryonic SYN 根本没有载荷，不值得分配。
- 这样攻击者每包换源 IP 发 SYN 时，内存先被半连接耗尽的老问题就不存在了，因为 SYN 路径上没有 nDPI 分配。
- 分配与流同生同灭，唯一释放点是 `unlink_and_release()`，建流失败、表满、超时、进程退出都走同一出口。
- 能说出“延迟零浪费分配”这个名字和“0 次分配”这个数字，说明你理解 M3 的防御设计而不只是背 API。

### Q10. `inspect_packet` 的四个参数分别是什么？传错哪个最容易被 ASAN 抓到？
踩分：
- 四个参数是：流上下文指针、L3 起点指针、L3 剩余长度、毫秒时间戳，外加 `giveup_if_unknown` 标志。
- 指针必须是 L3（IP 头）起点，不是整帧头；长度必须是剩余 L3 长度，不是 caplen。
- 把含以太网头的 caplen 配给 L3 指针，ASAN 会报越界读，这是 Grok 第 4 条点名过的错误。
- 检测函数返回后，库不保证包内指针还能用，SNI 与 DNS 名要当场拷进流内定长数组。

---

## Day 3 — 周三 12-16：TLS ClientHello 结构与 SNI 提取边界

### Q11. TLS ClientHello 在握手里是什么位置？它的记录层结构是怎样的？
踩分：
- ClientHello 是 TLS 握手的第一个消息，记录层内容类型是 22（handshake），后面跟版本号、长度，再是握手体。
- 握手体以类型 1（ClientHello）开头，接着是客户端版本、32 字节随机数、会话 ID、密码套件列表、压缩方法、扩展列表。
- SNI 就在扩展列表里，扩展类型 0，后面是 server_name 列表，第一个一般就是要访问的域名。
- 面试要能从记录层一路讲到扩展，不要只说“SNI 在 ClientHello 里”。

### Q12. SNI 是怎么从 ClientHello 里取出来的？为什么要拷进定长数组？
踩分：
- 解析时按扩展类型找到 SNI 扩展，读出 server_name 字符串，再拷进流内定长数组（`76f6f6f` 里是 128 字节的 `host_server_name`）。
- 拷进定长数组是因为 nDPI 不保证检测返回后包内指针还能用，当场不拷，之后读到的就是失效内存。
- 128 字节是截断上限，超长域名只保留前 127 字节加终止符，面试要能说出这个截断行为。
- SNI 提取只在检测完成前做，快路径置 `classified` 后不再进检测，也就不再提 SNI。

### Q13. ClientHello 被 TCP 分片或乱序时，SNI 提取会遇到什么问题？
踩分：
- ClientHello 可能跨多个 TCP 段，第一个段里只有记录头的一部分，SNI 根本还没到，单包解析必然失败。
- 乱序到达时，后到的段先到、先到的段后到，按到达顺序拼会拼出错误内容，SNI 可能是错的。
- 正确做法是等重组后的完整数据、或至少等到 SNI 所在的段齐了再解析，不完整的先放进流状态机等后续包。
- 这与 M2.5 分片重组是同一思想：信息不全时不下结论，等齐了再判断。

### Q14. 抓到的包被截断（`caplen < wirelen`）时，SNI 提取该怎么处理？
踩分：
- 截断包进 `truncated` 计数，不放进检出率分母，也不拿半截 ClientHello 去猜 SNI。
- 半截的 SNI 即使看着像域名也不能采信，因为截断点后的字节可能根本不存在，猜出来的域名是假的。
- 工程上要先判长度再解析，长度不够直接返回“未识别”，等后续包或记为未知。
- 面试要能说出“截断包不进分母”这条口径，否则检出率数字会被追问到穿帮。

### Q15. TLS 1.3 与 ECH 出现后，SNI 提取会受到什么影响？
踩分：
- TLS 1.3 里 ClientHello 仍是明文的，SNI 还能看到，但证书等后续消息加密了，能提取的信息变少了。
- ECH（Encrypted ClientHello）把 SNI 也加密了，中间设备看不到真实域名，只能看到外层的公共域名。
- 所以 SNI 提取要讲清适用边界：对 TLS 1.2 与未开 ECH 的 1.3 有效，对 ECH 流量无效，不能把 SNI 当成万能标识。
- 面试加分项是主动说出这个边界，而不是把 SNI 提取讲成对所有 TLS 流量都有效。

---

## Day 4 — 周四 12-17：DNS 报文结构、压缩指针环与熵值误报

### Q16. DNS 报文头 12 字节里，哪些字段决定了后面怎么解析？
踩分：
- 头 12 字节是 ID、标志、QDCOUNT、ANCOUNT、NSCOUNT、ARCOUNT，四个计数字段决定后面有几个问题、回答、授权、附加记录。
- QDCOUNT 是问题数，解析 QNAME 时要按 QDCOUNT 循环，不能只读第一个问题就停。
- 标志里的 RD（期望递归）与 RA（可用递归）不影响解析，但影响“这是查询还是响应”的判断。
- 面试要能说出四个计数字段的名字和作用，而不是只背“头是 12 字节”。

### Q17. DNS 压缩指针是什么？为什么要有 0xC0 这个标记？
踩分：
- 压缩指针用 2 字节代替重复出现的域名后缀，首字节高两位是 `11`（即 0xC0 掩码），后 14 位是该后缀在报文里的偏移。
- 它是为了省字节：响应里反复出现的域名不用每次写全，只写一个指针。
- 解析时遇到 0xC0 开头的字节，要跳转到偏移处继续读，而不是把它当成普通标签长度。
- `76f6f6f` 的 `parse_dns_qname` 就是处理这个的，还要同时处理 TCP DNS 的 2 字节长度前缀。

### Q18. 压缩指针环攻击是怎么构造的？解析器要怎么防？
踩分：
- 攻击者在报文里放两个互相指向的压缩指针，解析器按指针跳转会死循环，CPU 被单个包拖死。
- 防御是限制跳转次数（比如最多跳 5 次或 10 次），并记录访问过的偏移，重复访问直接报错。
- 还要做边界检查：指针偏移不能超出报文长度，跳转目标也不能指向自己所在的标签。
- `76f6f6f` 的注释明确写了“抗压缩指针环”，面试时能点出“限跳次数 + 记已访问偏移”就是踩分点。

### Q19. 香农熵是怎么算的？为什么隧道检测用它，而不用域名长度？
踩分：
- 香农熵是对字符分布算的，公式是 `-Σ p(x) log2 p(x)`，单位是比特/字符，随机字符串的熵高、正常域名的熵低。
- 只看长度不够：正常 CDN 域名也可以很长，但字符分布有规律，熵值不高；隧道载荷是加密或编码后的随机串，熵值接近 4。
- `76f6f6f` 的阈值是熵 3.6、最小子域长度 24，两者同时越线才告警，单看一个指标误报更多。
- 能写出熵的公式和单位，说明你理解这个指标，而不是把它当成黑盒魔法数字。

### Q20. DNS 隧道检测里，熵阈值与误报率是怎么权衡的？
踩分：
- 阈值调低（如 3.6 → 3.2），轻量隧道检出率上升，但 CDN 长随机域名误报也跟着上升。
- 阈值调高（如 3.6 → 3.8），误报下降，但短载荷、低熵的隧道会漏报。
- 正确做法是白名单优先：已知 CDN 后缀先放行，再在剩余流量上调阈值，调完重跑 DNS-EXF-2021 全量看 Recall 与 FPR 的前后对比。
- 面试要能说出“调参必须重测”这条纪律，A.4 的 FP-1 对照表就是这道题的现成答案。

---

## Day 5 — 周五 12-18：生产者侧滑窗告警聚合

### Q21. 滑窗聚合为什么要放在生产者侧，而不是放在落盘线程里？
踩分：
- 放在落盘线程里时，洪水已经把队列填满了，聚合窗口看到的是被丢弃之后的残缺样本，聚合结果本身就是错的。
- 放在生产者侧（worker 里）聚合，只把边沿事件和周期摘要推进队列，队列里从一开始就是干净的样本。
- 这是 Grok 第 5 条的原话，`76f6f6f` 的 `AlertAggregator` 就是每个 worker 一个、放在入队之前。
- 面试要能说出“聚合位置决定样本质量”这个因果，而不是只背“生产者侧聚合”这个名词。

### Q22. 聚合键为什么是 `(rule_id, peer /24)`？为什么不按单 IP 聚合？
踩分：
- 按单 IP 聚合，攻击者换一个 IP 就绕过去了，聚合窗口形同虚设。
- 按 `/24` 聚合，一个网段内所有伪造 IP 共享一个窗口，换 IP 也逃不出同一个聚合键。
- `rule_id` 也要进键，不同规则的告警不能混在一个窗口里，否则 SYN 洪水的计数会污染 DNS 隧道的计数。
- `76f6f6f` 里窗口是 5 秒（`window_us = 5'000'000`），每个键一个窗口，键数硬顶 1024，超了要淘汰。

### Q23. 边沿事件和周期摘要分别是什么？为什么两种都要发？
踩分：
- 边沿事件是第一次越线时发的，告诉外面“攻击开始了”，只发一次。
- 周期摘要是窗口内被压掉的告警数的定期汇总，告诉外面“攻击还在持续，期间压掉了多少”。
- 只有边沿没有摘要，外面不知道攻击持续了多久；只有摘要没有边沿，外面不知道攻击什么时候开始的。
- JSONL 里 `kind` 字段就是区分两者的：`EDGE` 与 `SUMMARY`，统计 TP 时只计 `EDGE`。

### Q24. SPSC 告警队列满了，为什么宁可丢告警也不阻塞 worker？
踩分：
- 告警队列满通常发生在洪水期间，阻塞 worker 等队列有空，等于让磁盘速度决定检测速度，检测面先被拖垮。
- 正确策略是满了就丢新告警、只加 `dropped_alerts_queue_full` 计数，数据面继续跑。
- 丢告警是可观测、可恢复的（计数器能读出来），阻塞是不可恢复的（整个 worker 停住）。
- `76f6f6f` 的 `AlertAggregator::push_nonblocking` 就是这个语义，队列容量是每 worker 256（`alert_queue_capacity`）。

### Q25. 窗口表本身被洪水打满时怎么办？`max_tracked_keys = 1024` 超了会怎样？
踩分：
- 窗口表是 `unordered_map`，键数硬顶 1024，超了要淘汰一个旧键（`evict_one_key`），不能无上限增长。
- 淘汰时要先把被淘汰键的被压计数以摘要形式发出去，不能静默丢掉，否则攻击持续时间的统计就断了。
- 这个硬顶本身就是防洪水设计：攻击者用大量不同 `/24` 发告警时，窗口表不会跟着无限长大。
- 面试要能说出“聚合器自己也要防洪水”，而不是只讲聚合器怎么防日志风暴。

---

## Day 6 — 周六 12-19：`perf` 火焰图读法

### Q26. 火焰图里一个塔的宽度代表什么？塔越宽越要优先优化吗？
踩分：
- 宽度代表采样命中占比，塔越宽说明这段代码在采样期间占用的 CPU 时间越多。
- 宽塔优先看，但不等于优先优化：宽塔可能是正常的业务热点，也可能是可以消除的浪费，要先分清。
- 比如 `memcpy` 塔很宽，可能是真的在搬数据，也可能是每包重复拷贝的浪费，两者优化方向完全不同。
- 读火焰图的第一步永远是“找到最宽的塔，再问它为什么宽”，而不是“塔宽就砍”。

### Q27. on-CPU 火焰图和 off-CPU 火焰图分别回答什么问题？
踩分：
- on-CPU 回答“CPU 时间花在哪了”，采样的是正在执行的代码，定位计算热点用这个。
- off-CPU 回答“时间等在哪了”，采样的是阻塞、磁盘、锁等待，定位卡顿与延迟用这个。
- 一个程序 PPS 上不去，on-CPU 宽塔在解析函数里是计算问题，off-CPU 宽塔在写盘调用上是等待问题，两者优化方向完全相反。
- A.5 里两张图都要抓，只抓一张会误判瓶颈位置。

### Q28. 火焰图顶部的平顶（plateau）通常意味着什么？
踩分：
- 平顶通常是递归调用或自旋等待：同一函数反复出现在采样栈顶，宽度摊平在同一层。
- 递归的平顶要看递归深度是不是可控的，自旋的平顶要看是不是在空转等锁或等队列。
- 平顶本身不是错误，但它是“这里可能在做无用功”的信号，要结合代码看。
- 面试时能说出“平顶先问递归还是自旋”就比只会说“平顶不好”强一档。

### Q29. 怎么用 `perf` 定位 Cache Miss？怎么定位伪共享？
踩分：
- Cache Miss 用 `perf stat` 看 `cache-misses`、`L1-dcache-load-misses`、`LLC-load-misses`，结合火焰图看哪个函数的未命中最高。
- 伪共享用 `perf c2c record` / `perf c2c report`，看同一缓存行被两个核反复写，直接定位到变量。
- 两者的区别是：Cache Miss 是“数据不在缓存里”，伪共享是“数据在缓存里但总被别的核失效”，优化方法完全不同。
- `76f6f6f` 的 SPSC 用 `alignas(64)` 隔离 head/tail，`perf c2c` 就是验证这组隔离有没有生效的工具。

### Q30. 为什么性能轮不能用 ASAN 构建跑？`perf` 采样前要做什么准备？
踩分：
- ASAN 会插桩每次内存访问，耗时与 RSS 都失真，用它跑出来的 PPS 与火焰图不能当性能基线。
- 性能轮用 Release 构建，保留符号（`-fno-omit-frame-pointer` 或 `--call-graph dwarf`），否则火焰图只有地址没有函数名。
- 容器内跑 `perf` 要特权或 `SYS_ADMIN` / `PERFMON` 能力，并确认 `perf_event_paranoid` 允许采样。
- 采样频率用 `-F 99` 而不用 `-F 1000`，是为了避开与定时器的共振采样偏差。

---

## Day 7 — 周日 12-20：综合串联（从百万包回放到简历指标防穿帮）

### Q31. 从百万包回放到 README 上的一行 PPS，中间要经过哪几步才不是编造？
踩分：
- 先是固定版本（nDPI 4.14、Docker 镜像 tag）与固定命令（`--workers`、`--no-ndpi` 档位），再是冷/热缓存分开跑。
- 然后是引擎 PPS、Gbps、丢包率、RSS 各自的来源：PPS 来自 `main.cpp` 的 steady_clock 耗时，Gbps 来自 wirelen 总和换算，RSS 来自 `/usr/bin/time -v`。
- 最后是卫生轮：ASAN/TSan 各一轮 0 泄漏、0 越界、0 数据竞争，性能轮与卫生轮分开。
- 缺任何一步，数字就是不可复现的，面试官追问一句“怎么测的”就会穿帮。

### Q32. 面试官问“8 线程比单线程快 7 倍”时，你要补哪几次测量才敢认这个数？
踩分：
- 先补单线程基线：同一 PCAP、同一机器、同一缓存状态，否则扩展比的分母就是错的。
- 再补发送侧与引擎侧的分离：`tcpreplay` 发送 PPS 与引擎处理 PPS 分开列，丢包率与 P99 也要分开。
- 还要补冷页缓存轮与 TSan 轮，冷热不分、卫生不跑，数字都不可信。
- 这是 Grok Q8 的原题，答案不是“快 7 倍对不对”，而是“缺了这几次测量，7 倍这个数不成立”。

### Q33. 简历上写“检出率 95%”时，面试官会追问哪三个口径问题？
踩分：
- 第一问分母是什么：truncated 包进没进分母，无回程导致 nDPI 未知的流进没进分母。
- 第二问数据集是什么：DDoS2019 200MB 切片还是全量，DNS-EXF 是哪个档，端口扫描有没有混进 Portmap 反射。
- 第三问去重口径是什么：`EDGE` 还是 `SUMMARY`，同一窗口多条 `EDGE` 有没有去重。
- 三个口径答不上来，95% 这个数就是不可信的，A.3 的输出格式就是这道题的标准答案。

### Q34. 串讲一次：一个 DNS 隧道告警从包到达落盘，中间经过了哪些环节？
踩分：
- 包先经 Reader 解码、L2 剥离、重组，再进 worker 的流表与 nDPI 识别，DNS 包触发 `on_dns_packet` 算熵值。
- 熵值与子域长度双双越线后，`AnomalyDetector` 产生原始告警，交给本 worker 的 `AlertAggregator` 做 5 秒滑窗聚合。
- 聚合后只有边沿事件与周期摘要推进每 worker 的 SPSC 告警队列，由 `AlertSink` 单线程异步写 JSONL。
- 能按“检测 → 聚合 → 入队 → 落盘”四段讲下来，说明你理解 M3 的整条告警管线，而不是只背过某个函数名。

### Q35. 如果让你用一句话向面试官证明 M4 不是“跑了一次就写上去的数字”，你怎么说？
踩分：
- 一句话是：固定版本、固定命令、冷热分开、发送与引擎分离、卫生轮与性能轮分离，所有数字都能按 README 里的脚本重跑出来。
- 展开讲就是 A.2 的矩阵：4 线程 × 2 档 nDPI × 3 数据集 × 冷/热，每格的命令、输入文件哈希、输出文件都留档。
- 还要主动提一处“待采集”：P99 直方图是 M4 脚手架的新增项，当前版本不输出 P99，不编造。
- 诚实说出“哪些数字还没有”，比把所有格子都填满更能取信于面试官。

---

## 自评与错题

- 每天答完在题号后打勾：✓ 一次答对 / △ 看了要点才答对 / ✗ 完全不会。
- ✗ 的题第二天重答，△ 的题周末重答；连续两天 ✗ 的题记到错题本，对照 `docs/02-pcapplusplus-ndpi-guide.md`、`docs/02-m2-edge-cases-and-drill-w2.md` 与本文 A 节相关章节重读。
- W3 错题是 W4 冲刺的出题依据：`nDPI 生命周期`、`SNI/DNS 边界`、`滑窗聚合`、`perf 火焰图`四个主题里错得最多的两个，W4 各加 5 道追问题。

---

## 交接记录

- **2026-12-01 | Muse（舟州）**：新建本文档，完成 AGENTS.md 第 6 节「Muse 任务单 B3」。内容：（1）M4 压测、数据集回联与 RK3588 验证操作规格，严格对齐 02 案卷 Grok W1 口径（CIC-DDoS2019 200MB 切片 + CIC-Bell-DNS-EXF-2021 270.8MB 全量、禁混 tcpreplay 发送 PPS、冷/热缓存分开）与 `netguard-dpi 76f6f6f` 的 `engine.hpp` / `alert.hpp` / `main.cpp`（CLI 档位、JSONL 17 个字段、AnomalyConfig 三类阈值、5s 滑窗聚合、`perf` / FlameGraph 命令、RK3588 交叉复跑清单），含 48 格压测矩阵、Recall/FPR 统计脚本输入输出格式、CDN 熵值误报与 NAT /24 误报两类排查模板；（2）W3（2026-12-14 ~ 2026-12-20）每日 5 问、共 35 题，覆盖 nDPI 生命周期与 `ndpi_free_flow`、16 包快路径、TLS SNI、DNS 压缩指针与熵值、生产者侧滑窗聚合、`perf` 火焰图、百万包回放防穿帮，每题附 3–5 句深信服/TP-LINK 面试踩分要点。下一棒：**Antigravity 按任务单 C3/W4 预排落地 M4 压测基准脚手架、`perf` 剖析与 RK3588 ARM64 交叉验证；Grok 按任务单 A3 审 M3 核心实现**。
