# 02 号项目底座导读：PcapPlusPlus 离线解包 + nDPI 协议识别

> 对应案卷：`projects/02-linux-cpp-dpi-gateway.md`（P0 主战，M1 解包管线 / M3 nDPI 集成）。
> 任务来源：`AGENTS.md` 任务单 B（Muse / 舟州）。
> 版本核对：2026-11-30 对照上游核实 —— PcapPlusPlus `master`（`PcapFileDevice.h`、`Examples/Tutorials/Tutorial-HelloWorld`）、nDPI `dev` 分支 `src/include/ndpi_api.h` 与 `example/ndpiReader.c`。上游改名或改签名时以头文件为准，本文只写核实过的接口。
> 不涉及已暂停的 `01` / `04` 案卷。

---

## 1. 两库在 02 号项目里的位置

```text
离线 PCAP 文件
  │  PcapPlusPlus：读文件 → RawPacket → Packet → 分层解析（L2–L4）
  ▼
五元组提取 → 对称哈希分发（M2，见案卷）
  │  每 Worker 线程一张流表，每流一个 ndpi_flow_struct
  ▼
nDPI：按流喂包 → 识别应用层协议（TLS / DNS / HTTP …）→ 协议号 + 类别
  │  识别结果 + TCP 状态机 → 检测规则（SYN Flood / 端口扫描 / DNS 异常）
  ▼
异步 RingBuffer 告警 → 落盘线程
```

关键分工：**PcapPlusPlus 只负责“包长什么样”，nDPI 只负责“这条流是什么协议”**。不要让 nDPI 去解析以太网头，也不要用 PcapPlusPlus 去猜应用层协议。

---

## 2. PcapPlusPlus：离线读 PCAP 与 L2–L4 解析

### 2.1 读文件的三个类：怎么选

| 类 | 读什么 | 关键点 |
|---|---|---|
| `pcpp::PcapFileReaderDevice` | 经典 `.pcap` | 构造时只记文件名，**不自动打开**，必须先调 `open()` |
| `pcpp::PcapNgFileReaderDevice` | `.pcapng` | 同上；多一个带注释的重载 `getNextPacket(RawPacket&, std::string& packetComment)` |
| `pcpp::IFileReaderDevice`（抽象基类） | 两者通用 | 有按扩展名返回对应 Reader 的工厂方法；写通用离线入口时优先用它，少写一处 `if` |

共同调用：`open()` → 循环 `getNextPacket(RawPacket&)` → `close()`。

- `getNextPacket` 返回 `false` = 读到文件尾（正常结束），不是错误；先用返回值判断，再处理包。
- `close()` 要显式调，不要依赖“出了作用域就关了”——Reader 的析构行为随版本而异，显式关闭是最稳的写法。
- 实时网卡是另一套类（`PcapLiveDevice`），M1 离线 Demo 不用，别混进同一段代码。

### 2.2 解析流水线：RawPacket → Packet → Layer

```text
RawPacket（原始字节 + 时间戳 + caplen/wirelen）
    │  pcpp::Packet parsedPacket(&rawPacket);
    ▼
Packet（一串 Layer 链表）
    │  parsedPacket.getLayerOfType<pcpp::IPv4Layer>()
    ▼
某一层（EthLayer / IPv4Layer / TcpLayer / UdpLayer / DnsLayer …）
```

注意两条生命周期铁律：

1. `Packet` 不复制数据，它只引用 `RawPacket` 的字节。**`RawPacket` 必须活得比 `Packet` 久**，不要把 `Packet` 存进流表或队列，只存你从中提取出的五元组/协议号等值。
2. `getLayerOfType<T>()` 找不到时返回 `nullptr`。每一层都要判空再取值，截断包、非 IP 包、未知协议都会走到这里。

### 2.3 核心类与字段速查

