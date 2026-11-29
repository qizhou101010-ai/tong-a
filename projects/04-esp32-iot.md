# ESP32 全栈 IoT：智能电表/家居网关

## 简介
ESP32 做节点采数据，MQTT 上云，InfluxDB 存、Grafana 做看板，再画一块自己的 PCB。

## 为什么做（就业）
- 对口物联网全栈、智能硬件，软硬结合讲起来很完整
- 从固件到云端到硬件全链路，一个人能讲完

## 技术栈
ESP32 / MQTT / InfluxDB / Grafana / PCB（立创 EDA / KiCad）/ C++

## 前置知识
- C/C++：Arduino/ESP-IDF 二选一，会一种就行
- 网络基础：WiFi、MQTT 发布/订阅、HTTP
- 数据库基础：时序数据是什么，SQL 会简单查询就行

## 参考
- jibrilsharafi/EnergyMe-Home（327 stars，16 通道智能电表，MQTT/REST/Modbus/InfluxDB，开源 PCB）：https://github.com/jibrilsharafi/EnergyMe-Home

## 步骤
1. ESP32 采集传感器数据，MQTT 上云
2. 云端 InfluxDB 存数据，Grafana 做看板
3. 自己画一块 PCB，打板焊接
4. 整机联调：节点-网关-云端全链路跑通
5. 整理 README + 看板截图 + 演示视频

## 验收标准
- 传感器数据端到端进看板，延迟肉眼可接受（秒级）
- 断网重连后数据不丢（本地缓存或重传）
- 能说清楚：MQTT 的 QoS 选了哪档、为什么；PCB 上电源和信号线是怎么分的

## 状态
active
