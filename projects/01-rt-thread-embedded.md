# RT-Thread 嵌入式操作系统实战

## 简介
在 STM32F103 上跑 RT-Thread，做一个多任务物联网终端：传感器采集 + MQTT 上云 + LCD 显示 + OTA 升级，任务间用信号量、消息队列通信。

## 为什么做（就业）
- 对口嵌入式开发，电子信息里岗位量最大的方向
- RT-Thread 是国内主流开源 RTOS，面试可直接讲

## 技术栈
STM32F103 / RT-Thread / ESP8266 / MQTT / LCD / C

## 参考
- RT-Thread/rt-thread（12.4k stars）：https://github.com/RT-Thread/rt-thread
- whik/rtt_2019_ncov（STM32F103 + RT-Thread + ESP8266 联网 + LCD）：https://github.com/whik/rtt_2019_ncov

## 步骤
1. RT-Thread Studio 建工程，点亮串口 + LED，跑通 finsh
2. 拆三个线程：采集、上传、显示；信号量/消息队列同步
3. ESP8266 接 MQTT 上云，LCD 显示状态
4. 加 OTA 升级；整理 README + 演示视频
5. 写简历条目：做了什么、指标（任务延迟、功耗）、遇到的问题

## 状态
active