| 层 | 类 | 常用取值（核实过） | 说明 |
|---|---|---|---|
| L2 | `pcpp::EthLayer` | 源/目的 MAC、EtherType | 不是所有抓包都有以太网头（Linux cooked capture 是 SLL），先 `isPacketOfType(pcpp::Ethernet)` 再取 |
| L3 | `pcpp::IPv4Layer` | `getSrcIPv4Address()` / `getDstIPv4Address()` | 上游 HelloWorld 教程原样用法；另有 `getIPv4Header()` 取原始头（含 `protocol`、`totalLength`） |
| L3 | `pcpp::IPv6Layer` | 源/目的 IPv6 地址 | M1 先跑通 IPv4，IPv6 作为后续扩展，不要一开始两套都写 |
| L4 | `pcpp::TcpLayer` | `getSrcPort()` / `getDstPort()`、`getTcpHeader()`（`synFlag` / `ackFlag` / `rstFlag` / `finFlag` 等标志位） | SYN Flood 检测的状态机输入就从这里来 |
| L4 | `pcpp::UdpLayer` | `getSrcPort()` / `getDstPort()`、`getUdpHeader()` | DNS 走 UDP 53 时先到这里，再进 DnsLayer |
| L7 | `pcpp::DnsLayer` | `getDnsHeader()`（`queryCount` 等）、`getFirstQuery()`（`DnsQuery::getName()` / DNS 类型） | 只在确认是 DNS 包后取；`queryCount == 0` 的响应包没有 query |
| L7 | `pcpp::HttpRequestLayer` / `HttpResponseLayer` | Method / Host / URI、状态码 | M3 初期可先用 nDPI 识别 HTTP，PcapPlusPlus 的 HTTP 层用于交叉验证，不必两头都做全 |
| 载荷 | `pcpp::PayloadLayer` | `getPayload()` / `getPayloadLen()` | 拿原始载荷前先判层存在且长度 > 0 |

通用判断：`parsedPacket.isPacketOfType(pcpp::IPv4)` / `pcpp::TCP` / `pcpp::UDP` / `pcpp::DNS`，先判断再取层，比直接取层后判空更易读。

### 2.4 最小 C++17 示例：离线读 PCAP，打印五元组

```cpp
// demo_pcap_read.cpp — C++17，只依赖 PcapPlusPlus + libpcap
// 编译提示：Docker Ubuntu 22.04/24.04，装好 libpcap-dev 与 PcapPlusPlus 后用 CMake 集成，
// 链接 PcapPlusPlus::Packet++ / PcapPlusPlus::Pcap++ / PcapPlusPlus::Common++（以所用版本为准）。
#include <cstdint>
#include <iostream>
#include <string>

#include <Packet.h>
#include <PcapFileDevice.h>

static void printFlow(const pcpp::Packet& packet)
{
    auto* ipLayer = packet.getLayerOfType<pcpp::IPv4Layer>();
    if (ipLayer == nullptr)
        return;  // 非 IPv4 包：跳过，不要继续向下取 L4

    const std::string srcIp = ipLayer->getSrcIPv4Address().toString();
    const std::string dstIp = ipLayer->getDstIPv4Address().toString();

    if (auto* tcp = packet.getLayerOfType<pcpp::TcpLayer>()) {
        std::cout << "TCP " << srcIp << ':' << tcp->getSrcPort()
                  << " -> " << dstIp << ':' << tcp->getDstPort();
        const auto* hdr = tcp->getTcpHeader();
        if (hdr->synFlag && !hdr->ackFlag)
            std::cout << " [SYN]";
        std::cout << '\n';
        return;
    }
    if (auto* udp = packet.getLayerOfType<pcpp::UdpLayer>()) {
        std::cout << "UDP " << srcIp << ':' << udp->getSrcPort()
                  << " -> " << dstIp << ':' << udp->getDstPort() << '\n';
        return;
    }
    std::cout << "IPv4 proto=" << static_cast<int>(ipLayer->getIPv4Header()->protocol)
              << ' ' << srcIp << " -> " << dstIp << '\n';
}

int main(int argc, char* argv[])
{
    if (argc < 2) {
        std::cerr << "用法: " << argv[0] << " <input.pcap>\n";
        return 1;
    }

    pcpp::PcapFileReaderDevice reader(argv[1]);  // .pcapng 改用 PcapNgFileReaderDevice
    if (!reader.open()) {
        std::cerr << "打不开 PCAP 文件: " << argv[1] << '\n';
        return 1;
    }

    pcpp::RawPacket rawPacket;
    std::uint64_t count = 0;
    while (reader.getNextPacket(rawPacket)) {  // false = 文件读完，正常退出循环
        pcpp::Packet parsedPacket(&rawPacket);  // 引用 rawPacket 的字节，别让它先析构
        printFlow(parsedPacket);
        ++count;
    }

    reader.close();
    std::cout << "共处理 " << count << " 个包\n";
    return 0;
}
```

