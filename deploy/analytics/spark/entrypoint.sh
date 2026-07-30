#!/usr/bin/env bash
set -Eeuo pipefail

mode="${1:-}"
if [[ $# -gt 0 ]]; then
  shift
fi

wait_for_hdfs() {
  until hdfs dfs -test -e / 2>/dev/null; do
    sleep 2
  done
  until hdfs dfsadmin -safemode get 2>/dev/null | grep -Fq 'Safe mode is OFF'; do
    sleep 2
  done
}

prepare_hdfs() {
  wait_for_hdfs
  hdfs dfs -mkdir -p /spark-logs /gray/warehouse/tables /user/hadoop
  hdfs dfs -chmod 1777 /spark-logs /gray/warehouse/tables
}

case "${mode}" in
  history)
    prepare_hdfs
    exec "${SPARK_HOME}/bin/spark-class" org.apache.spark.deploy.history.HistoryServer
    ;;
  thrift)
    prepare_hdfs
    exec "${SPARK_HOME}/bin/spark-submit" \
      --class org.apache.spark.sql.hive.thriftserver.HiveThriftServer2 \
      --master yarn \
      --deploy-mode client \
      --name gray-spark-thrift \
      --driver-memory 512m \
      --executor-memory 1024m \
      --executor-cores 1 \
      --num-executors 1 \
      --conf spark.driver.extraJavaOptions=-Dderby.system.home=/var/lib/spark-metastore \
      --hiveconf hive.server2.thrift.bind.host=0.0.0.0 \
      --hiveconf hive.server2.thrift.port=10000
    ;;
  etl)
    prepare_hdfs
    exec "${SPARK_HOME}/bin/spark-submit" \
      --master yarn \
      --deploy-mode client \
      --name gray-analytics-etl \
      --driver-memory 768m \
      --executor-memory 1536m \
      --executor-cores 2 \
      --num-executors 1 \
      --jars "${SPARK_HOME}/jars/mysql-connector-j-9.7.0.jar" \
      /opt/gray-analytics/jobs/gray_analytics.py "$@"
    ;;
  beeline)
    exec "${SPARK_HOME}/bin/beeline" "$@"
    ;;
  *)
    printf 'Usage: entrypoint.sh {history|thrift|etl|beeline}\n' >&2
    exit 64
    ;;
esac
