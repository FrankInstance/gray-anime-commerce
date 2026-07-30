ARG HADOOP_VERSION=3.5.0
FROM apache/hadoop:${HADOOP_VERSION}@sha256:46980ea1653eb3453d9cf43c4b7cb69c4729e19612d4902da0372d11e11a7a12

USER root

ENV HADOOP_HOME=/opt/hadoop
ENV HADOOP_CONF_DIR=/opt/hadoop/etc/hadoop
ENV JAVA_HOME=/opt/java/openjdk
ENV PATH=/opt/hadoop/bin:/opt/hadoop/sbin:${PATH}

RUN mkdir -p /var/lib/hadoop-hdfs/name /var/lib/hadoop-hdfs/data \
       /var/lib/hadoop-yarn/local /var/lib/hadoop-yarn/logs \
       /opt/gray-analytics \
    && chown -R hadoop:users /var/lib/hadoop-hdfs /var/lib/hadoop-yarn \
       /opt/gray-analytics

COPY --chown=hadoop:users deploy/analytics/hadoop/config/ /opt/hadoop/etc/hadoop/
COPY --chown=hadoop:users deploy/analytics/hadoop/entrypoint.sh /opt/gray-analytics/entrypoint.sh

RUN chmod 0755 /opt/gray-analytics/entrypoint.sh

USER hadoop
WORKDIR /opt/hadoop
ENTRYPOINT ["/usr/local/bin/dumb-init", "--", "/opt/gray-analytics/entrypoint.sh"]