自测：找一个合法小 PCAP（本机自抓或公开数据集切片）跑一遍，输出行数应等于 `capinfos / tshark -r` 的包数；对不上先查 `open()` / 循环条件，别先怀疑解析。

### 2.5 常见坑（M1 单测要覆盖的）

- **空指针**：截断包（caplen < 头长）时 `getLayerOfType` 可能返回 `nullptr`，或层存在但头字段越界——先判空，再读字段；单测里放一个截断包。
- **字节序**：端口、长度等字段 PcapPlusPlus 已按主机序暴露，`getSrcPort()` 直接可用，不要自己再 `ntohs` 一次。
- **L2 不一定是 Ethernet**：`getLayerOfType<EthLayer>()` 为空不代表包坏了，可能是 SLL / 裸 IP；按 `getFirstLayer()->getProtocol()` 分支。
- **不要跨包复用 `RawPacket`**：循环里复用同一个 `rawPacket` 没问题，但上一轮的 `Packet` 必须在本轮覆盖前用完。

---

## 3. nDPI：从初始化到释放的完整调用链

nDPI 是纯 C 库。C++ 工程里用 `extern "C"` 包含头文件（`<ndpi/ndpi_api.h>`，按实际安装路径调整），链接 `libndpi`。

### 3.1 调用链总览

```text
ndpi_init_detection_module(NULL, license)   ① 全局检测模块（每线程一个，见 3.5）
  │  返回 NULL = 初始化失败，直接退出，别继续
  ▼
ndpi_finalize_initialization(ndpi)          ② 必须在用之前调，返回 0 才算成功
  │  （可选配置：协议掩码 / 自定义域名列表等，放这一步之后、喂包之前）
  ▼
每条新流：calloc(1, ndpi_detection_get_sizeof_ndpi_flow_struct())   ③ 每流一个 ndpi_flow_struct
  │  零初始化是强制要求；挂进本线程流表（五元组 → flow*）
  ▼
每包：ndpi_detection_process_packet(ndpi, flow, ip包指针, ip包长, 时间戳ms, input_info)  ④
  │  返回 ndpi_protocol；app_protocol != UNKNOWN 即识别完成，可停止喂包
  ▼
识别未完成又不想再等：ndpi_detection_giveup(ndpi, flow)   ⑤ 可选，拿“猜测”结果
  ▼
流结束 / 超时老化 / 容量驱逐：ndpi_free_flow(flow)   ⑥ 每流恰好一次（见 3.4 泄漏表）
  ▼
程序退出：先释放全部流，再 ndpi_exit_detection_module(ndpi)   ⑦ 顺序不能反
```

### 3.2 第 ①–② 步：初始化

```c
struct ndpi_detection_module_struct* ndpi =
    ndpi_init_detection_module(NULL, NDPI_LICENSE_NOT_FOR_PROFIT_LGPL);
if (ndpi == NULL) { /* 初始化失败：打日志退出 */ }
if (ndpi_finalize_initialization(ndpi) != 0) { /* 同上 */ }
```

- 第一个参数是全局上下文指针，单模块场景传 `NULL` 即可（上游 `ndpiReader.c` 就是这么用的）。
- 第二个参数是许可证类型，决定加载哪些 dissector；`ndpiReader` 默认 `NDPI_LICENSE_NOT_FOR_PROFIT_LGPL`。学习项目沿用该默认值，别随手改成别的枚举。
- `ndpi_init_detection_module` 可以调多次建多个独立模块，但**多次调用不能并行**；02 号项目的正确做法是每个 Worker 线程在自己线程里建一个（见 3.5），不要在主线程建一个再分给各线程共享。
- `ndpi_finalize_initialization` 漏调 = 协议识别不工作，且不报错——这是最难查的静默失败，单测里要断言它返回 0。

### 3.3 第 ③ 步：每流分配 `ndpi_flow_struct`

