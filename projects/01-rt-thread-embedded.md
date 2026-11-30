# RT-Thread 嵌入式操作系统实战

## 简介
在 STM32F103 上跑 RT-Thread，做一个多任务物联网终端：传感器采集 + MQTT 上云 + LCD 显示 + OTA 升级，任务间用信号量、消息队列通信。

## 为什么做（就业）
- 对口嵌入式开发，电子信息里岗位量最大的方向
- RT-Thread 是国内主流开源 RTOS，面试可直接讲

## 技术栈
STM32F103 / RT-Thread / ESP8266 / MQTT / LCD / C

## 前置知识
- C 语言：指针、结构体、回调函数
- STM32 基础：GPIO、串口、定时器（课内微机原理已覆盖大半）
- 操作系统概念：线程、信号量、消息队列、优先级反转

## 参考
- RT-Thread/rt-thread（12.4k stars）：https://github.com/RT-Thread/rt-thread
- whik/rtt_2019_ncov（STM32F103 + RT-Thread + ESP8266 联网 + LCD）：https://github.com/whik/rtt_2019_ncov

## 步骤
1. RT-Thread Studio 建工程，点亮串口 + LED，跑通 finsh
2. 拆三个线程：采集、上传、显示；信号量/消息队列同步
3. ESP8266 接 MQTT 上云，LCD 显示状态
4. 加 OTA 升级（进阶，F103 的 Flash 比较吃紧，先跑通再做）；整理 README + 演示视频
5. 写简历条目：做了什么、指标（任务延迟、功耗）、遇到的问题

## 验收标准
- 三个线程稳定运行 24 小时不死机、不丢数据
- WiFi 断开后能自动重连，MQTT 断线重连成功
- 能说清楚：为什么用信号量而不用全局变量、线程优先级怎么排的

## 状态
paused

## 改编记录
- **2026-11-30 | Antigravity（总控）**：状态由 `active` 调整为 `paused`（保留原文归档，不删除）。理由：用户最终求职目标锁定全国大城市 **20W+** 高薪研发岗；STM32F103 + ESP8266 连 MQTT 属于基础 MCU 课设级复杂度，与用户已有 STM32 经验重复度高、对冲刺 20W+ 研发拉动有限。未来 2 个月集中算力与精力主攻 `02-linux-cpp-dpi-gateway.md` 与 `03-k230-rk3588-vision.md`（纯 C++ 升级版）；Grok 与 Muse 暂停对本案卷的改编投入。
