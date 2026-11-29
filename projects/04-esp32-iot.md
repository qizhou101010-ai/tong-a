# ESP32 全栈 IoT：智能电表/家居网关

## 简介
ESP32 做节点采数据，MQTT 上云，InfluxDB 存、Grafana 做看板，再画一块自己的 PCB。

## 为什么做（就业）
- 对口物联网全栈、智能硬件，软硬结合讲起来很完整
- 从固件到云端到硬件全链路，一个人能讲完

## 技术栈
ESP32 / MQTT / InfluxDB / Grafana / PCB（立创 EDA / KiCad）/ C++

## 参考
- jibrilsharafi/EnergyMe-Home（327 stars，16 通道智能电表，MQTT/REST/Modbus/InfluxDB，开源 PCB）：https://github.com/jibrilsharafi/EnergyMe-Home

## 步骤
1. ESP32 采集传感器数据，MQTT 上云
2. 云端 InfluxDB 存数据，Grafana 做看板
3. 自己画一块 PCB，打板焊接
4. 整机联调：节点-网关-云端全链路跑通
5. 整理 README + 看板截图 + 演示视频

## 状态
active