```c
// 不要直接 sizeof(struct ndpi_flow_struct)：结构体布局随版本变，
// 用库提供的 getter 拿当前版本的准确大小。
struct ndpi_flow_struct* flow =
    (struct ndpi_flow_struct*)calloc(1, ndpi_detection_get_sizeof_ndpi_flow_struct());
if (flow == NULL) { /* 分配失败：按流表满处理，丢包并计数，别让包继续走 */ }
```

- **必须零初始化**（`calloc` 或 `malloc` + `memset`）。nDPI 靠全零状态判断“这是一条新流”，未初始化的内存会让状态机直接跑偏，表现为随机误识别。
- **一流一结构**：同一 `ndpi_flow_struct` 只喂同一条五元组双向包。把两条流的包喂进同一个 flow，识别结果不可信。
- **谁分配谁登记**：分配成功立刻挂进流表（五元组 → `flow*`），后续包按五元组查表复用；查不到才新建。新建失败（内存满）时走流表容量驱逐分支，不要无上限新建。
- 分配大小用 getter 是 nDPI 官方给的用法（`ndpi_api.h` 有 `ndpi_detection_get_sizeof_ndpi_flow_struct()`，并在 `ndpi_api.h` 顶部定义了 `SIZEOF_FLOW_STRUCT` 宏）。面试可答：“不用 sizeof，因为结构体是不透明/版本相关的，用 getter。”

### 3.4 第 ④ 步：每包处理与协议提取

```c
// packet 必须指向 L3（IP 头），不是以太网帧头，也不是整包。
// 用 PcapPlusPlus 时：ipLayer->getRawData()，长度取 IP 总长度（ipLayer->getIPv4Header()->totalLength，
// 注意它是网络字节序，取包长时用 PcapPlusPlus 暴露的层长度或 ntohs 转换，别直接当主机序用）。
// packet_time_ms：pcap 时间戳换算，秒*1000 + 微秒/1000。
ndpi_protocol proto = ndpi_detection_process_packet(
    ndpi, flow,
    ipPacket,            // const unsigned char*，指向 IP 头
    (unsigned short)ipLen,  // 注意类型是 unsigned short：超长包先截断/分片处理，别静默溢出
    packetTimeMs,
    NULL);               // input_info 可选（上游文档注明 optional），最小 Demo 传 NULL

uint16_t appProto = proto.app_protocol ? proto.app_protocol : proto.master_protocol;
char* name = ndpi_get_proto_name(ndpi, appProto);  // 返回指针归模块所有，禁止 free
```

提取规则：

| 情况 | 判定 |
|---|---|
| `app_protocol != NDPI_PROTOCOL_UNKNOWN` | 已识别到应用层协议（如 TLS / DNS / HTTP），可停止向该流喂包做识别（仍可继续做状态机检测） |
| 只有 `master_protocol` 非 UNKNOWN | 只识别到传输层/封装层（如 TCP / UDP），继续喂后续包 |
| 两者都是 UNKNOWN | 继续喂；喂到上限（如 TCP 方向各 4–8 包，参考 `ndpiReader` 的 `max_num_tcp_dissected_pkts` 思路）仍未知 → `ndpi_detection_giveup` 拿猜测值，或标记未知 |

其他提取接口（按需用，不必全背）：

- `ndpi_get_flow_appprotocol(flow)` / `ndpi_get_flow_masterprotocol(flow)`：不经过返回值、直接问 flow 当前的协议号。
- `ndpi_get_flow_category(flow)`：协议类别（如视频 / 社交 / 恶意），告警分级用。
- SNI / DNS 域名等细节字段在 `ndpi_flow_struct` 内部，**检测完成后再读、读完立即拷贝**，释放 flow 后一律失效；字段名随版本变，以所用版本的头文件为准，跨版本不要硬编码偏移。想看标准取法，先读 `ndpiReader.c` 的 `process_ndpi_collected_info`，不要自己猜。

### 3.5 线程模型：为什么是“每线程一个模块”

