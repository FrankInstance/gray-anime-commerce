#!/usr/bin/env bash
set -Eeuo pipefail

role="${HADOOP_ROLE:-${1:-}}"

wait_for_hdfs() {
  until hdfs dfs -test -e / 2>/dev/null; do
    sleep 2
  done
}

case "${role}" in
  namenode)
    if [[ ! -f /var/lib/hadoop-hdfs/name/current/VERSION ]]; then
      hdfs namenode -format -force -nonInteractive
    fi
    exec hdfs namenode
    ;;
  datanode)
    exec hdfs datanode
    ;;
  resourcemanager)
    exec yarn resourcemanager
    ;;
  nodemanager)
    exec yarn nodemanager
    ;;
  historyserver)
    wait_for_hdfs
    hdfs dfs -mkdir -p /mr-history/tmp /mr-history/done /tmp/logs
    hdfs dfs -chmod 1777 /tmp /tmp/logs
    hdfs dfs -chmod -R 1777 /mr-history
    exec mapred historyserver
    ;;
  *)
    printf 'Unsupported HADOOP_ROLE: %s\n' "${role}" >&2
    exit 64
    ;;
esac
