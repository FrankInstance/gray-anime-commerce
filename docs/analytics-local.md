# Gray 本地数据分析

这套环境仅限本地学习和作品展示。Hadoop、Spark 和 Superset 通过 Docker Compose 运行，不属于生产部署，不配置 Kerberos、HA 或公网访问。

## 组件与资源

- Hadoop 3.5.0：NameNode、DataNode、ResourceManager、NodeManager、MapReduce JobHistory。
- Spark 4.1.2：在 YARN 上运行批处理、Spark History 和 Spark Thrift Server。
- Superset 6.0.0：通过 Spark SQL 的 Hive 兼容接口读取分析结果。
- MySQL 8.4：只启动 Gray 原有的 MySQL 容器，分析账号只拥有指定列的 `SELECT` 权限。

Docker Desktop 至少分配 4 个 CPU、10GB 内存和20GB可用磁盘。16GB内存的电脑不要同时启动 Gray 的全部业务服务和分析栈。

## 首次启动

先启动 Docker Desktop，然后在仓库根目录运行：

```powershell
npm run analytics:setup
npm run analytics:up
npm run analytics:demo
npm run analytics:verify
```

`analytics:setup` 会在 `.secrets/analytics.env` 生成随机本地密码，并创建只读 MySQL 分析账号。该文件被 Git 忽略，不得提交或复用到生产环境。

`analytics:demo` 会生成固定随机种子的180天模拟历史数据。生成文件位于 `deploy/analytics/generated/`，使用 UTF-8 编码且被 Git 忽略；它们只会进入 HDFS，不会修改 MySQL。

访问地址：

- Superset：<http://127.0.0.1:8089>（默认）
- HDFS：<http://127.0.0.1:9870>
- YARN：<http://127.0.0.1:8088>
- Spark History：<http://127.0.0.1:18080>
- MapReduce History：<http://127.0.0.1:19888>

Superset 的用户名和密码保存在 `.secrets/analytics.env` 的 `ANALYTICS_SUPERSET_ADMIN_USERNAME` 与 `ANALYTICS_SUPERSET_ADMIN_PASSWORD` 中。登录后打开“Gray 本地数据分析”看板。

若 `8089` 已被本机其他程序占用，首次设置时可运行
`node deploy/analytics/control.mjs setup --superset-port 8090`。之后访问对应端口；端口只写入被 Git 忽略的本地 Secret 文件，不改变项目默认值。

## 刷新数据

重新生成隔离的演示数据并重算看板：

```powershell
npm run analytics:demo
```

从当前 Gray MySQL 执行一次只读全量抽取：

```powershell
npm run analytics:refresh
```

Superset 6.0.0 使用 PyHive 的
`hive://hive@analytics-spark-thrift:10000/gray_analytics` 连接同一个 Spark Thrift
Server。这只是 Spark SQL 的 Hive 兼容协议，不会额外启动独立 HiveServer2。

为控制本机内存，`analytics:demo` 和 `analytics:refresh` 执行批处理时会暂时停止
Spark Thrift Server；任务无论成功或失败都会重新启动它。此期间 Superset 查询会短暂不可用，
已发布的 HDFS 数据不会受影响。

真实数据模式只读取匿名用户编号以及订单、支付、积分、作品、商品和阅读进度字段；不会抽取邮箱、密码、认证令牌或章节正文。

每次任务先写入 `/gray/staging/<run_id>`，并回读每个 Parquet 表核对行数。全部表和指标校验成功后，才会把目录切换到 `/gray/warehouse/current`；失败任务不会覆盖上一次成功结果。分析运行编号、数据模式、时间、源表行数、结果行数和数据模式快照保存在 `gray_analytics.analytics_run`。

## 验证与停止

执行健康检查、HDFS结果查询、Spark SQL查询和 MySQL只读权限测试：

```powershell
npm run analytics:verify
```

停止分析组件但保留 HDFS、Spark Metastore 和 Superset数据：

```powershell
npm run analytics:down
```

该命令不会停止 MySQL，也不会删除任何数据卷。再次运行 `npm run analytics:up` 后可以继续使用原有分析数据。

## 常见问题

- 提示 Docker Desktop 未运行：启动 Docker Desktop，等待 Linux Engine 就绪后重试。
- 镜像构建下载失败：确认可以访问 Apache Archive、Maven Central 和 Docker Hub，然后重新执行 `npm run analytics:up`。
- Superset 暂无图表数据：先运行 `npm run analytics:demo` 或 `npm run analytics:refresh`。
- Spark任务失败：查看 <http://127.0.0.1:8088> 和 <http://127.0.0.1:18080>，旧的已发布数据仍会保留。
- 本机内存不足：停止 Gray 的其他业务容器，只保留 `mysql` 和分析服务。