- `ndpi_detection_module_struct` **不是线程安全的共享对象**。02 号案卷 M2 的分片流表天然匹配这个约束：每个 Worker 线程持有自己的 `ndpi` 模块 + 自己的流表分片，五元组对称哈希保证同一条流的双向包永远落到同一个 Worker。
- 错误做法：全局一个 `ndpi` + 一把大锁包住每次 `ndpi_detection_process_packet`——功能对、性能死，压测 PPS 直接掉一个量级，面试必问。
- 每个 Worker 线程退出前：释放本线程全部流 → `ndpi_exit_detection_module(本线程 ndpi)`，不要跨线程释放别人的模块。

### 3.6 第 ⑥–⑦ 步：释放链 —— 最容易内存泄漏的地方（重点）

nDPI 的释放函数分得很细，**用错一个就泄漏或 double-free**。先记住这张对照表：

| 函数 | 释放什么 | 什么时候用 |
|---|---|---|
| `ndpi_free_flow(flow)` | flow 内部动态分配的成员 **+ flow 结构体本身** | **正常释放每流的首选，一次到位** |
| `ndpi_free_flow_data(flow)` | 只释放 flow 内部动态成员，**结构体本身不动** | 只有当你想复用结构体内存（极少见）时用；用完后结构体还得你自己 `free(flow)` |
| `ndpi_free_flow_core_data(core)` / `ndpi_free_flow_core(core)` | 同上，针对 `ndpi_flow_core_struct` | 02 号项目不直接操作 core 结构，知道有这对函数即可，别混用 |
| `ndpi_exit_detection_module(ndpi)` | 整个检测模块 | 所有流都释放完之后，最后调一次 |

**泄漏点清单（按翻车概率排序，M3 单测 + ASAN 回归要逐条覆盖）：**

1. **只 `free(flow)`，没调 `ndpi_free_flow*`** —— 必漏。nDPI 在识别过程中为流分配的内部缓冲（TLS 指纹、DNS 域名、HTTP 字段等）只有 `ndpi_free_flow_data` / `ndpi_free_flow` 会释放，裸 `free` 只还了外壳。
2. **`ndpi_free_flow_data(flow)` 之后又 `ndpi_free_flow(flow)`** —— double-free。两者只能二选一；最小实现只用 `ndpi_free_flow`，不要两个都调。
3. **流表删除的分支漏释放**：正常 FIN/RST 关闭、超时老化、容量满驱逐、SYN Flood 丢弃、解析失败 early-return、程序退出——**每一条删除流的路径都要调一次 `ndpi_free_flow`**。老化扫描只打标记不释放、驱逐只删哈希项不释放，都是典型泄漏。正确姿势是把“删流”封装成一个函数（查表 → `ndpi_free_flow` → 删哈希项），所有分支只调它。
4. **释放顺序反了**：先 `ndpi_exit_detection_module(ndpi)`、再释放流 = UAF（模块已死，流里还挂着模块的资源）。顺序永远是：释放全部流 → 最后退出模块。
5. **异常路径提前 `return` 忘了释放**：新建流后、挂进流表前失败（如五元组查表异常），那支刚分配的 flow 没人接管——分配与入表之间不要插可能失败的操作，失败分支就地 `ndpi_free_flow`。
6. **辅助分配没人管**：如果你照抄 `ndpiReader` 的 workflow 包装（`ndpi_flow_info`、per-flow serializer、JA 指纹、host 列表等），那些是**你自己的分配**，要按 `ndpiReader` 的 `ndpi_free_flow_info_half` / `ndpi_tdestroy(..., ndpi_flow_info_freer)` 模式成对释放。最小实现建议：**不要抄 workflow 包装**，只保留 `ndpi_flow_struct*` + 自己的一张五元组哈希表，辅助分配为零，泄漏面最小。
7. **`ndpi_get_proto_name` 返回的指针去 `free`** —— 禁止。它指向模块内部的静态表，模块退出时随模块一起失效，调用方只读不释放。
8. **包缓冲的归属**：如果为喂包 `malloc` 了一份拷贝（如 `ndpiReader` 的 `packet_checked`），`ndpi_detection_process_packet` **不接管这份内存**，调完后调用方自己 `free`；不拷贝直接传 PcapPlusPlus 的原始指针则什么都不用释放，别多 free 一次。

验证命令（M4 回归标准，百万包回放后必须 0 泄漏）：

```bash
# ASAN：编译时 -fsanitize=address -g，跑离线回放，看 LeakSanitizer 报告
# Valgrind：valgrind --leak-check=full --show-leak-kinds=all ./netguard-dpi input.pcap
```

### 3.7 最小 C++17 示例：PcapPlusPlus 喂包 + nDPI 识别（RAII 封装）

只给骨架：重点看所有权（谁分配、谁释放），流表用 `std::unordered_map` 简化，生产实现再换成 M2 的分片无锁流表。

```cpp
// demo_ndpi.cpp — C++17；nDPI 是 C 库，用 extern "C" 包含
// 链接 libndpi；头文件路径按安装调整（常见为 <ndpi/ndpi_api.h>）。
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <memory>
#include <string>
#include <unordered_map>

extern "C" {
#include <ndpi/ndpi_api.h>
}

// ---- 五元组 key（对称化：双向包算同一条流，顺序无关） ----
struct FlowKey {
    uint32_t ipA, ipB;
    uint16_t portA, portB;
    uint8_t proto;
    bool operator==(const FlowKey& o) const {
        return ipA == o.ipA && ipB == o.ipB && portA == o.portA
            && portB == o.portB && proto == o.proto;
    }
};
struct FlowKeyHash {
    std::size_t operator()(const FlowKey& k) const noexcept {
        // 对称化：先把两端按数值排个序再哈希，src↔dst 互换得到同一个 key
        uint32_t lo = k.ipA < k.ipB ? k.ipA : k.ipB;
        uint32_t hi = k.ipA < k.ipB ? k.ipB : k.ipA;
        return std::hash<uint64_t>{}((static_cast<uint64_t>(lo) << 32) | hi)
             ^ (std::hash<uint32_t>{}(k.portA + k.portB) << 1)
             ^ std::hash<uint8_t>{}(k.proto);
    }
};

// ---- 每流一个 ndpi_flow_struct：unique_ptr + 自定义 deleter，
//      保证任何 return / 异常路径都恰好调一次 ndpi_free_flow ----
struct NdpiFlowDeleter {
    void operator()(ndpi_flow_struct* f) const {
        if (f != nullptr)
            ndpi_free_flow(f);  // 内部成员 + 结构体本身，一次到位
    }
};
using NdpiFlowPtr = std::unique_ptr<ndpi_flow_struct, NdpiFlowDeleter>;

static NdpiFlowPtr newFlow()
{
    auto* raw = static_cast<ndpi_flow_struct*>(
        calloc(1, ndpi_detection_get_sizeof_ndpi_flow_struct()));  // 零初始化，强制
    return NdpiFlowPtr(raw);  // raw == nullptr 时 unique_ptr 为空，调用方判空
}

// ---- 检测模块 RAII：构造 = init + finalize，析构 = exit ----
// 注意：每个 Worker 线程各建一个 NdpiEngine，不要跨线程共享。
class NdpiEngine {
public:
    NdpiEngine()
    {
        ndpi_ = ndpi_init_detection_module(nullptr, NDPI_LICENSE_NOT_FOR_PROFIT_LGPL);
        if (ndpi_ != nullptr && ndpi_finalize_initialization(ndpi_) != 0) {
            ndpi_exit_detection_module(ndpi_);
            ndpi_ = nullptr;
        }
    }
    ~NdpiEngine()
    {
        flows_.clear();  // 先释放全部流（unique_ptr 析构 → ndpi_free_flow）
        if (ndpi_ != nullptr)
            ndpi_exit_detection_module(ndpi_);  // 最后退出模块，顺序不能反
    }
    NdpiEngine(const NdpiEngine&) = delete;
    NdpiEngine& operator=(const NdpiEngine&) = delete;

    bool ok() const { return ndpi_ != nullptr; }

    // 喂一个包：ipPacket 指向 IP 头，ipLen 为 IP 总长，tsMs 为包时间戳（毫秒）。
    // 返回识别到的协议名；UNKNOWN 返回 "Unknown"，调用方按需计数。
    const char* feed(const FlowKey& key, const unsigned char* ipPacket,
                     unsigned short ipLen, std::uint64_t tsMs)
    {
        auto it = flows_.find(key);
        if (it == flows_.end()) {
            auto flow = newFlow();
            if (!flow)
                return "OOM";  // 分配失败：丢包并计数，别让包继续走
            it = flows_.emplace(key, std::move(flow)).first;
        }
        ndpi_protocol proto = ndpi_detection_process_packet(
            ndpi_, it->second.get(), ipPacket, ipLen, tsMs, nullptr);
        std::uint16_t id = proto.app_protocol != 0
            ? proto.app_protocol : proto.master_protocol;
        if (id == 0)
            return "Unknown";
        const char* name = ndpi_get_proto_name(ndpi_, id);  // 归模块所有，禁止 free
        return name != nullptr ? name : "Unknown";
    }

    // 删流的唯一出口：所有分支（超时 / 驱逐 / 正常结束）都走这里，
    // 保证 ndpi_free_flow 恰好调一次，不漏、不重复。
    void eraseFlow(const FlowKey& key) { flows_.erase(key); }

private:
    ndpi_detection_module_struct* ndpi_ = nullptr;
    std::unordered_map<FlowKey, NdpiFlowPtr, FlowKeyHash> flows_;
};
```

上面骨架刻意没做的事（留给 M2/M3，不要现在补）：分片流表、时间轮老化、容量上限与驱逐、`input_info` 方向/计数填充、识别完成即停喂。先把“分配—喂包—释放”这条链跑通、ASAN 零泄漏，再叠加这些。

---

## 4. 联调检查清单（M1 验收前逐项打勾）

- [ ] 离线 PCAP 能读完，包数与 `capinfos` 一致；`.pcap` 与 `.pcapng` 各测一个文件。
- [ ] 截断包 / 非 IP 包 / 空文件都不 crash，`getLayerOfType` 判空分支有单测。
- [ ] `ndpi_finalize_initialization` 返回 0 有断言；漏调时单测能发现识别失败。
- [ ] 已知 PCAP（如本机抓的 DNS + TLS 混合流量）能识别出 DNS / TLS，协议名非全 Unknown。
- [ ] 喂包指针是 L3（IP 头）而非整帧：抓一个包验证首字节是 `0x45`（IPv4）再喂。
- [ ] 流表删除的每条分支（正常 / 超时 / 驱逐 / 失败）都有单测，ASAN 跑百万包回放 0 泄漏、0 越界。
- [ ] 多线程压测时每个 Worker 各持一个 `ndpi` 模块，无全局模块 + 大锁。

## 5. 参考

- PcapPlusPlus：https://github.com/seladb/PcapPlusPlus — `PcapFileDevice.h`、`Packet.h`、各 `*Layer.h`、`Examples/Tutorials/Tutorial-HelloWorld/main.cpp`
- nDPI：https://github.com/ntop/nDPI — `src/include/ndpi_api.h`（`ndpi_init_detection_module` / `ndpi_finalize_initialization` / `ndpi_detection_process_packet` / `ndpi_free_flow[_data]` / `ndpi_exit_detection_module`）、`example/ndpiReader.c`（`ndpi_workflow_process_packet`、流释放与 idle 扫描模式）
- 案卷：`projects/02-linux-cpp-dpi-gateway.md`（M1–M3、验收标准）

---

## 交接记录

- **2026-11-30 | Muse（舟州）**：新建本文档，完成 AGENTS.md 任务单 B 交付文件 1。内容：PcapPlusPlus 离线读 PCAP（`PcapFileReaderDevice` / `PcapNgFileReaderDevice`）与 L2–L4 核心类及最小 C++17 示例；nDPI 从 `ndpi_init_detection_module` → 每流 `ndpi_flow_struct` 分配 → `ndpi_detection_process_packet` → 协议提取 → `ndpi_free_flow` / `ndpi_exit_detection_module` 的完整调用链，泄漏点清单 8 条（重点是 `ndpi_free_flow` 与 `ndpi_free_flow_data` 二选一、删流分支统一出口、释放顺序流先于模块）。上游接口已按 2026-11-30 的 PcapPlusPlus `master` 与 nDPI `dev` 头文件核实。下一棒：**Antigravity 按任务单 C 落地 M1 工程骨架并跑通本文示例；Grok 按任务单 A 评审时可对照本文 3.6 节挑释放链的毛病**。
